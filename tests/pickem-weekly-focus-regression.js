const fs=require('fs'),vm=require('vm'),assert=require('assert');
const html=fs.readFileSync(require('path').join(__dirname,'../apps/pickem/index.html'),'utf8');
const ctx={console,globalThis:null,setTimeout,clearTimeout,__SFIQ_TESTING__:true,fetch:async()=>({ok:false})};ctx.globalThis=ctx;vm.createContext(ctx);vm.runInContext(html.split('<script>',2)[1].split('</script>',1)[0],ctx);const t=ctx.SFIQ_TEST;
function profile(key,win,top2,i,avg=90){
 const ev={win,top2,avg,bottomHalf:.5,scenarios:[0,1,2].map(scenario=>({scenario,win,top2}))};
 return{key,card:{choices:[i%2,Math.floor(i/2)%2,Math.floor(i/4)%2],weights:[1,2,3]},eval:ev,stability:{evaluations:[ev,ev,ev]}};
}
const f={safest:profile('safest',.01,.025,0,110),balanced:profile('balanced',.04,.07,1,105),aggressive:profile('aggressive',.08,.14,2,100),maxUpside:profile('maxUpside',.09,.13,3,90),weekly:profile('weekly',.11,.15,4,80)};
const original=JSON.stringify(f);
let d=t.weeklyFocusDecision(f);assert.equal(d.key,'weekly');assert.equal(d.alternativeKey,null);assert.equal(d.firstClear,true);assert.equal(JSON.stringify(f),original);
f.aggressive=profile('aggressive',.08,.18,2,100);
d=t.weeklyFocusDecision(f);assert.equal(d.key,'weekly');assert.equal(d.alternativeKey,'aggressive');
f.aggressive.stability.evaluations=[{win:.08,top2:.1},{win:.08,top2:.2},{win:.08,top2:.24}];
assert.equal(t.weeklyFocusDecision(f).alternativeKey,null);
f.weekly=profile('weekly',.089,.16,4,80);f.aggressive=profile('aggressive',.08,.13,2,100);
d=t.weeklyFocusDecision(f);assert.equal(d.key,'weekly');assert.equal(d.firstClear,false);
f.weekly={...f.maxUpside,key:'weekly'};assert.notEqual(t.weeklyFocusDecision(f).alternativeKey,'weekly');
// More exact-second outcomes are not more paid finishes: reject dominated cards.
const rounded={safest:profile('safest',.004,.015,0),balanced:profile('balanced',.039,.074,1),
 aggressive:profile('aggressive',.083,.122,2),maxUpside:profile('maxUpside',.092,.127,3),weekly:profile('weekly',.108,.139,4)};
assert(rounded.maxUpside.eval.top2-rounded.maxUpside.eval.win>rounded.weekly.eval.top2-rounded.weekly.eval.win);
assert.equal(t.weeklyFocusDecision(rounded).key,'weekly');assert.equal(t.weeklyFocusDecision(rounded).alternativeKey,null);
rounded.aggressive=profile('aggressive',.095,.155,2);assert.equal(t.weeklyFocusDecision(rounded).alternativeKey,'aggressive');
const games=[{id:'g1',away:'DET',home:'CHI',awayPct:20,homePct:80,awayML:150,homeML:-180,pick:'DET',weight:2,locked:false,completed:false,winner:null},{id:'g2',away:'BUF',home:'MIA',awayPct:90,homePct:10,awayML:-350,homeML:300,pick:'BUF',weight:1,locked:true,completed:true,winner:0}];t.applyPickRules(games);
assert.equal(t.validWeeklyField(games,{locked:[]}),true);
assert.equal(t.validWeeklyField(games,{locked:[{gameId:'g2',observations:[]}]}),false);
assert.equal(t.validWeeklyField(games,{locked:[{gameId:'g2',observations:[{pick:'BUF',weight:1}]}]}),true);
const c={choices:[0,0],weights:[2,1]};
const r=t.runOptimizer(games,20,{currentCard:c,searchIters:120,finalIters:300,seed:882,seasonContext:{rank:1,points:100,leaderPoints:100},week:17});
assert.equal(r.selectedStrategy,r.weeklyDecision.key);
assert.deepEqual(JSON.stringify(r.recommended),JSON.stringify(r.strategies[r.selectedStrategy].card));
assert.equal(r.strategies.weekly.card.choices[0],0);assert.equal(r.strategies.weekly.card.weights[1],1);assert.equal(r.strategies.weekly.card.choices[1],0);assert(t.validConfidence(r.strategies.weekly.card.weights,2));
assert.throws(()=>t.runOptimizer(games,20,{currentCard:c,fieldModel:{locked:[{gameId:'g2',observations:[]}]}}),/incomplete/);
console.log('Weekly recommendation: one default, meaningful second option, duplicate/uncertain/stale field guards, lock/Detroit preserved.');
