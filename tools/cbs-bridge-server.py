#!/usr/bin/env python3
"""Local automation service for Sunday Funday IQ CBS Pick'em.

Raw CBS page data is accepted only on localhost and is never written to disk.
The service sanitizes it in memory, writes data/live/cbs-pickem.json, and may
commit/push when SFIQ_AUTO_PUSH=1.
"""
import importlib.util
import json, math, os, re, subprocess, sys, threading, uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
_runtime_spec=importlib.util.spec_from_file_location('cbs_worker_runtime',Path(__file__).with_name('cbs-worker-runtime.py'))
runtime=importlib.util.module_from_spec(_runtime_spec); _runtime_spec.loader.exec_module(runtime)
OUTPUT=ROOT/'data'/'live'/'cbs-pickem.json'
COLLECTOR=ROOT/'tools'/'cbs-collector.py'
AUTO_PUSH=os.environ.get('SFIQ_AUTO_PUSH','0')=='1'
ENTRY_NAME=os.environ.get('SFIQ_CBS_ENTRY_NAME','').strip()
AUTH_SELF_MARKER='__SFIQ_AUTHENTICATED_SELF__'
OWNER_FIELDS=('myCard','verifiedLockedPicks','seasonContext','confidenceStatus','confidenceSource','cardIntentConfirmed','cardIntentSource','constraints')
APP_ORIGIN='https://devopsbusinessnewb.github.io'
MAX_BODY=8_000_000
FORBIDDEN_KEYS=('cookie','authorization','csrf','token','jwt','session','secret','poolid','graphqlsummary','captures')
FORBIDDEN_URL_BITS=('picks.cbssports.com/football/pickem/pools/','/graphql?')
TEAM_MAP={'STEELERS':'PIT','BROWNS':'CLE','COLTS':'IND','COMMANDERS':'WAS','PATRIOTS':'NE','BILLS':'BUF','TITANS':'TEN','RAVENS':'BAL','JETS':'NYJ','BEARS':'CHI','JAGUARS':'JAX','JAC':'JAX','BENGALS':'CIN','COWBOYS':'DAL','TEXANS':'HOU','CARDINALS':'ARI','GIANTS':'NYG','RAMS':'LAR','EAGLES':'PHI','PACKERS':'GB','BUCCANEERS':'TB','DOLPHINS':'MIA','VIKINGS':'MIN','CHIEFS':'KC','RAIDERS':'LV','BRONCOS':'DEN','49ERS':'SF','CHARGERS':'LAC','SEAHAWKS':'SEA','LIONS':'DET','PANTHERS':'CAR','FALCONS':'ATL','SAINTS':'NO'}
ABBR=set(TEAM_MAP.values())
CANON={abbr:name.title() for name,abbr in TEAM_MAP.items() if len(name)>3}
SERVICE={'refreshing':False,'currentRunId':None,'lastCompletedRunId':None,'lastRefreshStarted':None,'lastRefreshFinished':None,'lastRefreshOk':None,'lastRefreshError':None,'lastPublishedAt':None,'lastCommit':None}
LOCK=threading.Lock()

def iso_now(): return datetime.now(timezone.utc).isoformat().replace('+00:00','Z')
def norm_team(v):
    x=str(v or '').upper().strip(); return TEAM_MAP.get(x,{'JAC':'JAX','WSH':'WAS'}.get(x,x))
def run_git(*args,check=True): return subprocess.run(['git',*args],cwd=ROOT,check=check,text=True,capture_output=True)
def lower_blob(v): return json.dumps(v,separators=(',',':')).lower()

def validate_sanitized(p,public=False):
    if not isinstance(p,dict): raise ValueError('Payload must be an object')
    blob=lower_blob(p)
    for key in FORBIDDEN_KEYS:
        if f'"{key}"' in blob: raise ValueError(f'Forbidden raw/private field detected: {key}')
    for bit in FORBIDDEN_URL_BITS:
        if bit.lower() in blob: raise ValueError('Authenticated CBS URL or GraphQL data detected')
    if p.get('product')!="CBS Pick'em IQ Bridge — sanitized live input": raise ValueError('Unexpected CBS payload product')
    if not isinstance(p.get('season'),int) or not isinstance(p.get('week'),int): raise ValueError('Missing season/week')
    if not isinstance(p.get('poolSize'),int) or p['poolSize']<1: raise ValueError('Missing pool size')
    if public:
        if p.get('publicOnly') is not True or any(k in p for k in OWNER_FIELDS): raise ValueError('Public payload contains personal fields')
    elif p.get('publicOnly') or p.get('confidenceStatus') not in ('submitted','unsubmitted','partial'): raise ValueError('Invalid private confidenceStatus')
    slate_size=p.get('slateSize')
    if not isinstance(slate_size,int) or not 1<=slate_size<=16: raise ValueError('Missing full-week slate size')
    if len(p.get('market') or [])!=slate_size: raise ValueError('Published market must retain every game in the weekly slate')
    card=p.get('myCard')
    if p.get('confidenceStatus')=='submitted':
        if not isinstance(card,dict): raise ValueError('Submitted payload requires myCard')
        picks,weights=card.get('picks'),card.get('weights')
        if not isinstance(picks,list) or not isinstance(weights,list) or len(picks)!=slate_size or len(weights)!=slate_size: raise ValueError('Invalid myCard arrays')
        if sorted(weights)!=list(range(1,slate_size+1)): raise ValueError('Submitted confidence weights must be unique 1..N')

