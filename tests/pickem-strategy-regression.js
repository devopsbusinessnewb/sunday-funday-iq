const fs=require('fs');
const vm=require('vm');
const path=require('path');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'apps/pickem/index.html'),'utf8');
const js=html.split('<script>',2)[1].split('</script>',1)[0];
const ctx={console,globalThis:null,setTimeout,clearTimeout,fetch:async()=>({ok:false})};ctx.globalThis=ctx;ctx.__SFIQ_TESTING__=true;
vm.createContext(ctx);vm.runInContext(js,ctx,{filename:'pickem-index.js'});
const t=ctx.SFIQ_TEST;

function game(i,{awayP=.35,awayPct=25,pick=1,weight=i+1}={}){
  const away=`A${i}`,home=`H${i}`,awayML=Math.round(100*(1-awayP)/awayP),homeP=1-awayP,homeML=-Math.round(100*homeP/(1-homeP));
  return{id:`g${i}`,away,home,awayPct,homePct:100-awayPct,awayML,homeML,pick:pick===0?away:home,weight,locked:false,completed:false,winner:null};
}

// Confidence is a probability portfolio. Ownership changes must not move it.
const games=Array.from({length:16},(_,i)=>game(i,{awayP:i<2?.41:.20+i*.005,awayPct:i<2?10:20,weight:i+1}));
const contrarian={choices:games.map((_,i)=>i<2?0:1),weights:games.map(g=>g.weight)};
const allocated=t.allocateConfidence(contrarian,games,new Set());
if(allocated.weights[0]>2||allocated.weights[1]>2)throw new Error(`Contrarian underdogs received excessive confidence: ${allocated.weights[0]}, ${allocated.weights[1]}`);
const ownershipChanged=JSON.parse(JSON.stringify(games));ownershipChanged.forEach(g=>{g.awayPct=45;g.homePct=55});
const allocatedAgain=t.allocateConfidence(contrarian,ownershipChanged,new Set());
if(JSON.stringify(allocated.weights)!==JSON.stringify(allocatedAgain.weights))throw new Error('Ownership changed confidence allocation');

// Max-upside search may consider a credible, highly under-owned 30–40%
// underdog that is too volatile for Balanced, while still excluding longshots.
const upsideDog=game(99,{awayP:.36,awayPct:10,pick:1,weight:1});
if(t.strategicPickEvidence(upsideDog,1,0,{proxyField:true}).eligible)throw new Error('Standard flip gate unexpectedly admitted the upside-only underdog');
if(!t.upsidePickEvidence(upsideDog,0).eligible)throw new Error('Max-upside gate rejected a credible under-owned underdog');
const lotteryDog=game(100,{awayP:.20,awayPct:5,pick:1,weight:1});
if(t.upsidePickEvidence(lotteryDog,0).eligible)throw new Error('Max-upside gate admitted an irrational longshot');

// Strategy lanes must stay structurally distinct. This is a regression guard
// against collapsing four portfolio mandates back into one shared optimizer.
const balancedLane=t.strategyLaneConfig('balanced'),aggressiveLane=t.strategyLaneConfig('aggressive'),maxLane=t.strategyLaneConfig('maxUpside');
if(!(balancedLane.maxFlips<aggressiveLane.maxFlips&&aggressiveLane.maxFlips<maxLane.maxFlips))throw new Error('Strategy flip budgets collapsed together');
const balancedConf=t.confidenceStrategyConfig('balanced'),aggressiveConf=t.confidenceStrategyConfig('aggressive'),maxConf=t.confidenceStrategyConfig('maxUpside');
if(!(balancedConf.probBand<aggressiveConf.probBand&&aggressiveConf.probBand<maxConf.probBand))throw new Error('Strategy confidence risk bands collapsed together');
const aggressiveOnlyDog=game(101,{awayP:.36,awayPct:10,pick:1,weight:1});
if(t.strategyFlipEvidence(aggressiveOnlyDog,0,'balanced').eligible)throw new Error('Balanced admitted an aggressive-only leverage play');
if(!t.strategyFlipEvidence(aggressiveOnlyDog,0,'aggressive').eligible)throw new Error('Aggressive rejected its intended leverage lane');
const maxOnlyDog=game(102,{awayP:.31,awayPct:8,pick:1,weight:1});
if(t.strategyFlipEvidence(maxOnlyDog,0,'aggressive').eligible)throw new Error('Aggressive admitted a max-upside-only play');
if(!t.strategyFlipEvidence(maxOnlyDog,0,'maxUpside').eligible)throw new Error('Max Upside rejected its intended broader leverage lane');

