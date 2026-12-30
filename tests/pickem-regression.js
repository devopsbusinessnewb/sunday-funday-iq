const fs=require('fs');
const vm=require('vm');
const path=require('path');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'apps/pickem/index.html'),'utf8');
if(!html.includes('id="buildLabel"')) throw new Error('Pickem build label is not bound to MODEL_BUILD');
if(!html.includes("POOL_HISTORY_URL='../../data/analysis/cbs-pool-history-report.json'"))throw new Error('Completed-pool history is not wired into the module');
if(!html.includes('PROVISIONAL · PARTIAL POOL REVEAL')) throw new Error('Partial pool reveal label missing');
if(!html.includes('VERIFIED CBS CARD STILL LEADS')&& !html.includes('LOCAL IQ BASELINE STILL LEADS')||!html.includes('Safety → upside strategy frontier'))throw new Error('Risk-return frontier or current-card guardrail missing');
if(!html.includes("state.originalConfidenceStatus==='placeholder'"))throw new Error('Placeholder confidence must not be presented as a meaningful baseline');
if(!html.includes("sfiqPickemV04")) throw new Error('Clean standings storage migration missing');
if(!html.includes('fieldModelComplete(state)')) throw new Error('Partial field must remain provisional');
if(!html.includes('href="?lab=1">Model Lab</a>')||!html.includes('Live Model Lab'))throw new Error('Live-context Model Lab UI missing');
if(html.includes('View 0 changes and full card')||html.includes('winner flip')&&html.includes('Top-2 vs Safest'))throw new Error('Model Lab leaked cross-card comparison language into individual strategy cards');
if(!html.includes('<summary>View all ${games.length} picks</summary>'))throw new Error('Model Lab cards do not expose a dynamic full-card action');
if(!html.includes('Compare strategies')||!html.includes('Scenario Lab'))throw new Error('Strategy comparison or Scenario Lab UI missing');
if(!html.includes('Tradeoff vs Safest')||!html.includes('Avg score'))throw new Error('Model Lab does not frame average score as a strategy tradeoff');
if(!html.includes("source:'saved-live-simulation'")||!html.includes('simulationCurrentCard(games)')||!html.includes('seed:20260908,fieldModel:state.fieldModel||null'))throw new Error('Model Lab is not aligned to the Home live simulation context');
if(html.includes('temporarily treated as open for model testing'))throw new Error('Model Lab still advertises an alternate unlocked simulation context');
if(!html.includes('Results update automatically')||!html.includes('scenario-livebar'))throw new Error('Scenario Lab lacks live recompute UX');
if(html.includes('id="scenarioRun"'))throw new Error('Scenario Lab still requires scrolling to a Run button');


if(html.includes('EMBEDDED_CBS_SCAN')) throw new Error('CBS live scan must not be embedded in app code');
if(!html.includes("LIVE_CBS_URL='../../data/live/cbs-pickem.json'")) throw new Error('Live CBS data URL missing');
if(html.includes('id="phoneSyncBtn"')||html.includes("$('phoneSyncBtn').onclick=pasteCbsPhoneSync"))throw new Error('Unused iPhone shortcut control must stay removed');
if(html.includes('id="scanFile"')||html.includes("$('scanFile').click()"))throw new Error('Refresh CBS Data must never open a local file picker');
if(!html.includes('onlyIfNewer&&state.cardIntentValidation===1'))throw new Error('Cached pre-fix capture skips card-intent revalidation');
if(!html.includes('week=${encodeURIComponent(state.week||1)}'))throw new Error('CBS market/results refresh is not week-aware');
if(!html.includes('body::before')||!html.includes('env(safe-area-inset-top)'))throw new Error('iPhone safe-area protection missing');
const js=html.split('<script>',2)[1].split('</script>',1)[0];
const ctx={console,globalThis:null,setTimeout,clearTimeout,fetch:async()=>({ok:false})};ctx.globalThis=ctx;ctx.__SFIQ_TESTING__=true;
vm.createContext(ctx);vm.runInContext(js,ctx,{filename:'pickem-index.js'});
const t=ctx.SFIQ_TEST,clone=x=>JSON.parse(JSON.stringify(x));
const swapCard={choices:[0,1,0],weights:[1,2,3]};
if(typeof t.scenarioGameLocked!=='function')throw new Error('Scenario lock helper missing');
if(!t.scenarioGameLocked({locked:true,completed:false})||!t.scenarioGameLocked({locked:false,completed:true})||t.scenarioGameLocked({locked:false,completed:false}))throw new Error('Scenario Lab does not preserve completed/locked games');
if(!html.includes('Completed and CBS-locked games stay frozen')||!html.includes('buildLiveScenarioResult()')||!html.includes('disabled aria-disabled=\"true\"'))throw new Error('Scenario Lab is not wired to live locked-week behavior');
t.scenarioSwapConfidence(swapCard,0,3);
if(JSON.stringify(swapCard.weights)!==JSON.stringify([3,2,1]))throw new Error('Scenario confidence edit did not swap values to preserve uniqueness');

const blankGames=Array.from({length:16},(_,i)=>({id:'b'+i,away:'A'+i,home:'H'+i,awayPct:35,homePct:65,awayML:150,homeML:-170,total:44,pick:null,weight:null,locked:false,completed:false,winner:null}));
const blankBaseline=t.simulationCurrentCard(blankGames);
if(blankBaseline.source!=='generated_baseline'||blankBaseline.card.choices.some(x=>x!==0&&x!==1)||!t.validConfidence(blankBaseline.card.weights,16))throw new Error('Blank weekly slate cannot generate a valid pregame baseline');
const labSource=[{id:'g1',away:'A',home:'H',awayPct:40,homePct:60,awayML:120,homeML:-140,pick:'H',weight:1,locked:true,completed:true,winner:0,statusText:'Final'}];
const labCopy=t.fullSlateLabGames(labSource);
if(labCopy[0].locked||labCopy[0].completed||labCopy[0].winner!==null||labSource[0].locked!==true)throw new Error('Model Lab did not isolate/unlock a temporary slate copy');

