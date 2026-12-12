'use strict';
/* Profit Pulse collector: runs 24/7, streams every Deriv synthetic market, runs the same signal engine as the website,
   paper-tracks signals to build a real win-rate scorecard, optionally alerts via Telegram, and serves JSON to the site. */
const http=require('http'),fs=require('fs'),os=require('os'),path=require('path');
const {evalSig,ema}=require('./engine.js');
const PORT=+process.env.PORT||8787,ORIGIN=process.env.ALLOW_ORIGIN||'*',PUMP=+process.env.PUMP_MS||350;
const TG_TOKEN=process.env.TG_TOKEN,TG_CHAT=process.env.TG_CHAT,ALERT_MIN=+process.env.ALERT_MIN||70;
const ALERT_TYPES=(process.env.ALERT_TYPES||'rf,eo,ou,dm,hl,tn,ac,mu').split(',');
const DATA=process.env.DATA_FILE||path.join(os.tmpdir(),'pp-scores.json');
const EPS=[['public','wss://api.derivws.com/trading/v1/options/ws/public'],['legacy','wss://ws.derivws.com/websockets/v3?app_id=1089']];
const FAM={rf:['CALL','PUT'],eo:['DIGITEVEN'],ou:['DIGITOVER'],dm:['DIGITDIFF'],hl:['HIGHER'],tn:['ONETOUCH'],ac:['ACCU'],mu:['MULTUP']};
const TN={rf:'Rise/Fall',eo:'Even/Odd',ou:'Over/Under',dm:'Digit Differs',hl:'Higher/Lower',tn:'Touch/No Touch',ac:'Accumulators',mu:'Multipliers'};
let ws,rid=1,cbs={},Q=[],syms=[],buf={},pip={},CAP={},LT={},LTV={},LTK=0,ei=0,connT=0,EP='',LM=Date.now(),retry=0,errs=[];
const MAXB=1500,t0=Date.now(),log=(...a)=>console.log(new Date().toISOString(),...a),err=m=>{errs.unshift(new Date().toISOString()+' '+m);errs.length=Math.min(errs.length,10);log('ERR',m)};
const norm=a=>(a||[]).map(s=>({symbol:s.symbol||s.underlying_symbol,name:s.display_name||s.underlying_symbol_name||s.symbol||s.underlying_symbol,market:s.market||s.market_type||'',mdn:s.market_display_name||'',sus:s.is_trading_suspended})).filter(s=>s.symbol&&!s.sus);
const isSyn=s=>/synthetic|derived/i.test(s.market+' '+s.mdn)||/^(R_\d|1HZ|CRASH|BOOM|JD\d|stpRNG|RDBEAR|RDBULL|WLD)/.test(s.symbol);
const nameOf=s=>(syms.find(x=>x.symbol===s)||{}).name||s,dec=v=>v>0&&v<1?Math.round(-Math.log10(v)):v;
/* ---- connection (paced queue, heartbeat, data watchdog, endpoint fallback) ---- */
function send(o,cb,hi){o.req_id=rid++;if(cb)cbs[o.req_id]=cb;hi?Q.unshift(o):Q.push(o)}
setInterval(()=>{if(ws&&ws.readyState===1&&Q.length)ws.send(JSON.stringify(Q.shift()))},PUMP);
function connect(){const [name,url]=EPS[ei%EPS.length];EP=name;let ok=0;const w=ws=new WebSocket(url);
 w.onopen=()=>{ok=1;retry=0;LM=connT=Date.now();Q=[];cbs={};log('connected',name);send({active_symbols:'brief'},onSyms,1)};
 w.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch(x){return}LM=Date.now();const f=cbs[m.req_id];if(f)try{f(m)}catch(x){err('js '+x.message)}};
 w.onclose=()=>{if(w!==ws)return;if(!ok)ei++;retry++;setTimeout(connect,Math.min(15000,600*2**Math.min(retry,5)))};w.onerror=()=>{}}
setInterval(()=>{if(!ws||ws.readyState!==1)return;const n=Date.now();
 if(n-LM>25000||(syms.length&&n-connT>20000&&LTK<connT&&(ei++,1))||(LTK>=connT&&n-LTK>30000)){try{ws.close()}catch(e){}return}
 ws.send(JSON.stringify({ping:1,req_id:rid++}))},6000);
function onSyms(m){if(m.error||!m.active_symbols){err('active_symbols '+(m.error&&m.error.message));ei++;try{ws.close()}catch(e){}return}
 syms=norm(m.active_symbols);const syn=syms.filter(isSyn).map(s=>s.symbol);
 Object.keys(FAM).forEach(k=>{if(k in CAP)return;CAP[k]=null;send({active_symbols:'brief',contract_type:FAM[k]},mm=>{if(mm.error||!mm.active_symbols)return;const l=norm(mm.active_symbols).map(s=>s.symbol);if(l.length)CAP[k]=new Set(l)},1)});
 syn.forEach(x=>{if(!buf[x])buf[x]=[]});tickAll(syn);syn.forEach(x=>hist(x,0));syn.forEach(x=>ltv(x))}