// Four strategy mandates must be able to select materially different cards
// when rational alternatives exist, including a late-slate two-game state.
const lateMaxDog=game(103,{awayP:.28,awayPct:18,pick:1,weight:1});
if(t.strategyFlipEvidence(lateMaxDog,0,'aggressive').eligible)throw new Error('Aggressive admitted a max-upside-only 28% play');
if(!t.strategyFlipEvidence(lateMaxDog,0,'maxUpside').eligible)throw new Error('Max Upside rejected a rational late-slate 28% leverage play');
const laneBase={choices:[1,1],weights:[1,2]};
const laneBalanced={choices:[1,1],weights:[2,1]};
const laneAggressive={choices:[0,1],weights:[1,2]};
const laneMax={choices:[0,0],weights:[1,2]};
const fakeEval=(card,avg,top2,win,bottomHalf)=>({card,training:{avg,top2,win,top10:.1,bottomHalf},eval:{avg,top2,win,top10:.1,bottomHalf}});
const selectedAgg=t.chooseLaneCard('aggressive',[
  fakeEval(laneBalanced,90,.020,.006,.45),
  fakeEval(laneAggressive,88,.0195,.010,.49)
],[laneBase,laneBalanced],new Set());
if(!t.strategyEquivalent(selectedAgg.card,laneAggressive))throw new Error('Aggressive reconverged on the Balanced card despite a near-optimal distinct portfolio');
const selectedMax=t.chooseLaneCard('maxUpside',[
  fakeEval(laneAggressive,88,.030,.015,.50),
  fakeEval(laneMax,82,.027,.022,.60)
],[laneBase,laneBalanced,laneAggressive],new Set());
if(!t.strategyEquivalent(selectedMax.card,laneMax))throw new Error('Max Upside reconverged on Aggressive despite a rational distinct ceiling portfolio');

// No source of football odds: a well-known population pick is not a forecast.
const noOdds={...game(104,{awayPct:17}),awayML:null,homeML:null};
if(t.ownProb(noOdds,1)!==.83||t.iqProb(noOdds,1)!==null||t.probabilityProfile(noOdds,1).pick!==null||t.expectedWinnerSide(noOdds)!==null)
  throw new Error('CBS popularity was used as a win probability');
if(t.strategyFlipEvidence(noOdds,0,'maxUpside').eligible||t.strategicPickEvidence(noOdds,0,1).eligible)
  throw new Error('Unpriced matchup was admitted as leverage');
let blocked=false;try{t.buildWorlds([noOdds],2,6)}catch(e){blocked=e.message.includes('No usable odds or team ratings for A104 @ H104')}
if(!blocked)throw new Error('Missing football probabilities did not stop the simulation');
const fakeQuotes={...noOdds,awayML:'unavailable',homeML:0};
if(t.iqProb(fakeQuotes,1)!==null)throw new Error('Invalid odds were accepted as a forecast');
const validQuotes={...noOdds,awayML:100,homeML:-100};
if(t.iqProb(validQuotes,1)!==.5||t.missingProjectionMessage([validQuotes]))throw new Error('Valid market odds are not available without team ratings');
const fixed={...noOdds,locked:true,completed:true,winner:0};
if(t.buildWorlds([fixed],2,6).some(w=>w.winners[0]!==0))throw new Error('Known final should not need odds');
vm.runInContext("state.iqModel={ratings:{A104:{margin:1,games:2},H104:{margin:3,games:2}}}",ctx);
if(!Number.isFinite(t.iqProb(noOdds,1))||t.iqProb(noOdds,1)===.83||t.missingProjectionMessage([noOdds]))throw new Error('Actual team ratings should remain a valid fallback');
vm.runInContext("state.iqModel=null",ctx);