if(typeof t.strategyCardRows!=='function')throw new Error('Complete strategy card view missing');
const displayGames=[{id:'a',away:'BUF',home:'KC',awayPct:70,homePct:30,awayML:-180,homeML:160,pick:'BUF',weight:1},{id:'b',away:'DET',home:'GB',awayPct:55,homePct:45,awayML:-120,homeML:110,pick:'DET',weight:2}];
const display=t.strategyCardRows(displayGames,{choices:[0,1],weights:[2,1]},{choices:[0,0],weights:[1,2]});
if(display.length!==2||display[0].team!=='BUF'||display[0].confidence!==2||display[1].team!=='GB'||!display[1].pickChanged)throw new Error('Full card does not show CBS-ready picks in descending confidence order');
const cardView={hidden:true,innerHTML:''},bodyClasses=new Set();
ctx.document={body:{classList:{add(...names){names.forEach(name=>bodyClasses.add(name))},remove(...names){names.forEach(name=>bodyClasses.delete(name))},contains(name){return bodyClasses.has(name)}}},getElementById:id=>id==='fullCardView'?cardView:null};
ctx.location={search:'?strategy=balanced'};ctx.URLSearchParams=URLSearchParams;
ctx.testGames=clone(t.SEED);ctx.testCard={choices:ctx.testGames.map(g=>g.pick===g.away?0:1),weights:ctx.testGames.map((_,i)=>i+1)};
vm.runInContext("state.games=testGames;state.week=3;state.cbsSource='stored';state.marketSource='stored';state.cbsUpdatedAt=new Date().toISOString();state.marketUpdatedAt=state.cbsUpdatedAt;state.optimization={modelBuild:MODEL_BUILD,ranAt:new Date().toISOString(),current:testCard,strategies:{balanced:{label:'Balanced',card:testCard,eval:{top2:.04,win:.01,bottomHalf:.3,avg:85}}}};renderFullCard()",ctx);
if(cardView.hidden||!cardView.innerHTML.includes('16 picks')||(cardView.innerHTML.match(/<details class="row">/g)||[]).length!==16)throw new Error('Strategy navigation did not render a complete 16-game card');
if(cardView.innerHTML.indexOf('class="points">16')>cardView.innerHTML.indexOf('class="points">1'))throw new Error('Full card displays points in the wrong order');

