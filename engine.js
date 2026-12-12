// Generated from the website's own signal engine so the server and the site always agree.
'use strict';
const ema=(a,n)=>{const k=2/(n+1);let e=a[0];return a.map(v=>e=v*k+e*(1-k))};
function rsi(a,n=14){if(a.length<n+1)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){const d=a[i]-a[i-1];d>0?g+=d:l-=d}return l===0?100:100-100/(1+g/l)}
function bb(c,n=20){return c.map((_,i)=>{if(i<n-1)return null;const s=c.slice(i-n+1,i+1),m=s.reduce((a,b)=>a+b)/n,sd=Math.sqrt(s.reduce((a,b)=>a+(b-m)**2,0)/n);return[m,m+2*sd,m-2*sd]})}
const Phi=x=>{const t=1/(1+.2316419*Math.abs(x)),d=.3989423*Math.exp(-x*x/2),p=d*t*(.3193815+t*(-.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return x>0?1-p:p};
function evalSig(type,b,o){const w=b.slice(-o.win),n=w.length;if(n<30)return null;const p=w.map(x=>x.q),ds=w.map(x=>x.d);
 const df=p.slice(1).map((v,i)=>v-p[i]),sd=Math.sqrt(df.reduce((a,x)=>a+x*x,0)/df.length)||1e-9,rc=df.slice(-50),mu=rc.reduce((a,x)=>a+x,0)/rc.length,sg=sd*Math.sqrt(o.dur),off=o.bo*sg,dr=mu*o.dur,pr=p.at(-1),dp=Math.max(2,(String(pr).split('.')[1]||'').length);
 if(type==='hl'){const ph=Phi((off+dr)/sg),pl=Phi((off-dr)/sg),H=ph>=pl,pp=Math.min(.95,H?ph:pl);return{act:H?'HIGHER':'LOWER',buy:H,off,dp,conf:pp*100,note:`barrier ${H?'-':'+'}${off.toFixed(dp)} → ${(pr+(H?-off:off)).toFixed(dp)} · needs payout ≥ ${((1/pp-1)*100).toFixed(0)}% to break even`}}
 if(type==='tn'){const t=Math.min(1,2*(1-Phi(off/sg))),T=t>=.5;{const pp=Math.min(.95,T?t:1-t);return{act:T?'TOUCH':'NO TOUCH',buy:T,off,dp,conf:pp*100,note:`barrier ±${off.toFixed(dp)} (${(pr+off).toFixed(dp)} / ${(pr-off).toFixed(dp)}) · needs payout ≥ ${((1/pp-1)*100).toFixed(0)}% to break even`}}}
 if(type==='ac'){const rt=df.map((x,i)=>Math.abs(x)/p[i]*100),ps=rt.filter(r=>r<o.ab).length/rt.length,rec=rt.slice(-20).filter(r=>r<o.ab).length/20;if(rec<ps)return null;return{act:'ENTER ACCUMULATOR',buy:true,exp:Math.round(1/(1-ps+1e-9)),conf:Math.min(99,ps*100),note:`~${Math.round(1/(1-ps+1e-9))} ticks avg survival · last20 calm ${(rec*100).toFixed(0)}%`}}
 if(type==='mu'){const r=evalSig('rf',b,o);if(!r)return null;const stop=100/o.mx,mv=sd/pr*100*Math.sqrt(30);r.act='MULT '+r.act;r.note+=` · ×${o.mx} stop-out at ${stop.toFixed(2)}% vs 30-tick σ ${mv.toFixed(2)}%`;if(stop<mv*1.5){r.conf-=15;r.note+=' ⚠ too tight'}return r}
 if(type==='rf'){const k=o.k||1;if(n<35*k)return null;const e1=ema(p,10*k).at(-1),e2=ema(p,30*k).at(-1),r=rsi(p),mom=p.at(-1)-p.at(-1-5*k),sl=p.at(-1)-p.at(-1-10*k);
  let v=[e1>e2?1:-1,mom>0?1:-1,sl>0?1:-1,r<30?1:r>70?-1:0].concat(o.ltv?[o.ltv]:[]);const s=v.reduce((a,b)=>a+b);if(!s)return null;
  return{act:s>0?'RISE':'FALL',buy:s>0,conf:Math.min(95,50+Math.abs(s)*10+(v[3]?5:0)),note:`EMA10/30 ${v[0]>0?'↑':'↓'} · mom ${v[1]>0?'↑':'↓'} · RSI ${r.toFixed(0)}${o.ltv?'· 30d trend '+(o.ltv>0?'↑':'↓'):''}`}}
 if(type==='eo'){const ev=ds.filter(d=>d%2===0).length/n,z=(ev-.5)/Math.sqrt(.25/n),r=ds.slice(-20).filter(d=>d%2===0).length/20;
  if(Math.abs(z)<1)return null;const even=ev<.5;return{act:even?'EVEN':'ODD',buy:even,conf:Math.min(80,50+Math.abs(z)*6),note:`${(ev*100).toFixed(1)}% even over ${n} · last20 ${(r*100).toFixed(0)}% even`}}
 if(type==='ou'){const B=o.bar,th=(9-B)/10,ov=ds.filter(d=>d>B).length/n,un=ds.filter(d=>d<B).length/n,tu=B/10;
  const eo=ov-th,eu=un-tu;if(Math.max(eo,eu)<.02)return null;const O=eo>=eu;return{act:O?`OVER ${B}`:`UNDER ${B}`,buy:O,conf:Math.min(90,(O?ov:un)*100+5),note:`obs ${((O?ov:un)*100).toFixed(1)}% vs fair ${((O?th:tu)*100).toFixed(0)}%`}}
 if(type==='dm'){const c=Array(10).fill(0);ds.forEach(d=>c[d]++);const rec=new Set(ds.slice(-3));let best=-1;c.forEach((v,i)=>{if(!rec.has(i)&&(best<0||v<c[best]))best=i});
  return{act:`DIFFERS ${best}`,buy:true,conf:Math.min(95,(1-c[best]/n)*100),note:`digit ${best}: ${(c[best]/n*100).toFixed(1)}% freq, absent in last 3 ticks`}}}

module.exports={evalSig,ema,rsi};