// When a confidence-only card wins the lane objective, neither Aggressive nor
// Max Upside should manufacture a different (worse) card just to flip a pick.
for(const key of ['aggressive','maxUpside']){
  const pick=t.chooseLaneCard(key,[
    fakeEval(laneBalanced,90,.030,.020,.45),
    fakeEval(laneAggressive,90,.030,.0198,.45)
  ],[laneBalanced],new Set());
  if(!t.strategyEquivalent(pick.card,laneBalanced))throw new Error(key+' sacrificed its objective to look different');
}
// Fixed audit slate: both dogs qualify for Max Upside, but forcing both picks
// loses to a confidence-only card on independently seeded validation worlds.
const noQuota=Array.from({length:6},(_,i)=>({...game(i),awayPct:i<2?26:5,homePct:i<2?74:95,awayML:i<2?185:420,homeML:i<2?-185:-420}));
if(noQuota.filter(g=>t.strategyFlipEvidence(g,0,'maxUpside').eligible).length!==2)throw new Error('Audit case must have two eligible upsets');
const noQuotaBaseline={choices:[1,1,1,1,1,1],weights:[1,2,3,4,5,6]};
const holdout=t.buildWorldEnsemble(noQuota,20,3000,450),training=t.buildWorldEnsemble(noQuota,20,1100,480);
const noQuotaResult=t.buildStrategyFrontier(noQuota,noQuotaBaseline,holdout,[],20,null,training);
if(noQuotaResult.maxUpside.flips!==0)throw new Error('Max Upside still forces an upset when a confidence-only card wins its objective');
const forcedBaseline=t.evaluateCard({choices:[0,0,1,1,1,1],weights:noQuotaResult.maxUpside.card.weights},holdout);
if(noQuotaResult.maxUpside.eval.win<=forcedBaseline.win)throw new Error('Confidence-only audit replay did not beat forced underdogs');

// Near-ties retain the user's prior relative order instead of creating churn.
const ties=[game(20,{awayP:.44,weight:3}),game(21,{awayP:.445,weight:1}),game(22,{awayP:.45,weight:2})];
const tieCard={choices:[1,1,1],weights:[3,1,2]};
const tieAllocated=t.allocateConfidence(tieCard,ties,new Set());
if(JSON.stringify(tieAllocated.weights)!==JSON.stringify(tieCard.weights))throw new Error('Near-tie confidence order churned without evidence');

// With only CBS-wide proxy ownership, candidate generation may not stack
// multiple contrarian underdog flips.
const favoriteCard={choices:games.map(()=>1),weights:games.map(g=>g.weight)};
const search=t.searchCandidates(games,favoriteCard,102,{searchIters:60,seed:991});
for(const c of search.candidates){
  const underdogFlips=c.card.choices.filter((choice,i)=>choice===0&&favoriteCard.choices[i]===1).length;
  if(underdogFlips>1)throw new Error(`Proxy-field search stacked ${underdogFlips} contrarian flips`);
}

// Paired comparison must report no manufactured improvement for identical cards.
const worlds=t.buildWorlds(games,102,90,771,null),same=t.compareCards(favoriteCard,favoriteCard,worlds);
if(Math.abs(same.top2Delta)>1e-12||Math.abs(same.pointsDelta)>1e-12||Math.abs(same.worstScenarioTop2Delta)>1e-12)throw new Error('Identical cards produced a simulated improvement');