const mk=(s,t,p)=>({t,q:p,d:+p.toFixed(pip[s]).slice(-1)});
function feed(sym,m){if(!sym||!buf[sym])return;
 if(m.msg_type==='history'&&m.history){const P=m.history.prices||[],T=m.history.times||[];if(m.pip_size!=null)pip[sym]=dec(m.pip_size);if(pip[sym]==null)pip[sym]=Math.max(2,...P.slice(-50).map(p=>(String(p).split('.')[1]||'').length));
  const h=T.map((t,i)=>mk(sym,t,P[i])),lt=h.length?h[h.length-1].t:0;buf[sym]=h.concat(buf[sym].filter(x=>x.t>lt));return}
 if(m.msg_type==='tick'&&m.tick&&m.tick.quote!=null){const t=m.tick;LTK=Date.now();LT[sym]=LTK;if(t.pip_size!=null)pip[sym]=dec(t.pip_size);if(pip[sym]==null)pip[sym]=2;
  const x=mk(sym,typeof t.epoch==='number'?t.epoch:Math.floor(Date.now()/1000),+t.quote),b=buf[sym],l=b[b.length-1];if(l&&x.t<=l.t&&x.q===l.q)return;b.push(x);if(b.length>MAXB)b.shift()}}
function tickAll(list){let chk=0;send({ticks:list,subscribe:1},m=>{if(m.error){err('ticks(all) '+m.error.message);list.forEach(x=>tickOne(x,0));return}
 if(m.msg_type==='tick'&&!(m.tick&&m.tick.symbol)){if(!chk){chk=1;err('ticks carry no symbol, one stream per market');try{ws.send(JSON.stringify({forget_all:'ticks'}))}catch(e){}list.forEach(x=>tickOne(x,0))}return}
 feed(m.tick&&m.tick.symbol,m)},1)}
function tickOne(sym,n){send({ticks:sym,subscribe:1},m=>{if(m.error){err('ticks '+sym);if(n<3)setTimeout(()=>tickOne(sym,n+1),5000*2**n);return}feed(sym,m)})}
function hist(sym,n){send({ticks_history:sym,count:1000,end:'latest',style:'ticks'},m=>{if(m.error){err('history '+sym);if(n<4)setTimeout(()=>hist(sym,n+1),4000*2**n);return}feed(sym,m)})}
/* 1-month context: hourly candles (30 days) give the long-term trend vote, refreshed every 30 min */
function ltv(sym){send({ticks_history:sym,count:720,end:'latest',style:'candles',granularity:3600},m=>{if(m.error||!m.candles)return;const c=m.candles.map(x=>+x.close);if(c.length>60)LTV[sym]=c[c.length-1]>ema(c,50)[c.length-1]?1:-1});setTimeout(()=>ltv(sym),30*60000)}
/* ---- signals ---- */
const DEF={win:200,minc:55,dur:5,bar:4,bo:.8,ab:.05,mx:100,hz:'s'};
const scanSet=t=>{const c=CAP[t];return Object.keys(buf).filter(s=>buf[s].length>=40&&(!c||c.has(s)))};
function compute(type,P){const o=Object.assign({},DEF,P,{type});o.k=o.hz==='l'?4:1;const out=[],cand=[];let scanned=0,stale=0;
 scanSet(type).forEach(s=>{if(Date.now()-(LT[s]||0)>8000){stale++;return}o.ltv=o.hz==='l'?(LTV[s]||0):0;const r=evalSig(type,buf[s],o);scanned++;if(r){r.s=s;r.name=nameOf(s);cand.push(r);if(r.conf>=o.minc)out.push(r)}});
 out.sort((a,b)=>b.conf-a.conf);cand.sort((a,b)=>b.conf-a.conf);return{t:Date.now(),scanned,stale,signals:out,cand:cand.slice(0,5),updated:LTK}}