def latest_snapshot(raw,pattern):
    hits=[s for s in raw.get('snapshots',[]) if re.search(pattern,str(s.get('title',''))+' '+str(s.get('url','')),re.I)]
    return max(hits,key=lambda s:str(s.get('ts','')),default=None)

def parse_schedule(text):
    head=text.split('\n\n\n1st\n',1)[0]
    pat=re.compile(r'(?:FINAL|(?:\d+(?:ST|ND|RD|TH)\s+\d+:\d+)|(?:SUN|MON|THU)\s+[^\n]+)\n([A-Z]{2,3})\n([A-Z]{2,3})')
    return [(norm_team(a),norm_team(h)) for a,h in pat.findall(head)]

def sanitize_slate(raw_slate):
    out=[]; seen=set()
    for g in raw_slate if isinstance(raw_slate,list) else []:
        if not isinstance(g,dict): continue
        a,h=norm_team(g.get('away')),norm_team(g.get('home'))
        if a not in ABBR or h not in ABBR or a==h or (a,h) in seen: continue
        seen.add((a,h)); completed=bool(g.get('completed')); winner=norm_team(g.get('winner')) if g.get('winner') else None
        if winner not in (a,h): winner=None
        out.append({'away':a,'home':h,'started':completed or g.get('started') is True,'completed':completed,'winner':winner,'statusText':str(g.get('statusText') or '')[:120]})
    return out

def parse_ownership(text):
    record=r'\d+-\d+(?:-\d+)?'; rx=re.compile(record+r'\s*\n([A-Z0-9 ]+?)\s*\n(\d+)%[\s\S]{0,120}?'+record+r'\s*\n([A-Z0-9 ]+?)\s*\n(\d+)%')
    out={}
    for a,ap,h,hp in rx.findall(text):
        a,h=norm_team(a),norm_team(h)
        if a in ABBR and h in ABBR: out[f'{a}|{h}']={'away':a,'home':h,'awayPct':int(ap),'homePct':int(hp)}
    return out

def parse_entry_card(text,name,n):
    # The collector places this marker only after reconstructing a complete card
    # from the authenticated Picks page. It is more authoritative than a mutable
    # participant display name and is removed before publication.
    labels=[AUTH_SELF_MARKER]
    if name: labels.append(name)
    start=-1
    for label in labels:
        hits=[m.start() for m in re.finditer(re.escape(label),text,re.I)]
        if hits: start=max(start,hits[-1])
    if start<0: return None
    seg=text[start:]; nxt=re.search(r'\n\n\n\d+(?:st|nd|rd|th)\n',seg,re.I)
    if nxt: seg=seg[:nxt.start()]
    pairs=[]
    for team,w in re.findall(r'\n([A-Z]{2,3})\n\((\d{1,2})\)',seg):
        team=norm_team(team)
        if team in ABBR: pairs.append((team,int(w)))
    return pairs[:n] if pairs else None