// A locked result must be framed relative to the revealed field, not as if
// the user's loss happened in isolation. A loss shared by 90% of the field is
// a small relative setback; the 10% minority winner receives the advantage.
const lockedGames=JSON.parse(JSON.stringify(games));
Object.assign(lockedGames[0],{locked:true,completed:true,winner:0,pick:lockedGames[0].home,weight:11});
const lockedCurrent={choices:lockedGames.map(g=>g.pick===g.away?0:1),weights:[11,1,2,3,4,5,6,7,8,9,10,12,13,14,15,16]};
const lockedField={primaryGameId:lockedGames[0].id,observedEntries:100,locked:[{gameId:lockedGames[0].id,defaultWeight:16,totalObserved:100,observations:[
  ...Array.from({length:90},()=>({pick:lockedGames[0].home,weight:11})),
  ...Array.from({length:10},()=>({pick:lockedGames[0].away,weight:8}))
]}]};
const sharedLoss=t.lockedFieldImpact(lockedGames,lockedField,lockedCurrent);
if(sharedLoss.classification!=='WIDELY_SHARED_LOSS'||Math.abs(sharedLoss.samePickShare-.9)>1e-12||Math.abs(sharedLoss.advantagedShare-.1)>1e-12)throw new Error('Widely shared locked loss was not classified relative to the field');
const minorityWinner={...lockedCurrent,choices:[0,...lockedCurrent.choices.slice(1)]};
const minorityImpact=t.lockedFieldImpact(lockedGames,lockedField,minorityWinner);
if(minorityImpact.classification!=='MINORITY_WIN'||Math.abs(minorityImpact.advantagedShare-.9)>1e-12)throw new Error('Minority locked winner did not retain its field advantage');
const conditional=t.runOptimizer(lockedGames,102,{currentCard:lockedCurrent,searchIters:30,finalIters:60,fieldModel:lockedField});
if(conditional.currentControl?.fieldImpact?.classification!=='WIDELY_SHARED_LOSS'||!Number.isFinite(conditional.currentControl?.eval?.top2))throw new Error('Optimizer did not preserve the current card as the conditional control');
// Histogram scoring must preserve the former sorted-field tie and rank math.
const oldField=[3,3,5,7,7,7,9].sort((a,b)=>a-b),histogram=Array.from({length:12},(_,score)=>oldField.filter(x=>x===score).length);
const above=histogram.map((_,score)=>oldField.filter(x=>x>=score).length).concat(0);
for(const points of [2,3,4,5,7,8,9,10]){
  const old=t.evaluateCard({choices:[1],weights:[points]},[{scenario:0,winners:Uint8Array.from([1]),field:oldField}]);
  const fast=t.evaluateCard({choices:[1],weights:[points]},[{scenario:0,winners:Uint8Array.from([1]),fieldHistogram:histogram,fieldAbove:above,fieldSize:oldField.length}]);
  for(const key of ['top2','win','top10','bottomHalf'])if(Math.abs(old[key]-fast[key])>1e-12)throw new Error(`Histogram scoring changed ${key} for ${points} points`);
}

// Max-upside confidence must be searched against tournament outcomes rather
// than merely returning the conservative probability ordering.
const equalGames=[game(30,{awayP:.40,weight:1}),game(31,{awayP:.40,weight:2}),game(32,{awayP:.40,weight:3})];
const equalCard={choices:[1,1,1],weights:[1,2,3]},upsideWorlds=Array.from({length:30},(_,i)=>({scenario:i%3,validationSeed:i%3,winners:Uint8Array.from([1,0,0]),proxyScore:2,field:[2,2,2,2]}));
const upsideConfidence=t.optimizeTournamentConfidence(equalCard,upsideWorlds,new Set(),equalGames,2);
if(upsideConfidence.card.weights[0]!==3)throw new Error('Tournament confidence search did not improve the upside allocation');
if(t.seedStability(upsideConfidence.card,upsideWorlds).seeds!==3)throw new Error('Independent-seed stability diagnostic missing');

// A held-out entry produced by the same proxy-field process must reproduce the
// mathematical tournament baseline and sensible rank-distribution anchors.
const calibrationWorlds=t.buildWorlds(games,102,2200,1871,null),cal=t.evaluateProxyField(calibrationWorlds),neutral=t.neutralTop2(102);
if(Math.abs(cal.top2-neutral)>.015)throw new Error(`Proxy field is not Top-2 calibrated: ${cal.top2} vs ${neutral}`);
if(Math.abs(cal.top10-.10)>.04)throw new Error(`Proxy field Top-10 distribution is distorted: ${cal.top10}`);
if(Math.abs(cal.bottomHalf-.50)>.05)throw new Error(`Proxy field median distribution is distorted: ${cal.bottomHalf}`);

// Strategy objectives must represent genuinely different jobs. Safest should
// prefer the stronger expected-points floor, while Max Upside may rationally
// accept a much worse floor for a materially higher win ceiling.
const floorCard={avg:90,bottomHalf:.32,top2:.012,win:.004,top10:.12};
const ceilingCard={avg:80,bottomHalf:.66,top2:.055,win:.035,top10:.19};
if(t.strategyObjective('safest',floorCard)<=t.strategyObjective('safest',ceilingCard))throw new Error('Safest objective did not prioritize the scoring floor');
if(t.strategyObjective('maxUpside',ceilingCard)<=t.strategyObjective('maxUpside',floorCard))throw new Error('Max-upside objective remained anchored to the safe card');
const balancedTop2={avg:81,bottomHalf:.48,top2:.021,win:.010,top10:.10},balancedCosmetic={avg:87,bottomHalf:.38,top2:.001,win:0,top10:.17};
if(t.strategyObjective('balanced',balancedTop2)<=t.strategyObjective('balanced',balancedCosmetic))throw new Error('Balanced sacrificed Top-2 probability for cosmetic safety metrics');
if(!t.strategyEquivalent(favoriteCard,JSON.parse(JSON.stringify(favoriteCard))))throw new Error('Equivalent strategy cards were not detected');