if(/PICK CHANGE|CONFIDENCE MOVE|Submitted confidence|Keep the winner|difference(?:s)? from the card/.test(cardView.innerHTML))throw new Error('Strategy card still reads like a change list');
if(!/Pick [A-Z]+ for 16 points/.test(cardView.innerHTML)||!cardView.innerHTML.includes('Data &amp; model details')||!cardView.innerHTML.includes('strategy=balanced&amp;details=1'))throw new Error('Card lacks direct pick instructions or focused details navigation');
vm.runInContext("state.marketUpdatedAt='2026-01-01T00:00:00Z';renderFullCard()",ctx);
if(!cardView.innerHTML.includes('Rebuild weekly recommendation')||cardView.innerHTML.includes('Picks by confidence'))throw Error('Stale direct card must not expose actionable picks');
vm.runInContext("state.marketUpdatedAt=state.cbsUpdatedAt",ctx);
ctx.location={search:'?strategy=balanced&details=1'};
vm.runInContext('renderFullCard()',ctx);
if(!cardView.innerHTML.includes('How this card was modeled')||cardView.innerHTML.includes('Week 3 tournament card')||!cardView.innerHTML.includes('Back to Balanced card'))throw new Error('Details do not stay within the strategy experience');
ctx.location={search:'?details=1'};
vm.runInContext('renderFullCard()',ctx);
if(!cardView.innerHTML.includes('Data &amp; model details')||!cardView.innerHTML.includes('CBS picks')||cardView.innerHTML.includes('Run Simulation</button>'))throw new Error('Home details do not open a focused data view');
ctx.location={search:'?action=refresh-simulate'};
vm.runInContext('renderFullCard()',ctx);
if(cardView.hidden||!bodyClasses.has('run-mode'))throw new Error('Refresh route exposed the retired module');
if(!cardView.innerHTML.includes('Updating today’s cards')||!cardView.innerHTML.includes('CBS data')||!cardView.innerHTML.includes('Market odds')||!cardView.innerHTML.includes('Simulation'))throw new Error('Refresh route lacks focused progress steps');
if(cardView.innerHTML.includes('Week 3 tournament card')||cardView.innerHTML.includes('Run Simulation</button>'))throw new Error('Refresh route still renders retired dashboard content');
delete ctx.document;delete ctx.location;
if(typeof t.iqProb!=='function'||typeof t.formProb!=='function'||typeof t.refreshIqModel!=='function')throw new Error('IQ probability engine exports missing');
if(typeof t.probabilityProfile!=='function'||typeof t.strategicPickEvidence!=='function'||typeof t.allocateConfidence!=='function'||typeof t.compareCards!=='function')throw new Error('Separated decision-layer exports missing');
if(typeof t.buildStrategyFrontier!=='function'||typeof t.evaluateProxyField!=='function'||typeof t.neutralTop2!=='function')throw new Error('Calibrated strategy-frontier exports missing');
if(typeof t.normalizePoolHistory!=='function'||typeof t.drawFieldPicks!=='function')throw new Error('Historical pool prior helpers missing');
if(typeof t.applyStructuredCard!=='function')throw new Error('Authoritative CBS card merge helper missing');
if(Math.abs(t.neutralTop2(102)-2/102)>1e-12||Math.abs(t.neutralWin(102)-1/102)>1e-12)throw new Error('Neutral pool benchmarks are incorrect');
if(Math.abs(t.iqFormWeight(1)-.12)>1e-12)throw new Error('Week 2 form weight must remain conservatively shrunk');
if(t.iqFormWeight(6)>.37)throw new Error('Early-season form weight cap is too aggressive');
if(t.confidenceCeilingFromProbability(.417,16)!==4)throw new Error('Market underdog must not receive elite confidence');
if(t.confidenceCeilingFromProbability(.447,16)!==4)throw new Error('Small IQ edge must not turn a market underdog into an elite-confidence play');
if(t.confidenceCeilingFromProbability(.61,16)!==12)throw new Error('Moderate favorite confidence ceiling is too aggressive');
if(t.confidenceCeilingFromProbability(.71,16)!==16)throw new Error('Strong favorite confidence ceiling is too restrictive');
if(Math.abs(t.scenarioProbability(.42,.54,1)-.42)>1e-12||Math.abs(t.scenarioProbability(.42,.54,2)-.48)>1e-12)throw new Error('Market/IQ stress-test scenarios are incorrect');
const riskGames=[{id:'atl',away:'ATL',home:'CAR',awayPct:23,homePct:77,awayML:140,homeML:-140,pick:'ATL',weight:13}];
for(let i=1;i<16;i++)riskGames.push({id:'safe'+i,away:'U'+i,home:'F'+i,awayPct:20,homePct:80,awayML:200,homeML:-200,pick:'F'+i,weight:i===13?16:i});
const riskCard={choices:riskGames.map((g,i)=>i?1:0),weights:riskGames.map(g=>g.weight)};
const calibrated=t.seedRiskCalibratedConfidence(riskCard,riskGames,new Set());
if(calibrated.weights[0]>4)throw new Error(`41.7% contrarian side received unsafe confidence ${calibrated.weights[0]}`);
if(t.confidenceRiskPenalty(riskGames,calibrated)!==0)throw new Error('Risk-calibrated seed card violates its confidence ceilings');
const atlEvidence=t.strategicPickEvidence(riskGames[0],1,0,{proxyField:true});
if(!atlEvidence.eligible||!atlEvidence.contrarian||atlEvidence.classification!=='OPTIONAL FLIP')throw new Error('Credible underdog leverage must remain optional, not strong or blocked');
const reckless={id:'reckless',away:'DOG',home:'FAV',awayPct:7,homePct:93,awayML:300,homeML:-350,pick:'FAV',weight:1};
if(t.strategicPickEvidence(reckless,1,0,{proxyField:true}).eligible)throw new Error('Low-probability underdog was allowed as a leverage flip');
const strong={id:'strong',away:'DOG',home:'FAV',awayPct:35,homePct:65,awayML:190,homeML:-215,pick:'DOG',weight:1};
const strongEvidence=t.strategicPickEvidence(strong,0,1,{proxyField:true});
if(!strongEvidence.eligible||strongEvidence.contrarian||strongEvidence.classification!=='STRONG FLIP')throw new Error('Clear expected-winner correction must be a strong flip');
const ownershipVariant=clone(riskGames);ownershipVariant.forEach((g,i)=>{g.awayPct=i?49:5;g.homePct=100-g.awayPct});
const ownershipCalibrated=t.allocateConfidence(riskCard,ownershipVariant,new Set());
if(JSON.stringify(calibrated.weights)!==JSON.stringify(ownershipCalibrated.weights))throw new Error('Pool ownership contaminated confidence allocation');
const iqFallback=t.iqProb(t.SEED[0],0),marketFallback=t.marketProb(t.SEED[0],0);if(Math.abs(iqFallback-marketFallback)>1e-12)throw new Error('IQ probability must fall back to market without team ratings');
const week2Parsed=t.parsePicks('1-0\nBENGALS\n37%\n0-1\nTEXANS\n63%');
if(week2Parsed.length!==1||week2Parsed[0].away!=='CIN'||week2Parsed[0].home!=='HOU')throw new Error('Week 2 records were not parsed');
const directGames=[{away:'A',home:'B'},{away:'C',home:'D'}];
const directCard=t.extractStructuredCard({myCard:{picks:['B','C'],weights:[2,1]}},directGames);
if(directCard.pickCount!==2||directCard.picks[0]!=='B'||directCard.weights[1]!==1)throw new Error('Sanitized direct CBS card was not imported');
const pre=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/cbs-pregame.json'),'utf8'));
const post=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/cbs-postgame.json'),'utf8'));
const expectedPre={picks:['SEA','LAR','CIN','BUF','BAL','CAR','DET','JAX','PIT','TEN','GB','PHI','LV','LAC','DAL','KC'],weights:[1,15,14,13,11,10,16,9,7,6,5,12,3,8,4,2]};
const expectedPost={picks:['SEA','SF','CIN','HOU','BAL','CHI','DET','JAX','PIT','NYJ','GB','PHI','LV','LAC','DAL','KC'],weights:[9,1,13,7,14,8,16,12,11,2,6,15,4,10,5,3]};
function assertCard(label,actual,expected){if(actual.pickCount!==16||actual.weightCount!==16)throw new Error(`${label}: ${actual.pickCount}/${actual.weightCount}`);if(JSON.stringify(actual.picks)!==JSON.stringify(expected.picks))throw new Error(`${label}: picks mismatch`);if(JSON.stringify(actual.weights)!==JSON.stringify(expected.weights))throw new Error(`${label}: confidence mismatch`);if(new Set(actual.weights).size!==16)throw new Error(`${label}: confidence not unique`)}
assertCard('pregame',t.extractStructuredCard(pre,clone(t.SEED)),expectedPre);
const postGames=clone(t.SEED);for(const g of postGames){if(g.away==='NE'&&g.home==='SEA')Object.assign(g,{pick:'SEA',weight:9,locked:true,completed:true,winner:1,statusText:'Final 10-13'});if(g.away==='SF'&&g.home==='LAR')Object.assign(g,{pick:'SF',weight:1,locked:true,completed:true,winner:0,statusText:'Final 27-7'})}
assertCard('postgame',t.extractStructuredCard(post,postGames),expectedPost);
const fm=t.extractFieldModel(post,postGames);if(!fm||fm.observedEntries!==92)throw new Error(`field model expected 92, got ${fm?.observedEntries}`);
const live=JSON.parse(fs.readFileSync(path.join(root,'data/live/cbs-pickem.json'),'utf8'));
const livePickSnap=(live.snapshots||[]).find(x=>/Picks/i.test(x.title||'')),liveMatchups=t.parsePicks(livePickSnap?.text||'');
const liveExpected=Array.isArray(live.market)&&live.market.length?live.market.length:liveMatchups.length;
if(liveExpected<1||liveMatchups.length!==liveExpected)throw new Error(`published live CBS: expected ${liveExpected} matchups, got ${liveMatchups.length}`);
const liveGames=liveMatchups.map((g,i)=>({id:'g'+(i+1),...g,pick:null,weight:null,locked:false,completed:false,winner:null}));
const liveCard=t.extractStructuredCard(live,liveGames);
if(live.confidenceStatus==='submitted'){
  if(liveCard.pickCount!==liveExpected||liveCard.weightCount!==liveExpected)throw new Error(`published submitted CBS: ${liveCard.pickCount}/${liveCard.weightCount}`);
  if(new Set(liveCard.weights).size!==liveExpected||liveCard.weights.some(x=>x<1||x>liveExpected))throw new Error(`published submitted CBS: confidence values must be unique 1–${liveExpected}`);
  if(liveCard.picks.some((pick,i)=>pick!==liveGames[i].away&&pick!==liveGames[i].home))throw new Error('published submitted CBS: invalid matchup pick');
}else{
  if(liveCard.pickCount===liveExpected&&liveCard.weightCount===liveExpected)throw new Error('published non-submitted CBS payload unexpectedly reconstructs a complete card');
  const publishedPrices=new Map((live.market||[]).map(g=>[g.away+'@'+g.home,g]));
  const importedGames=liveGames.map(g=>({...g,...publishedPrices.get(g.away+'@'+g.home)}));
  if(t.missingProjectionMessage(importedGames)){
    let rejected=false;
    try{t.simulationCurrentCard(importedGames)}catch(e){rejected=e.message.includes('No usable odds or team ratings')}
    if(!rejected)throw Error('Incomplete published prices must block a guessed baseline');
  }
  // Isolated control: a full price feed still yields a valid blank-slate card.
  const generated=t.simulationCurrentCard(liveGames.map(g=>({...g,awayML:110,homeML:-110})));
  if(generated.source!=='generated_baseline'||!t.validConfidence(generated.card.weights,liveExpected))throw new Error('published incomplete CBS slate cannot generate a valid Week baseline');
}
// A version upgrade must retire old model odds without losing submitted cards
// or the decision history used for postgame analysis.
const saved={games:liveGames,optimization:{modelBuild:'1.16.11',recommended:{choices:[],weights:[]}},recommendedCard:{choices:[],weights:[]},sim:{top2:.053},originalCard:{choices:[0],weights:[11]},decisionHistory:[{type:'locked',at:'2026-09-24'}]};
ctx.localStorage={getItem:()=>JSON.stringify(saved)};
const migrated=vm.runInContext('loadState()',ctx);
if(migrated.optimization||migrated.recommendedCard||migrated.sim)throw new Error('Old simulated recommendations survived model upgrade');
if(migrated.originalCard.weights[0]!==11||migrated.decisionHistory[0].type!=='locked')throw new Error('Model upgrade lost saved user decisions');
delete ctx.localStorage;
if(live.season===2026&&live.week===3){
  const expectedLive={
    picks:['GB','BUF','CAR','DET','HOU','JAX','KC','NYG','CIN','SEA','SF','MIN','BAL','NO','LAR','PHI'],
    weights:[11,16,15,14,13,12,10,9,8,7,6,5,4,3,2,1]
  };
  assertCard('published Week 3 screenshot card',liveCard,expectedLive);
  if(live.confidenceStatus!=='submitted'||!/Green Bay at 11/i.test(live.confidenceNote||''))throw new Error('published Week 3 CBS: final submitted confidence provenance missing');
  const staleLocked=clone(liveGames);
  const gb=staleLocked.find(g=>g.away==='ATL'&&g.home==='GB');Object.assign(gb,{pick:'GB',weight:16,locked:true,completed:true});
  t.applyStructuredCard(staleLocked,liveCard);
  if(gb.weight!==11)throw new Error('authoritative CBS refresh preserved stale locked GB confidence');
}
const stableOpts={currentCard:{choices:expectedPost.picks.map((p,i)=>p===postGames[i].away?0:1),weights:expectedPost.weights},searchIters:120,finalIters:300,seed:20260908,fieldModel:fm};
const first=t.runOptimizer(postGames,93,stableOpts),second=t.runOptimizer(postGames,93,{...stableOpts,currentCard:first.recommended});
for(const key of ['safest','balanced','aggressive','maxUpside'])if(!first.strategies?.[key])throw new Error(`strategy frontier missing ${key}`);
if(first.strategies.safest.eval.avg+1e-9<first.strategies.balanced.eval.avg-3)throw new Error('Balanced card exceeded its expected-points risk budget');
if(first.strategies.aggressive.eval.avg+1e-9<first.strategies.safest.eval.avg-6)throw new Error('Aggressive card exceeded its expected-points risk budget');
if(!Number.isFinite(first.fieldCalibration?.top2)||!Number.isFinite(first.fieldCalibrationError))throw new Error('Proxy-field calibration diagnostic missing');
if(JSON.stringify(first.recommended)!==JSON.stringify(second.recommended))throw new Error('optimizer recommendation is path-dependent');
if(t.cardActions(postGames,second.current,second.recommended,second.finalWorlds).length)throw new Error('applied recommendation produces reversal advice');
const protectedGames=clone(postGames);protectedGames[2].protectedPick=true;protectedGames[2].protectedConfidence=true;
const protectedRun=t.runOptimizer(protectedGames,93,{...stableOpts,searchIters:60,finalIters:120});
if(protectedRun.recommended.choices[2]!==stableOpts.currentCard.choices[2]||protectedRun.recommended.weights[2]!==stableOpts.currentCard.weights[2])throw new Error('protected pick or confidence changed');

