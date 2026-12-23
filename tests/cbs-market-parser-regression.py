#!/usr/bin/env python3
"""Regression coverage for CBS odds parsing and full-week retention."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
spec=spec_from_file_location('cbs_bridge_server',ROOT/'tools'/'cbs-bridge-server.py')
mod=module_from_spec(spec); spec.loader.exec_module(mod)

schedule=[('TB','DAL'),('PHI','JAX'),('CIN','MIA'),('LV','NE'),('MIN','NO'),('CLE','NYJ'),('IND','PIT'),('HOU','TEN'),('NYG','WAS'),('CHI','GB'),('DEN','LAC'),('DET','ARI'),('SF','SEA'),('BAL','ATL'),('BUF','LAR')]
rows={
'TB':('+385',47.5),'DAL':('-455',47.5),'PHI':('+275',41.5),'JAX':('-325',42.5),
'CIN':('-355',42.5),'MIA':('+310',42.5),'LV':('+176',45.5),'NE':('-192',45.5),
'MIN':('-128',42.0),'NO':('+110',42.5),'CLE':('+110',39.5),'NYJ':('-130',40.5),
'IND':('+120',44.5),'PIT':('-134',44.5),'HOU':('-370',38.5),'TEN':('+295',38.5),
'NYG':('+164',43.5),'WAS':('-175',43.5),'CHI':('-148',45.5),'GB':('+130',45.5),
'DEN':('-175',42.0),'LAC':('+156',42.5),'DET':('-218',53.5),'ARI':('+198',54.5),
'SF':('+138',46.5),'SEA':('-155',47.5),'BAL':('+155',43.5),'ATL':('-174',43.5),
'BUF':('+130',54.5),'LAR':('-152',54.5),
}

parts=['Odds - Week 5']
for i,(away,home) in enumerate(schedule):
    parts.extend(['Sun Oct 11, 1:00pm','Open','Spread','Moneyline','Total'])
    for team in (away,home):
        ml,total=rows[team]
        parts.extend([mod.CANON[team],'o45.5','-110','+3.5','-110',ml,('o' if team==away else 'u')+str(total),'-110'])
    if i%3==0: parts.append('2 Expert Picks')

market=mod.parse_market('\n'.join(parts),schedule)
assert len(market)==15, f'expected 15 games, got {len(market)}'
assert market[0]=={'away':'TB','home':'DAL','awayML':385,'homeML':-455,'total':47.5}
assert market[1]=={'away':'PHI','home':'JAX','awayML':275,'homeML':-325,'total':42.0}
assert market[-1]=={'away':'BUF','home':'LAR','awayML':130,'homeML':-152,'total':54.5}

# A finished Thursday game must remain part of the authoritative weekly slate
# even when a live odds page contains only the remaining games.
week6=[
    {'away':'SEA','home':'DEN','completed':True,'winner':'DEN','statusText':'Final/OT'},
    {'away':'HOU','home':'JAX','completed':False}, {'away':'CHI','home':'ATL','completed':False},
    {'away':'BAL','home':'CLE','completed':False}, {'away':'TEN','home':'IND','completed':False},
    {'away':'NYJ','home':'NE','completed':False}, {'away':'NO','home':'NYG','completed':False},
    {'away':'CAR','home':'PHI','completed':False}, {'away':'PIT','home':'TB','completed':False},
    {'away':'ARI','home':'LAR','completed':False}, {'away':'LAC','home':'KC','completed':False},
    {'away':'BUF','home':'LV','completed':False}, {'away':'DAL','home':'GB','completed':False},
    {'away':'WSH','home':'SF','completed':False},
]
full=mod.sanitize_slate(week6)
assert len(full)==14, f'completed game was dropped: expected 14, got {len(full)}'
assert full[0]['away']=='SEA' and full[0]['home']=='DEN'
assert full[0]['completed'] is True and full[0]['winner']=='DEN'
assert full[-1]['away']=='WAS' and full[-1]['home']=='SF', 'ESPN WSH must normalize to WAS'

# Exercise the complete sanitizer with a synthetic authenticated card, including
# all fourteen unique weights. No browser, publication, or private data is used.
picks=['Week 6', '14/14 Picks', 'Your picks have been saved']
standings=[mod.AUTH_SELF_MARKER]
odds=[]
for weight,game in enumerate(full,1):
    away,home=game['away'],game['home']
    picks.extend(['0-0',mod.CANON[away].upper(),'50%','0-0',mod.CANON[home].upper(),'50%'])
    standings.extend([away,f'({weight})'])
    for team in (away,home):
        odds.extend([mod.CANON[team],'o45.5','-110','+3.5','-110','-110','o45.5','-110'])
raw={'slate':week6,'snapshots':[
    {'title':'NFL Football Tourney | Picks','text':'\n'.join(picks)},
    {'title':'NFL Football Tourney | Weekly Standings','text':'\n'.join(standings)},
    {'title':'CBS NFL Odds','text':'\n'.join(odds)},
]}
previous_loader=mod.load_previous
previous_entry_name=mod.ENTRY_NAME
try:
    mod.load_previous=lambda: {'season':2026,'week':6,'poolSize':10}
    mod.ENTRY_NAME=''
    payload=mod.sanitize_raw(raw)
finally:
    mod.load_previous=previous_loader
    mod.ENTRY_NAME=previous_entry_name
mod.validate_sanitized(payload)
assert payload['slateSize']==len(payload['market'])==len(payload['gameState'])==14
assert payload['market'][-1]['away']=='WAS' and payload['market'][-1]['home']=='SF'
assert payload['confidenceStatus']=='submitted'
assert payload['confidenceSource']=='Authenticated CBS Picks card'
assert len(payload['myCard']['picks'])==14
assert payload['myCard']['picks']==[game['away'] for game in full]
assert sorted(payload['myCard']['weights'])==list(range(1,15))

print('CBS market/full-week regression passed')

# A verified reveal and a market outage are independent. An unlocked
# opponent row must never supply a pick or override the entry's exact value.
broken={**raw,'snapshots':[raw['snapshots'][0],
    {'title':raw['snapshots'][1]['title'],'text':'Week 6\n1st\nOpponent\nSEA\n(9)\n2nd\nSynthetic Entry\nDEN\n(10)\nHOU\n(3)\n3rd\nAnother\nSEA\n(4)'},
    {**raw['snapshots'][2],'text':'\n'.join(odds[:14])}]}
broken['snapshots'][0]={**broken['snapshots'][0],'text':broken['snapshots'][0]['text'].replace('Your picks have been saved','')}
try:
    mod.load_previous=lambda: {'season':2026,'week':6,'poolSize':10}
    mod.ENTRY_NAME='Synthetic Entry'
    partial=mod.sanitize_raw(broken)
    mod.validate_sanitized(partial)
    assert partial['marketCapturedAt'] is None and len(partial['marketMissing'])==13
    assert partial['verifiedLockedPicks']==[{'away':'SEA','home':'DEN','pick':'DEN','weight':10}]
    assert 'myCard' not in partial and not partial['cardIntentConfirmed']
    assert 'Synthetic Entry' not in str(partial)
    for extra in ('\n4th\nSynthetic Entry\nDEN\n(9)','\n4th\nSynthetic Entry Junior\nSEA\n(5)'):
        result=mod.verified_final_picks(broken['snapshots'][1]['text']+extra,mod.ENTRY_NAME,[(g['away'],g['home']) for g in full],{('SEA','DEN')},6)
        assert bool(result)==extra.endswith('(5)')
    assert not mod.verified_final_picks(broken['snapshots'][1]['text'],mod.ENTRY_NAME,[(g['away'],g['home']) for g in full],{('SEA','DEN')},7)
finally:
    mod.load_previous=previous_loader
    mod.ENTRY_NAME=previous_entry_name
print('CBS incomplete-market/verified-lock regression passed')

# A displayed over and under can be sourced from different bookmakers.
discordant=parts.copy()
first_total=discordant.index('o47.5')
discordant[first_total]='o44.5'
recovered=mod.parse_market('\n'.join(discordant),schedule)
assert recovered[0]=={'away':'TB','home':'DAL','awayML':385,'homeML':-455,'total':None}
assert len(recovered)==len(schedule)

# ESPN's public server-side scoreboard supplies only missing current-week pairs.
import copy
fixture=copy.deepcopy(broken)
fixture['exportedAt']='2026-10-15T17:00:01Z'
fixture['espnMarket']={'season':2026,'week':6,'capturedAt':'2026-10-15T16:59:50Z','rows':[{'away':g['away'],'home':g['home'],'awayML':125,'homeML':-145,'total':44.5} for g in full[1:]]}
try:
    mod.load_previous=lambda: {'season':2026,'week':6,'poolSize':10}
    mod.ENTRY_NAME='Synthetic Entry'
    fallback=mod.sanitize_raw(fixture)
    mod.validate_sanitized(fallback)
    assert not fallback['marketMissing'] and fallback['marketCapturedAt']=='2026-10-15T16:59:50Z'
    assert 'ESPN' in fallback['marketSource'] and fallback['market'][1]['awayML']==125
    assert fallback['market'][0]==partial['market'][0] and fallback['verifiedLockedPicks']==partial['verifiedLockedPicks']
    assert 'espnMarket' not in fallback and 'myCard' not in fallback
    for change in ('week','timestamp','missing_pair','duplicate'):
        invalid=copy.deepcopy(fixture)
        if change=='week': invalid['espnMarket']['week']=5
        elif change=='timestamp': invalid['espnMarket']['capturedAt']='2026-10-14T16:59:50Z'
        elif change=='missing_pair': invalid['espnMarket']['rows'][0]['homeML']=None
        else: invalid['espnMarket']['rows'].append(copy.deepcopy(invalid['espnMarket']['rows'][0]))
        bad=mod.sanitize_raw(invalid)
        assert bad['marketMissing'] and bad['marketCapturedAt'] is None,change
finally:
    mod.load_previous=previous_loader
    mod.ENTRY_NAME=previous_entry_name
print('ESPN fallback, incomplete/wrong-week/stale/duplicate rejection passed')

# Public publication must reconstruct its own schema and retain no personal fields.
from tempfile import TemporaryDirectory
private_fixture=copy.deepcopy(fallback)
private_fixture['seasonContext']={'rank':2,'points':1234,'source':'private marker'}
private_fixture['constraints']={'fixedPicks':['DET']}
private_fixture['unexpected']={'private_note':'DO_NOT_PUBLISH'}
private_fixture['fieldModel']['locked']=[{'away':'SEA','home':'DEN','observations':[{'pick':'SEA','weight':9,'name':'DO_NOT_PUBLISH'},{'pick':'DEN','weight':1}]}]
public=mod.public_snapshot(private_fixture)
mod.validate_sanitized(public,public=True)
assert all(k not in public for k in mod.OWNER_FIELDS) and 'DO_NOT_PUBLISH' not in str(public)
assert public['market']==private_fixture['market'] and public['marketCapturedAt']==private_fixture['marketCapturedAt']
assert public['gameState'][0]['completed'] and public['gameState'][0]['started']
assert public['fieldModel']['locked'][0]['observations']==[{'pick':'DEN','weight':1},{'pick':'SEA','weight':9}]
with TemporaryDirectory() as tmp:
    prior_output=mod.OUTPUT; prior_private=mod.private_output; prior_push=mod.push_snapshot
    try:
        mod.OUTPUT=Path(tmp)/'public.json'; mod.private_output=lambda:Path(tmp)/'private.json'; mod.push_snapshot=lambda:{'pushed':False}
        mod.publish(private_fixture)
        assert mod.load_private()['seasonContext']['rank']==2 and 'verifiedLockedPicks' in mod.load_private()
        import json
        on_disk=json.loads(mod.OUTPUT.read_text())
        assert on_disk==public and 'myCard' not in on_disk
    finally:
        mod.OUTPUT=prior_output; mod.private_output=prior_private; mod.push_snapshot=prior_push
print('Private/public split and anonymous ordered observations regression passed')