// The frontier must expose explicit risk choices, preserve valid confidence,
// and ensure the card labeled Safest actually leads on expected points.
const frontier=t.buildStrategyFrontier(games,favoriteCard,calibrationWorlds,search.candidates.map(x=>x.card),102);
for(const key of ['safest','balanced','aggressive','maxUpside']){
  const p=frontier[key];if(!p||!t.validConfidence(p.card.weights,16))throw new Error(`Invalid or missing ${key} frontier card`);
  if(frontier.safest.eval.avg+1e-9<p.eval.avg)throw new Error(`${key} has more expected points than Safest`);
}
if(frontier.maxUpside.objective!=='win-first'||frontier.aggressive.objective!=='top2-first'||frontier.safest.objective!=='floor-first')throw new Error('Frontier strategies do not expose independent objectives');
if(frontier.balanced.flips>1||frontier.aggressive.flips>3)throw new Error('Balanced or Aggressive exceeded its declared risk lane');
if(frontier.validationSeeds<1||!Number.isInteger(frontier.candidateCount)||frontier.candidateCount<2)throw new Error('Frontier search coverage is not reported');

// Full-slate strategy-lab regression: future-week behavior must produce four
// genuinely different portfolio constructions when the slate offers rational
// leverage at multiple risk levels. This is the acceptance test for the
// four-card product concept; late-Sunday locked slates are not.
const labGames=[
  game(200,{awayP:.48,awayPct:34,pick:1,weight:1}),
  game(201,{awayP:.44,awayPct:24,pick:1,weight:2}),
  game(202,{awayP:.40,awayPct:20,pick:1,weight:3}),
  game(203,{awayP:.36,awayPct:14,pick:1,weight:4}),
  game(204,{awayP:.31,awayPct:10,pick:1,weight:5}),
  game(205,{awayP:.27,awayPct:8,pick:1,weight:6}),
  ...Array.from({length:10},(_,j)=>game(206+j,{awayP:.16+j*.01,awayPct:12+j, pick:1, weight:7+j}))
];
const labCard={choices:labGames.map(()=>1),weights:labGames.map((_,i)=>i+1)};
const lab=t.runOptimizer(labGames,102,{currentCard:labCard,searchIters:500,finalIters:1400,seed:424242});
const labKeys=['safest','balanced','aggressive','maxUpside'].map(k=>t.cardKey?t.cardKey(lab.strategies[k].card):lab.strategies[k].card.choices.join('')+'|'+lab.strategies[k].card.weights.join(','));
if(new Set(labKeys).size!==4)throw new Error('Full-slate strategy lab did not produce four distinct portfolio cards');
if(!(lab.strategies.safest.flips<=lab.strategies.balanced.flips&&lab.strategies.balanced.flips<=lab.strategies.aggressive.flips&&lab.strategies.aggressive.flips<=lab.strategies.maxUpside.flips))throw new Error('Full-slate strategy lab risk lanes are not ordered from safest to max upside');
console.log('Full-slate strategy lab:', ['safest','balanced','aggressive','maxUpside'].map(k=>({strategy:k,flips:lab.strategies[k].flips,avg:lab.strategies[k].eval.avg,top2:lab.strategies[k].eval.top2,win:lab.strategies[k].eval.win,card:labKeys[['safest','balanced','aggressive','maxUpside'].indexOf(k)]})));

// Import failures must identify exact games and confidence defects.
const broken=JSON.parse(JSON.stringify(games));broken[0].pick=null;broken[1].weight=null;broken[2].weight=broken[3].weight;
const issues=t.cardImportIssues(broken).join(' | ');
if(!issues.includes(`${broken[0].away} @ ${broken[0].home}: missing selected winner`))throw new Error('Missing pick diagnostic is not actionable');
if(!issues.includes(`${broken[1].away} @ ${broken[1].home}: missing or invalid confidence`))throw new Error('Missing confidence diagnostic is not actionable');
if(!issues.includes('is duplicated'))throw new Error('Duplicate confidence diagnostic missing');

console.log('Pickem strategy regression passed: decision layers separated, proxy leverage capped, confidence stable, and import errors actionable.');