const poolHistory=JSON.parse(fs.readFileSync(path.join(root,'data/analysis/cbs-pool-history-report.json'),'utf8')),poolPrior=t.normalizePoolHistory(poolHistory,16);
if(!poolPrior||poolPrior.weeks!==2||Math.abs(poolPrior.reliability-.2)>1e-12)throw new Error('Two-week pool history must be conservatively weighted at 20%');
const learnedRun=t.runOptimizer(postGames,93,{...stableOpts,searchIters:100,finalIters:240,poolPrior});
if(!learnedRun.poolPrior||learnedRun.poolPrior.weeks!==2)throw new Error('Optimizer did not preserve historical-prior provenance');
if(learnedRun.strategies.balanced.objective!=='risk-adjusted-top2'||learnedRun.strategies.aggressive.objective!=='top2-first'||learnedRun.strategies.maxUpside.objective!=='win-first')throw new Error('Strategy frontier did not preserve independent objectives');
if(t.validSeasonContext({rank:12,points:687,leaderPoints:660,pointsBehindLeader:0}))throw new Error('Impossible season context was accepted');
if(!t.validSeasonContext({rank:3,points:640,leaderPoints:652,pointsBehindLeader:12,pointsBehindNext:4,pointsAheadOfNext:7}))throw new Error('Valid season context was rejected');
const blankFrontier={
  safest:{key:'safest',label:'Safest',eval:{avg:90,bottomHalf:.30,top2:.03,win:.01}},
  balanced:{key:'balanced',label:'Balanced',eval:{avg:89,bottomHalf:.33,top2:.08,win:.04}},
  aggressive:{key:'aggressive',label:'Aggressive',eval:{avg:87.7,bottomHalf:.37,top2:.12,win:.07}},
  maxUpside:{key:'maxUpside',label:'Max Upside',eval:{avg:82,bottomHalf:.46,top2:.14,win:.09}}
};
const seasonChoice=t.chooseBlankSlateStrategy(blankFrontier,{rank:3,pointsBehindLeader:12,pointsAheadOfNext:8},9);
if(!seasonChoice?.seasonAware||seasonChoice.choice.key!=='aggressive')throw new Error('Blank-slate selector did not use season position plus weekly upside');
const noSeasonChoice=t.chooseBlankSlateStrategy(blankFrontier,null,9);
if(noSeasonChoice?.seasonAware||noSeasonChoice.choice.key!=='balanced')throw new Error('Blank-slate fallback should use balanced weekly/season posture without live standings');
console.log('Pickem regression suite passed: imports valid, live card flexible, recommendations stable after application.');

