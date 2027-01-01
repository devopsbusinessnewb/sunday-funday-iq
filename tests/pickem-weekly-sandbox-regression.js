const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert');
const api=require('../apps/pickem/weekly-sandbox.js');
const html=fs.readFileSync(path.join(__dirname,'../apps/pickem/index.html'),'utf8');
const ctx={console,globalThis:null,setTimeout,clearTimeout,__SFIQ_TESTING__:true,fetch:async()=>({ok:false})};ctx.globalThis=ctx;vm.createContext(ctx);vm.runInContext(html.split('<script>',2)[1].split('</script>',1)[0],ctx);const t=ctx.SFIQ_TEST;
const homeHTML=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),homeCtx={console,globalThis:null,setTimeout,clearTimeout,__SFIQ_TESTING__:true,Date};homeCtx.globalThis=homeCtx;vm.createContext(homeCtx);vm.runInContext(homeHTML.split('<script>',2)[1].split('</script>',1)[0],homeCtx);const h=homeCtx.SFIQ_HOME_TEST;
const n=16,game=i=>({id:'g'+i,away:i===0?'DET':'A'+i,home:'H'+i,awayML:125+i,homeML:-145-i,awayPct:20+i,homePct:80-i,pick:i===0?'DET':'H'+i,weight:i+1,locked:false,completed:false,winner:null});
const games=Array.from({length:n},(_,i)=>game(i));games[3].locked=true;games[3].completed=true;games[3].winner=1;t.applyPickRules(games);
const base={choices:games.map((g,i)=>i===0?0:1),weights:games.map((g,i)=>i+1)};
const worlds=t.buildWorldEnsemble(games,94,3000,91375,null,null,3),rows=api.pack(worlds,n);
assert.equal(rows.length,3000);
const check=card=>assert(api.parity(api.score(rows,card,n),t.evaluateCard(card,worlds)));
check(base);
const moved=api.move(base,15,2,[3],[[0,0]],base);assert(moved);assert.equal(moved.weights[15],3);assert.equal(moved.weights[3],4);assert(api.validCard(moved,n));check(moved);
const flipped=api.flip(moved,7,[3],[[0,0]],base);assert(flipped);assert.equal(flipped.choices[7],0);check(flipped);
assert.equal(api.flip(base,0,[3],[[0,0]],base),null);assert.equal(api.flip(base,3,[3],[],base),null);
assert.equal(api.move(base,3,1,[3],[],base),null);assert.equal(api.move(base,1,3,[3],[],base),null);
const three={choices:[1,1,1],weights:[3,2,1]};
assert.equal(api.move(three,2,0,[0],[],three),null);
assert.deepEqual(api.move(three,2,1,[0],[],three).weights,[3,1,2]);
assert.deepEqual(base.weights,Array.from({length:n},(_,i)=>i+1));assert.equal(base.choices[7],1);
assert.equal(api.score(rows,{choices:base.choices,weights:Array(n).fill(1)},n),null);
// Exact tied score credits, second-only = Top2 minus first. Also tie/no-credit winner.
function world(winners,scores){const fieldHistogram=new Uint16Array(4);for(const p of scores)fieldHistogram[p]++;return{winners,fieldHistogram,fieldSize:scores.length}}
const ties=[world([0,0],[3,3,1]),world([0,1],[3,1,1]),world([2,0],[1]),world([0,1],[0,0]),world([1,0],[3,2,2])];
for(const c of [{choices:[0,0],weights:[1,2]},{choices:[0,1],weights:[2,1]},{choices:[1,1],weights:[2,1]}])assert(api.parity(api.score(api.pack(ties,2),c,2),t.evaluateCard(c,ties)));
const ev=t.evaluateCard(base,worlds),state={season:2026,week:17,games,poolSize:94,marketUpdatedAt:'2026-12-29T11:00Z',cbsUpdatedAt:'2026-12-29T11:00Z',pickRules:{mustPick:['DET']},optimization:{modelBuild:t.MODEL_BUILD,ranAt:'2026-12-29T12:00Z',weeklyDecision:{key:'weekly'},strategies:{weekly:{card:base,eval:ev}}}};
const m=new Map(),storage={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};
assert(api.save(storage,state,worlds));assert(api.load(storage,state));assert.equal(JSON.stringify(state.optimization.strategies.weekly.card),JSON.stringify(base));
assert(!api.load(storage,{...state,week:18}));assert(!api.load(storage,{...state,marketUpdatedAt:'2026-12-29T11:05Z'}));
const oddsChange=JSON.parse(JSON.stringify(state));oddsChange.games[4].awayML+=10;assert(!api.load(storage,oddsChange));
const lockChange=JSON.parse(JSON.stringify(state));lockChange.games[4].locked=true;assert(!api.load(storage,lockChange));
const wrongEval=JSON.parse(JSON.stringify(state));wrongEval.optimization.strategies.weekly.eval.win+=.01;assert(!api.create(wrongEval,worlds));
assert(!api.save({setItem:()=>{throw Error('quota')}},state,worlds));
const sched=games.filter(g=>!g.locked).map(g=>({away:g.away,home:g.home,scheduledAt:'2026-12-31T23:00:00Z'}));assert.equal(h.homeSandboxCutoff(games,sched,{}),Date.parse('2026-12-31T23:00:00Z'));assert.equal(h.homeSandboxCutoff(games,sched.slice(1),{}),null);
const start=performance.now();for(let i=0;i<100;i++)api.score(rows,i%2?base:flipped,n);const ms=(performance.now()-start)/100;
console.log('Weekly what-if exact parity, tied places, missing/cache mismatches, locked and protected picks, immutable base, unique confidence, cutoff guard: PASS.');
console.log('3000-world cache characters: '+m.get(api.KEY).length+'; average cloud score time '+ms.toFixed(2)+' ms (not iPhone timing).');
// Exercise the real Home edit handlers with a DOM-shaped fixture. This is not
// a physical iPhone test; it does execute pointer/tap/reset/flip code.
const mockState=JSON.parse(JSON.stringify(state));
for(const k of ['safest','balanced','aggressive','maxUpside'])mockState.optimization.strategies[k]=mockState.optimization.strategies.weekly;
mockState.confidenceStatus='submitted';mockState.publicOnly=false;
const mockLive={week:17,season:2026,exportedAt:'2026-12-29T11:00Z',gameState:[{away:games[3].away,home:games[3].home,started:true,completed:true}]};
const uiStorage=new Map();const fixtureStorage={getItem:k=>uiStorage.get(k),setItem:(k,v)=>uiStorage.set(k,v)};
uiStorage.set('sfiqPickemV04',JSON.stringify(mockState));assert(api.save(fixtureStorage,mockState,worlds));const originalStorage=JSON.stringify([...uiStorage]);
let now=Date.parse('2026-12-29T12:30Z'),hit=null;
homeCtx.Date=class extends Date{static now(){return now}};
homeCtx.SFIQWeeklySandbox=api;homeCtx.localStorage=fixtureStorage;homeCtx.setTimeout=()=>0;
function classes(){const set=new Set();return{add(x){set.add(x)},remove(x){set.delete(x)},toggle(x,force){if(force??!set.has(x))set.add(x);else set.delete(x)},contains(x){return set.has(x)}}}
const node=()=>({classList:classes(),textContent:'',dataset:{},setPointerCapture(){}});
let nodes=Object.fromEntries(['strategies','decision','modelRead','currentOdds','currentDetail','secondOdds','secondDetail','bestStrategy','bestOdds','tiebreaker','status'].map(k=>[k,node()]));
let grip=[],flip=[],markup='';
Object.defineProperty(nodes.strategies,'innerHTML',{get:()=>markup,set:html=>{
 markup=html;for(const k of ['toggleSandbox','resetSandbox','undoSandbox']){if(html.includes('id="'+k+'"'))nodes[k]=node();else delete nodes[k]}
 grip=[...html.matchAll(/data-grip="(\d+)"([^>]*?)>/g)].map(m=>({...node(),dataset:{grip:m[1]},disabled:m[2].includes('disabled')}));
 flip=[...html.matchAll(/data-flip="(\d+)"([^>]*?)>/g)].map(m=>({...node(),dataset:{flip:m[1]},disabled:m[2].includes('disabled')}));
}});
nodes.strategies.querySelectorAll=q=>q==='[data-grip]'?grip:q==='[data-flip]'?flip:[];
homeCtx.document={getElementById:id=>nodes[id],addEventListener(){},elementFromPoint:()=>hit===null?null:{closest:()=>({dataset:{gameIndex:String(hit)},classList:classes()})}};
h.renderInteractiveHome({state:mockState,choice:mockState.optimization.strategies.weekly,rows:h.homePickRows(mockState.games,base),live:mockLive,scoreboard:sched,readOnlyHTML:'<p>Original recommendation</p>'});
assert(markup.includes('Try what-if'));nodes.toggleSandbox.onclick();assert(markup.includes('Editable confidence card')&&markup.includes('Exit what-if'));
// Both number and current team live inside the same flex-fill grip; the
// other team is a distinct switch control, not another drag target.
assert(homeHTML.includes('Win the week')&&homeHTML.includes('2nd only (not 1st)')&&homeHTML.includes('1st or 2nd combined'));
assert(/data-grip="15"[^>]*><span class="grip-weight">16<\/span><span class="grip-team">H15<\/span><\/button><button class="pick-team-button" data-flip="15"/.test(markup));
assert(homeHTML.includes('min-height:48px;border-radius:8px;flex:1')&&homeHTML.includes('min-width:46px;min-height:46px'));
assert(markup.includes('Drag the large team area')&&markup.includes('Tap the arrow on the right'));
assert(markup.includes('class="grip-team">Lions</span>')&&markup.includes('aria-label="Move Lions from confidence 1"'),'What-if names should match the reference without changing the protected team');
const round=v=>(v*100).toFixed(1)+'%';
assert.equal(nodes.currentOdds.textContent,round(ev.win));assert.equal(nodes.secondOdds.textContent,round(ev.top2-ev.win));
assert(flip.find(x=>x.dataset.flip==='0').disabled);assert(grip.find(x=>x.dataset.grip==='3').disabled);
flip.find(x=>x.dataset.flip==='7').onclick();const switched=api.flip(base,7,[3],[[0,0]],base),s2=api.score(rows,switched,n);
assert.equal(nodes.currentOdds.textContent,round(s2.win));assert.equal(nodes.bestStrategy.textContent,round(s2.top2));assert.equal(nodes.secondOdds.textContent,round(s2.second));
assert(homeHTML.includes('Change vs. recommended card')&&homeHTML.includes('strong.delta-up::after{content:"↑"}')&&homeHTML.includes('strong.delta-down::after{content:"↓"}'));
const directions=new Set();
function checkDirection(result){
  for(const [metric,detail,val,prior] of [['currentOdds','currentDetail',result.win,ev.win],['secondOdds','secondDetail',result.second,ev.top2-ev.win],['bestStrategy','bestOdds',result.top2,ev.top2]]){
    const dp=Number(((val-prior)*100).toFixed(1));
    directions.add(Math.sign(dp));assert.equal(nodes[detail].textContent,(dp>=0?'+':'')+dp.toFixed(1)+' pp');
    for(const key of [metric,detail]){
      assert.equal(nodes[key].classList.contains('delta-up'),dp>0);
      assert.equal(nodes[key].classList.contains('delta-down'),dp<0);
    }
  }
}
checkDirection(s2);
nodes.undoSandbox.onclick();assert.equal(nodes.currentOdds.textContent,round(ev.win));checkDirection({win:ev.win,top2:ev.top2,second:ev.top2-ev.win});
for(let i=1;i<n;i++){
 if(i===3)continue;
 const cand=api.flip(base,i,[3],[[0,0]],base);flip.find(x=>Number(x.dataset.flip)===i).onclick();checkDirection(api.score(rows,cand,n));nodes.resetSandbox.onclick();
}
assert(directions.has(-1)&&directions.has(1)&&directions.has(0),'Need fixture coverage for both arrows and neutral reset');
const event=(x,y)=>({button:0,isPrimary:true,pointerId:1,clientX:x,clientY:y,preventDefault(){}});
let handle=grip.find(b=>b.dataset.grip==='15');handle.onpointerdown(event(100,25));hit=2;handle.onpointermove(event(120,80));handle.onpointerup(event(120,80));
const expected=api.score(rows,moved,n);assert.equal(nodes.currentOdds.textContent,round(expected.win));
assert(markup.includes('data-game-index="3" data-confidence="4"'));nodes.resetSandbox.onclick();
assert.equal(nodes.currentDetail.textContent,'+0.0 pp');assert.equal(nodes.secondDetail.textContent,'+0.0 pp');assert.equal(nodes.bestOdds.textContent,'+0.0 pp');checkDirection({win:ev.win,top2:ev.top2,second:ev.top2-ev.win});
grip.find(b=>b.dataset.grip==='15').onclick({detail:0});grip.find(b=>b.dataset.grip==='2').onclick({detail:0});assert.equal(nodes.currentOdds.textContent,round(expected.win));
nodes.resetSandbox.onclick();hit=3;handle=grip.find(b=>b.dataset.grip==='15');handle.onpointerdown(event(0,0));handle.onpointermove(event(20,50));handle.onpointerup(event(20,50));assert.equal(nodes.currentOdds.textContent,round(ev.win));
// A canceled thumb drag must not change confidence or carry over to the next gesture.
hit=2;handle=grip.find(b=>b.dataset.grip==='15');handle.onpointerdown(event(100,25));handle.onpointermove(event(120,80));handle.onpointercancel();handle.onpointerup(event(120,80));
assert.equal(nodes.currentOdds.textContent,round(ev.win));
assert.equal(JSON.stringify([...uiStorage]),originalStorage);
flip.find(x=>x.dataset.flip==='7').onclick();
nodes.toggleSandbox.onclick();assert(!nodes.currentOdds.classList.contains('delta-up')&&!nodes.currentOdds.classList.contains('delta-down'));assert.equal(nodes.currentDetail.textContent,'');
nodes.toggleSandbox.onclick();checkDirection({win:ev.win,top2:ev.top2,second:ev.top2-ev.win});
now=Date.parse('2026-12-31T23:01:00Z');flip.find(b=>b.dataset.flip==='7').onclick();assert(markup.includes('may no longer be current')&&!markup.includes('Editable confidence card'));
console.log('Actual Home handlers: edit, flip, drag, keyboard/tap reorder, undo/reset, locked/DET, immutable storage and expiry passed.');
