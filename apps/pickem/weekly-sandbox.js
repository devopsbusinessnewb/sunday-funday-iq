/* A browser-local re-score of the exact validation worlds used by IQ.
   No odds fetch, opponent generation, optimization or CBS writes per edit. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SFIQWeeklySandbox=api})(globalThis,function(){
'use strict';
const KEY='sfiqWeeklySandboxV1',VERSION=1;
const copy=c=>({choices:[...c.choices],weights:[...c.weights]});
const validCard=(c,n)=>c&&Number.isInteger(n)&&n>0&&n<=16&&Array.isArray(c.choices)&&c.choices.length===n&&c.choices.every(v=>v===0||v===1)&&Array.isArray(c.weights)&&c.weights.length===n&&[...c.weights].sort((a,b)=>a-b).every((w,i)=>Number.isInteger(w)&&w===i+1);
function scope(state){
  const o=state?.optimization,g=state?.games;
  if(!o||!Array.isArray(g)||!o.ranAt||!o.weeklyDecision?.key)return null;
  return JSON.stringify([VERSION,o.modelBuild,Number(state.season||2026),Number(state.week),o.ranAt,o.weeklyDecision.key,state.poolSize,state.cbsUpdatedAt,state.marketUpdatedAt,state.marketIncomplete===true,
    g.map(x=>[x.away,x.home,x.awayPct,x.homePct,x.awayML,x.homeML,x.locked===true,x.completed===true,x.winner,x.protectedConfidence===true,x.requiredPick||null,x.locked?x.pick:null,x.locked?x.weight:null]),state.pickRules||null,state.fieldModel||null,state.iqModel?.ratings||null]);
}
function pack(worlds,n){
  if(!Number.isInteger(n)||n<1||n>16||!Array.isArray(worlds)||worlds.length<1||worlds.length>20000)return null;
  const ceiling=n*(n+1)/2,out=[];
  for(const w of worlds){
    const h=w.fieldHistogram;let top=-1,second=-1,topCount=0,secondCount=0,mask=0;
    if(!h||h.length!==ceiling+1||w.winners?.length!==n)return null;
    for(let i=0;i<n;i++){
      // 2 bits per game: away=0, home=1, anything else=2 (no credit).
      const v=w.winners[i]===0?0:w.winners[i]===1?1:2;mask=(mask|(v<<(2*i)))>>>0;
    }
    for(let p=ceiling;p>=0;p--){const count=h[p];if(!Number.isInteger(count)||count<0)return null;if(count===0)continue;if(top<0){top=p;topCount=count}else if(second<0){second=p;secondCount=count;break}}
    if(top<0||topCount<1)return null;
    out.push([mask,top,topCount,second,secondCount]);
  }
  return out;
}
function score(rows,card,n){
  if(!validCard(card,n)||!Array.isArray(rows)||!rows.length||rows.length>20000)return null;
  let first=0,top2=0,points=0;const ceiling=n*(n+1)/2;
  for(const row of rows){
    if(!Array.isArray(row)||row.length!==5||!row.every(Number.isInteger))return null;
    const [mask,top,topCount,second,secondCount]=row;
    if(mask<0||mask>0xffffffff||top<0||top>ceiling||topCount<1||second>=top||second< -1||(second===-1?secondCount!==0:secondCount<1))return null;
    let p=0;for(let i=0;i<n;i++)if(((mask>>>(2*i))&3)===card.choices[i])p+=card.weights[i];
    points+=p;
    if(p>top){first+=1;top2+=1}
    else if(p===top){first+=1/(topCount+1);top2+=Math.min(2,topCount+1)/(topCount+1)}
    else if(topCount===1){if(p>second)top2+=1;else if(p===second)top2+=1/(secondCount+1)}
  }
  const win=first/rows.length,cash=top2/rows.length;
  return{win,top2:cash,second:Math.max(0,cash-win),avg:points/rows.length};
}
const parity=(e,m)=>e&&m&&['win','top2','avg'].every(k=>Number.isFinite(e[k])&&Number.isFinite(m[k])&&Math.abs(e[k]-m[k])<1e-8);
function create(state,worlds){
  const o=state?.optimization,n=state?.games?.length,p=o?.strategies?.[o?.weeklyDecision?.key],id=scope(state);
  if(!id||!p||!validCard(p.card,n))return null;
  const rows=pack(worlds,n),ev=score(rows,p.card,n);
  if(!parity(ev,p.eval))return null;
  return{version:VERSION,scope:id,n,rows};
}
function load(storage,state){
  try{
    const c=JSON.parse(storage.getItem(KEY)||'null'),o=state?.optimization,p=o?.strategies?.[o?.weeklyDecision?.key];
    if(!c||c.version!==VERSION||c.scope!==scope(state)||c.n!==state.games.length||!parity(score(c.rows,p?.card,c.n),p?.eval))return null;
    return c;
  }catch{return null}
}
function save(storage,state,worlds){
  try{const c=create(state,worlds);if(!c)return false;storage.setItem(KEY,JSON.stringify(c));return !!load(storage,state)}catch{return false}
}
function legal(card,base,locked,required){
  const n=base?.choices?.length;
  if(!validCard(card,n)||!validCard(base,n))return false;
  return locked.every(i=>card.choices[i]===base.choices[i]&&card.weights[i]===base.weights[i])&&required.every(([i,v])=>card.choices[i]===v);
}
function move(card,from,to,locked=[],required=[],base=card){
  const n=card?.choices?.length;
  if(!validCard(card,n)||!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=n||to>=n||locked.includes(from)||locked.includes(to)||!legal(card,base,locked,required))return null;
  const next=copy(card),order=card.weights.map((w,i)=>({w,i})).filter(x=>!locked.includes(x.i)).sort((a,b)=>b.w-a.w);
  const slots=order.map(x=>x.w),indices=order.map(x=>x.i),a=indices.indexOf(from),b=indices.indexOf(to);
  indices.splice(a,1);indices.splice(b,0,from);indices.forEach((i,j)=>next.weights[i]=slots[j]);
  return legal(next,base,locked,required)?next:null;
}
function flip(card,i,locked=[],required=[],base=card){
  const n=card?.choices?.length;
  if(!validCard(card,n)||!Number.isInteger(i)||i<0||i>=n||locked.includes(i)||required.some(([j])=>i===j)||!legal(card,base,locked,required))return null;
  const next=copy(card);next.choices[i]=1-next.choices[i];return legal(next,base,locked,required)?next:null;
}
return{KEY,VERSION,validCard,copy,scope,pack,score,parity,create,load,save,legal,move,flip};
});