// Reproduce the bridge/app identity boundary with synthetic, anonymous entries.
// Every synthetic ownership pick loses HOU-JAX; empirical picks all win it, so
// a perfect field score proves buildWorlds consumed the revealed observations.
const identityMatchups=[['HOU','JAX'],['SEA','DEN'],['CHI','ATL'],['BAL','CLE'],['TEN','IND'],['NYJ','NE'],['NO','NYG'],['CAR','PHI'],['PIT','TB'],['ARI','LAR'],['LAC','KC'],['BUF','LV'],['DAL','GB'],['WAS','SF']];
const identityGames=identityMatchups.map(([away,home],i)=>({id:'g'+(i+1),away,home,awayPct:100,homePct:0,awayML:-110,homeML:-110,pick:i?away:home,weight:i+1,locked:true,completed:true,winner:i?0:1}));
const identityRecord={key:'HOU|JAX',gameId:'HOU-JAX',away:'HOU',home:'JAX',totalObserved:87,observations:Array.from({length:87},(_,i)=>({pick:'JAX',weight:i%14+1}))};
const identityField={primaryGameId:'HOU-JAX',observedEntries:87,locked:[identityRecord]};
const identityCard={choices:identityGames.map((_,i)=>i?0:1),weights:identityGames.map((_,i)=>i+1)};
if(ctx.resolveFieldGameIndex(identityGames,identityRecord)!==0)throw new Error('HOU-JAX observations do not resolve to g1');
if(ctx.resolveFieldGameIndex(identityGames,{key:' hou | jac ',gameId:'g2'})!==0)throw new Error('Normalized matchup key must override a conflicting gameId');
if(ctx.resolveFieldGameIndex(identityGames,{away:' hou ',home:'jac',gameId:'g2'})!==0)throw new Error('Normalized away/home must override a conflicting gameId');
if(ctx.resolveFieldGameIndex(identityGames,{gameId:'g1'})!==0)throw new Error('Legacy ID-only field records no longer resolve');
if(ctx.resolveFieldGameIndex(identityGames,{away:'JAX',home:'HOU',gameId:'g1'})!==-1)throw new Error('A conflicting matchup must not fall back to positional identity');
const identityImpact=t.lockedFieldImpact(identityGames,identityField,identityCard);
if(identityImpact?.gameId!=='g1'||identityImpact.totalObserved!==87||identityImpact.samePickShare!==1||identityImpact.classification!=='SHARED_WIN')throw new Error('Field-impact diagnostics did not consume all 87 HOU-JAX observations');
const empiricalWorlds=t.buildWorlds(identityGames,94,12,4242,identityField);
const syntheticWorlds=t.buildWorlds(identityGames,94,12,4242,null);
if(empiricalWorlds.some(w=>w.proxyScore!==105||w.fieldHistogram[105]!==93))throw new Error('Simulation fell back to synthetic ownership instead of revealed HOU-JAX picks/weights');
if(syntheticWorlds.some(w=>w.proxyScore===105||w.fieldHistogram[105]))throw new Error('Synthetic control unexpectedly matched empirical perfect scores');
// Rekeying/reordering state.games must not change the resolved matchup.
const reordered=identityGames.slice().reverse();
if(ctx.resolveFieldGameIndex(reordered,identityRecord)!==13)throw new Error('Field identity depends on weekly order');
console.log('Field identity regression passed: 87 HOU-JAX observations resolve to g1 and drive simulation/impact.');