/* ---- 24/7 paper tracking (default settings) + alerts ---- */
let PEND=[],SC={},seen={},alerted={};try{SC=JSON.parse(fs.readFileSync(DATA,'utf8'))}catch(e){}
function settle(){const now=Date.now();PEND=PEND.filter(p=>{const tk=(buf[p.s]||[]).filter(x=>x.t>p.t0);if(tk.length<p.dur+1)return now-p.at<600000;const e=tk[0],x=tk[p.dur],seg=tk.slice(0,p.dur+1),A=p.act;let w;
 if(A.includes('RISE'))w=x.q>e.q;else if(A.includes('FALL'))w=x.q<e.q;else if(A==='EVEN')w=x.d%2===0;else if(A==='ODD')w=x.d%2===1;else if(A.startsWith('OVER'))w=x.d>+A.split(' ')[1];else if(A.startsWith('UNDER'))w=x.d<+A.split(' ')[1];else if(A.startsWith('DIFFERS'))w=x.d!==+A.split(' ')[1];else if(A==='HIGHER')w=x.q>e.q-p.off;else if(A==='LOWER')w=x.q<e.q+p.off;
 else if(A==='TOUCH'||A==='NO TOUCH'){const t=seg.some(y=>y.q>=e.q+p.off||y.q<=e.q-p.off);w=A==='TOUCH'?t:!t}
 else if(A==='ENTER ACCUMULATOR')w=seg.every((y,i)=>i===0||Math.abs(y.q-seg[i-1].q)/seg[i-1].q*100<p.ab);else return false;
 const k=p.type+'|'+p.s,v=SC[k]=SC[k]||{n:0,w:0,c:0};v.n++;v.w+=w?1:0;v.c+=p.conf;return false})}
async function tg(text){if(!TG_TOKEN||!TG_CHAT)return;try{await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:TG_CHAT,text})})}catch(e){err('telegram '+e.message)}}
function track(){settle();Object.keys(FAM).forEach(type=>{const r=compute(type,{});r.signals.forEach(g=>{const k=g.s+g.act+type,n=Date.now();if(!seen[k]||n-seen[k]>45000){seen[k]=n;const b=buf[g.s];PEND.push({s:g.s,type,act:g.act,conf:g.conf,t0:b[b.length-1].t,dur:DEF.dur,ab:DEF.ab,off:g.off,at:n});
  if(g.conf>=ALERT_MIN&&ALERT_TYPES.includes(type)&&(!alerted[k]||n-alerted[k]>120000)){alerted[k]=n;tg(`⚡ Profit Pulse\n${TN[type]} · ${g.name}\n${g.act}  (${g.conf.toFixed(0)}%)\n${g.note}\nDuration ${DEF.dur} ticks`)}}})})}
setInterval(()=>{try{track()}catch(e){err('track '+e.message)}},1000);
setInterval(()=>{try{fs.writeFileSync(DATA,JSON.stringify(SC))}catch(e){}},60000);
/* ---- HTTP API ---- */
const num=(q,k)=>q.has(k)&&q.get(k)!==''?+q.get(k):undefined;
function digits(){const u=new Set();['eo','ou','dm'].forEach(k=>CAP[k]&&CAP[k].forEach(x=>u.add(x)));return(u.size?[...u]:Object.keys(buf)).filter(s=>buf[s]&&buf[s].length>=20).map(s=>{const b=buf[s],w=b.slice(-1000),c=Array(10).fill(0);w.forEach(x=>c[x.d]++);return{s,name:nameOf(s),n:w.length,counts:c,last:b[b.length-1].d,recent:b.slice(-20).map(x=>x.d)}})}
function route(u){const q=u.searchParams;switch(u.pathname){
 case'/health':return{ok:true};
 case'/api/status':{const ready=Object.values(buf).filter(b=>b.length>=40).length;return{ok:true,endpoint:EP,uptime:Math.round((Date.now()-t0)/1000),markets:Object.keys(buf).length,ready,lastTickAgo:LTK?Math.round((Date.now()-LTK)/1000):null,contracts:Object.fromEntries(Object.keys(FAM).map(k=>[k,CAP[k]?CAP[k].size:null])),errors:errs.slice(0,5),telegram:!!(TG_TOKEN&&TG_CHAT)}}
 case'/api/signals':{const t=q.get('type')||'rf';if(!FAM[t])return{error:'bad type'};const P={};['win','minc','dur','bar','bo','ab','mx'].forEach(k=>{const v=num(q,k);if(v!==undefined&&isFinite(v))P[k]=v});if(q.get('hz')==='l')P.hz='l';return compute(t,P)}
 case'/api/digits':return{t:Date.now(),markets:digits()};
 case'/api/scores':return{rows:Object.entries(SC).map(([k,v])=>{const[t,s]=k.split('|');return[t,s,v.n,v.w,v.n?v.c/v.n:0]})};
 default:return null}}
http.createServer((req,res)=>{const h={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'*','Cache-Control':'no-store','Content-Type':'application/json'};
 if(req.method==='OPTIONS'){res.writeHead(204,h);return res.end()}
 try{const r=route(new URL(req.url,'http://x'));if(r===null){res.writeHead(404,h);return res.end('{"error":"not found"}')}res.writeHead(200,h);res.end(JSON.stringify(r))}catch(e){res.writeHead(500,h);res.end('{"error":"server"}')}
}).listen(PORT,()=>log('listening',PORT));
connect();