def parse_season_context(snapshot,entry_name,pool_size):
    """Return anonymized season position; raw participant names never leave localhost."""
    if not snapshot: return None
    rows=snapshot.get('rows') if isinstance(snapshot.get('rows'),list) else []
    if not rows:
        rows=[x.strip() for x in str(snapshot.get('text') or '').splitlines() if x.strip()]
    label=str(entry_name or '').strip().casefold()
    parsed=[]
    for row in rows:
        text=' '.join(str(row or '').split())
        nums=[int(x.replace(',','')) for x in re.findall(r'(?<![\w.])(\d{1,4}(?:,\d{3})?)(?![\w.%])',text)]
        if not nums: continue
        rank=next((n for n in nums if 1<=n<=max(1,pool_size)),None)
        if rank is None: continue
        try: rank_pos=nums.index(rank)
        except ValueError: continue
        values=nums[rank_pos+1:]
        is_self=text.startswith('__SFIQ_SELF__ ') or (label and label in text.casefold()) or bool(re.search(r'\b(?:you|my entry|my picks)\b',text,re.I))
        parsed.append({'rank':rank,'values':values,'self':bool(is_self)})

    by_rank={}
    for row in parsed:
        old=by_rank.get(row['rank'])
        if old is None or row['self']: by_rank[row['rank']]=row
    mine=next((r for r in by_rank.values() if r['self']),None)
    leader=by_rank.get(1)
    if not mine or not leader: return None

    # CBS standings rows can contain several numeric columns. Infer the season-
    # points column by finding the post-rank column that is most consistently
    # non-increasing as rank worsens, instead of guessing with max(row).
    ranked=[by_rank[k] for k in sorted(by_rank)]
    max_cols=max([len(r['values']) for r in ranked],default=0)
    best=None
    for col in range(max_cols):
        vals=[(r['rank'],r['values'][col]) for r in ranked if len(r['values'])>col]
        if len(vals)<max(5,min(10,len(ranked)//3)): continue
        # Season confidence totals should be substantial and leader >= self.
        leader_val=leader['values'][col] if len(leader['values'])>col else None
        self_val=mine['values'][col] if len(mine['values'])>col else None
        if leader_val is None or self_val is None or max(leader_val,self_val)<100: continue
        if mine['rank']>1 and leader_val<self_val: continue
        agree=0; comparisons=0
        prev=None
        for rank,val in vals:
            if prev is not None:
                comparisons+=1
                if prev>=val: agree+=1
            prev=val
        monotonic=(agree/comparisons) if comparisons else 0
        coverage=len(vals)/max(1,len(ranked))
        spread=max(v for _,v in vals)-min(v for _,v in vals)
        score=monotonic*2+coverage+(0.2 if spread>0 else 0)
        if best is None or score>best[0]: best=(score,col)

    if best is None: return None
    col=best[1]
    points=mine['values'][col]
    leader_points=leader['values'][col]
    above=by_rank.get(mine['rank']-1)
    below=by_rank.get(mine['rank']+1)
    above_points=above['values'][col] if above and len(above['values'])>col else None
    below_points=below['values'][col] if below and len(below['values'])>col else None

    # Final fail-closed sanity checks. Bad standings data must never steer picks.
    if mine['rank']>1 and leader_points<points: return None
    if above_points is not None and above_points<points: return None
    if below_points is not None and below_points>points: return None

    out={'source':'Authenticated CBS overall standings','capturedAt':snapshot.get('ts') or iso_now(),'rank':mine['rank'],'points':points,'leaderPoints':leader_points}
    out['pointsBehindLeader']=max(0,leader_points-points)
    if above_points is not None: out['pointsBehindNext']=max(0,above_points-points)
    if below_points is not None: out['pointsAheadOfNext']=max(0,points-below_points)
    return out

def parse_revealed_field(text,schedule,pool_size):
    team_to_game={}
    for i,(a,h) in enumerate(schedule): team_to_game[a]=i; team_to_game[h]=i
    groups={i:[] for i in range(len(schedule))}
    for team,w in re.findall(r'\n([A-Z]{2,3})\n\((\d{1,2})\)',text):
        team=norm_team(team); i=team_to_game.get(team); w=int(w)
        if i is not None and 1<=w<=len(schedule): groups[i].append({'pick':team,'weight':w})
    threshold=max(5,int(max(1,pool_size)*.25)); locked=[]
    for i,obs in groups.items():
        if len(obs)<threshold: continue
        a,h=schedule[i]; locked.append({'key':f'{a}|{h}','gameId':f'{a}-{h}','away':a,'home':h,'observations':obs,'totalObserved':len(obs)})
    return locked

def parse_market(text,schedule):
    lines=[x.strip() for x in str(text or '').splitlines() if x.strip()]; low=[x.lower() for x in lines]
    def idx_after(name,start=0):
        needle=name.lower()
        for i in range(start,len(low)):
            if low[i]==needle: return i
        return -1
    def team_values(team_index):
        block=lines[team_index+1:team_index+8]
        if len(block)<7: return None
        ml=block[4]; total=block[5]
        if not re.fullmatch(r'[+-]\d{3,4}',ml): return None
        tm=re.fullmatch(r'[ou](\d+(?:\.\d+)?)',total,re.I)
        return int(ml),float(tm.group(1)) if tm else None
    out=[]; cursor=0
    for a,h in schedule:
        an=CANON.get(a); hn=CANON.get(h)
        if not an or not hn: continue
        ai=idx_after(an,cursor)
        if ai<0: ai=idx_after(an,0)
        if ai<0: continue
        hi=idx_after(hn,ai+1)
        if hi<0: continue
        av=team_values(ai); hv=team_values(hi)
        if not av or not hv: continue
        aml,atotal=av; hml,htotal=hv
        # CBS can show over/under from different books. Disagreement on
        # totals does not invalidate the independently quoted moneylines.
        total=round((atotal+htotal)/2,1) if atotal is not None and htotal is not None and abs(atotal-htotal)<=1.0 else None
        out.append({'away':a,'home':h,'awayML':aml,'homeML':hml,'total':total}); cursor=hi+8
    return out

def fill_locked_ownership(ownership,locked):
    out=dict(ownership)
    for g in locked:
        key=f"{g['away']}|{g['home']}"
        if key in out: continue
        obs=g.get('observations') or []
        if not obs: continue
        ac=sum(1 for o in obs if o.get('pick')==g['away']); hp=len(obs)-ac
        ap=round(ac*100/len(obs)); out[key]={'away':g['away'],'home':g['home'],'awayPct':ap,'homePct':100-ap}
    return out

def ownership_text(schedule,ownership):
    lines=['CBS Pickem sanitized ownership']
    for a,h in schedule:
        r=ownership.get(f'{a}|{h}')
        if r: lines.extend(['0-0',a,f"{r['awayPct']}%",'0-0',h,f"{r['homePct']}%"])
    return '\n'.join(lines)

def standings_text(schedule,locked):
    lines=['Weekly Standings','Sanitized observations']
    for a,h in schedule: lines.extend(['SUN',a,h])
    for g in locked:
        for o in g['observations']: lines.extend([o['pick'],f"({o['weight']})"])
    return '\n'.join(lines)

def load_previous():
    try: return json.loads(OUTPUT.read_text(encoding='utf-8')) if OUTPUT.exists() else {}
    except Exception: return {}

def card_intent_confirmed(picks_text,slate):
    """Before kickoff, complete CBS controls are not proof the user intentionally made a card."""
    text=str(picks_text or '')
    explicit=bool(re.search(r'\b(?:picks?\s+(?:are\s+)?saved|saved\s+picks?|picks?\s+submitted|submitted\s+picks?|your\s+picks?\s+have\s+been\s+saved)\b',text,re.I))
    # A finished Thursday game proves nothing about Sunday's editable controls.
    return explicit

def verified_final_picks(text, entry_name, schedule, finals, week):
    """Use only the unique configured entry's current-week revealed row."""
    selected=re.search(r'\bWeek\s+(\d{1,2})\b',text,re.I)
    if not entry_name or not selected or int(selected.group(1))!=week:
        return []
    rows=re.split(r'(?m)^\s*\d+(?:st|nd|rd|th)[ \t]*$',text,flags=re.I)
    own=[]
    for row in rows[1:]:
        lines=[line.strip() for line in row.splitlines() if line.strip()]
        if lines and lines[0].casefold()==entry_name.casefold(): own.append('\n'+'\n'.join(lines[1:]))
    if len(own)!=1: return []
    pairs=[(norm_team(t),int(w)) for t,w in re.findall(r'\n([A-Z0-9]{2,4})\n\((\d{1,2})\)',own[0])]
    result=[]
    for a,h in schedule:
        if (a,h) not in finals: continue
        matches=[(t,w) for t,w in pairs if t in (a,h)]
        if len(matches)!=1: continue
        pick,weight=matches[0]
        if 1<=weight<=len(schedule) and sum(w==weight for _,w in pairs)==1:
            result.append({'away':a,'home':h,'pick':pick,'weight':weight})
    return result

def validated_espn_market(raw,season,week,schedule):
    """Accept only this week's timestamped, exact-match, paired collector quotes."""
    p=raw.get('espnMarket')
    if not isinstance(p,dict) or p.get('season')!=season or p.get('week')!=week or not isinstance(p.get('rows'),list): return {},None
    try:
        captured=datetime.fromisoformat(p['capturedAt'].replace('Z','+00:00'))
        exported=datetime.fromisoformat(raw['exportedAt'].replace('Z','+00:00'))
        if not -60<=(exported-captured).total_seconds()<=600: return {},None
    except (KeyError,TypeError,ValueError,AttributeError): return {},None
    pairs={}; duplicates=set(); allowed=set(schedule)
    for row in p['rows']:
        if not isinstance(row,dict): continue
        key=(norm_team(row.get('away')),norm_team(row.get('home')))
        if key not in allowed: continue
        if key in pairs: duplicates.add(key); continue
        a,h=row.get('awayML'),row.get('homeML')
        if not all(type(v) is int and 100<=abs(v)<=100000 for v in (a,h)): continue
        total=row.get('total')
        if type(total) not in (int,float) or not math.isfinite(total) or not 0<total<200: total=None
        pairs[key]={'away':key[0],'home':key[1],'awayML':a,'homeML':h,'total':total}
    for key in duplicates: pairs.pop(key,None)
    return pairs,captured.isoformat().replace('+00:00','Z')

def sanitize_raw(raw):
    if not isinstance(raw,dict) or not isinstance(raw.get('snapshots'),list): raise ValueError('Invalid raw CBS capture')
    picks=latest_snapshot(raw,r'\|\s*Picks\b'); standings=latest_snapshot(raw,r'Weekly Standings|/standings/weekly'); overall=latest_snapshot(raw,r'Overall Standings|/standings/overall'); odds=latest_snapshot(raw,r'CBS NFL Odds|cbssports\.com/nfl/odds')
    if not picks or not standings or not odds: raise ValueError('CBS capture must include Picks, Weekly Standings, and Odds')
    pt,st,ot=str(picks.get('text','')),str(standings.get('text','')),str(odds.get('text','')); slate=sanitize_slate(raw.get('slate'))
    parsed_schedule=parse_schedule(st); schedule=[(g['away'],g['home']) for g in slate] if len(slate)>=len(parsed_schedule) and len(slate)>=2 else parsed_schedule
    if len(schedule)<2: raise ValueError('Could not reconstruct full CBS weekly schedule')
    prev=load_previous(); wm=re.search(r'\bWeek\s+(\d{1,2})\b',pt+'\n'+st,re.I); week=int(wm.group(1)) if wm else int(prev.get('week') or 0)
    if week<1: raise ValueError('Could not determine CBS week')
    season=int(prev.get('season') or datetime.now().year); pool_size=int(prev.get('poolSize') or 94); own=parse_ownership(pt)
    if len(own)<max(2,(len(schedule)-1)//2): raise ValueError('Could not parse enough CBS ownership rows')
    current_market=parse_market(ot,schedule); current_by_key={(m['away'],m['home']):m for m in current_market}; prev_by_key={(m.get('away'),m.get('home')):m for m in prev.get('market',[]) if isinstance(m,dict)} if prev.get('week')==week and prev.get('season')==season else {}
    slate_by_key={(g['away'],g['home']):g for g in slate}; final_games={k for k,g in slate_by_key.items() if g.get('completed')}
    if not final_games: final_games={(norm_team(a),norm_team(h)) for a,h in re.findall(r'(?:^|\n)FINAL\s*\n([A-Z]{2,3})\n([A-Z]{2,3})(?:\n|$)',st,re.I)}
    espn_by_key,espn_at=validated_espn_market(raw,season,week,schedule)
    market=[]; missing=[]; espn_used=0; cbs_used=0
    for game in schedule:
        fresh=current_by_key.get(game)
        if fresh: market.append(fresh); cbs_used+=1; continue
        if game in final_games:
            prior=prev_by_key.get(game)
            market.append(prior if prior else {'away':game[0],'home':game[1],'awayML':None,'homeML':None,'total':None}); continue
        alternative=espn_by_key.get(game)
        if alternative: market.append(alternative); espn_used+=1; continue
        missing.append(game)
        market.append({'away':game[0],'home':game[1],'awayML':None,'homeML':None,'total':None})
    pairs=parse_entry_card(st,ENTRY_NAME,len(schedule)); pm=re.search(r'\b(\d+)\s*/\s*(\d+)\s+Picks\b',pt,re.I); picked=int(pm.group(1)) if pm else (len(pairs) if pairs else 0); total=int(pm.group(2)) if pm else len(schedule)
    my_card=None; status='unsubmitted' if picked==0 else 'partial'
    intent_confirmed=card_intent_confirmed(pt,slate)
    detected_card=None
    if pairs and len(pairs)==len(schedule):
        pair_by_team={team:w for team,w in pairs}; teams=[]; weights=[]
        for a,h in schedule:
            candidates=[(t,pair_by_team[t]) for t in (a,h) if t in pair_by_team]
            if len(candidates)!=1: break
            teams.append(candidates[0][0]); weights.append(candidates[0][1])
        if len(teams)==len(schedule) and sorted(weights)==list(range(1,len(schedule)+1)):
            detected_card={'picks':teams,'weights':weights}
            if intent_confirmed:
                my_card=detected_card; status='submitted'
            else:
                status='unsubmitted'
    if picked==total and status not in ('submitted','unsubmitted'): status='partial'
    locked=parse_revealed_field(st,schedule,pool_size); own=fill_locked_ownership(own,locked); exported=str(raw.get('exportedAt') or iso_now())
    game_state=[]
    for a,h in schedule:
        g=slate_by_key.get((a,h),{}); game_state.append({'away':a,'home':h,'started':(a,h) in final_games or g.get('started') is True,'completed':(a,h) in final_games,'winner':g.get('winner'),'statusText':g.get('statusText','')})
    payload={'product':"CBS Pick'em IQ Bridge — sanitized live input",'version':'2.4.1','season':season,'week':week,'slateSize':len(schedule),'poolSize':pool_size,'exportedAt':exported,'source':'Automated local CBS browser capture','privacy':'Raw CBS session/page data sanitized locally; pool/account identifiers and participant names not published.','confidenceStatus':status,'cardIntentConfirmed':bool(my_card and intent_confirmed),'cardIntentSource':'explicit-save-confirmation' if my_card else None,'confidenceSource':'Authenticated CBS Picks card' if my_card else ('Complete CBS controls detected but no intentional save/submission confirmed' if detected_card else 'CBS Picks status'),'marketCapturedAt':odds.get('ts') or exported,'marketSource':f'CBS Sports odds — Week {week}','market':market,'gameState':game_state,'fieldModel':{'source':'Sanitized CBS revealed-pool observations','capturedAt':standings.get('ts') or exported,'observedEntries':max([g['totalObserved'] for g in locked],default=0),'locked':locked},'snapshots':[{'title':'NFL Football Tourney | Picks','url':f'sanitized://cbs-pickem/week-{week}','ts':picks.get('ts') or exported,'text':ownership_text(schedule,own)},{'title':'NFL Football Tourney | Weekly Standings','url':f'sanitized://cbs-pickem/week-{week}/standings/weekly','ts':standings.get('ts') or exported,'text':standings_text(schedule,locked)}]}
    season_context=parse_season_context(overall,ENTRY_NAME,pool_size)
    if season_context: payload['seasonContext']=season_context
    if my_card: payload['myCard']=my_card
    # A market outage must not discard signed-in CBS evidence. Never pass
    # prior odds for open games off as fresh, or relax the full-card save check.
    payload['marketMissing']=[f'{a}|{h}' for a,h in missing]
    if espn_used and not missing:
        payload['marketSource']=f'CBS Sports + ESPN scoreboard odds - Week {week}' if cbs_used else f'ESPN scoreboard odds - Week {week}'
        payload['marketCapturedAt']=min(espn_at,payload['marketCapturedAt']) if cbs_used else espn_at
    if missing:
        payload['marketCapturedAt']=None
        payload['marketSource']=f'CBS Sports odds incomplete - Week {week}'
    verified=verified_final_picks(st,ENTRY_NAME,schedule,final_games,week)
    if verified and not my_card:
        payload['verifiedLockedPicks']=verified
    return payload

def public_snapshot(p):
    """Reconstruct a public feed; never copy the private card or ordered entry observations."""
    validate_sanitized(p)
    week=p['week']; schedule=[(norm_team(row.get('away')),norm_team(row.get('home'))) for row in p['market']]
    if len(set(schedule))!=len(schedule) or any(a not in ABBR or h not in ABBR or a==h for a,h in schedule): raise ValueError('Invalid market slate')
    def number(v): return v if type(v) in (int,float) and math.isfinite(v) else None
    def date(v):
        try:
            d=datetime.fromisoformat(v.replace('Z','+00:00'))
            return d.astimezone(timezone.utc).isoformat().replace('+00:00','Z') if d.tzinfo else None
        except (AttributeError,TypeError,ValueError): return None
    exported=date(p.get('exportedAt'))
    if not exported: raise ValueError('Invalid capture timestamp')
    market=[{'away':a,'home':h,'awayML':number(row.get('awayML')),'homeML':number(row.get('homeML')),'total':number(row.get('total'))} for (a,h),row in zip(schedule,p['market'])]
    by_key={(g['away'],g['home']):g for g in sanitize_slate(p.get('gameState'))}
    game_state=[]
    for a,h in schedule:
        g=by_key.get((a,h),{}); completed=g.get('completed') is True; started=completed or g.get('started') is True
        game_state.append({'away':a,'home':h,'started':started,'completed':completed,'winner':g.get('winner') if completed else None,'statusText':'Final' if completed else 'In progress' if started else ''})
    picks=latest_snapshot(p,r'\|\s*Picks\b'); ownership=parse_ownership(str((picks or {}).get('text','')))
    ownership={k:r for k,r in ownership.items() if 0<=r['awayPct']<=100 and 0<=r['homePct']<=100}
    field=p.get('fieldModel') if isinstance(p.get('fieldModel'),dict) else {}; locked=[]; seen=set()
    for g in field.get('locked') or []:
        if not isinstance(g,dict): continue
        a,h=norm_team(g.get('away')),norm_team(g.get('home'))
        if (a,h) not in schedule or (a,h) in seen: continue
        # Sort equivalent anonymous observations by pick and weight, removing entry order.
        obs=sorted(({'pick':o['pick'],'weight':o['weight']} for o in (g.get('observations') or []) if isinstance(o,dict) and o.get('pick') in (a,h) and type(o.get('weight')) is int and 1<=o['weight']<=len(schedule)),key=lambda o:(o['pick'],o['weight']))
        if obs: locked.append({'key':f'{a}|{h}','gameId':f'{a}-{h}','away':a,'home':h,'observations':obs,'totalObserved':len(obs)}); seen.add((a,h))
    standings_at=date(field.get('capturedAt')) or exported
    market_source=p.get('marketSource')
    if not isinstance(market_source,str) or not re.fullmatch(r'(?:CBS Sports(?: \+ ESPN scoreboard)? odds|ESPN scoreboard odds)(?: incomplete)? - Week \d{1,2}',market_source): market_source='Sanitized market odds'
    missing=[f'{a}|{h}' for (a,h),row,g in zip(schedule,market,game_state) if not g['completed'] and not all(type(row[k]) in (int,float) and abs(row[k])>=100 for k in ('awayML','homeML'))]
    public={'product':p['product'],'version':'2.4.2','publicOnly':True,'season':p['season'],'week':week,'slateSize':len(schedule),'poolSize':p['poolSize'],'exportedAt':exported,'source':'Public sanitized CBS and market inputs','privacy':'Personal picks, confidence status, locked choices and individual season context stay on the private bridge.','marketCapturedAt':None if missing else date(p.get('marketCapturedAt')),'marketSource':market_source,'market':market,'marketMissing':missing,'gameState':game_state,'fieldModel':{'source':'Anonymous aggregate CBS observations','capturedAt':standings_at,'observedEntries':max((g['totalObserved'] for g in locked),default=0),'locked':locked},'snapshots':[{'title':'NFL Football Tourney | Picks','url':f'sanitized://cbs-pickem/week-{week}','ts':date((picks or {}).get('ts')) or exported,'text':ownership_text(schedule,ownership)},{'title':'NFL Football Tourney | Weekly Standings','url':f'sanitized://cbs-pickem/week-{week}/standings/weekly','ts':standings_at,'text':standings_text(schedule,locked)}]}
    validate_sanitized(public,public=True)
    return public

def private_output(): return runtime.state_dir()/'cbs-private-latest.json'
def write_atomic(path,payload):
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_name(path.name+'.'+uuid.uuid4().hex+'.tmp')
    try:
        tmp.write_text(json.dumps(payload,indent=2)+'\n',encoding='utf-8'); tmp.replace(path)
    finally: tmp.unlink(missing_ok=True)

def load_private():
    value=json.loads(private_output().read_text(encoding='utf-8'))
    validate_sanitized(value)
    return value

def push_snapshot():
    if not AUTO_PUSH: return {'pushed':False,'reason':'SFIQ_AUTO_PUSH is not enabled'}
    validate_sanitized(json.loads(OUTPUT.read_text(encoding='utf-8')),public=True)
    rel=str(OUTPUT.relative_to(ROOT)).replace('\\','/'); staged=run_git('diff','--cached','--name-only').stdout.splitlines()
    if any(name!=rel for name in staged): raise RuntimeError('Unexpected staged files; refusing automatic publication')
    run_git('add',rel)
    if run_git('diff','--cached','--quiet',check=False).returncode==0: return {'pushed':False,'reason':'No CBS data changes'}
    week=json.loads(OUTPUT.read_text(encoding='utf-8')).get('week','unknown'); run_git('commit','-m',f'data: refresh CBS week {week}')
    push=run_git('push','origin','main',check=False)
    if push.returncode!=0:
        rebase=run_git('pull','--rebase','--autostash','origin','main',check=False)
        if rebase.returncode!=0: raise RuntimeError('GitHub sync needs attention: '+(rebase.stderr.strip() or rebase.stdout.strip()))
        push=run_git('push','origin','main',check=False)
        if push.returncode!=0: raise RuntimeError('Push failed: '+(push.stderr.strip() or push.stdout.strip()))
    commit=run_git('rev-parse','--short','HEAD').stdout.strip()
    with LOCK: SERVICE['lastCommit']=commit
    return {'pushed':True,'commit':commit}

def publish(payload):
    public=public_snapshot(payload)
    write_atomic(private_output(),payload); write_atomic(OUTPUT,public); result=push_snapshot()
    with LOCK: SERVICE['lastPublishedAt']=payload.get('exportedAt') or iso_now()
    return result

def snapshot_status():
    with LOCK: status=dict(SERVICE)
    collector=runtime.read_status(); bridge_run_id=str(collector.get('bridgeRunId') or '').strip().lower(); valid_id=len(bridge_run_id)==32 and all(char in '0123456789abcdef' for char in bridge_run_id)
    if valid_id and not status.get('refreshing') and status.get('lastCompletedRunId')!=bridge_run_id:
        outcome=collector.get('outcome')
        if outcome=='running': status.update(refreshing=True,currentRunId=bridge_run_id,lastRefreshStarted=collector.get('startedAt'),lastRefreshFinished=None,lastRefreshOk=None,lastRefreshError=None)
        elif outcome in ('succeeded','failed') and collector.get('finishedAt'): status.update(refreshing=False,currentRunId=None,lastCompletedRunId=bridge_run_id,lastRefreshStarted=collector.get('startedAt'),lastRefreshFinished=collector.get('finishedAt'),lastRefreshOk=(outcome=='succeeded'),lastRefreshError=None)
    return status,collector

def claim_refresh(run_id=None):
    rid=run_id or uuid.uuid4().hex
    with LOCK:
        if SERVICE['refreshing']: return False,SERVICE.get('currentRunId')
        SERVICE.update({'refreshing':True,'currentRunId':rid,'lastRefreshStarted':iso_now(),'lastRefreshFinished':None,'lastRefreshOk':None,'lastRefreshError':None})
    return True,rid

def run_collector(run_id=None,claimed=False):
    rid=run_id
    if not claimed:
        started,rid=claim_refresh(run_id)
        if not started: return False
    try:
        child_env=os.environ.copy()
        if rid: child_env['SFIQ_CBS_BRIDGE_RUN_ID']=rid
        proc=subprocess.run([sys.executable,str(COLLECTOR)],cwd=ROOT,text=True,capture_output=True,timeout=180,env=child_env)
        if proc.returncode!=0: raise RuntimeError((proc.stderr or proc.stdout or 'CBS collector failed').strip())
        with LOCK: SERVICE['lastRefreshOk']=True
        return True
    except Exception as exc:
        with LOCK: SERVICE['lastRefreshOk']=False; SERVICE['lastRefreshError']=str(exc)
        return False
    finally:
        with LOCK: SERVICE['refreshing']=False; SERVICE['currentRunId']=None; SERVICE['lastCompletedRunId']=rid; SERVICE['lastRefreshFinished']=iso_now()

class Handler(BaseHTTPRequestHandler):
    def _trusted_origin(self): return not self.headers.get('Origin') or self.headers.get('Origin')==APP_ORIGIN
    def _cors(self):
        if self.headers.get('Origin')==APP_ORIGIN:
            self.send_header('Access-Control-Allow-Origin',APP_ORIGIN); self.send_header('Vary','Origin'); self.send_header('Access-Control-Allow-Headers','Content-Type'); self.send_header('Access-Control-Allow-Methods','GET,POST,OPTIONS')
    def _json(self,code,value):
        body=json.dumps(value).encode(); self.send_response(code); self._cors(); self.send_header('Content-Type','application/json'); self.send_header('Cache-Control','no-store'); self.end_headers(); self.wfile.write(body)
    def do_OPTIONS(self):
        if not self._trusted_origin(): return self._json(403,{'ok':False,'error':'Untrusted browser origin'})
        self.send_response(204); self._cors(); self.end_headers()
    def do_GET(self):
        if not self._trusted_origin(): return self._json(403,{'ok':False,'error':'Untrusted browser origin'})
        if self.path=='/health': return self._json(200,{'ok':True,'service':'CBS IQ automation','autoPush':AUTO_PUSH,'stateRecoveryVersion':2})
        if self.path=='/status':
            status,collector=snapshot_status(); return self._json(200,{'ok':True,'autoPush':AUTO_PUSH,**status,'collector':collector})
        if self.path=='/live':
            try: payload=load_private()
            except Exception as exc: return self._json(404,{'ok':False,'error':'Sanitized CBS payload is unavailable: '+str(exc)})
            status,_=snapshot_status(); return self._json(200,{'ok':True,'payload':payload,'lastCompletedRunId':status.get('lastCompletedRunId'),'lastCommit':status.get('lastCommit'),'publishedAt':status.get('lastPublishedAt')})
        self._json(404,{'ok':False,'error':'Not found'})
    def do_POST(self):
        if not self._trusted_origin(): return self._json(403,{'ok':False,'error':'Untrusted browser origin'})
        try:
            if self.path=='/refresh-sync':
                with LOCK: busy=SERVICE['refreshing']
                if busy: return self._json(409,{'ok':False,'error':'CBS refresh is already running. Try again in a moment.'})
                run_collector(); status,_=snapshot_status()
                if not status.get('lastRefreshOk'):
                    detail=str(status.get('lastRefreshError') or 'CBS refresh failed').strip().splitlines()[-1]; return self._json(400,{'ok':False,'error':detail})
                try: payload=load_private()
                except Exception as exc: return self._json(500,{'ok':False,'error':'CBS refreshed but the sanitized payload could not be loaded: '+str(exc)})
                return self._json(200,{'ok':True,'payload':payload,'lastCommit':status.get('lastCommit'),'publishedAt':status.get('lastPublishedAt')})
            if self.path=='/refresh':
                started,run_id=claim_refresh()
                if started: threading.Thread(target=run_collector,args=(run_id,True),daemon=True).start()
                return self._json(202,{'ok':True,'started':started,'alreadyRunning':not started,'runId':run_id})
            length=int(self.headers.get('Content-Length','0'))
            if length<=0 or length>MAX_BODY: raise ValueError('Invalid payload size')
            body=json.loads(self.rfile.read(length).decode('utf-8'))
            if self.path=='/cbs-capture':
                payload=sanitize_raw(body); result=publish(payload); return self._json(200,{'ok':True,'sanitized':True,'week':payload['week'],'confidenceStatus':payload['confidenceStatus'],**result})
            if self.path=='/cbs-sync':
                result=publish(body); return self._json(200,{'ok':True,'sanitized':True,'week':body.get('week'),**result})
            self._json(404,{'ok':False,'error':'Not found'})
        except Exception as exc: self._json(400,{'ok':False,'error':str(exc)})
    def log_message(self,fmt,*args): print('[CBS IQ]',fmt%args)

if __name__=='__main__':
    print(f'CBS IQ automation listening on http://127.0.0.1:43128 -> {OUTPUT}')
    print('Auto-push:','ON' if AUTO_PUSH else 'OFF')
    print('Entry name configured:','YES' if ENTRY_NAME else 'NO')
    ThreadingHTTPServer(('127.0.0.1',43128),Handler).serve_forever()