(async()=>{
  // Exercise the real importer and refreshMarket, with only UI and result I/O
  // stubbed. Both odds feeds omit completed SEA-DEN from the 14-game import.
  const marketCtx={console,globalThis:null,setTimeout,clearTimeout,__SFIQ_TESTING__:true,fetch:async()=>({ok:false})};marketCtx.globalThis=marketCtx;
  vm.createContext(marketCtx);vm.runInContext(js,marketCtx);
  vm.runInContext('render=()=>{};show=()=>{};refreshResults=async()=>false;',marketCtx);
  marketCtx.importFixture={season:2026,week:6,poolSize:94,market:identityMatchups.map(([away,home])=>({away,home,awayML:-110,homeML:-110,total:45})),confidenceStatus:'submitted',cardIntentConfirmed:true,cardIntentSource:'explicit-save-confirmation',myCard:{picks:identityGames.map(g=>g.pick),weights:identityCard.weights},fieldModel:identityField};
  const legacyFixture={season:2026,week:6,poolSize:94,market:identityMatchups.map(([away,home])=>({away,home,awayML:-110,homeML:-110,total:45})),gameState:identityMatchups.map(([away,home])=>({away,home,completed:false,statusText:'SUN 12:00 PM'})),confidenceStatus:'submitted',myCard:{picks:identityGames.map(g=>g.pick),weights:identityCard.weights},fieldModel:identityField};
  marketCtx.legacyFixture=legacyFixture;
  await vm.runInContext('importScan(legacyFixture)',marketCtx);
  const legacyState=JSON.parse(vm.runInContext('JSON.stringify({status:state.confidenceStatus,picks:state.games.map(g=>g.pick),weights:state.games.map(g=>g.weight)})',marketCtx));
  if(legacyState.status!=='unsubmitted'||legacyState.picks.some(Boolean)||legacyState.weights.some(v=>v!=null))throw new Error('Legacy pregame complete card must be treated as blank slate without intent confirmation');
  // Bridge 2.4.0 incorrectly promoted a completed Thursday game into full-card intent.
  legacyFixture.version='2.4.0';legacyFixture.cardIntentConfirmed=true;
  legacyFixture.gameState[0].completed=true;legacyFixture.gameState[0].statusText='FINAL';
  await vm.runInContext('importScan(legacyFixture)',marketCtx);
  const staleIntent=JSON.parse(vm.runInContext('JSON.stringify({status:state.confidenceStatus,picks:state.games.map(g=>g.pick)})',marketCtx));
  if(staleIntent.status!=='unsubmitted'||staleIntent.picks.some(Boolean))throw new Error('Finished Thursday game legitimized an unverified Sunday card');
  marketCtx.importFixture.cardIntentConfirmed=true;
  await vm.runInContext('importScan(importFixture)',marketCtx);
  if(vm.runInContext('simulationCurrentCard(state.games).source',marketCtx)!=='submitted')throw Error('Direct explicit-save CBS card was not independently verified');
  const copy=vm.runInContext('JSON.parse(JSON.stringify(state))',marketCtx);
  const local={};
  const nodes=new Proxy({}, {get(o,k){return o[k]??=( {textContent:'',innerHTML:'',style:{},classList:{toggle(){},add(){},remove(){}}} )}});
  const localCtx={console,globalThis:null,setTimeout,clearTimeout,__SFIQ_TESTING__:true,testState:copy,
    localStorage:{getItem:k=>local[k]||null,setItem:(k,v)=>{local[k]=v}},document:{getElementById:k=>nodes[k],querySelectorAll:()=>[]}};
  localCtx.globalThis=localCtx;
  vm.createContext(localCtx);vm.runInContext(js,localCtx);
  vm.runInContext(`
    state=testState; render=()=>{}; show=()=>{}; refreshResults=async()=>true; refreshIqModel=async()=>true;
    const scores={top2:.02,win:.01,avg:88};
    runOptimizer=(games,poolSize,options)=>{
      if(options.blankSlate)throw Error('Local comparison incorrectly changed optimizer math to blank mode');
      return {recommended:options.currentCard,current:options.currentCard,currentEval:scores,recommendedEval:scores,
        currentControl:{eval:scores},diagnostics:{material:false},strategies:{},fieldCalibration:{top2:.02}};
    };
    state.recommendedCard=clone(simulationCurrentCard(state.games).card);
    [state.recommendedCard.weights[0],state.recommendedCard.weights[1]]=[state.recommendedCard.weights[1],state.recommendedCard.weights[0]];
    applyRecommended();
    if(simulationCurrentCard(state.games).source!=='iq_local'||!verifiedCbsCard(state.games))throw Error('Applying a recommendation lost the verified CBS reference or falsely marked the mutated card submitted');
  `,localCtx);
  await vm.runInContext('runSimulation()',localCtx);
  vm.runInContext('state=loadState();renderDecision()',localCtx);
  if(nodes.currentCardLabel.textContent!=='Local IQ baseline'||!nodes.calibrationNote.textContent.includes('CBS submission is not verified'))throw Error('Applied local baseline was mislabeled after rerun and reopen');
  if(vm.runInContext("state.optimization.currentSource",localCtx)!=='iq_local')throw Error('Stored simulation falsely claims CBS submission');
  vm.runInContext("state.verifiedCbsSubmission=null;state.optimization.currentSource='submitted';renderDecision()",localCtx);
  if(nodes.currentCardLabel.textContent!=='Local IQ baseline')throw Error('Legacy cache without verification can falsely claim CBS submission');
  localCtx.liveStatusFixture={events:[{competitions:[{competitors:[
    {homeAway:'away',team:{abbreviation:copy.games[0].away}},
    {homeAway:'home',team:{abbreviation:copy.games[0].home}},
  ],status:{type:{state:'in',completed:false}}}]}]};
  localCtx.fetch=async()=>({ok:true,json:async()=>localCtx.liveStatusFixture});
  await vm.runInContext('state.games[0].locked=false; SFIQ_TEST.refreshResults()',localCtx);
  if(vm.runInContext('state.games[0].weight!==null||state.games[0].pick!==null',localCtx))throw Error('Kickoff froze an IQ-only edit as an actual CBS pick');
  vm.runInContext("state=testState;revertOriginal();state.games[0].pick=null;",localCtx);
  if(!vm.runInContext('partialCardBlocksSimulation(state.games,state.confidenceStatus)',localCtx))throw Error('Partial local edit must still block simulation');
  vm.runInContext("Object.assign(state.games.find(g=>g.away==='SEA'&&g.home==='DEN'),{locked:true,completed:true,winner:1,pick:'DEN',weight:2});",marketCtx);
  const imported=JSON.parse(vm.runInContext('JSON.stringify(state.games)',marketCtx));
  if(imported.length!==14||imported[0].id!=='g1'||imported[0].away!=='HOU')throw new Error('Production-shaped import did not create HOU-JAX as g1');
  const actualField=vm.runInContext('state.fieldModel',marketCtx);
  const importedImpact=marketCtx.SFIQ_TEST.lockedFieldImpact(imported,actualField,identityCard);
  if(importedImpact?.gameId!=='g1'||importedImpact.totalObserved!==87)throw new Error('Imported bridge field model did not resolve to app game');
  const omitted=imported.filter(g=>!(g.away==='SEA'&&g.home==='DEN'));
  const originalFinal=JSON.stringify(imported.find(g=>g.away==='SEA'&&g.home==='DEN'));
  for(const source of ['primary','fallback']){
    let fallbackCalled=false;
    marketCtx.fetch=async url=>{
      if(String(url).includes('1.ml'))return source==='primary'?{ok:true,json:async()=>omitted.map(g=>({away_team:g.away,home_team:g.home,away_ml:125,home_ml:-145,total:46}))}:{ok:false};
      fallbackCalled=true;
      return {ok:true,json:async()=>({events:omitted.map(g=>({competitions:[{competitors:[{homeAway:'away',team:{abbreviation:g.away}},{homeAway:'home',team:{abbreviation:g.home}}],odds:[{awayTeamOdds:{moneyLine:130},homeTeamOdds:{moneyLine:-150},overUnder:47}]}]}))})};
    };
    if(!await vm.runInContext('refreshMarket(true)',marketCtx))throw new Error(`${source} market refresh did not update`);
    const after=JSON.parse(vm.runInContext('JSON.stringify(state.games)',marketCtx));
    if(after.length!==14||after.map(g=>g.away+'|'+g.home).join()!==imported.map(g=>g.away+'|'+g.home).join())throw new Error(`${source} market refresh shrank/replaced the authoritative slate`);
    if(JSON.stringify(after.find(g=>g.away==='SEA'&&g.home==='DEN'))!==originalFinal)throw new Error(`${source} market refresh changed the omitted completed game`);
    if(after.find(g=>g.away==='HOU').awayML!==(source==='primary'?125:130))throw new Error(`${source} market refresh did not apply new odds`);
    if(fallbackCalled!==(source==='fallback'))throw new Error('Market regression exercised the wrong odds-source path');
  }
  console.log('Market refresh regression passed: primary/fallback odds omit SEA-DEN; all 14 imported games and completed state survive.');
})().catch(error=>{console.error(error);process.exitCode=1;});

const lockedBlank=[{away:'JAX',home:'BAL',pick:'JAX',weight:12,locked:true,completed:true},{away:'CIN',home:'ATL',pick:null,weight:null,locked:false}];
if(t.partialCardBlocksSimulation(lockedBlank,'unsubmitted'))throw Error('Locked Thursday history blocked blank-slate simulation');
if(!t.partialCardBlocksSimulation(lockedBlank,'partial'))throw Error('Unverified partial submission bypassed guard');
const partialOpen=clone(lockedBlank);partialOpen[1].pick='CIN';
if(!t.partialCardBlocksSimulation(partialOpen,'unsubmitted'))throw Error('Incomplete open-game edit bypassed partial-card guard');
console.log('Locked-history blank-slate simulation guard passed.');

const seededLocked=clone(blankGames);Object.assign(seededLocked[0],{pick:seededLocked[0].home,weight:12,locked:true,completed:true});
const lockedBaseline=t.simulationCurrentCard(seededLocked);
if(lockedBaseline.card.choices[0]!==1||lockedBaseline.card.weights[0]!==12||!t.validConfidence(lockedBaseline.card.weights,16))throw Error('Blank-slate baseline changed a known locked pick/confidence');

const warningFixture={cbsUpdatedAt:'2026-11-11T12:56:00Z',marketUpdatedAt:'2026-11-12T17:57:00Z',optimization:{ranAt:'2026-11-12T17:58:00Z'}};
if(!t.strategyFreshnessWarning(warningFixture,Date.parse('2026-11-12T18:00:00Z')).includes('Rerunning alone'))throw Error('Old CBS data misdiagnosed as old simulation');
if(t.strategyFreshnessWarning({...warningFixture,cbsUpdatedAt:'2026-11-12T17:56:00Z'},Date.parse('2026-11-12T18:00:00Z')))throw Error('Fresh strategy incorrectly warned');

// A user-confirmed locked correction overrides cached synthetic history, scoped to its week.
vm.runInContext(`state={season:2026,week:10,games:Array.from({length:14},(_,i)=>({id:'x'+i,away:i?'A'+i:'WAS',home:i?'H'+i:'NYG',pick:i?'A'+i:'NYG',weight:i===0?13:i===12?1:i+1,locked:i===0,completed:i===0,winner:i===0?0:null})),optimization:{old:true}};confirmLockedPick({season:2026,week:10,away:'WAS',home:'NYG',pick:'WAS',weight:1});`,ctx);
const corrected=JSON.parse(vm.runInContext('JSON.stringify(state)',ctx));
if(corrected.games[0].pick!=='WAS'||corrected.games[0].weight!==1||corrected.optimization!==null||new Set(corrected.games.map(g=>g.weight)).size!==14)throw Error('Confirmed Thursday correction failed or left duplicate confidence');
vm.runInContext(`state.games[0].pick='NYG';state.games[0].weight=13;applyConfirmedLockedPicks();`,ctx);
if(vm.runInContext("state.games[0].pick!=='WAS'||state.games[0].weight!==1",ctx))throw Error('Refresh overwrote a confirmed Thursday correction');
vm.runInContext('state.week=11;state.games[0].pick="NYG";applyConfirmedLockedPicks();',ctx);
if(vm.runInContext('state.games[0].pick!=="NYG"',ctx))throw Error('Locked correction leaked into another week');
console.log('Confirmed locked-pick correction regression passed.');

// Standing team preference changes selection constraints, never probabilities
// or the truth of an already-submitted/locked card.
const lionsGames=clone(blankGames);
Object.assign(lionsGames[0],{away:'CHI',home:'DET',awayML:-250,homeML:210,awayPct:60,homePct:40});
const lionsProbability=t.probabilityProfile(lionsGames[0],1).pick;
t.applyPickRules(lionsGames,{mustPick:['DET']});
if(lionsGames[0].requiredPick!=='DET'||!lionsGames[0].protectedPick||lionsGames[0].protectedConfidence)throw Error('Detroit must protect only the winner, not its confidence');
if(t.probabilityProfile(lionsGames[0],1).pick!==lionsProbability)throw Error('Team preference inflated Detroit probability');
const lionsBase=t.simulationCurrentCard(lionsGames).card;
if(lionsBase.choices[0]!==1)throw Error('Blank-slate baseline ignored the Detroit preference');
const lionsRun=t.runOptimizer(lionsGames,94,{currentCard:lionsBase,blankSlate:true,searchIters:25,finalIters:60});
for(const key of ['safest','balanced','aggressive','maxUpside']){
  const card=lionsRun.strategies[key].card;
  if(card.choices[0]!==1||!t.validConfidence(card.weights,16))throw Error(key+' picked against Detroit or invalidated confidence');
}
const againstLions=clone(lionsBase);againstLions.choices[0]=0;
if(!t.requiredPickError(lionsGames,againstLions))throw Error('Cached strategy against a required team was accepted');
const actualLocked=clone(lionsGames);Object.assign(actualLocked[0],{pick:'CHI',weight:againstLions.weights[0],locked:true,completed:true,winner:0});
if(t.requiredPickError(actualLocked,againstLions))throw Error('Preference attempted to rewrite actual locked history');
ctx.lionsFixture=clone(lionsGames);ctx.againstLions=againstLions;
vm.runInContext(`state={week:12,season:2026,pickRules:{mustPick:['DET']},games:lionsFixture};`,ctx);
ctx.cachedLions={week:12,season:2026,games:clone(lionsGames),optimization:{modelBuild:t.MODEL_BUILD,strategies:{aggressive:{card:againstLions}}}};
vm.runInContext('localStorage={getItem:()=>JSON.stringify(cachedLions),setItem:()=>{}};cachedLions=loadState();',ctx);
if(vm.runInContext("cachedLions.optimization!==null||cachedLions.pickRules.mustPick[0]!=='DET'",ctx))throw Error('Legacy cache did not acquire the standing rule and invalidate an opposing card');
console.log('Standing Detroit preference regression passed: every strategy picks Detroit, confidence stays free, and probabilities/locked history stay factual.');

// Week 11: Houston was actually locked at 9, not a cached strategy's 12.
const houstonSlate=[['MIA','BUF'],['NO','CHI'],['TEN','DAL'],['TB','DET'],['ARI','KC'],['PIT','PHI'],['BAL','CAR'],['NYJ','LAC'],['LV','DEN'],['JAX','NYG'],['MIN','SF'],['IND','HOU'],['CIN','WAS']];
const houstonGames=houstonSlate.map(([away,home],i)=>({away,home,awayML:150,homeML:-170,total:45,id:'h'+i,awayPct:45,homePct:55,pick:null,weight:null,locked:false,completed:false}));
const hi=houstonGames.findIndex(g=>g.away==='IND'&&g.home==='HOU');
if(hi<0)throw Error('Week 11 Houston fixture missing');
Object.assign(houstonGames[hi],{pick:'HOU',weight:9,locked:true,completed:true,winner:1});
const houstonBase=t.simulationCurrentCard(houstonGames).card;
const wrongHouston=clone(houstonBase),twelve=wrongHouston.weights.indexOf(12);
[wrongHouston.weights[hi],wrongHouston.weights[twelve]]=[wrongHouston.weights[twelve],wrongHouston.weights[hi]];
if(!t.lockedCardError(houstonGames,wrongHouston).includes('HOU is locked at 9'))throw Error('Houston 12 cached strategy was not rejected');
let rejected=false;
try{t.runOptimizer(houstonGames,94,{currentCard:wrongHouston,searchIters:10,finalIters:20})}catch(e){rejected=e.message.includes('locked at 9')}
if(!rejected)throw Error('Optimizer accepted a control that contradicted the locked confidence');
const houstonRun=t.runOptimizer(houstonGames,94,{currentCard:houstonBase,blankSlate:true,searchIters:25,finalIters:60});
for(const key of ['safest','balanced','aggressive','maxUpside']){
  const card=houstonRun.strategies[key].card;
  if(card.weights[hi]!==9||card.choices[hi]!==1||!t.validConfidence(card.weights,houstonGames.length))throw Error(key+' changed Houston 9 or duplicated confidence');
}
const unknownHouston=clone(houstonGames);unknownHouston[hi].weight=null;
let guessed=false;try{t.simulationCurrentCard(unknownHouston);guessed=true}catch{}
if(guessed)throw Error('Blank-slate optimizer guessed an unknown locked confidence');
ctx.houstonFixture=houstonGames;ctx.wrongHouston=wrongHouston;
vm.runInContext(`state={season:2026,week:11,games:houstonFixture,confirmedLockedPicks:[{season:2026,week:11,away:'IND',home:'HOU',pick:'HOU',weight:9}],optimization:{strategies:{aggressive:{card:wrongHouston}}}};applyConfirmedLockedPicks();`,ctx);
if(vm.runInContext('state.optimization!==null',ctx))throw Error('Known Houston 9 failed to invalidate a cached Houston 12 strategy');
console.log('Houston locked confidence regression passed: all four strategies freeze HOU 9; conflicting caches and unknown locks are rejected.');

(async()=>{
  const refreshCtx={console,globalThis:null,setTimeout,clearTimeout,__SFIQ_TESTING__:true,fetch:async()=>({ok:false})};refreshCtx.globalThis=refreshCtx;
  vm.createContext(refreshCtx);vm.runInContext(js,refreshCtx);
  refreshCtx.fixtureGames=clone(houstonGames);
  refreshCtx.fixture={season:2026,week:11,confidenceStatus:'unsubmitted',market:houstonGames.map(({away,home,awayML,homeML,total})=>({away,home,awayML,homeML,total}))};
  vm.runInContext(`render=()=>{};show=()=>{};refreshResults=async()=>false;refreshMarket=async()=>false;state={season:2026,week:11,games:fixtureGames,confirmedLockedPicks:[{season:2026,week:11,away:'IND',home:'HOU',pick:'HOU',weight:9}]};state.games.find(g=>g.home==='HOU').weight=12;`,refreshCtx);
  await vm.runInContext('importScan(fixture)',refreshCtx);
  if(vm.runInContext("state.games.find(g=>g.home==='HOU').weight!==9||state.games.find(g=>g.home==='HOU').pick!=='HOU'",refreshCtx))throw Error('Published CBS refresh overwrote the user-confirmed Houston 9 lock');
  const base=vm.runInContext('simulationCurrentCard(state.games).card',refreshCtx);
  if(base.weights[hi]!==9||!t.validConfidence(base.weights,13))throw Error('Refreshed Houston 9 did not produce a valid simulation baseline');
  console.log('Houston refresh regression passed: user-confirmed lock survives published unsubmitted data.');
})().catch(e=>{console.error(e);process.exitCode=1});

const revealedReplay=vm.runInContext(`(()=>{
  state={season:2026,week:14,games:[
    {away:'MIN',home:'NE',locked:true,completed:true,pick:null,weight:null},
    {away:'DET',home:'TEN',locked:false,completed:false,pick:null,weight:null}
  ],confirmedLockedPicks:[]};
  const obj={season:2026,week:14,gameState:[{away:'MIN',home:'NE',completed:true,winner:'NE'}],
    verifiedLockedPicks:[{away:'MIN',home:'NE',pick:'MIN',weight:2}]};
  const ignored=applyPublishedLockedPicks({...obj,week:13});
  const applied=applyPublishedLockedPicks(obj);
  const known=state.games[0];
  applyPublishedLockedPicks({...obj,verifiedLockedPicks:[{...obj.verifiedLockedPicks[0],pick:'NE',weight:1}]});
  return {ignored,applied,pick:known.pick,weight:known.weight,winner:known.winner,other:state.games[1].pick};
})()`,ctx);
if(revealedReplay.ignored||!revealedReplay.applied||revealedReplay.pick!=='MIN'||revealedReplay.weight!==2||revealedReplay.winner!==1||revealedReplay.other!==null)
  throw Error('Exact CBS lock did not survive independently of open picks');

// An untrusted public feed must not carry personal state or attest actual picks.
{const isolated={console,globalThis:null,setTimeout,clearTimeout,fetch:async()=>({ok:false})};isolated.globalThis=isolated;isolated.__SFIQ_TESTING__=true;vm.createContext(isolated);vm.runInContext(js,isolated);const test=isolated.SFIQ_TEST; const x=test.publicCbsInput({week:16,myCard:{picks:['DET']},confidenceStatus:'submitted',verifiedLockedPicks:[{}],seasonContext:{rank:1},cardIntentSource:'explicit-save-confirmation',constraints:{fixedPicks:['DET']}});
if(!x.publicOnly||x.week!==16||['myCard','confidenceStatus','verifiedLockedPicks','seasonContext','cardIntentSource','constraints'].some(k=>k in x))throw Error('Public input included private fields');
if(test.partialCardBlocksSimulation([{away:'A',home:'B',locked:true,pick:'B',weight:1},{away:'C',home:'D',locked:false,pick:null,weight:null}],'private'))throw Error('Public slate with one confirmed lock should permit blank remaining games');
vm.runInContext(`state.season=2026;state.week=16;state.games=[{away:'DET',home:'GB',pick:'DET',weight:1,locked:false,completed:false},{away:'KC',home:'LAC',pick:'KC',weight:2,locked:false,completed:false}];state.verifiedCbsSubmission=null;state.confirmedLockedPicks=[];`,isolated);
const stateFixture={season:2026,week:16,gameState:[{away:'DET',home:'GB',started:true,completed:false}]};test.applyCapturedGameState(stateFixture);
if(!vm.runInContext('state.games[0].locked&&state.games[0].pick===null&&state.games[0].weight===null',isolated))throw Error('Published kickoff inferred a private locked pick');
vm.runInContext(`state.confirmedLockedPicks=[{season:2026,week:16,away:'DET',home:'GB',pick:'GB',weight:2}];`,isolated); test.applyCapturedGameState(stateFixture);
if(!vm.runInContext('state.games[0].pick==="GB"&&state.games[0].weight===2',isolated))throw Error('Private confirmed lock was lost on public refresh');
}
console.log('Public feed cannot attest personal picks; kickoff locks fail closed.');
