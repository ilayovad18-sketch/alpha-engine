{
'use strict';
/* ====================================================================
   ALPHA ENGINE — app logic
   ==================================================================== */
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl=u=>/^https:\/\//.test(String(u||''))?String(u):'';
const LS={get(k,d){try{const v=localStorage.getItem('ae:'+k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem('ae:'+k,JSON.stringify(v))}catch(e){}}};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
let _q=false;
const fmt=(v,d=2)=>_q?'':v==null||!isFinite(v)?'—':Number(v).toLocaleString('en-US',{maximumFractionDigits:Math.abs(v)>=1000?0:d,minimumFractionDigits:Math.abs(v)>=1000?0:Math.min(d,2)});
const pct=v=>_q?'':v==null||!isFinite(v)?'—':(v>=0?'+':'')+fmt(v,2)+'%';
const money=(v,cur='₪')=>v==null||!isFinite(v)?'—':(v<0?'-':'')+cur+Math.abs(v).toLocaleString('en-US',{maximumFractionDigits:Math.abs(v)>=100?0:2});
const sgn=v=>v>0?1:v<0?-1:0;
const short=s=>s.replace('.TA','').replace('-USD','');
const mkOf=s=>s.endsWith('.TA')?'TA':/-USD$/.test(s)?'CR':'US';
const uid=()=>Math.random().toString(36).slice(2,10);

/* ---------------- config / state ---------------- */
const DEF_WL=['SPY','QQQ','AAPL','MSFT','NVDA','AMZN','GOOGL','META','TSLA','AMD','TA35.TA','TEVA.TA','LUMI.TA','POLI.TA','DSCT.TA','NICE.TA','ESLT.TA','ICL.TA','BEZQ.TA','BTC-USD','ETH-USD','SOL-USD'];
const DEF_CFG={v:4,uni:'wl',acct:100000,riskPct:1,wl:DEF_WL,pfs:[{id:'personal',name:'אישי',h:[]},{id:'business',name:'עסקי',h:[]}],pfSel:'personal',alerts:[],jf:{kw:'GRC, ציות, ניהול סיכונים, אבטחת מידע',area:'ashk',scope:'',ex:'',hy:true,only:false},pipe:{},skin:'engine',every:300,tf:'1d',sel:'NVDA'};
let CFG=Object.assign({},DEF_CFG,LS.get('cfg',{}));
const TF={'1m':['1m','1d','1M'],'5m':['5m','5d','5M'],'1h':['60m','1mo','1H'],'1d':['1d','1y','1D'],'1wk':['1wk','5y','1W'],'1mo':['1mo','10y','1MO']};
const TFK=Object.keys(TF);
const S={mk:'all',data:{},mtf:{},live:false,mcp:null,sample:null,db:null,scanning:false,timers:{},jobs:[],news:{g:[],y:[]},fx:null,pf:{},harness:null,cloud:null,view:'engine',angle:0,t0:performance.now()};
const seen=new Set(LS.get('seen',[]));

/* ---------------- colours from skin ---------------- */
let C={};
function readSkin(){const cs=getComputedStyle(document.documentElement);const g=k=>cs.getPropertyValue(k).trim();C={bg:g('--bg'),pn:g('--pn'),ln:g('--ln'),ln2:g('--ln2'),ink:g('--ink'),dim:g('--dim'),acc:g('--acc'),acc2:g('--acc2'),up:g('--up'),dn:g('--dn')}}
const rgba=(hex,a)=>{const h=hex.replace('#','');const n=parseInt(h.length===3?h.split('').map(x=>x+x).join(''):h,16);return `rgba(${n>>16&255},${n>>8&255},${n&255},${a})`};
const BRAND={engine:['ALPHA <b>//</b> ENGINE','ALL-WEATHER STRATEGY MUTATOR'],quant:['QUANT <b>//</b> TRADING SYSTEM','7 GROUPS · 30 METHODS · ONE VERDICT'],desk:['ALPHA ✳ <b>//</b> MARKET DESK','multi-method scanner · two-sided view']};
function applySkin(){document.documentElement.dataset.skin=CFG.skin;readSkin();const b=BRAND[CFG.skin]||BRAND.engine;$('#brand').innerHTML=b[0];$('.ttl .sub span:nth-child(2)').textContent='· '+b[1];$$('#skinSeg button').forEach(x=>x.setAttribute('aria-pressed',x.dataset.s===CFG.skin));const m=document.querySelector('meta[name=theme-color]');if(m)m.content=C.bg;drawAll()}

/* ---------------- persistence (db → localStorage) ---------------- */
let saveT=null,saving=false,saveAgain=false;
function save(){LS.set('cfg',CFG);clearTimeout(saveT);saveT=setTimeout(flush,1200)}
async function flush(){if(!S.db)return;if(saving){saveAgain=true;return}saving=true;try{await S.db.doc('cfg/main').set(JSON.parse(JSON.stringify(CFG)))}catch(e){hlog('RISK','db save failed: '+(e.code||e.message),'x')}saving=false;if(saveAgain){saveAgain=false;flush()}}

/* ---------------- logging ---------------- */
const HL=[];
function hlog(tag,msg,cls='',sub='',flag=''){HL.unshift({t:new Date(),tag,msg,cls,sub,flag});if(HL.length>220)HL.pop();renderLog()}
function renderLog(){const el=$('#hlog');if(!el)return;el.innerHTML=HL.slice(0,140).map(l=>`<div class="ln${l.flag==='hl'?' hl':''}"><span class="t">${l.t.toLocaleTimeString('en-GB',{hour12:false})}</span><span><span class="${l.cls==='x'?'x':l.cls==='k'?'k':'ac'}">${esc(l.tag)}</span> ${esc(l.msg)}${l.sub?`<small>└ ${esc(l.sub)}</small>`:''}</span><span class="${l.cls==='x'?'x':'k'}">${esc(l.flag==='hl'?'':l.flag)}</span></div>`).join('')}
let toastT=null;
function toast(msg){const t=$('#toast');t.textContent=msg;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>t.hidden=true,6000)}

/* ---------------- connectors ---------------- */
function dig(x,want,depth=0){
  if(depth>10||x==null)return null;
  if(typeof x==='string'){const t=x.trim();if(want==='html'&&/<html|<article|JobItem|job-card/i.test(t))return t;if(t[0]==='{'||t[0]==='['){try{return dig(JSON.parse(t),want,depth+1)}catch(e){}}return null}
  if(Array.isArray(x)){for(const i of x){const r=dig(i,want,depth+1);if(r)return r}return null}
  if(typeof x==='object'){if(want==='chart'){if(x.chart&&x.chart.result&&x.chart.result[0])return x.chart.result[0];if(x.meta&&x.indicators)return x}
    for(const k of Object.keys(x)){const r=dig(x[k],want,depth+1);if(r)return r}}
  return null}
function collectItems(x,out=[],depth=0){if(depth>12||x==null)return out;
  if(typeof x==='string'){const t=x.trim();if(t[0]==='{'||t[0]==='['){try{collectItems(JSON.parse(t),out,depth+1)}catch(e){}}else if(/<rss|<item>/i.test(t)){const d=new DOMParser().parseFromString(t,'text/xml');d.querySelectorAll('item').forEach(i=>out.push({title:i.querySelector('title')?.textContent||'',link:i.querySelector('link')?.textContent||'',time:Date.parse(i.querySelector('pubDate')?.textContent||'')||0}))}return out}
  if(Array.isArray(x)){x.forEach(i=>collectItems(i,out,depth+1));return out}
  if(typeof x==='object'){if(typeof x.title==='string'&&typeof x.link==='string'&&x.title.length>8){out.push({title:x.title,link:x.link,time:x.providerPublishTime?x.providerPublishTime*1000:(Date.parse(x.pubDate||'')||0),pub:x.publisher||'',tick:Array.isArray(x.relatedTickers)?x.relatedTickers.slice(0,3):[]});return out}
    Object.values(x).forEach(v=>collectItems(v,out,depth+1))}
  return out}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let inflight=0;const waitq=[];const CONC=4;const NET={ok:0,err:0,retry:0,ms:0};
async function slot(fn){if(inflight>=CONC)await new Promise(r=>waitq.push(r));inflight++;try{return await fn()}finally{inflight--;const n=waitq.shift();if(n)n()}}
async function zget(url,data){return slot(async()=>{let lastE;for(let a=0;a<2;a++){const t0=performance.now();try{const sig=typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(40000):undefined;
  const r=await S.mcp.callTool('Zapier','webhooks_by_zapier_get',{url,data:data||null,headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36','Accept-Language':'he-IL,he;q=0.9,en;q=0.8'},output_hint:'return the entire raw response unchanged, no filtering'},sig?{signal:sig}:undefined);
  NET.ok++;NET.ms=NET.ms*.8+(performance.now()-t0)*.2;return r&&('payload' in r)?r.payload:r}catch(e){lastE=e;if(a===0&&e&&(e.retryable||e.code==='cancelled')){NET.retry++;await sleep((e.retryAfterMs||900)+Math.random()*900);continue}NET.err++;throw e}}throw lastE})}
const errTxt=e=>({response_too_large:'response too large',not_in_manifest:'needs approval',approval_required:'needs approval',needs_reauth:'reconnect Zapier',server_not_connected:'Zapier not connected',server_unavailable:'Zapier busy',cancelled:'timeout'}[e&&e.code]||(e&&(e.message||e.code))||String(e)).toString().slice(0,80);
const BAD=new Set(LS.get('bad',[]));
async function fetchChart(sym,tf){
  const [interval,range]=TF[tf];
  if(!S.live)return simChart(sym,tf);
  let p;try{p=await zget('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(sym),{interval,range,includePrePost:'false'})}catch(e){throw e}
  const r=dig(p,'chart');if(!r){const err=JSON.stringify(p||'').slice(0,400);if(/Not Found|No data found|delisted/i.test(err)){BAD.add(sym);LS.set('bad',[...BAD])}throw new Error('no data')}
  const q=(r.indicators&&r.indicators.quote&&r.indicators.quote[0])||{};const ts=r.timestamp||[];const m=r.meta||{};
  const k=m.currency==='ILA'?0.01:1;const bars=[];const qa=[];
  for(let i=0;i<ts.length;i++){const c=q.close&&q.close[i];if(c==null||!(c>0))continue;let o=(q.open&&q.open[i])??c,h=(q.high&&q.high[i])??c,l=(q.low&&q.low[i])??c;if(!(o>0))o=c;h=Math.max(h,o,c);l=Math.min(l>0?l:c,o,c);bars.push({t:ts[i]*1000,o:o*k,h:h*k,l:l*k,c:c*k,v:(q.volume&&q.volume[i])||0})}
  if(bars.length<5)throw new Error('too few bars');
  for(let i=1;i<bars.length;i++){const ch=Math.abs(bars[i].c/bars[i-1].c-1);if(ch>(mkOf(sym)==='CR'?.45:.35)){qa.push('GAP '+new Date(bars[i].t).toISOString().slice(0,10));break}}
  const price=m.regularMarketPrice!=null?m.regularMarketPrice*k:bars.at(-1).c;
  if(Math.abs(price/bars.at(-1).c-1)<.2)bars.at(-1).c=price,bars.at(-1).h=Math.max(bars.at(-1).h,price),bars.at(-1).l=Math.min(bars.at(-1).l,price);
  const ccy=m.currency==='ILA'||m.currency==='ILS'?'ILS':(m.currency||'USD');const now=Date.now()/1000;const reg=m.currentTradingPeriod&&m.currentTradingPeriod.regular;
  const open=mkOf(sym)==='CR'?true:reg?now>=reg.start&&now<=reg.end:null;
  return {sym,tf,name:m.shortName||m.longName||sym,ccy,cur:ccy==='ILS'?'₪':ccy==='USD'?'$':ccy+' ',bars,price,prevDay:m.previousClose!=null?m.previousClose*k:(m.chartPreviousClose!=null&&tf!=='1d'?m.chartPreviousClose*k:null),live:true,at:Date.now(),lastBarAt:m.regularMarketTime?m.regularMarketTime*1000:bars.at(-1).t,open,qa,exch:m.exchangeName||''}}
/* ---- universes ---- */
const UNI={
  wl:{n:'רשימת המעקב',s:()=>CFG.wl},
  us:{n:'ארה״ב · 40 הגדולות',s:()=>['AAPL','MSFT','NVDA','AMZN','GOOGL','META','TSLA','AVGO','BRK-B','JPM','V','MA','UNH','XOM','LLY','JNJ','PG','HD','COST','NFLX','AMD','CRM','ORCL','ADBE','PEP','KO','WMT','BAC','CSCO','INTC','QCOM','TXN','AMAT','MU','PLTR','UBER','DIS','NKE','PYPL','SHOP']},
  ta:{n:'ת״א · מניות מובילות',s:()=>['TA35.TA','LUMI.TA','POLI.TA','DSCT.TA','MZTF.TA','FIBI.TA','TEVA.TA','NICE.TA','ESLT.TA','ICL.TA','BEZQ.TA','AZRG.TA','AMOT.TA','MLSR.TA','ALHE.TA','BIG.TA','ENLT.TA','NVMI.TA','TSEM.TA','CAMT.TA','OPCE.TA','ORL.TA','PHOE.TA','HARL.TA','CLIS.TA','MGDL.TA','SPEN.TA','DLEKG.TA','NWMD.TA','STRS.TA','SAE.TA','FTAL.TA','ENOG.TA','ELCO.TA']},
  cr:{n:'קריפטו · 10',s:()=>['BTC-USD','ETH-USD','SOL-USD','XRP-USD','BNB-USD','ADA-USD','DOGE-USD','AVAX-USD','LINK-USD','DOT-USD']},
  etf:{n:'מדדים וסקטורים',s:()=>['SPY','QQQ','IWM','DIA','XLK','XLF','XLE','XLV','XLI','XLY','XLP','XLU','SMH','GLD','SLV','TLT','USO','EEM','EFA','TA35.TA']},
  all:{n:'הכול',s:()=>[...new Set([...CFG.wl,...UNI.us.s(),...UNI.ta.s(),...UNI.cr.s(),...UNI.etf.s()])]}};
const BENCH=['SPY','TA35.TA','^VIX','BTC-USD'];
const scanSet=()=>[...new Set([...(UNI[CFG.uni||'wl']||UNI.wl).s(),...CFG.wl,...BENCH])].filter(s=>!BAD.has(s)||CFG.wl.includes(s));
/* ---- cache (instant start, offline view) ---- */
function saveCache(){try{const out={at:Date.now(),d:{}};Object.values(S.data).forEach(d=>{if(!d||!d.bars||!d.live)return;const b=d.bars.slice(-260);const r=v=>+v.toPrecision(7);out.d[d.sym]={n:d.name,ccy:d.ccy,cur:d.cur,pd:d.prevDay,p:d.price,at:d.at,o:d.open,t:b.map(x=>x.t),O:b.map(x=>r(x.o)),H:b.map(x=>r(x.h)),L:b.map(x=>r(x.l)),C:b.map(x=>r(x.c)),V:b.map(x=>x.v)}});localStorage.setItem('ae:cache:'+CFG.tf,JSON.stringify(out))}catch(e){}}
function loadCache(){try{const raw=localStorage.getItem('ae:cache:'+CFG.tf);if(!raw)return 0;const c=JSON.parse(raw);let n=0;Object.entries(c.d).forEach(([sym,x])=>{if(S.data[sym]&&S.data[sym].a)return;const bars=x.t.map((t,i)=>({t,o:x.O[i],h:x.H[i],l:x.L[i],c:x.C[i],v:x.V[i]}));const d={sym,tf:CFG.tf,name:x.n,ccy:x.ccy,cur:x.cur,bars,price:x.p,prevDay:x.pd,live:true,cached:true,at:x.at,open:x.o,qa:[]};try{d.a=analyze(d);S.data[sym]=d;n++}catch(e){}});return n}catch(e){return 0}}
const ageTxt=ms=>{const m=Math.round(ms/60000);return m<1?'now':m<60?m+'m':m<1440?Math.round(m/60)+'h':Math.round(m/1440)+'d'};
/* ---- regime, breadth, relative strength, pooled model accuracy ---- */
function computeMarket(){const ds=Object.values(S.data).filter(d=>d&&d.a&&d.tf===CFG.tf);const eq=ds.filter(d=>!/^\^/.test(d.sym)&&!['SPY','QQQ','IWM','DIA','TA35.TA'].includes(d.sym));
  const above=eq.filter(d=>d.a.above50).length,adv=eq.filter(d=>d.a.chg>0).length,dec=eq.filter(d=>d.a.chg<0).length;const breadth=eq.length?above/eq.length*100:null;
  const spy=S.data['SPY'],vix=S.data['^VIX'],ta=S.data['TA35.TA'];const vx=vix&&vix.a?vix.a.last:null;
  let reg='NEUTRAL',cls='ac';const spT=spy&&spy.a?spy.a.trend:null;
  if(spT==='UP'&&(vx==null||vx<20)&&(breadth==null||breadth>55)){reg='RISK-ON';cls='up'}else if(spT==='DOWN'||(vx!=null&&vx>25)||(breadth!=null&&breadth<40)){reg='RISK-OFF';cls='dn'}
  // relative strength vs benchmark (63 bars)
  ds.forEach(d=>{const bm=mkOf(d.sym)==='TA'?ta:mkOf(d.sym)==='CR'?S.data['BTC-USD']:spy;d.a.rs=bm&&bm.a&&bm!==d?d.a.ret63-bm.a.ret63:0});
  const rs=eq.map(d=>d.a.rs).sort((a,b)=>a-b);eq.forEach(d=>{d.a.rsPct=rs.length>1?rs.filter(x=>x<d.a.rs).length/(rs.length-1)*100:50});
  const pooled=calStats(eq.flatMap(d=>d.a.cal.pairs));
  S.mkt={breadth,adv,dec,vx,reg,cls,spT,pooled,n:eq.length};return S.mkt}
function renderRegime(){const m=S.mkt;if(!m)return;
  $('#kReg').innerHTML=`<span class="${m.cls}">${m.reg}</span>`;$('#kRegSub').textContent=`VIX ${m.vx!=null?fmt(m.vx,1):'—'} · breadth ${m.breadth!=null?fmt(m.breadth,0)+'%':'—'}`;
  const p=m.pooled;$('#kHit').innerHTML=p.longHit!=null?`<span class="${p.longHit>p.baseWin?'up':'dn'}">${fmt(p.longHit*100,1)}%</span>`:'—';$('#kHitSub').textContent=p.longN?`n=${p.longN.toLocaleString()} · base ${fmt(p.baseWin*100,0)}%`:'';
  $('#regStrip').innerHTML=[['REGIME',`<span class="${m.cls}">${m.reg}</span>`],['S&P TREND',m.spT||'—'],['VIX',m.vx!=null?fmt(m.vx,1):'—'],['BREADTH >SMA50',m.breadth!=null?fmt(m.breadth,0)+'%':'—'],['ADV / DEC',`<span class="up">${m.adv}</span> / <span class="dn">${m.dec}</span>`],['MODEL LONG HIT',p.longHit!=null?fmt(p.longHit*100,1)+'%':'—'],['MODEL SHORT HIT',p.shortHit!=null?fmt(p.shortHit*100,1)+'%':'—'],['SCORE↔RETURN CORR',fmt(p.corr,3)],['SAMPLES',p.n.toLocaleString()]].map(([k,v])=>`<div><span>${k}</span><b>${v}</b></div>`).join('')}
/* ---- calibration panel ---- */
function drawCal(){const [x,W,H]=cx('cCal');if(!x)return;const d=sel();const m=S.mkt;if(!d||!d.a)return noData(x,W,H);const own=d.a.cal,pool=m?m.pooled:null;
  const vals=[...own.bk.map(b=>b.mean),...(pool?pool.bk.map(b=>b.mean):[])].filter(v=>v!=null);const mx=Math.max(.5,...vals.map(Math.abs));const z=H/2+4,gw=(W-20)/5;
  x.strokeStyle=C.ln2;x.beginPath();x.moveTo(6,z);x.lineTo(W-6,z);x.stroke();
  BUCKETS.forEach((bn,k)=>{const bx=12+k*gw;const draw=(bk,off,col)=>{if(!bk||bk.mean==null)return;const h=bk.mean/mx*(H/2-26);x.fillStyle=col;x.fillRect(bx+off,h>0?z-h:z,gw*.36,Math.abs(h));x.fillStyle=C.ink;x.font=mono(9);x.textAlign='center';x.fillText((bk.mean>=0?'+':'')+fmt(bk.mean,2),bx+off+gw*.18,h>0?z-h-3:z-h+10)};
    draw(own.bk[k],0,k>=3?C.up:k<=1?C.dn:C.acc);if(pool)draw(pool.bk[k],gw*.4,rgba(C.ink,.35));
    x.fillStyle=C.dim;x.font=mono(9);x.textAlign='center';x.fillText(bn,bx+gw*.38,H-14);x.fillText('n='+own.bk[k].n,bx+gw*.38,H-3)});
  x.textAlign='left';x.fillStyle=C.dim;x.font=mono(9.5);x.fillText(`MEAN RETURN ${own.H} BARS AFTER SIGNAL · colour = ${short(d.sym)} · grey = all scanned`,6,11)}
function renderCalText(){const d=sel();if(!d||!d.a){$('#calTxt').innerHTML='';return}const c=d.a.cal,p=S.mkt&&S.mkt.pooled;const ok=c.longN>=15&&c.longMean!=null&&c.longMean>c.base&&c.corr>.03;
  const v=c.n<40?['מעט מדי נתונים להכרעה','ac']:ok?['לציון יש יתרון היסטורי בסימול הזה','up']:c.corr<-.03?['בסימול הזה הציון עבד הפוך – להיזהר','dn']:['אין יתרון מובהק בסימול הזה','ac'];
  $('#calTxt').innerHTML=`<div class="stat"><div>LONG HIT (≥58)<b class="${c.longHit>c.baseWin?'up':'dn'}">${c.longHit!=null?fmt(c.longHit*100,1)+'%':'—'}</b><span class="note">n=${c.longN} · base ${c.baseWin!=null?fmt(c.baseWin*100,0)+'%':'—'}</span></div><div>SHORT HIT (≤42)<b class="${c.shortHit>(1-c.baseWin)?'up':'dn'}">${c.shortHit!=null?fmt(c.shortHit*100,1)+'%':'—'}</b><span class="note">n=${c.shortN}</span></div><div>AVG AFTER LONG<b class="${c.longMean>=0?'up':'dn'}">${c.longMean!=null?pct(c.longMean):'—'}</b><span class="note">vs all bars ${pct(c.base)}</span></div><div>CORRELATION<b>${fmt(c.corr,3)}</b><span class="note">${p?'pooled '+fmt(p.corr,3):''}</span></div></div><p class="he ${v[1]}" style="margin:8px 0 0;font-weight:700">${v[0]}</p><p class="note he" style="margin:2px 0 0">הבדיקה מחשבת את הציון לכל נר בעבר (רק עם מידע שהיה ידוע אז) ובודקת מה קרה ${c.H} נרות אחר כך.</p>`}
/* ---- trade plans ---- */
function buildPlans(){const pool=S.mkt&&S.mkt.pooled;const out=[];Object.values(S.data).forEach(d=>{if(!d||!d.a||d.tf!==CFG.tf||/^\^/.test(d.sym))return;const a=d.a;if(Math.abs(a.sc-50)<12)return;const long=a.sc>=62;if(!long&&a.sc>38)return;const atr=a.atr,e=a.last;
  let stop,tgt;if(long){stop=a.sup&&a.sup.p>e-3*atr&&a.sup.p<e-.5*atr?a.sup.p-.25*atr:e-1.5*atr;tgt=a.res&&a.res.p>e+1.2*atr&&a.res.p<e+5*atr?a.res.p:e+3*atr}else{stop=a.res&&a.res.p<e+3*atr&&a.res.p>e+.5*atr?a.res.p+.25*atr:e+1.5*atr;tgt=a.sup&&a.sup.p<e-1.2*atr&&a.sup.p>e-5*atr?a.sup.p:e-3*atr}
  const risk=Math.abs(e-stop)/e*100,rew=Math.abs(tgt-e)/e*100,rr=rew/risk;if(rr<1)return;const c=a.cal;let P=long?c.longHit:c.shortHit,src='sym';const n=long?c.longN:c.shortN;if(P==null||n<15){P=pool?(long?pool.longHit:pool.shortHit):null;src='pool'}
  const ex=P!=null?P*rew-(1-P)*risk:null;const fxk=d.ccy==='USD'?(S.fx?S.fx.v:3.6):1;const acct=+CFG.acct||100000;const qty=Math.min(acct*(+CFG.riskPct||1)/100/(Math.abs(e-stop)*fxk),acct*.25/(e*fxk));const mtf=TFK.map(tf=>S.mtf[d.sym+'|'+tf]).filter(m=>m&&m.a);const conf=mtf.length?mtf.filter(m=>long?m.a.sc>=58:m.a.sc<=42).length+'/'+mtf.length:'—';
  out.push({d,long,e,stop,tgt,rr,risk,rew,P,src,n,ex,conf,qty})});out.sort((a,b)=>(b.ex??-99)-(a.ex??-99));S.plans=out;return out}
function renderPlans(){const P=buildPlans();$('#plMeta').textContent=`${P.length} setups · ${TF[CFG.tf][2]}`;
  $('#plans tbody').innerHTML=P.length?P.slice(0,14).map(p=>`<tr data-s="${esc(p.d.sym)}"><td><b>${esc(short(p.d.sym))}</b></td><td class="${p.long?'up':'dn'}">${p.long?'LONG':'SHORT'}</td><td><span class="sc" style="background:${scCol(p.d.a.sc)}">${p.d.a.sc}</span></td><td class="n">${fmt(p.e)}</td><td class="n dn">${fmt(p.stop)}</td><td class="n up">${fmt(p.tgt)}</td><td class="n">${fmt(p.rr,2)}</td><td class="n">${p.P!=null?fmt(p.P*100,0)+'%':'—'}<span class="dim">${p.src==='pool'?'*':''}</span></td><td class="n ${p.ex>=0?'up':'dn'}">${p.ex!=null?pct(p.ex):'—'}</td><td class="n">${fmt(p.qty,p.qty<10?2:0)}</td><td class="n">${p.conf}</td></tr>`).join(''):`<tr><td colspan="11" class="empty">אין כרגע הזדמנויות עם ציון קיצוני בטווח הזה.</td></tr>`}
function renderSurv(){const h=S.harness;if(!h){$('#surv tbody').innerHTML='';return}const rows=[...h.kept.slice(0,6),...(h.kept.length?[]:h.cands.slice().sort((a,b)=>b.test-a.test).slice(0,3))];
  $('#surv tbody').innerHTML=rows.map(k=>`<tr><td class="${k.kept?'up':'dn'}">${k.kept?'KEPT':'—'}</td><td>${esc(k.name)}</td><td class="n ${k.test>=0?'up':'dn'}">${pct(k.test)}</td><td class="n">${fmt(k.sharpe,2)}</td><td class="n">${fmt(k.sortino,2)}</td><td class="n">${fmt(k.pf,2)}</td><td class="n">${fmt(k.win,0)}%</td><td class="n dn">${fmt(k.dd,1)}%</td><td class="n">${k.foldsPos}/3</td><td class="n ${k.p<=.1?'up':''}">${fmt(k.p,2)}</td></tr>`).join('')}

const BASE={SPY:600,QQQ:520,AAPL:230,MSFT:430,NVDA:140,AMZN:200,GOOGL:180,META:600,TSLA:300,AMD:150,'TA35.TA':2600,'TEVA.TA':70,'LUMI.TA':45,'POLI.TA':55,'DSCT.TA':25,'NICE.TA':600,'ESLT.TA':1300,'ICL.TA':20,'BEZQ.TA':6,'BTC-USD':95000,'ETH-USD':3500,'SOL-USD':200,'ILS=X':3.6,'^VIX':16};
function rng(seed){let s=0;for(const ch of seed)s=(s*31+ch.charCodeAt(0))>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}
function simChart(sym,tf){const r=rng(sym+tf+Math.floor(Date.now()/60000));const n=260;const step={'1m':6e4,'5m':3e5,'1h':36e5,'1d':864e5,'1wk':6048e5,'1mo':2592e6}[tf];
  const vol={'1m':.0012,'5m':.0025,'1h':.005,'1d':.016,'1wk':.035,'1mo':.07}[tf]*(mkOf(sym)==='CR'?1.8:1);let p=BASE[sym]||20+r()*200;const drift=(r()-.47)*vol*.35;const bars=[];const now=Date.now();
  for(let i=0;i<n;i++){const o=p;const c=Math.max(.01,o*(1+drift+(r()-.5)*2*vol));bars.push({t:now-(n-i)*step,o,h:Math.max(o,c)*(1+r()*vol*.6),l:Math.min(o,c)*(1-r()*vol*.6),c,v:Math.round(1e5+r()*9e5)});p=c}
  return {sym,tf,name:sym,ccy:mkOf(sym)==='TA'?'ILS':'USD',cur:mkOf(sym)==='TA'?'₪':'$',bars,price:p,prevDay:bars.at(-2).c,live:false,at:Date.now()}}

/* ---------------- indicators ---------------- */
const sma=(a,n)=>{const o=Array(a.length).fill(null);let s=0;for(let i=0;i<a.length;i++){s+=a[i];if(i>=n)s-=a[i-n];if(i>=n-1)o[i]=s/n}return o};
const ema=(a,n)=>{const k=2/(n+1);const o=Array(a.length).fill(null);let e=null;for(let i=0;i<a.length;i++){const v=a[i];if(v==null)continue;e=e==null?v:v*k+e*(1-k);if(i>=n-1)o[i]=e}return o};
function rsiA(a,n=14){const o=Array(a.length).fill(null);let g=0,l=0;for(let i=1;i<a.length;i++){const d=a[i]-a[i-1],G=Math.max(d,0),L=Math.max(-d,0);if(i<=n){g+=G;l+=L;if(i===n){g/=n;l/=n;o[i]=l===0?100:100-100/(1+g/l)}}else{g=(g*(n-1)+G)/n;l=(l*(n-1)+L)/n;o[i]=l===0?100:100-100/(1+g/l)}}return o}
const hh=(b,i,n)=>{let m=-Infinity;for(let j=Math.max(0,i-n+1);j<=i;j++)m=Math.max(m,b[j].h);return m};
const ll=(b,i,n)=>{let m=Infinity;for(let j=Math.max(0,i-n+1);j<=i;j++)m=Math.min(m,b[j].l);return m};
function bollA(c,n=20,k=2){const m=sma(c,n);return c.map((_,i)=>{if(m[i]==null)return null;let s=0;for(let j=i-n+1;j<=i;j++)s+=(c[j]-m[i])**2;const sd=Math.sqrt(s/n);return {m:m[i],lo:m[i]-k*sd,hi:m[i]+k*sd,sd}})}
function atrA(b,n=14){const tr=b.map((x,i)=>i?Math.max(x.h-x.l,Math.abs(x.h-b[i-1].c),Math.abs(x.l-b[i-1].c)):x.h-x.l);const o=Array(b.length).fill(null);let a=null;for(let i=0;i<b.length;i++){if(i<n-1)continue;a=a==null?tr.slice(0,n).reduce((x,y)=>x+y,0)/n:(a*(n-1)+tr[i])/n;o[i]=a}return o}
function adxA(b,n=14){const L=b.length;const pdm=[0],mdm=[0],tr=[b[0].h-b[0].l];for(let i=1;i<L;i++){const up=b[i].h-b[i-1].h,dn=b[i-1].l-b[i].l;pdm.push(up>dn&&up>0?up:0);mdm.push(dn>up&&dn>0?dn:0);tr.push(Math.max(b[i].h-b[i].l,Math.abs(b[i].h-b[i-1].c),Math.abs(b[i].l-b[i-1].c)))}
  const w=a=>{const o=Array(L).fill(null);let s=0;for(let i=1;i<L;i++){if(i<=n){s+=a[i];if(i===n)o[i]=s}else{s=s-s/n+a[i];o[i]=s}}return o};const T=w(tr),P=w(pdm),M=w(mdm);
  const pdi=T.map((t,i)=>t?100*P[i]/t:null),mdi=T.map((t,i)=>t?100*M[i]/t:null);const dx=pdi.map((p,i)=>p==null||mdi[i]==null||(p+mdi[i])===0?null:100*Math.abs(p-mdi[i])/(p+mdi[i]));
  const adx=Array(L).fill(null);let a=null,cnt=0,s=0;for(let i=0;i<L;i++){if(dx[i]==null)continue;if(a==null){s+=dx[i];cnt++;if(cnt===n){a=s/n;adx[i]=a}}else{a=(a*(n-1)+dx[i])/n;adx[i]=a}}return {adx,pdi,mdi}}
function psarA(b){const o=Array(b.length).fill(null);if(b.length<3)return {v:o,up:[]};let up=b[1].c>=b[0].c,af=.02,ep=up?b[0].h:b[0].l,sar=up?b[0].l:b[0].h;const u=[];
  for(let i=1;i<b.length;i++){sar=sar+af*(ep-sar);if(up){sar=Math.min(sar,b[i-1].l,i>1?b[i-2].l:b[i-1].l);if(b[i].l<sar){up=false;sar=ep;ep=b[i].l;af=.02}else if(b[i].h>ep){ep=b[i].h;af=Math.min(.2,af+.02)}}
    else{sar=Math.max(sar,b[i-1].h,i>1?b[i-2].h:b[i-1].h);if(b[i].h>sar){up=true;sar=ep;ep=b[i].h;af=.02}else if(b[i].l<ep){ep=b[i].l;af=Math.min(.2,af+.02)}}o[i]=sar;u[i]=up}return {v:o,up:u}}
function ichiA(b){const L=b.length,t=[],k=[],sa=Array(L+26).fill(null),sb=Array(L+26).fill(null);for(let i=0;i<L;i++){t[i]=i>=8?(hh(b,i,9)+ll(b,i,9))/2:null;k[i]=i>=25?(hh(b,i,26)+ll(b,i,26))/2:null;if(t[i]!=null&&k[i]!=null)sa[i+26]=(t[i]+k[i])/2;if(i>=51)sb[i+26]=(hh(b,i,52)+ll(b,i,52))/2}return {t,k,sa,sb}}
function swings(b,w=3,from=0){const hi=[],lo=[];for(let i=Math.max(w,from);i<b.length-w;i++){let H=true,Lw=true;for(let j=i-w;j<=i+w;j++){if(b[j].h>b[i].h)H=false;if(b[j].l<b[i].l)Lw=false}if(H)hi.push({i,p:b[i].h});if(Lw)lo.push({i,p:b[i].l})}return {hi,lo}}
function patternsAt(b,i){const P=[];if(i<2)return P;const x=b[i],p=b[i-1],q=b[i-2];const body=Math.abs(x.c-x.o),rng=(x.h-x.l)||1e-9;const up=x.c>x.o,pu=p.c>p.o;
  const lw=Math.min(x.o,x.c)-x.l,uw=x.h-Math.max(x.o,x.c);
  if(body/rng<.1)P.push(['DOJI',0]);
  if(up&&!pu&&x.c>=p.o&&x.o<=p.c&&body>Math.abs(p.c-p.o))P.push(['BULL ENGULF',.6]);
  if(!up&&pu&&x.o>=p.c&&x.c<=p.o&&body>Math.abs(p.c-p.o))P.push(['BEAR ENGULF',-.6]);
  if(lw>2*body&&uw<body*.6&&body/rng>.08&&p.c<q.c)P.push(['HAMMER',.45]);
  if(uw>2*body&&lw<body*.6&&body/rng>.08&&p.c>q.c)P.push(['SHOOTING STAR',-.45]);
  const qb=Math.abs(q.c-q.o),pb=Math.abs(p.c-p.o);
  if(q.c<q.o&&pb<qb*.4&&up&&x.c>(q.o+q.c)/2)P.push(['MORNING STAR',.6]);
  if(q.c>q.o&&pb<qb*.4&&!up&&x.c<(q.o+q.c)/2)P.push(['EVENING STAR',-.6]);
  if(up&&pu&&q.c>q.o&&x.c>p.c&&p.c>q.c)P.push(['3 SOLDIERS',.45]);
  if(!up&&!pu&&q.c<q.o&&x.c<p.c&&p.c<q.c)P.push(['3 CROWS',-.45]);
  return P}

/* ---------------- full multi-method analysis (unified per-bar engine) ---------------- */
const GROUPS=[['trend','TREND CTA','מגמה'],['mom','MOMENTUM','מומנטום'],['mr','MEAN REVERT','חזרה לממוצע'],['brk','BREAKOUT','פריצה'],['vol','VOLUME FLOW','נפח וזרימה'],['lvl','LEVELS','רמות'],['pat','PATTERNS · RISK','תבניות וסיכון']];
const GW={trend:1.3,mom:1.1,mr:.8,brk:1,vol:.9,lvl:.8,pat:.8};
const HZ={'1m':15,'5m':12,'1h':8,'1d':10,'1wk':6,'1mo':3};
const bucketOf=s=>s<=30?0:s<=42?1:s<58?2:s<70?3:4;
const BUCKETS=['≤30','31–42','43–57','58–69','≥70'];
function rollHL(b,n){const H=new Array(b.length),Lo=new Array(b.length);for(let i=0;i<b.length;i++){let h=-Infinity,l=Infinity;for(let j=Math.max(0,i-n+1);j<=i;j++){if(b[j].h>h)h=b[j].h;if(b[j].l<l)l=b[j].l}H[i]=h;Lo[i]=l}return [H,Lo]}
function calStats(pairs){const B=[0,1,2,3,4].map(()=>[]);let sx=0,sy=0,sxx=0,syy=0,sxy=0;pairs.forEach(([s,f])=>{B[bucketOf(s)].push(f);sx+=s;sy+=f;sxx+=s*s;syy+=f*f;sxy+=s*f});const n=pairs.length;
  const corr=n>10?(n*sxy-sx*sy)/Math.sqrt(Math.max(1e-12,(n*sxx-sx*sx)*(n*syy-sy*sy))):0;const base=n?sy/n:0;
  const bk=B.map(a=>({n:a.length,mean:a.length?a.reduce((x,y)=>x+y,0)/a.length:null,win:a.length?a.filter(x=>x>0).length/a.length:null}));
  const L=[...B[3],...B[4]],S=[...B[0],...B[1]];
  return {n,corr,base,bk,longN:L.length,longHit:L.length?L.filter(x=>x>0).length/L.length:null,longMean:L.length?L.reduce((x,y)=>x+y,0)/L.length:null,shortN:S.length,shortHit:S.length?S.filter(x=>x<0).length/S.length:null,shortMean:S.length?S.reduce((x,y)=>x+y,0)/S.length:null,baseWin:n?pairs.filter(p=>p[1]>0).length/n:null}}
function analyze(d){
  const b=d.bars,c=b.map(x=>x.c),L=c.length,i=L-1,last=c[i];
  const e20=ema(c,20),s50=sma(c,Math.min(50,L-1)),s200=L>210?sma(c,200):null,R=rsiA(c);
  const e12=ema(c,12),e26=ema(c,26);const macd=c.map((_,j)=>e12[j]!=null&&e26[j]!=null?e12[j]-e26[j]:null);const sig=ema(macd.map(v=>v??0),9);const hist=macd.map((m,j)=>m!=null&&j>=34?m-sig[j]:null);
  const BB=bollA(c),A=atrA(b),D=adxA(b),PS=psarA(b),IC=ichiA(b);
  const [H14,L14]=rollHL(b,14),[H20,L20]=rollHL(b,20),[H120,L120]=rollHL(b,120);
  const K=c.map((v,j)=>H14[j]===L14[j]?50:(v-L14[j])/(H14[j]-L14[j])*100),Dk=sma(K,3);
  const tp=b.map(x=>(x.h+x.l+x.c)/3),tpm=sma(tp,20);const cci=tp.map((v,j)=>{if(tpm[j]==null)return null;let md=0;for(let k=j-19;k<=j;k++)md+=Math.abs(tp[k]-tpm[j]);md/=20;return md?(v-tpm[j])/(.015*md):0});
  const hasV=b.slice(-30).filter(x=>x.v>0).length>20;
  let o=0;const obv=b.map((x,j)=>(o+=j?(x.c>b[j-1].c?x.v:x.c<b[j-1].c?-x.v:0):0));
  const mfi=b.map((_,j)=>{if(j<15)return null;let p=0,n=0;for(let k=j-13;k<=j;k++){if(tp[k]>tp[k-1])p+=tp[k]*b[k].v;else n+=tp[k]*b[k].v}return n?100-100/(1+p/n):100});
  const cpv=[],cv=[];let a1=0,a2=0;b.forEach((x,j)=>{a1+=tp[j]*x.v;a2+=x.v;cpv[j]=a1;cv[j]=a2});const vwap=j=>{const k=Math.max(0,j-49);const pv=cpv[j]-(k?cpv[k-1]:0),vv=cv[j]-(k?cv[k-1]:0);return vv?pv/vv:c[j]};
  const vavg=sma(b.map(x=>x.v),20);
  const bw=BB.map(x=>x?(x.hi-x.lo)/x.m:null);const bwRank=j=>{let n=0,t=0;for(let k=Math.max(0,j-119);k<=j;k++){if(bw[k]==null)continue;t++;if(bw[k]<bw[j])n++}return t?n/t:.5};
  const aAvg=A.map((_,j)=>{let s=0,n=0;for(let k=Math.max(0,j-59);k<=j;k++)if(A[k]!=null){s+=A[k];n++}return n>=20?s/n:null});
  const cmax=c.map((_,j)=>{let m=-Infinity;for(let k=Math.max(0,j-119);k<=j;k++)if(c[k]>m)m=c[k];return m});
  const MD=[
   ['trend','EMA20 / SMA50 stack','מחיר מול ממוצעים',j=>e20[j]==null||s50[j]==null?null:[(c[j]>e20[j]?.4:-.4)+(e20[j]>s50[j]?.5:-.5),`${fmt(e20[j])} / ${fmt(s50[j])}`]],
   s200?['trend','SMA50 / SMA200','צלב זהב/מוות',j=>s200[j]==null||s50[j]==null?null:[s50[j]>s200[j]?.6:-.6,s50[j]>s200[j]?'golden':'death']]:null,
   ['trend','ADX / DMI','עוצמת מגמה',j=>D.adx[j]==null?null:[sgn(D.pdi[j]-D.mdi[j])*clamp(D.adx[j]/40,0,1),`ADX ${fmt(D.adx[j],0)} +DI ${fmt(D.pdi[j],0)} -DI ${fmt(D.mdi[j],0)}`]],
   ['trend','Parabolic SAR','SAR',j=>PS.v[j]==null?null:[PS.up[j]?.6:-.6,`${PS.up[j]?'below':'above'} ${fmt(PS.v[j])}`]],
   ['trend','Ichimoku cloud','ענן איצ׳ימוקו',j=>{const sa=IC.sa[j],sb=IC.sb[j];if(sa==null||sb==null||IC.t[j]==null||IC.k[j]==null)return null;const top=Math.max(sa,sb),bot=Math.min(sa,sb);return [(c[j]>top?.7:c[j]<bot?-.7:0)+(IC.t[j]>IC.k[j]?.3:-.3),c[j]>top?'above cloud':c[j]<bot?'below cloud':'in cloud']}],
   ['mom','RSI 14','RSI',j=>R[j]==null?null:[R[j]>75?-.6:R[j]>60?.5:R[j]>50?.25:R[j]<25?.5:R[j]<40?-.5:-.2,fmt(R[j],1)]],
   ['mom','MACD 12/26/9','MACD',j=>hist[j]==null||hist[j-1]==null?null:[(hist[j]>0?.5:-.5)+(hist[j]>hist[j-1]?.3:-.3),`hist ${fmt(hist[j],3)}`]],
   ['mom','Stochastic 14/3','סטוכסטי',j=>Dk[j]==null||j<16?null:[K[j]>80?-.5:K[j]<20?(K[j]>Dk[j]?.6:.2):sgn(K[j]-Dk[j])*.35,`%K ${fmt(K[j],0)} %D ${fmt(Dk[j],0)}`]],
   ['mom','CCI 20','CCI',j=>cci[j]==null?null:[cci[j]>100?.5:cci[j]<-100?-.5:cci[j]/200,fmt(cci[j],0)]],
   ['mom','Williams %R','וויליאמס',j=>{if(j<13)return null;const wr=H14[j]===L14[j]?-50:(H14[j]-c[j])/(H14[j]-L14[j])*-100;return [wr>-20?-.35:wr<-80?.35:wr>-50?.2:-.2,fmt(wr,0)]}],
   ['mom','ROC 12','קצב שינוי',j=>j<12?null:[clamp((c[j]/c[j-12]-1)*100/8,-1,1),pct((c[j]/c[j-12]-1)*100)]],
   ['mr','Bollinger %B','בולינגר',j=>{const x=BB[j];if(!x)return null;const pb=(c[j]-x.lo)/((x.hi-x.lo)||1);return [(.5-pb)*1.2,fmt(pb,2)]}],
   ['mr','Z-score vs EMA20','סטייה מהממוצע',j=>{if(e20[j]==null||!BB[j])return null;const z=(c[j]-e20[j])/(BB[j].sd||A[j]||1);return [clamp(-z/2.5,-1,1),fmt(z,2)]}],
   ['mr','RSI divergence','דיברגנס',j=>{if(j<35||R[j]==null)return null;let ph=-Infinity,phi=0,pl=Infinity,pli=0;for(let k=j-30;k<j-3;k++){if(c[k]>ph){ph=c[k];phi=k}if(c[k]<pl){pl=c[k];pli=k}}if(R[phi]==null||R[pli]==null)return [0,'none'];if(c[j]>ph&&R[j]<R[phi])return [-.55,'bearish div'];if(c[j]<pl&&R[j]>R[pli])return [.55,'bullish div'];return [0,'none']}],
   ['brk','Donchian 20','דונצ׳יאן',j=>{if(j<21)return null;const h=H20[j-1],l=L20[j-1];return [c[j]>=h?.8:c[j]<=l?-.8:((c[j]-(h+l)/2)/((h-l)||1))*1.2,`${fmt(l)} – ${fmt(h)}`]}],
   ['brk','Squeeze → break','כיווץ',j=>{if(bw[j]==null||e20[j]==null)return null;const r=bwRank(j);return [r<.15?0:r>.8?sgn(c[j]-e20[j])*.5:sgn(c[j]-e20[j])*.2,r<.15?'SQUEEZE':`bw pct ${fmt(r*100,0)}`]}],
   ['brk','Range expansion','הרחבת טווח',j=>{if(!A[j])return null;const r=(b[j].h-b[j].l)/A[j];return [r>1.6?sgn(b[j].c-b[j].o)*.6:0,`${fmt(r,2)}× ATR`]}],
   hasV?['vol','OBV trend','OBV',j=>{if(j<20)return null;const sl=obv[j]-obv[j-20],ps=c[j]-c[j-20];return [sgn(sl)*.5+(sgn(sl)!==sgn(ps)?sgn(sl)*.2:0),sgn(sl)>0?'accumulation':'distribution']}]:null,
   hasV?['vol','MFI 14','MFI',j=>mfi[j]==null?null:[mfi[j]>80?-.5:mfi[j]<20?.5:(mfi[j]-50)/60,fmt(mfi[j],0)]]:null,
   hasV?['vol','VWAP (50)','VWAP',j=>{if(j<20)return null;const v=vwap(j);return [c[j]>v?.5:-.5,fmt(v)]}]:null,
   hasV?['vol','Volume spike','קפיצת נפח',j=>{if(!vavg[j-1])return null;const r=b[j].v/vavg[j-1];return [r>1.8?sgn(b[j].c-b[j].o)*.6:0,`${fmt(r,2)}× avg`]}]:null,
   ['lvl','Pivot points','פיבוט',j=>{if(j<1)return null;const p=b[j-1];const P=(p.h+p.l+p.c)/3;return [c[j]>P?.3:-.3,`S1 ${fmt(2*P-p.h)} P ${fmt(P)} R1 ${fmt(2*P-p.l)}`]}],
   ['lvl','Fibonacci position','פיבונאצ׳י',j=>{if(j<30)return null;const pos=(c[j]-L120[j])/((H120[j]-L120[j])||1);return [pos>.618?.3:pos<.382?-.3:0,`${fmt(pos*100,0)}% of range`]}],
   ['pat','Candlestick patterns','תבניות נרות',j=>{const P=patternsAt(b,j);return [P.reduce((s,p)=>s+p[1],0),P.map(p=>p[0]).join(', ')||'none']}],
   ['pat','Drawdown gate','ירידה מהשיא',j=>{const dd=c[j]/cmax[j]-1;return [dd<-.2?-.5:dd<-.1?-.25:.2,pct(dd*100)]}],
   ['pat','Volatility regime','משטר תנודתיות',j=>{if(!A[j]||!aAvg[j])return null;const r=A[j]/aAvg[j];return [r>1.4?-.4:r<.8?.2:0,`${fmt(r,2)}× normal`]}]
  ].filter(Boolean);
  const warm=Math.min(40,Math.max(20,Math.floor(L/4)));
  const scoreAt=j=>{const sums={},cnt={};for(const [g,,,f] of MD){const r=f(j);if(!r)continue;sums[g]=(sums[g]||0)+clamp(r[0],-1,1);cnt[g]=(cnt[g]||0)+1}let ws=0,wt=0;for(const [k] of GROUPS){if(!cnt[k])continue;ws+=sums[k]/cnt[k]*GW[k];wt+=GW[k]}return wt?Math.round(clamp(50+50*ws/wt*1.6,0,100)):null};
  const scs=new Array(L).fill(null);_q=true;try{for(let j=warm;j<L;j++)scs[j]=scoreAt(j)}finally{_q=false}
  // per-method detail at the last bar
  const M=MD.map(([g,name,he,f])=>{const r=f(i);return r?{g,name,he,vote:clamp(r[0],-1,1),val:r[1]}:null}).filter(Boolean);
  const atr=A[i]||last*.01;
  const sw=swings(b,3,Math.max(0,L-160));const lv=[...sw.hi,...sw.lo].map(x=>x.p).sort((x,y)=>x-y);const cl=[];lv.forEach(p=>{const g=cl.find(g=>Math.abs(g.p-p)<atr*.6);if(g){g.p=(g.p*g.n+p)/(g.n+1);g.n++}else cl.push({p,n:1})});
  const sup=cl.filter(x=>x.p<last).sort((x,y)=>y.p-x.p)[0],res=cl.filter(x=>x.p>last).sort((x,y)=>x.p-y.p)[0];
  {const s=sup?sup.p:L120[i],r=res?res.p:H120[i];const q=(last-s)/((r-s)||1);M.push({g:'lvl',name:'Support / resistance',he:'תמיכה/התנגדות',vote:q<.25?.45:q>.75?-.45:0,val:`S ${fmt(s)} · R ${fmt(r)}`,info:true})}
  const G={};GROUPS.forEach(([k])=>{const ms=M.filter(m=>m.g===k&&!m.info);const v=ms.length?ms.reduce((s,m)=>s+m.vote,0)/ms.length:0;const agree=ms.length?ms.filter(m=>sgn(m.vote)===sgn(v)&&m.vote!==0).length/ms.length:0;G[k]={v,agree,n:ms.length,locked:Math.abs(v)>=.3&&agree>=.6}});
  const sc=scs[i]??50;
  const verdict=sc>=70?['STRONG LONG','up']:sc>=58?['LONG','up']:sc>42?['NEUTRAL','ac']:sc>30?['SHORT','dn']:['STRONG SHORT','dn'];
  const chg=(last/(d.tf==='1d'||!d.prevDay?c[i-1]:d.prevDay)-1)*100;
  // calibration: does the score predict the next H bars on THIS symbol?
  const Hh=HZ[d.tf]||10;const pairs=[];for(let j=warm;j<L-Hh;j++){if(scs[j]==null)continue;pairs.push([scs[j],(c[j+Hh]/c[j]-1)*100])}
  const cal=Object.assign(calStats(pairs),{H:Hh,pairs});
  const win=Math.min(L,120);const hi=H120[i],lo=L120[i];
  const fib=[0,.236,.382,.5,.618,.786,1].map(f=>({f,p:hi-(hi-lo)*f}));
  return {M,G,sc,scs,cal,verdict,last,chg,r:R[i],atr,atrp:atr/last*100,e20,s50,R,BB,IC,PS,sup,res,fib,hi,lo,pos:(last-lo)/((hi-lo)||1),ddNow:last/cmax[i]-1,hist:hist[i]||0,
    trend:last>e20[i]&&e20[i]>s50[i]?'UP':last<e20[i]&&e20[i]<s50[i]?'DOWN':'MIXED',bull:M.filter(m=>!m.info&&m.vote>.1).length,bear:M.filter(m=>!m.info&&m.vote<-.1).length,
    ret63:L>63?(last/c[i-63]-1)*100:(last/c[0]-1)*100,above50:last>s50[i]}}

const scCol=s=>s>=70?C.up:s>=58?rgba(C.up,.75):s>42?C.acc:s>30?rgba(C.dn,.75):C.dn;
const voteCol=v=>v>0?rgba(C.up,clamp(.18+Math.abs(v)*.8,0,1)):v<0?rgba(C.dn,clamp(.18+Math.abs(v)*.8,0,1)):rgba(C.dim,.25);

/* ---------------- canvas helpers ---------------- */
function cx(id){const cv=document.getElementById(id);if(!cv)return [null,0,0];const r=cv.getBoundingClientRect();if(r.width<20||r.height<20)return [null,0,0];const dpr=Math.min(2,window.devicePixelRatio||1);if(cv.width!==Math.round(r.width*dpr)||cv.height!==Math.round(r.height*dpr)){cv.width=Math.round(r.width*dpr);cv.height=Math.round(r.height*dpr)}const x=cv.getContext('2d');x.setTransform(dpr,0,0,dpr,0,0);x.clearRect(0,0,r.width,r.height);return [x,r.width,r.height]}
function path(x,pts){x.beginPath();let s=false;for(const [a,b] of pts){if(a==null||b==null||!isFinite(b)){s=false;continue}s?x.lineTo(a,b):(x.moveTo(a,b),s=true)}}
const mono=s=>`${s}px JetBrains Mono, monospace`;
function noData(x,W,H,t='waiting for scan…'){x.fillStyle=C.dim;x.font=mono(12);x.textAlign='center';x.fillText(t,W/2,H/2)}

/* ================= ENGINE VIEW ================= */
const visSyms=()=>scanSet().filter(s=>S.mk==='all'||mkOf(s)===S.mk);
const sel=()=>S.data[CFG.sel];
function renderCards(){const d=sel();const a=d&&d.a;$('#cards').innerHTML=GROUPS.map(([k,n],j)=>{const g=a?a.G[k]:null;const lock=g&&g.locked;const bear=g&&g.v<0;
  return `<button class="card${lock?'':' scan'}${bear&&lock?' bear':''}" data-g="${k}" title="${esc(GROUPS[j][2])}"><div class="t1"><span>0${j+1}</span><span>${g?(lock?'LOCKED ✓':'SCANNING '+fmt(g.agree*100,0)+'%'):'QUEUED'}</span></div><b>${n}</b><div class="m"><i style="width:${g?fmt(Math.abs(g.v)*100,0):0}%"></i></div></button>`}).join('');
  const locked=a?GROUPS.filter(([k])=>a.G[k].locked).length:0;$('#kSurv').textContent=locked;$('#fLock').textContent=locked+'/7';
  $('#kSurvBars').innerHTML=GROUPS.map(([k])=>`<i style="height:${a?4+Math.abs(a.G[k].v)*8:3}px;opacity:${a&&a.G[k].locked?1:.35}"></i>`).join('')}
let LSORT={k:'sc',dir:-1};
function renderLadder(){const f=($('#ladQ')&&$('#ladQ').value||'').trim().toUpperCase();const onlySig=$('#ladSig')&&$('#ladSig').checked;
  let rows=visSyms().map(s=>S.data[s]).filter(Boolean).filter(d=>!f||d.sym.includes(f)||String(d.name||'').toUpperCase().includes(f)).filter(d=>!onlySig||(d.a&&Math.abs(d.a.sc-50)>=12));
  const key=d=>{if(!d.a)return LSORT.k==='sym'?d.sym:-1e9;const a=d.a;return {sc:a.sc,sym:d.sym,chg:a.chg,r:a.r,rs:a.rsPct??0,hit:a.cal.longHit??0}[LSORT.k]};
  rows.sort((p,q)=>{const a=key(p),b=key(q);return (typeof a==='string'?String(a).localeCompare(String(b)):a-b)*LSORT.dir});
  $('#ladTf').textContent=TF[CFG.tf][2];$$('#ladder th[data-sort]').forEach(th=>th.classList.toggle('on',th.dataset.sort===LSORT.k));
  $('#ladder tbody').innerHTML=rows.slice(0,150).map(d=>{if(!d.a)return `<tr data-s="${esc(d.sym)}"><td><span class="sc" style="background:${C.ln2};color:${C.dim}">··</span></td><td>${esc(d.sym)}</td><td colspan="9" class="dim">${esc(d.err||'loading')}</td></tr>`;const a=d.a;const age=Date.now()-(d.at||Date.now());
    return `<tr data-s="${esc(d.sym)}" class="${d.sym===CFG.sel?'sel':''}"><td><span class="sc" style="background:${scCol(a.sc)}">${a.sc}</span></td><td><b>${esc(short(d.sym))}</b> <span class="dim">${esc(mkOf(d.sym))}</span></td><td class="${a.verdict[1]}">${a.verdict[0]}</td><td class="n">${esc(d.cur)}${fmt(a.last)}</td><td class="n ${a.chg>=0?'up':'dn'}">${pct(a.chg)}</td><td class="n">${fmt(a.r,0)}</td><td class="n ${a.rsPct>=70?'up':a.rsPct<=30?'dn':''}">${a.rsPct!=null?fmt(a.rsPct,0):'—'}</td><td class="n ${a.cal.longHit>a.cal.baseWin?'up':''}" title="n=${a.cal.longN}">${a.cal.longHit!=null&&a.cal.longN>=8?fmt(a.cal.longHit*100,0)+'%':'—'}</td><td><span class="up">${a.bull}▲</span> <span class="dn">${a.bear}▼</span></td><td>${spark(d.bars.slice(-40).map(x=>x.c))}</td><td class="dim">${d.cached?'⟲ ':d.open?'<span class="up">●</span> ':d.open===false?'○ ':''}${ageTxt(age)}${d.qa&&d.qa.length?` <span class="dn" title="${esc(d.qa.join(', '))}">⚠</span>`:''}</td></tr>`}).join('')}
function spark(c,w=84,h=20){if(c.length<2)return '';const mn=Math.min(...c),mx=Math.max(...c);const pts=c.map((v,i)=>`${(i/(c.length-1)*w).toFixed(1)},${(h-2-(v-mn)/((mx-mn)||1)*(h-4)).toFixed(1)}`).join(' ');return `<svg width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${c.at(-1)>=c[0]?C.up:C.dn}" stroke-width="1.3"/></svg>`}
function renderKpis(){const set=scanSet();const all=set.map(s=>S.data[s]).filter(d=>d&&d.a);$('#kScan').textContent=all.length;$('#kTot').textContent=set.length;
  $('#kScanBars').innerHTML=all.slice(0,24).map(d=>`<i style="height:${3+d.a.sc/100*9}px"></i>`).join('');
  const btc=S.data['BTC-USD'];if(btc&&btc.a){const c=btc.bars.map(x=>x.c);const n=Math.min(c.length-1,CFG.tf==='1d'?30:c.length-1);const ch=(c.at(-1)/c.at(-1-n)-1)*100;const reg=ch<-10?['CRASH','dn']:ch>10?['BULL','up']:['RANGE','ac'];$('#kBtc').innerHTML=`<span class="${ch>=0?'up':'dn'}">${pct(ch)}</span><span class="regime ${reg[1]}">${reg[0]}</span>`}
  const tape=set.slice(0,40).map(s=>S.data[s]).filter(d=>d&&d.a).map(d=>`<span><b>${esc(short(d.sym))}</b> ${esc(d.cur)}${fmt(d.a.last)} <span class="${d.a.chg>=0?'up':'dn'}">${d.a.chg>=0?'▲':'▼'}${fmt(Math.abs(d.a.chg),2)}%</span> <span class="dim">· ${d.a.sc}</span></span>`).join('');if(tape)$('#tape').innerHTML=tape+tape;
  const d=sel();if(d&&d.bars){const c=d.bars.slice(-30).map(x=>x.c);const mn=Math.min(...c),mx=Math.max(...c);$('#hdrSpark').setAttribute('points',c.map((v,i)=>`${(i/29*54).toFixed(1)},${(11-(v-mn)/((mx-mn)||1)*10).toFixed(1)}`).join(' '))}}

/* ---- harness: strategy mutation tournament ---- */
function runHarness(d){if(!d||!d.bars||d.bars.length<60||!d.a)return null;const b=d.bars,c=b.map(x=>x.c),L=c.length,split=Math.floor(L*.65),cost=.0015;
  const cache={};const S_=n=>cache['s'+n]||(cache['s'+n]=sma(c,n));const R=rsiA(c);const BB=bollA(c);const e12=ema(c,12),e26=ema(c,26);const mac=c.map((_,j)=>e12[j]!=null&&e26[j]!=null?e12[j]-e26[j]:0);const sg=ema(mac,9);const scs=d.a.scs;
  const [H20]=rollHL(b,20);const cands=[];let id=100;
  [5,8,10,13,20].forEach(f=>[20,30,50,100].forEach(s=>{if(f<s&&s<L/2)cands.push({id:id++,name:`SMA ${f}/${s} trend`,fam:'sma',f,s,fn:(j,p)=>S_(f)[j]!=null&&S_(s)[j]!=null?(S_(f)[j]>S_(s)[j]?1:0):p})}));
  [[25,50],[30,55],[30,65],[35,60]].forEach(([lo,hi])=>cands.push({id:id++,name:`RSI ${lo}/${hi} bounce`,fam:'rsi',fn:(j,p)=>R[j]==null?p:(!p&&R[j]<lo?1:p&&R[j]>hi?0:p)}));
  [10,20,55].forEach(n=>{if(n<L/3)cands.push({id:id++,name:`Breakout ${n}/${Math.round(n/2)}`,fam:'brk',fn:(j,p)=>j<n?p:(!p&&c[j]>hh(b,j-1,n)?1:p&&c[j]<ll(b,j-1,Math.round(n/2))?0:p)})});
  cands.push({id:id++,name:'MACD signal cross',fam:'macd',fn:(j)=>mac[j]>sg[j]?1:0});
  cands.push({id:id++,name:'Bollinger fade',fam:'bb',fn:(j,p)=>!BB[j]?p:(!p&&c[j]<BB[j].lo?1:p&&c[j]>BB[j].m?0:p)});
  cands.push({id:id++,name:'Trend + flat filter',fam:'tf',fn:(j,p)=>{const a=S_(20)[j],z=S_(50)[j];if(a==null||z==null)return p;return a>z&&Math.abs(a/z-1)>.01?1:a<z?0:p}});
  cands.push({id:id++,name:'Momentum 20 > 0',fam:'mom',fn:(j,p)=>j<20?p:(c[j]/c[j-20]>1?1:0)});
  [[60,50],[65,50],[70,55],[58,45]].forEach(([en,ex])=>cands.push({id:id++,name:`ENGINE score ≥${en} / exit <${ex}`,fam:'eng',fn:(j,p)=>scs[j]==null?p:(!p&&scs[j]>=en?1:p&&scs[j]<ex?0:p)}));
  const r1=c.map((v,j)=>j?Math.log(v/c[j-1]):0);
  const f0=Math.floor(L*.4),fl=Math.floor((L-f0)/3);
  cands.forEach(k=>{let pos=0,eq=1,eqNF=1,entry=0;const curve=[1],tr=[],P=new Array(L).fill(0);let pk=1,dd=0,trainEq=1;const testR=[];
    for(let j=1;j<L;j++){const r=c[j]/c[j-1]-1;if(pos){eq*=1+r;eqNF*=1+r}if(j>split)testR.push(pos?r:0);
      const w=k.fn(j,pos);if(w!==pos){eq*=1-cost;if(w)entry=c[j];else tr.push(c[j]/entry-1-2*cost);pos=w}P[j]=pos;
      if(j===split)trainEq=eq;pk=Math.max(pk,eq);dd=Math.min(dd,eq/pk-1);curve.push(eq)}
    if(pos)tr.push(c[L-1]/entry-1-2*cost);
    const segRet=(a,z)=>{let s=0;for(let j=a+1;j<=z;j++)s+=P[j-1]*r1[j];return (Math.exp(s)-1)*100};
    k.folds=[0,1,2].map(f=>segRet(f0+f*fl,Math.min(L-1,f0+(f+1)*fl)));k.foldsPos=k.folds.filter(x=>x>0).length;
    k.train=(trainEq-1)*100;k.test=(eq/trainEq-1)*100;k.total=(eq-1)*100;k.totalNF=(eqNF-1)*100;k.dd=dd*100;k.tx=tr.length;k.win=tr.length?tr.filter(t=>t>0).length/tr.length*100:0;k.curve=curve;
    const gw=tr.filter(t=>t>0).reduce((s,x)=>s+x,0),gl=-tr.filter(t=>t<0).reduce((s,x)=>s+x,0);k.pf=gl?gw/gl:gw>0?9.99:0;k.exp=tr.length?tr.reduce((s,x)=>s+x,0)/tr.length*100:0;k.expo=P.reduce((s,x)=>s+x,0)/L*100;
    const m=testR.reduce((s,x)=>s+x,0)/(testR.length||1),sd=Math.sqrt(testR.reduce((s,x)=>s+(x-m)**2,0)/(testR.length||1)),dsd=Math.sqrt(testR.reduce((s,x)=>s+Math.min(0,x)**2,0)/(testR.length||1));
    k.sharpe=sd?m/sd*Math.sqrt(testR.length):0;k.sortino=dsd?m/dsd*Math.sqrt(testR.length):0;k.bhTest=(c[L-1]/c[split]-1)*100;
    // significance: circularly shifted positions (same exposure & trade structure, random timing)
    let act=0;for(let j=1;j<L;j++)act+=P[j-1]*r1[j];let ge=0;const NP=160;for(let t=0;t<NP;t++){const off=1+Math.floor(Math.random()*(L-2));let s=0;for(let j=1;j<L;j++)s+=P[(j-1+off)%L]*r1[j];if(s>=act)ge++}k.p=(ge+1)/(NP+1);
    let why='';if(k.tx>L/5)why='OVER-TRADING · fees eat the edge';else if(k.tx<1)why='NO TRADES · no evidence';else if(k.totalNF>0&&k.total<=0)why='FEE DRAG · edge < costs';else if(k.train>3&&k.test<=0)why='OVERFIT · fails on unseen data';else if(k.dd<-30)why='RISK GATE · drawdown > 30%';else if(k.foldsPos<2)why='UNSTABLE · fails walk-forward folds';else if(k.p>.3)why=`LUCK · not significant (p ${fmt(k.p,2)})`;else if(k.test<k.bhTest&&k.test<=0)why='LOSES TO HOLD on unseen data';
    k.kept=!why;k.why=why||`${k.foldsPos}/3 folds · p ${fmt(k.p,2)} · ${k.test>k.bhTest?'beats hold':'positive'} unseen`});
  const kept=cands.filter(k=>k.kept).sort((a,b)=>(b.test+b.sortino*2)-(a.test+a.sortino*2));const bhCurve=c.map(v=>v/c[0]);
  return {cands,kept,killed:cands.filter(k=>!k.kept),split,L,bhCurve,best:kept[0]||cands.slice().sort((a,b)=>b.test-a.test)[0],sym:d.sym,tf:d.tf}}

let harnessQueue=[];
function startHarness(){const d=sel();const h=runHarness(d);S.harness=h;if(!h){drawTour();return}
  $('#tourSym').textContent=short(h.sym)+' · '+TF[h.tf][2];$('#fKept').textContent=h.kept.length;$('#fKill').textContent=h.killed.length;$('#fGen').textContent=`G${(LS.get('gen',0)+1)} · #${h.cands.length} / ${h.cands.length}`;LS.set('gen',LS.get('gen',0)+1);
  $('#critic').innerHTML='CRITIC KILLS: '+[...new Set(h.killed.map(k=>k.why.split(' ·')[0]))].map(w=>`<span class="dn">${esc(w.toLowerCase())}</span>`).join(' · ')+(h.kept.length?` · <span class="up">kept ${h.kept.length}</span>`:'');
  harnessQueue=h.cands.slice();clearInterval(S.timers.h);let n=0;$('#fQ').textContent=harnessQueue.length;
  S.timers.h=setInterval(()=>{const k=harnessQueue.shift();if(!k){clearInterval(S.timers.h);if(h.best)hlog('LOCK',`${h.best.name} on ${short(h.sym)} · test ${pct(h.best.test)} · sharpe ${fmt(h.best.sharpe,2)}`,'k','best survivor locked','✓');return}
    n++;$('#fQ').textContent=harnessQueue.length;$('#fProg').style.width=(n/h.cands.length*100)+'%';
    hlog('#'+k.id,`${k.name} · test ${pct(k.test)} vs hold ${pct(k.bhTest)}`,k.kept?'k':'x',k.why,k.kept?'KEPT':'KILLED');
    if(!k.kept&&/RISK|OVERFIT/.test(k.why)&&Math.random()<.5)hlog('RISK',`KILLED #${k.id} · ${k.why.split(' ·')[0]}`,'x',`sandbox cut at once`,'hl')},160);
  drawTour();drawRadar();drawPF();drawDD();renderSurv()}
let tourMode='eq';
function drawTour(){const [x,W,H]=cx('cTour');if(!x)return;const h=S.harness;if(!h)return noData(x,W,H,'needs ≥ 60 bars');
  if(tourMode==='eq'){const lines=[...h.kept.slice(0,4)];if(!lines.length)lines.push(...h.cands.slice().sort((a,b)=>b.test-a.test).slice(0,3));const all=[...lines.flatMap(k=>k.curve),...h.bhCurve];const mx=Math.max(...all),mn=Math.min(...all);const X=i=>6+i/(h.L-1)*(W-46),Y=v=>8+(mx-v)/((mx-mn)||1)*(H-24);
    x.strokeStyle=C.ln;x.fillStyle=C.dim;x.font=mono(9.5);x.textAlign='left';for(let g=0;g<=4;g++){const v=mn+(mx-mn)*g/4;x.beginPath();x.moveTo(6,Y(v));x.lineTo(W-42,Y(v));x.stroke();x.fillText(pct((v-1)*100).replace('.00',''),W-40,Y(v)+3)}
    const sx=X(h.split);x.strokeStyle=C.acc2;x.setLineDash([3,3]);x.beginPath();x.moveTo(sx,4);x.lineTo(sx,H-14);x.stroke();x.setLineDash([]);x.fillStyle=C.acc2;x.fillRect(sx-30,H-30,60,14);x.fillStyle='#fff';x.font=mono(9);x.textAlign='center';x.fillText('GATE CUT',sx,H-20);
    path(x,h.bhCurve.map((v,i)=>[X(i),Y(v)]));x.strokeStyle=rgba(C.dim,.7);x.lineWidth=1;x.stroke();
    lines.forEach((k,j)=>{path(x,k.curve.map((v,i)=>[X(i),Y(v)]));x.strokeStyle=j===0?C.acc:rgba(C.acc,.8-j*.18);x.lineWidth=j===0?2:1.3;x.shadowColor=C.acc;x.shadowBlur=j===0?8:0;x.stroke();x.shadowBlur=0;const ly=Y(k.curve.at(-1));x.fillStyle=C.acc;x.fillRect(W-58,ly-6,14,12);x.fillStyle='#111';x.font=mono(8.5);x.textAlign='center';x.fillText('0'+(j+1),W-51,ly+3)});
    x.textAlign='left';x.fillStyle=C.dim;x.font=mono(9.5);x.fillText(`${h.cands.length} CANDIDATES · TRAIN | UNSEEN · FEES 0.1%`,8,H-3)}
  else if(tourMode==='mx'){const fs=[5,8,10,13,20],ss=[20,30,50,100];const cw=(W-50)/ss.length,ch=(H-30)/fs.length;x.font=mono(10);x.textAlign='center';
    ss.forEach((s,j)=>{x.fillStyle=C.dim;x.fillText('slow '+s,44+j*cw+cw/2,12)});fs.forEach((f,i)=>{x.fillStyle=C.dim;x.textAlign='left';x.fillText('f'+f,4,22+i*ch+ch/2);x.textAlign='center';ss.forEach((s,j)=>{const k=h.cands.find(k=>k.fam==='sma'&&k.f===f&&k.s===s);x.fillStyle=k?voteCol(clamp(k.test/15,-1,1)):rgba(C.dim,.1);x.fillRect(44+j*cw+1,18+i*ch+1,cw-2,ch-2);if(k){x.fillStyle=C.ink;x.fillText(pct(k.test).replace('%',''),44+j*cw+cw/2,18+i*ch+ch/2+3)}})})}
  else{const ks=h.cands.slice().sort((a,b)=>b.test-a.test);const bw=(W-10)/ks.length;const mx=Math.max(...ks.map(k=>Math.abs(k.test)),1);const z=H/2;x.strokeStyle=C.ln;x.beginPath();x.moveTo(0,z);x.lineTo(W,z);x.stroke();ks.forEach((k,i)=>{const hgt=k.test/mx*(H/2-14);x.fillStyle=k.kept?C.acc:rgba(C.dn,.7);x.fillRect(5+i*bw,hgt>0?z-hgt:z,Math.max(1,bw-1),Math.abs(hgt))});x.fillStyle=C.dim;x.font=mono(9.5);x.textAlign='left';x.fillText('TEST RETURN BY CANDIDATE · yellow = kept',6,12)}}
function drawRadar(){const [x,W,H]=cx('cRadar');if(!x)return;const h=S.harness;const k=h&&h.best;if(!k)return noData(x,W,H,'—');
  const ax=[['SHARPE',clamp(k.sharpe/2,0,1)],['WIN',k.win/100],['FEES',clamp(1-k.tx/(h.L/10),0,1)],['LOW DD',clamp(1+k.dd/30,0,1)],['UNSEEN',clamp(.5+k.test/20,0,1)],['FEW TX',clamp(1-k.tx/30,0,1)]];
  const cxx=W/2,cy=H/2+4,R=Math.min(W,H)/2-22;x.strokeStyle=C.ln2;x.fillStyle=C.dim;x.font=mono(9);x.textAlign='center';
  for(let r=1;r<=3;r++){x.beginPath();ax.forEach((_,i)=>{const a=-Math.PI/2+i*Math.PI*2/6;const px=cxx+Math.cos(a)*R*r/3,py=cy+Math.sin(a)*R*r/3;i?x.lineTo(px,py):x.moveTo(px,py)});x.closePath();x.stroke()}
  ax.forEach(([n],i)=>{const a=-Math.PI/2+i*Math.PI*2/6;x.fillText(n,cxx+Math.cos(a)*(R+12),cy+Math.sin(a)*(R+10)+3)});
  x.beginPath();ax.forEach(([,v],i)=>{const a=-Math.PI/2+i*Math.PI*2/6;const px=cxx+Math.cos(a)*R*v,py=cy+Math.sin(a)*R*v;i?x.lineTo(px,py):x.moveTo(px,py)});x.closePath();x.fillStyle=rgba(C.acc,.25);x.fill();x.strokeStyle=C.acc;x.lineWidth=1.5;x.stroke();x.lineWidth=1}
function drawPF(){const [x,W,H]=cx('cPF');if(!x)return;const h=S.harness;if(!h)return noData(x,W,H,'—');const ks=h.cands;const yM=Math.max(10,...ks.map(k=>Math.abs(k.test)));const X=d=>8+(-d/40)*(W-16),Y=v=>H/2-v/yM*(H/2-14);
  x.strokeStyle=C.ln;x.beginPath();x.moveTo(0,H/2);x.lineTo(W,H/2);x.stroke();const gx=X(-25);x.strokeStyle=C.acc2;x.setLineDash([3,3]);x.beginPath();x.moveTo(gx,0);x.lineTo(gx,H);x.stroke();x.setLineDash([]);
  ks.forEach(k=>{x.fillStyle=k.kept?C.acc:C.dn;x.globalAlpha=.85;x.fillRect(X(clamp(k.dd,-40,0))-2.5,Y(k.test)-2.5,5,5)});x.globalAlpha=1;
  x.font=mono(10);x.fillStyle=C.acc;x.textAlign='left';x.fillText('PASS '+h.kept.length,6,12);x.fillStyle=C.dn;x.textAlign='right';x.fillText('FAIL '+h.killed.length,W-4,H-4);x.fillStyle=C.acc2;x.textAlign='center';x.font=mono(8.5);x.fillText('25% DD GATE',gx,H-4)}
function drawDD(){const [x,W,H]=cx('cDD');if(!x)return;const k=S.harness&&S.harness.best;if(!k)return;let pk=-Infinity;const dd=k.curve.map(v=>(pk=Math.max(pk,v),(v/pk-1)*100));const mn=Math.min(-12,...dd);const X=i=>i/(dd.length-1)*W,Y=v=>4+v/mn*(H-14);
  path(x,dd.map((v,i)=>[X(i),Y(v)]));x.lineTo(W,Y(0));x.lineTo(0,Y(0));x.closePath();x.fillStyle=rgba(C.dn,.25);x.fill();path(x,dd.map((v,i)=>[X(i),Y(v)]));x.strokeStyle=C.dn;x.stroke();
  x.strokeStyle=C.acc;x.setLineDash([2,3]);x.beginPath();x.moveTo(0,Y(-10));x.lineTo(W,Y(-10));x.stroke();x.setLineDash([]);x.fillStyle=C.acc;x.font=mono(10);x.textAlign='left';x.fillText(`DD: ${fmt(dd.at(-1),1)}%  ·  max ${fmt(Math.min(...dd),1)}%`,4,H-2);x.textAlign='right';x.fillText('RISK GATE −10%',W-4,Y(-10)-3)}

/* ---- mutation network sphere ---- */
let netNodes=[];
function drawNet(t){const [x,W,H]=cx('cNet');if(!x)return;const R=Math.min(W,H)*.36,ox=W/2,oy=H/2+6;const yaw=S.angle,pitch=-.35+Math.sin(S.angle*.37)*.15;
  const syms=scanSet().map(s=>S.data[s]).filter(d=>d&&d.a).slice(0,48);const N=Math.max(60,syms.length*4);
  const rot=(p)=>{let [a,b,c]=p;const cy_=Math.cos(yaw),sy=Math.sin(yaw);[a,c]=[a*cy_+c*sy,-a*sy+c*cy_];const cp=Math.cos(pitch),sp=Math.sin(pitch);[b,c]=[b*cp-c*sp,b*sp+c*cp];const f=3.2/(3.2+c);return [ox+a*R*f,oy+b*R*f,c,f]};
  // lattice points (fibonacci sphere)
  const pts=[];for(let i=0;i<N;i++){const y=1-2*(i+.5)/N,r=Math.sqrt(1-y*y),th=i*2.39996;pts.push(rot([Math.cos(th)*r,y,Math.sin(th)*r]))}
  // outer rings
  for(let k=0;k<3;k++){x.beginPath();for(let a=0;a<=64;a++){const th=a/64*Math.PI*2;const p=k===0?[Math.cos(th),0,Math.sin(th)]:k===1?[Math.cos(th),Math.sin(th),0]:[0,Math.cos(th),Math.sin(th)];const q=rot(p.map(v=>v*1.12));a?x.lineTo(q[0],q[1]):x.moveTo(q[0],q[1])}x.strokeStyle=rgba(C.acc,.22);x.lineWidth=1;x.stroke()}
  // lattice links
  x.lineWidth=.6;for(let i=0;i<pts.length;i++){for(let j=i+1;j<Math.min(pts.length,i+9);j++){const a=pts[i],b=pts[j];const dz=(a[2]+b[2])/2;x.strokeStyle=rgba(C.acc,.06+.1*(1-dz)/2);x.beginPath();x.moveTo(a[0],a[1]);x.lineTo(b[0],b[1]);x.stroke()}}
  // core
  const ico=[];for(let i=0;i<20;i++){const y=1-2*(i+.5)/20,r=Math.sqrt(1-y*y),th=i*2.39996+S.angle*2;ico.push(rot([Math.cos(th)*r*.32,y*.32,Math.sin(th)*r*.32]))}
  const g=x.createRadialGradient(ox,oy,0,ox,oy,R*.5);g.addColorStop(0,rgba(C.acc,.45));g.addColorStop(1,rgba(C.acc,0));x.fillStyle=g;x.beginPath();x.arc(ox,oy,R*.5,0,7);x.fill();
  x.strokeStyle=rgba(C.acc,.55);x.lineWidth=.8;for(let i=0;i<ico.length;i++)for(let j=i+1;j<ico.length;j++){if(Math.hypot(ico[i][0]-ico[j][0],ico[i][1]-ico[j][1])<R*.28){x.beginPath();x.moveTo(ico[i][0],ico[i][1]);x.lineTo(ico[j][0],ico[j][1]);x.stroke()}}
  // hubs (method groups)
  const hubs=GROUPS.map(([k],i)=>{const th=i/7*Math.PI*2+.4,y=Math.sin(i*1.7)*.55;const r=Math.sqrt(1-y*y);return {k,i,p:rot([Math.cos(th)*r*.92,y*.92,Math.sin(th)*r*.92])}});
  const sd=sel()&&sel().a;
  // symbol nodes
  netNodes=[];syms.forEach((d,j)=>{const P=pts[(j*4+1)%pts.length];const col=d.a.sc>=58?C.up:d.a.sc<=42?C.dn:C.acc;
    hubs.forEach(hb=>{const v=d.a.G[hb.k].v;if(Math.abs(v)<.45)return;x.strokeStyle=v>0?rgba(C.acc,.28):rgba(C.acc2,.28);x.lineWidth=.8;x.beginPath();x.moveTo(hb.p[0],hb.p[1]);x.lineTo(P[0],P[1]);x.stroke()});
    const s=(3+d.a.sc/25)*P[3];x.fillStyle=col;x.shadowColor=col;x.shadowBlur=12;x.fillRect(P[0]-s/2,P[1]-s/2,s,s);x.shadowBlur=0;
    if(d.sym===CFG.sel){x.strokeStyle=C.ink;x.lineWidth=1.5;x.strokeRect(P[0]-s/2-4,P[1]-s/2-4,s+8,s+8)}
    if(P[2]<.2){x.fillStyle=rgba(C.ink,.85);x.font=mono(9);x.textAlign='center';x.fillText(short(d.sym),P[0],P[1]-s/2-4)}netNodes.push({s:d.sym,x:P[0],y:P[1],r:s+10})});
  // packets travelling
  const tt=(t||0)/1000;hubs.forEach((hb,i)=>{const target=netNodes[(i*3+Math.floor(tt))%Math.max(1,netNodes.length)];if(!target)return;const f=(tt*.8+i*.13)%1;x.fillStyle=C.acc;x.fillRect(hb.p[0]+(target.x-hb.p[0])*f-1.5,hb.p[1]+(target.y-hb.p[1])*f-1.5,3,3)});
  // hub discs
  hubs.forEach(hb=>{const g_=sd?sd.G[hb.k]:null;const lock=g_&&g_.locked;const r=15*hb.p[3];x.fillStyle=C.bg;x.strokeStyle=lock?(g_.v>0?C.acc:C.acc2):rgba(C.acc,.5);x.lineWidth=2.5;x.shadowColor=C.acc;x.shadowBlur=lock?16:4;x.beginPath();x.arc(hb.p[0],hb.p[1],r,0,7);x.fill();x.stroke();x.shadowBlur=0;
    x.fillStyle=lock?C.acc:C.dim;x.font=`700 ${Math.round(12*hb.p[3])}px JetBrains Mono`;x.textAlign='center';x.fillText('0'+(hb.i+1),hb.p[0],hb.p[1]+4*hb.p[3]);
    if(lock&&hb.p[2]<.4){x.font=mono(9);x.fillStyle=C.ink;x.fillText(GROUPS[hb.i][1].toLowerCase(),hb.p[0],hb.p[1]+r+12)}});
  $('#hudAtt').innerHTML=`PITCH ${fmt(pitch*57.3,1)}°<br>YAW ${fmt((yaw*57.3)%360,1)}°<br>ROLL ${fmt(Math.sin(S.angle)*12,1)}°`;
  const links=syms.reduce((s,d)=>s+GROUPS.filter(([k])=>Math.abs(d.a.G[k].v)>=.45).length,0);
  $('#hudRew').innerHTML=`LIVE LINKS ${links}<br>NODES ${N+syms.length+7}<br>SIGNALS ${syms.length}`;
  if(S.harness)$('#hudPru').innerHTML=`KILLED ${S.harness.killed.length}<br>KEPT ${S.harness.kept.length}<br>BEST ${S.harness.best?pct(S.harness.best.test):'—'}`;
  if(sd)$('#hudGim').innerHTML=GROUPS.slice(0,3).map(([k],i)=>`G${i+1} ${fmt(sd.G[k].v*100,0)} · ${fmt((S.angle*57+i*120)%360,0)}°`).join('<br>');
  $('#netMeta').textContent=`${syms.length} SYMBOLS · ${GROUPS.length} METHOD GROUPS · ${S.live?'LIVE':'SIM'}`}
$('#cNet').addEventListener('click',e=>{const r=e.currentTarget.getBoundingClientRect();const mx=e.clientX-r.left,my=e.clientY-r.top;const n=netNodes.find(n=>Math.hypot(n.x-mx,n.y-my)<n.r);if(n)selectSym(n.s)});
function drawMix(){const [x,W,H]=cx('cMix');if(!x)return;const sc=scanSet().map(s=>S.data[s]).filter(d=>d&&d.a).map(d=>d.a.sc);const bins=Array(10).fill(0);sc.forEach(s=>bins[Math.min(9,Math.floor(s/10))]++);const mx=Math.max(1,...bins);const bw=(W-8)/10;
  bins.forEach((n,i)=>{const h=n/mx*(H-20);x.fillStyle=scCol(i*10+5);x.fillRect(4+i*bw+2,H-14-h,bw-4,h);if(n){x.fillStyle=C.ink;x.font=mono(9);x.textAlign='center';x.fillText(n,4+i*bw+bw/2,H-17-h)}});x.fillStyle=C.dim;x.font=mono(9);x.textAlign='left';x.fillText('0',4,H-2);x.textAlign='right';x.fillText('100',W-4,H-2)}
function drawFlow(){const [x,W,H]=cx('cFlow');if(!x)return;const d=sel();if(!d||!d.bars)return noData(x,W,H);const b=d.bars.slice(-26);const mx=Math.max(1,...b.map(q=>q.v));const bw=(W-8)/b.length;let bu=0,se=0;
  b.forEach((q,i)=>{const up=q.c>=q.o;const h=q.v/mx*(H/2-12);if(up)bu+=q.v;else se+=q.v;x.fillStyle=up?C.up:C.dn;x.fillRect(4+i*bw+1,up?H/2-h:H/2,bw-2,h)});
  const imb=(bu-se)/((bu+se)||1);x.fillStyle=C.ink;x.font=mono(10);x.textAlign='right';x.fillText(`imb ${fmt(imb,2)}`,W-4,12);x.fillStyle=C.up;x.textAlign='left';x.fillText('buys',4,12);x.fillStyle=C.dn;x.fillText('sells',4,H-3)}

/* ================= MARKET VIEW ================= */
function drawMain(){const [x,W,H]=cx('cMain');if(!x)return;const d=sel();if(!d||!d.bars)return noData(x,W,H,d&&d.err?'error: '+d.err:'loading…');const a=d.a;
  const b=d.bars,narrow=W<560,n=Math.min(b.length,narrow?70:140),bs=b.slice(-n),off=b.length-n;
  const padR=narrow?50:64,top=10,rsiH=Math.round(H*.15),volH=Math.round(H*.1),pH=H-top-rsiH-volH-24;
  let hi=-Infinity,lo=Infinity;bs.forEach((q,i)=>{const bb=a.BB[off+i];hi=Math.max(hi,q.h,bb?bb.hi:q.h);lo=Math.min(lo,q.l,bb?bb.lo:q.l)});const pd=(hi-lo)*.05;hi+=pd;lo-=pd;
  const cw=(W-padR-6)/(n+(narrow?0:6)),X=i=>6+i*cw+cw/2,Y=v=>top+(hi-v)/(hi-lo)*pH;
  x.font=mono(9.5);x.textAlign='left';for(let g=0;g<=5;g++){const v=lo+(hi-lo)*g/5;x.strokeStyle=rgba(C.ln2,.6);x.beginPath();x.moveTo(6,Y(v));x.lineTo(W-padR,Y(v));x.stroke();x.fillStyle=C.dim;x.fillText(fmt(v),W-padR+4,Y(v)+3)}
  // ichimoku cloud (incl. 26 forward on wide screens)
  const ext=narrow?0:6;const cloud=[];for(let i=0;i<n+ext;i++){const sa=a.IC.sa[off+i],sb=a.IC.sb[off+i];if(sa!=null&&sb!=null)cloud.push([i,sa,sb])}
  for(let k=1;k<cloud.length;k++){const [i0,a0,b0]=cloud[k-1],[i1,a1,b1]=cloud[k];x.fillStyle=a1>=b1?rgba(C.up,.07):rgba(C.dn,.07);x.beginPath();x.moveTo(X(i0),Y(a0));x.lineTo(X(i1),Y(a1));x.lineTo(X(i1),Y(b1));x.lineTo(X(i0),Y(b0));x.closePath();x.fill()}
  // corridor
  const up=bs.map((_,i)=>a.BB[off+i]),hiP=up.map((v,i)=>v?[X(i),Y(v.hi)]:[null,null]),loP=up.map((v,i)=>v?[X(i),Y(v.lo)]:[null,null]);
  x.beginPath();let st=false;hiP.forEach(p=>{if(p[0]==null)return;st?x.lineTo(...p):(x.moveTo(...p),st=true)});for(let i=loP.length-1;i>=0;i--)if(loP[i][0]!=null)x.lineTo(...loP[i]);x.closePath();
  const gr=x.createLinearGradient(0,top,0,top+pH);gr.addColorStop(0,rgba(C.dn,.16));gr.addColorStop(.5,rgba(C.acc,.04));gr.addColorStop(1,rgba(C.up,.16));x.fillStyle=gr;x.fill();
  x.lineWidth=2.2;x.shadowBlur=10;x.shadowColor=C.dn;path(x,hiP);x.strokeStyle=rgba(C.dn,.85);x.stroke();x.shadowColor=C.up;path(x,loP);x.strokeStyle=rgba(C.up,.85);x.stroke();x.shadowBlur=0;x.lineWidth=1;
  path(x,bs.map((_,i)=>[X(i),a.s50[off+i]==null?null:Y(a.s50[off+i])]));x.strokeStyle=rgba(C.ink,.55);x.stroke();
  path(x,bs.map((_,i)=>[X(i),a.e20[off+i]==null?null:Y(a.e20[off+i])]));x.strokeStyle=C.acc;x.lineWidth=1.4;x.stroke();x.lineWidth=1;
  // S/R + fib
  const lvl=(p,col,txt)=>{if(p==null||p<lo||p>hi)return;x.strokeStyle=col;x.setLineDash([5,4]);x.beginPath();x.moveTo(6,Y(p));x.lineTo(W-padR,Y(p));x.stroke();x.setLineDash([]);x.fillStyle=col;x.font=mono(9);x.textAlign='left';x.fillText(txt,10,Y(p)-3)};
  if(a.sup)lvl(a.sup.p,rgba(C.up,.7),'SUPPORT '+fmt(a.sup.p));if(a.res)lvl(a.res.p,rgba(C.dn,.7),'RESISTANCE '+fmt(a.res.p));
  if(!narrow)a.fib.filter(f=>[.382,.5,.618].includes(f.f)).forEach(f=>{if(f.p<lo||f.p>hi)return;x.fillStyle=rgba(C.dim,.8);x.font=mono(8.5);x.textAlign='right';x.fillText('fib '+f.f,W-padR-4,Y(f.p)-2);x.strokeStyle=rgba(C.dim,.25);x.beginPath();x.moveTo(W-padR-60,Y(f.p));x.lineTo(W-padR,Y(f.p));x.stroke()});
  // candles
  bs.forEach((q,i)=>{const u=q.c>=q.o;x.strokeStyle=x.fillStyle=u?C.up:C.dn;x.beginPath();x.moveTo(X(i),Y(q.h));x.lineTo(X(i),Y(q.l));x.stroke();const y1=Y(Math.max(q.o,q.c)),y2=Y(Math.min(q.o,q.c));x.fillRect(X(i)-Math.max(.8,cw*.32),y1,Math.max(1.6,cw*.64),Math.max(1,y2-y1))});
  // psar dots
  bs.forEach((q,i)=>{const v=a.PS.v[off+i];if(v==null||v<lo||v>hi)return;x.fillStyle=a.PS.up[off+i]?rgba(C.up,.6):rgba(C.dn,.6);x.fillRect(X(i)-1,Y(v)-1,2,2)});
  // patterns
  for(let i=Math.max(2,off);i<b.length;i++){const P=patternsAt(b,i);if(!P.length)continue;const v=P.reduce((s,p)=>s+p[1],0);if(Math.abs(v)<.4)continue;const k=i-off;x.fillStyle=v>0?C.up:C.dn;x.font=mono(10);x.textAlign='center';x.fillText(v>0?'▲':'▼',X(k),v>0?Y(b[i].l)+11:Y(b[i].h)-4)}
  // price tag + label boxes like the desk
  const lp=b.at(-1).c,ly=Y(lp);x.setLineDash([3,3]);x.strokeStyle=C.acc;x.beginPath();x.moveTo(6,ly);x.lineTo(W-padR,ly);x.stroke();x.setLineDash([]);x.fillStyle=C.acc;x.fillRect(W-padR+1,ly-9,padR-2,18);x.fillStyle='#111';x.font=`700 10px JetBrains Mono`;x.textAlign='left';x.fillText(fmt(lp),W-padR+4,ly+4);
  if(!narrow){const tag=`${short(d.sym)} mid ${fmt(lp)} · ${a.verdict[0]} ${a.sc}`;x.font=mono(10);const tw=x.measureText(tag).width+12;const tx=X(n-1)-tw-18;x.fillStyle=C.bg;x.strokeStyle=C.ink;x.fillRect(tx,ly-24,tw,16);x.strokeRect(tx,ly-24,tw,16);x.fillStyle=C.ink;x.fillText(tag,tx+6,ly-12)}
  // volume
  const vT=top+pH+6,vmax=Math.max(1,...bs.map(q=>q.v));bs.forEach((q,i)=>{x.fillStyle=q.c>=q.o?rgba(C.up,.4):rgba(C.dn,.4);const h=q.v/vmax*(volH-4);x.fillRect(X(i)-cw*.32,vT+volH-h,Math.max(1,cw*.64),h)});
  // rsi
  const rT=vT+volH+8,RY=v=>rT+(100-v)/100*rsiH;x.fillStyle=rgba(C.acc,.06);x.fillRect(6,RY(70),W-padR-6,RY(30)-RY(70));[30,70].forEach(v=>{x.strokeStyle=C.ln;x.beginPath();x.moveTo(6,RY(v));x.lineTo(W-padR,RY(v));x.stroke();x.fillStyle=C.dim;x.font=mono(9);x.fillText(v,W-padR+4,RY(v)+3)});
  path(x,bs.map((_,i)=>[X(i),a.R[off+i]==null?null:RY(a.R[off+i])]));x.strokeStyle=C.acc2;x.lineWidth=1.3;x.stroke();x.lineWidth=1;
  const intr=['1m','5m','1h'].includes(d.tf);x.fillStyle=C.dim;x.font=mono(9);x.textAlign='center';const tk=narrow?3:6;for(let k=0;k<tk;k++){const i=Math.round(k*(n-1)/(tk-1));const dt=new Date(bs[i].t);x.fillText(intr?dt.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):dt.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:['1wk','1mo'].includes(d.tf)?'2-digit':undefined}),clamp(X(i),26,W-padR-26),H-2)}
  $('#corMeta').textContent=`${short(d.sym)} · ${TF[d.tf][2]} · ${b.length} bars · ${d.live?'LIVE':'SIM'}`}

/* ---- swarm torus ---- */
let SW=null;
function buildSwarm(){const d=sel();if(!d||!d.bars||d.bars.length<30){SW=null;return}const c=d.bars.map(x=>x.c);const rets=c.slice(1).map((v,i)=>v/c[i]-1).slice(-250);const N=innerWidth<600?700:1400,H=20;const out=[];let up=0;
  for(let i=0;i<N;i++){let v=1;for(let s=0;s<H;s++)v*=1+rets[Math.floor(Math.random()*rets.length)];out.push(v);if(v>1)up++}
  const parts=out.map((v,i)=>({u:Math.random()*Math.PI*2,w:Math.random()*Math.PI*2,v,up:v>1}));SW={parts,p:up/N,med:out.slice().sort((a,b)=>a-b)[Math.floor(N/2)],sym:d.sym};
  $('#swMeta').textContent=`${N} AGENTS · ${H} BARS AHEAD`;
  const a=d.a;$('#swStat').innerHTML=`<div>FAIR-P (UP)<b class="${SW.p>=.5?'up':'dn'}">${fmt(SW.p,3)}</b></div><div>MEDIAN PATH<b class="${SW.med>=1?'up':'dn'}">${pct((SW.med-1)*100)}</b></div><div>CONSENSUS SCORE<b>${a?a.sc:'—'}</b></div><div>METHODS ▲/▼<b><span class="up">${a?a.bull:0}</span> / <span class="dn">${a?a.bear:0}</span></b></div>`}
function drawTorus(){const [x,W,H]=cx('cTorus');if(!x)return;if(!SW)return noData(x,W,H);const R=Math.min(W*.3,H*.36),r=R*.42,ox=W*.58,oy=H/2;const yaw=S.angle*1.3,tilt=.95;
  const labs=GROUPS.map(([k,n],i)=>({k,n,y:18+i*(H-36)/6}));const a=sel()&&sel().a;
  labs.forEach(l=>{const v=a?a.G[l.k].v:0;x.fillStyle=v>0?C.up:v<0?C.dn:C.dim;x.font=mono(9);x.textAlign='left';x.fillText(l.n.split(' ')[0],4,l.y+3);x.fillText(fmt(v*100,0),4,l.y+13)});
  const proj=[];for(const p of SW.parts){const cu=Math.cos(p.u+yaw*.2),su=Math.sin(p.u+yaw*.2),cw=Math.cos(p.w+yaw),sw=Math.sin(p.w+yaw);let X=(R+r*cu)*cw,Y=r*su,Z=(R+r*cu)*sw;const yy=Y*Math.cos(tilt)-Z*Math.sin(tilt),zz=Y*Math.sin(tilt)+Z*Math.cos(tilt);proj.push([ox+X*.95,oy+yy,zz,p])}
  proj.sort((p,q)=>q[2]-p[2]);
  labs.forEach((l,i)=>{const pp=proj[(i*97)%proj.length];if(!pp)return;const v=a?a.G[l.k].v:0;x.strokeStyle=v>0?rgba(C.up,.35):v<0?rgba(C.dn,.35):rgba(C.dim,.25);x.beginPath();x.moveTo(40,l.y);x.bezierCurveTo(ox-R,l.y,pp[0]-30,pp[1],pp[0],pp[1]);x.stroke()});
  for(const [px,py,pz,p] of proj){const al=clamp(.25+(1-pz/(R+r))*.35,.08,.9);x.fillStyle=p.up?rgba(C.up,al):rgba(C.dn,al*.9);const s=pz<0?1.8:1.1;x.fillRect(px,py,s,s)}
  x.fillStyle=C.ink;x.font=mono(10);x.textAlign='center';x.fillText(`P(UP) ${fmt(SW.p*100,1)}%`,ox,oy+4)}

/* ---- method matrix ---- */
function renderMethods(){const d=sel();if(!d||!d.a){$('#meth').innerHTML='<div class="empty">loading…</div>';return}const a=d.a;
  $('#mmMeta').textContent=`${a.M.length} METHODS · ▲${a.bull} ▼${a.bear}`;
  $('#meth').innerHTML=GROUPS.map(([k,n,he])=>`<div class="mm" style="grid-column:1/-1;background:none;border:0;padding:6px 0 0"><b class="${a.G[k].v>0?'up':a.G[k].v<0?'dn':'ac'}">${n}</b> <span class="dim he" style="display:inline">${he}</span> <span class="dim">· group ${fmt(a.G[k].v*100,0)} · ${a.G[k].locked?'LOCKED ✓':'agree '+fmt(a.G[k].agree*100,0)+'%'}</span></div>`+a.M.filter(m=>m.g===k).map(m=>`<div class="mm" style="border-color:${voteCol(m.vote)}"><span>${esc(m.name)}</span><b>${esc(m.val)}</b><span class="v ${m.vote>0?'up':m.vote<0?'dn':'dim'}">${m.vote>0?'▲':m.vote<0?'▼':'•'} ${fmt(m.vote*100,0)}</span></div>`).join('')).join('')}
async function loadMTF(){const s=CFG.sel;$('#mtfNote').textContent='loading 6 timeframes…';
  for(const tf of TFK){const key=s+'|'+tf;const c=S.mtf[key];if(c&&Date.now()-c.at<300000)continue;if(S.data[s]&&S.data[s].tf===tf&&S.data[s].a){S.mtf[key]=S.data[s];continue}
    try{const d=await fetchChart(s,tf);if(d.bars.length>=30){d.a=analyze(d);S.mtf[key]=d}else S.mtf[key]={at:Date.now(),short:true}}catch(e){S.mtf[key]={at:Date.now(),err:errTxt(e)}}if(CFG.sel!==s)return;renderMTF()}renderMTF()}
function renderMTF(){const s=CFG.sel;const cols=TFK.map(tf=>S.mtf[s+'|'+tf]);let h=`<div class="h"></div>`+TFK.map(tf=>`<div class="h">${TF[tf][2]}</div>`).join('');
  GROUPS.forEach(([k,n])=>{h+=`<div class="h" style="text-align:left">${n.split(' ')[0]}</div>`+cols.map(d=>{const v=d&&d.a?d.a.G[k].v:null;return v==null?`<div style="background:${rgba(C.dim,.1)}">·</div>`:`<div style="background:${voteCol(v)}">${fmt(v*100,0)}</div>`}).join('')});
  h+=`<div class="h" style="text-align:left;color:var(--acc)">SCORE</div>`+cols.map(d=>d&&d.a?`<div style="background:${scCol(d.a.sc)};color:#111">${d.a.sc}</div>`:`<div class="h">${d&&d.err?'err':'·'}</div>`).join('');
  $('#mtf').style.gridTemplateColumns='74px repeat(6,minmax(0,1fr))';$('#mtf').innerHTML=h;
  const ok=cols.filter(d=>d&&d.a);const bull=ok.filter(d=>d.a.sc>=58).length,bear=ok.filter(d=>d.a.sc<=42).length;$('#mtfNote').textContent=ok.length?`CONFLUENCE: ${bull}/${ok.length} timeframes bullish · ${bear}/${ok.length} bearish${bull>=5?' · strong alignment ▲':bear>=5?' · strong alignment ▼':''}`:'loading…'}

/* ---- exit simulator ---- */
let EX=null;
function runExit(){const d=sel();if(!d||!d.a||d.bars.length<30){EX=null;return}const c=d.bars.map(x=>x.c);const rets=c.slice(1).map((v,i)=>v/c[i]-1).slice(-300);const p0=d.a.last,atr=d.a.atr;
  const tp=p0+(+$('#tpK').value||2)*atr,sl=p0-(+$('#slK').value||1)*atr,Hz=clamp(+$('#hzK').value||20,5,200);const N=600;let nt=0,ns=0,no=0,sumR=0;const paths=[],tHit=[];
  for(let k=0;k<N;k++){let v=p0;const pth=[v];let out=null;for(let s=1;s<=Hz;s++){v*=1+rets[Math.floor(Math.random()*rets.length)];pth.push(v);if(v>=tp){out='tp';tHit.push(s);break}if(v<=sl){out='sl';tHit.push(s);break}}
    if(out==='tp'){nt++;sumR+=tp/p0-1}else if(out==='sl'){ns++;sumR+=sl/p0-1}else{no++;sumR+=v/p0-1}if(k<140)paths.push({pth,out})}
  EX={paths,tp,sl,p0,Hz,pt:nt/N,ps:ns/N,po:no/N,er:sumR/N*100,med:tHit.sort((a,b)=>a-b)[Math.floor(tHit.length/2)]||Hz};
  $('#exitStat').innerHTML=`<div>P(TAKE PROFIT)<b class="up">${fmt(EX.pt*100,1)}%</b></div><div>P(STOP)<b class="dn">${fmt(EX.ps*100,1)}%</b></div><div>P(TIMEOUT)<b>${fmt(EX.po*100,1)}%</b></div><div>EXPECTED<b class="${EX.er>=0?'up':'dn'}">${pct(EX.er)}</b></div><div>TP / SL<b>${fmt(tp)} / ${fmt(sl)}</b></div><div>MEDIAN BARS TO EXIT<b>${EX.med}</b></div>`;drawExit()}
function drawExit(){const [x,W,H]=cx('cExit');if(!x)return;if(!EX)return noData(x,W,H);const pad=(EX.tp-EX.sl)*.25,hi=EX.tp+pad,lo=EX.sl-pad,X=s=>30+s/EX.Hz*(W-80),Y=v=>8+(hi-v)/(hi-lo)*(H-20);
  const c=sel().bars.slice(-20).map(q=>q.c);path(x,c.map((v,i)=>[30*i/19,Y(v)]));x.strokeStyle=C.ink;x.lineWidth=1.4;x.stroke();x.lineWidth=1;
  EX.paths.forEach(p=>{path(x,p.pth.map((v,s)=>[X(s),Y(clamp(v,lo,hi))]));x.strokeStyle=p.out==='tp'?rgba(C.up,.18):p.out==='sl'?rgba(C.dn,.18):rgba(C.ink,.1);x.stroke()});
  [[EX.tp,C.up,'TAKE PROFIT'],[EX.sl,C.dn,'STOP'],[EX.p0,C.acc,'ENTRY']].forEach(([v,col,t])=>{x.strokeStyle=col;x.setLineDash(t==='ENTRY'?[2,3]:[]);x.lineWidth=t==='ENTRY'?1:1.6;x.beginPath();x.moveTo(30,Y(v));x.lineTo(W-48,Y(v));x.stroke();x.setLineDash([]);x.lineWidth=1;x.fillStyle=col;x.font=mono(9);x.textAlign='left';x.fillText(t,W-46,Y(v)+3)});
  x.strokeStyle=C.acc2;x.beginPath();x.moveTo(X(EX.Hz),4);x.lineTo(X(EX.Hz),H-10);x.stroke();x.fillStyle=C.acc2;x.font=mono(9);x.textAlign='center';x.fillText('TIME BARRIER',X(EX.Hz)-30,H-2)}
function drawEdge(){const [x,W,H]=cx('cEdge');if(!x)return;const d=sel();if(!d||!d.a)return noData(x,W,H);const a=d.a,b=d.bars,n=Math.min(b.length,120),off=b.length-n;
  const z=[];for(let i=off;i<b.length;i++){const bb=a.BB[i];z.push(bb&&bb.sd?(b[i].c-bb.m)/bb.sd:null)}const X=i=>i/(n-1)*(W-70),Y=v=>H/2-v/3.2*(H/2-8);
  x.fillStyle=rgba(C.up,.15);x.beginPath();x.moveTo(0,Y(0));a.R.slice(off).forEach((r,i)=>x.lineTo(X(i),Y(r==null?0:(r-50)/16)));x.lineTo(X(n-1),Y(0));x.closePath();x.fill();
  x.strokeStyle=C.ln;[-2,0,2].forEach(v=>{x.beginPath();x.moveTo(0,Y(v));x.lineTo(W-70,Y(v));x.stroke()});
  path(x,z.map((v,i)=>[X(i),v==null?null:Y(clamp(v,-3.2,3.2))]));x.strokeStyle=C.ink;x.lineWidth=1.5;x.stroke();x.lineWidth=1;
  const zn=z.at(-1)||0;x.fillStyle=C.dim;x.font=mono(9.5);x.textAlign='left';x.fillText('MODEL vs BOOK vs CROWD',4,11);
  const st=[['EDGE (z)',fmt(zn,2),zn<-1?C.up:zn>1?C.dn:C.ink],['RSI crowd',fmt(a.r,0),C.ink],['fair (EMA20)',fmt(a.e20.at(-1)),C.ink],['score',a.sc,scCol(a.sc)]];st.forEach(([k,v,col],i)=>{x.fillStyle=C.dim;x.fillText(k,W-66,16+i*(H-12)/4);x.fillStyle=col;x.font=`700 12px JetBrains Mono`;x.fillText(v,W-66,28+i*(H-12)/4);x.font=mono(9.5)})}
function drawTape(){const [x,W,H]=cx('cTape');if(!x)return;const d=sel();if(!d||!d.bars)return noData(x,W,H);const b=d.bars.slice(-60);const hi=Math.max(...b.map(q=>q.h)),lo=Math.min(...b.map(q=>q.l)),vm=Math.max(1,...b.map(q=>q.v));const X=i=>8+i/(b.length-1)*(W-16),Y=v=>6+(hi-v)/((hi-lo)||1)*(H-12);
  path(x,b.map((q,i)=>[X(i),Y(q.c)]));x.strokeStyle=rgba(C.ink,.35);x.stroke();b.forEach((q,i)=>{const r=2+Math.sqrt(q.v/vm)*11;x.fillStyle=q.c>=q.o?rgba(C.up,.45):rgba(C.dn,.45);x.strokeStyle=q.c>=q.o?C.up:C.dn;x.beginPath();x.arc(X(i),Y(q.c),r,0,7);x.fill();x.stroke()})}

/* ================= SCANNING ================= */
async function loadOne(s,tf=CFG.tf){try{const d=await fetchChart(s,tf);d.a=analyze(d);S.data[s]=d;S.mtf[s+'|'+tf]=d;return d}catch(e){const prev=S.data[s];if(prev&&prev.a){prev.stale=true;prev.err=errTxt(e)}else S.data[s]={sym:s,err:errTxt(e)};S.errs=(S.errs||0)+1;if(CFG.wl.includes(s)||s===CFG.sel)hlog('ERR',`${s} ${errTxt(e)}`,'x');return null}}
async function scan(){if(S.scanning)return;S.scanning=true;S.errs=0;$('#scanBtn').disabled=true;const t0=performance.now();const syms=[...new Set([CFG.sel,...BENCH,...visSyms()])];hlog('SCAN',`${syms.length} symbols · ${TF[CFG.tf][2]} · ${S.live?'live':'simulation'}`,'',`universe: ${(UNI[CFG.uni]||UNI.wl).n} · 7 groups / 26 methods`);
  let done=0,lastPaint=0;const after=(s,d,prev)=>{done++;$('#scanProg').style.width=(done/syms.length*100)+'%';if(d){const a=d.a;const delta=prev!=null?a.sc-prev:0;
      if(a.sc>=72||a.sc<=28||Math.abs(delta)>=10)hlog(a.sc>=58?'LONG':a.sc<=42?'SHORT':'EVAL',`${short(s)} score ${a.sc}${delta?` (${delta>0?'+':''}${delta})`:''} · ${a.verdict[0]}`,a.sc>=58?'k':a.sc<=42?'x':'',`${a.bull}▲ ${a.bear}▼ · rsi ${fmt(a.r,0)} · hist-hit ${a.cal.longHit!=null?fmt(a.cal.longHit*100,0)+'%':'—'}`);
      if(s===CFG.sel)renderSel()}const now=performance.now();if(now-lastPaint>700){lastPaint=now;renderLadder();renderKpis()}};
  await Promise.all(syms.map(async s=>{const prev=S.data[s]&&S.data[s].a?S.data[s].a.sc:null;const d=await loadOne(s);after(s,d,prev)}));
  S.scanning=false;$('#scanBtn').disabled=false;computeMarket();renderRegime();renderLadder();renderKpis();drawMix();renderPlans();drawCal();renderCalText();checkAlerts();renderPortfolio();if(S.live)saveCache();recordPicks();evalTrack();harnessAll();renderResults();
  S.lastScan={at:Date.now(),ms:performance.now()-t0,n:syms.length,errs:S.errs};hlog('DONE',`scan complete · ${syms.length-S.errs}/${syms.length} ok · ${fmt((performance.now()-t0)/1000,1)}s`,'k',S.mkt?`regime ${S.mkt.reg} · model long-hit ${S.mkt.pooled.longHit!=null?fmt(S.mkt.pooled.longHit*100,1)+'%':'—'} (n=${S.mkt.pooled.longN})`:'');$('#scanProg').style.width='0'}
function renderSel(){renderCards();drawMain();renderMethods();buildSwarm();runExit();drawEdge();drawTape();drawFlow();startHarness();renderMTF();fillSymSel();drawCal();renderCalText()}
function selectSym(s){CFG.sel=s;save();$('#aiOut').hidden=true;renderLadder();if(!S.data[s]||!S.data[s].a||S.data[s].tf!==CFG.tf)loadOne(s).then(()=>{renderSel();loadMTF()});else{renderSel();loadMTF()}}
function schedule(){clearInterval(S.timers.scan);S.timers.scan=setInterval(()=>{if(!document.hidden)scan()},(+CFG.every||300)*1000)}

/* ================= ALERTS ================= */
function checkAlerts(){const now=Date.now();let changed=false;CFG.alerts.forEach(al=>{const d=S.data[al.sym]||Object.values(S.pf).find(p=>p.sym===al.sym);if(!d||!d.a)return;const a=d.a;let hit=false,txt='';
  if(al.type==='above'&&a.last>=al.val){hit=true;txt=`${al.sym} מעל ${al.val} (${fmt(a.last)})`}if(al.type==='below'&&a.last<=al.val){hit=true;txt=`${al.sym} מתחת ${al.val} (${fmt(a.last)})`}
  if(al.type==='scoreUp'&&a.sc>=al.val){hit=true;txt=`${al.sym} ציון ${a.sc} ≥ ${al.val}`}if(al.type==='scoreDn'&&a.sc<=al.val){hit=true;txt=`${al.sym} ציון ${a.sc} ≤ ${al.val}`}
  if(al.type==='chg'&&Math.abs(a.chg)>=al.val){hit=true;txt=`${al.sym} זז ${pct(a.chg)}`}
  if(hit&&(!al.last||now-al.last>6*3600e3)){al.last=now;changed=true;toast('🔔 '+txt);hlog('ALERT',txt,'k','','✓')}});if(changed){save();renderAlerts()}}
function renderAlerts(){const T={above:'מעל',below:'מתחת',scoreUp:'ציון ≥',scoreDn:'ציון ≤',chg:'שינוי ±%'};$('#alerts').innerHTML=CFG.alerts.length?CFG.alerts.map(a=>`<div class="st"><i style="background:${a.last?C.acc:C.dim}"></i><div style="flex:1"><b style="direction:ltr;display:inline-block">${esc(a.sym)}</b> ${T[a.type]} ${esc(a.val)}<div class="note">${a.last?'הופעלה '+new Date(a.last).toLocaleString('he-IL'):'ממתינה'}</div></div><button class="x" data-del-al="${esc(a.id)}" aria-label="מחק">×</button></div>`).join(''):'<div class="note">אין התראות. ההתראות נבדקות בכל סריקה, וגם בסריקת הענן שנשלחת לטלפון.</div>'}
$('#aForm').onsubmit=e=>{e.preventDefault();const sym=$('#aSym').value.trim().toUpperCase();const val=+$('#aVal').value;if(!sym||!isFinite(val))return;CFG.alerts.push({id:uid(),sym,type:$('#aType').value,val});if(!CFG.wl.includes(sym))CFG.wl.push(sym);save();renderAlerts();e.target.reset();hlog('ADD','alert '+sym,'k')};

/* ================= PORTFOLIO ================= */
async function getFx(){if(S.fx&&Date.now()-S.fx.at<600000)return S.fx.v;try{const d=await fetchChart('ILS=X','1d');S.fx={v:d.price,at:Date.now()};return d.price}catch(e){return S.fx?S.fx.v:3.6}}
const curPf=()=>CFG.pfs.find(p=>p.id===CFG.pfSel)||CFG.pfs[0];
async function loadPortfolio(){const pf=curPf();if(!pf)return;const fx=await getFx();await Promise.all(pf.h.map(async h=>{const k=h.sym;const c=S.pf[k];if(c&&Date.now()-c.at<300000)return;try{const d=await fetchChart(k,'1d');d.a=analyze(d);S.pf[k]=d}catch(e){S.pf[k]={sym:k,err:errTxt(e),at:Date.now()}}}));renderPortfolio();checkAlerts()}
function renderPortfolio(){const pf=curPf();if(!pf)return;const fx=S.fx?S.fx.v:3.6;$('#pfSeg').innerHTML=CFG.pfs.map(p=>`<button data-pf="${esc(p.id)}" aria-pressed="${p.id===pf.id}">${esc(p.name)}</button>`).join('');$('#pfName').textContent=pf.name;
  const rows=pf.h.map((h,i)=>{const d=S.pf[h.sym]||S.data[h.sym];const live=d&&d.bars;const px=live?d.price:null;const toILS=d&&d.ccy==='USD'?fx:1;const val=px!=null?px*h.qty*toILS:null,cost=h.cost*h.qty*toILS,pl=val!=null?val-cost:null;const prev=live?d.bars.at(-2).c:null;const day=px!=null&&prev?(px-prev)*h.qty*toILS:null;return {h,i,d,px,val,cost,pl,day,toILS}});
  const tv=rows.reduce((s,r)=>s+(r.val||0),0),tc=rows.reduce((s,r)=>s+(r.val!=null?r.cost:0),0),tpl=tv-tc,td=rows.reduce((s,r)=>s+(r.day||0),0);
  $('#pfPnl').innerHTML=pf.h.length?`<span class="${tpl>=0?'up':'dn'}">${tpl>=0?'+':''}${money(tpl)}</span>`:'<span class="dim">₪0</span>';$('#pfVal').textContent=money(tv);$('#pfDay').innerHTML=`<span class="${td>=0?'up':'dn'}">${td>=0?'+':''}${money(td)}</span>`;$('#pfN').textContent=pf.h.length;$('#pfWL').textContent=`${rows.filter(r=>r.pl>0).length} / ${rows.filter(r=>r.pl<0).length}`;
  const kp=CFG.pfs.flatMap(p=>p.h).length;$('#kPnl').innerHTML=pf.h.length?`<span class="${tpl>=0?'up':'dn'}">${tpl>=0?'+':''}${money(tpl)}</span>`:'<span class="dim">—</span>';
  const cols=[C.acc,C.up,C.acc2,'#8fb3ff','#c38bff','#ff9f43','#5ee6ff','#e8e8e8'];$('#pfAlloc').innerHTML=rows.filter(r=>r.val).map((r,i)=>`<i style="width:${r.val/tv*100}%;background:${cols[i%cols.length]}"></i>`).join('');$('#pfLeg').innerHTML=rows.filter(r=>r.val).map((r,i)=>`<span><span style="color:${cols[i%cols.length]}">■</span> ${esc(short(r.h.sym))} ${fmt(r.val/tv*100,1)}%</span>`).join('');
  $('#pos tbody').innerHTML=rows.length?rows.map(r=>`<tr data-s="${esc(r.h.sym)}"><td><b>${esc(r.h.sym)}</b>${r.h.note?`<div class="note he">${esc(r.h.note)}</div>`:''}</td><td class="n">${fmt(r.h.qty,4)}</td><td class="n">${fmt(r.h.cost)}</td><td class="n">${r.px!=null?esc(r.d.cur)+fmt(r.px):esc(r.d&&r.d.err||'…')}</td><td class="n">${money(r.val)}</td><td class="n ${r.pl>=0?'up':'dn'}">${r.pl!=null?(r.pl>=0?'+':'')+money(r.pl):'—'}</td><td class="n ${r.pl>=0?'up':'dn'}">${r.pl!=null?pct(r.pl/r.cost*100):'—'}</td><td>${r.d&&r.d.a?`<span class="sc" style="background:${scCol(r.d.a.sc)}">${r.d.a.sc}</span>`:'—'}</td><td class="n">${r.val?fmt(r.val/tv*100,1)+'%':'—'}</td><td><button class="x" data-del-h="${r.i}" aria-label="remove">×</button></td></tr>`).join(''):`<tr><td colspan="10" class="empty">התיק ריק. הוסף החזקה למטה.</td></tr>`;
  // risk
  const eq=pfEquity(pf,fx);let vol=null,mdd=null;if(eq.length>20){const r=eq.slice(1).map((v,i)=>v[1]/eq[i][1]-1);const m=r.reduce((s,x)=>s+x,0)/r.length;vol=Math.sqrt(r.reduce((s,x)=>s+(x-m)**2,0)/r.length);let pk=0;mdd=0;eq.forEach(([,v])=>{pk=Math.max(pk,v);mdd=Math.min(mdd,v/pk-1)})}
  const top=rows.reduce((m,r)=>Math.max(m,r.val||0),0);$('#risk').innerHTML=`<div>תנודתיות יומית<b>${vol!=null?fmt(vol*100,2)+'%':'—'}</b></div><div>VaR 95% ליום<b class="dn">${vol!=null?money(-1.65*vol*tv):'—'}</b></div><div>ירידה מקס׳ (שנה)<b class="dn">${mdd!=null?fmt(mdd*100,1)+'%':'—'}</b></div><div>ריכוזיות (הגדול)<b class="${tv&&top/tv>.35?'dn':''}">${tv?fmt(top/tv*100,0)+'%':'—'}</b></div><div>שער דולר<b>${fmt(fx,3)}</b></div><div>ציון תיק משוקלל<b>${tv?fmt(rows.reduce((s,r)=>s+(r.d&&r.d.a&&r.val?r.d.a.sc*r.val:0),0)/tv,0):'—'}</b></div>`;
  drawPfEq(eq)}
function pfEquity(pf,fx){const series=pf.h.map(h=>{const d=S.pf[h.sym];if(!d||!d.bars)return null;const k=d.ccy==='USD'?fx:1;return new Map(d.bars.map(b=>[new Date(b.t).toISOString().slice(0,10),b.c*h.qty*k]))}).filter(Boolean);if(!series.length)return [];
  const dates=[...series[0].keys()].filter(dt=>series.every(m=>m.has(dt))).sort();return dates.map(dt=>[dt,series.reduce((s,m)=>s+m.get(dt),0)])}
function drawPfEq(eq){const [x,W,H]=cx('cPf');if(!x)return;if(!eq||eq.length<2)return noData(x,W,H,'add holdings to see the curve');const v=eq.map(e=>e[1]);const mx=Math.max(...v),mn=Math.min(...v);const X=i=>6+i/(v.length-1)*(W-70),Y=q=>8+(mx-q)/((mx-mn)||1)*(H-26);
  const pf=curPf();const cost=pf.h.reduce((s,h)=>{const d=S.pf[h.sym];return s+h.cost*h.qty*(d&&d.ccy==='USD'?(S.fx?S.fx.v:3.6):1)},0);
  x.font=mono(9.5);x.textAlign='left';for(let g=0;g<=4;g++){const q=mn+(mx-mn)*g/4;x.strokeStyle=C.ln;x.beginPath();x.moveTo(6,Y(q));x.lineTo(W-66,Y(q));x.stroke();x.fillStyle=C.dim;x.fillText(money(q),W-62,Y(q)+3)}
  if(cost>mn&&cost<mx){x.strokeStyle=C.acc2;x.setLineDash([3,3]);x.beginPath();x.moveTo(6,Y(cost));x.lineTo(W-66,Y(cost));x.stroke();x.setLineDash([]);x.fillStyle=C.acc2;x.fillText('COST BASIS',10,Y(cost)-3)}
  path(x,v.map((q,i)=>[X(i),Y(q)]));x.lineTo(X(v.length-1),H-16);x.lineTo(X(0),H-16);x.closePath();const g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,rgba(C.acc,.3));g.addColorStop(1,rgba(C.acc,0));x.fillStyle=g;x.fill();
  path(x,v.map((q,i)=>[X(i),Y(q)]));x.strokeStyle=C.acc;x.lineWidth=2;x.shadowColor=C.acc;x.shadowBlur=8;x.stroke();x.shadowBlur=0;x.lineWidth=1;
  x.fillStyle=C.dim;x.textAlign='center';[0,Math.floor(eq.length/2),eq.length-1].forEach(i=>x.fillText(eq[i][0].slice(5),clamp(X(i),20,W-90),H-3))}
$('#hForm').onsubmit=e=>{e.preventDefault();const sym=$('#hSym').value.trim().toUpperCase();const qty=+$('#hQty').value,cost=+$('#hCost').value;if(!/^[A-Z0-9.^=-]{1,15}$/.test(sym)||!(qty>0)||!(cost>0))return;curPf().h.push({sym,qty,cost,date:$('#hDate').value||'',note:$('#hNote').value.trim().slice(0,60)});save();e.target.reset();hlog('ADD',`${sym} → ${curPf().name}`,'k');loadPortfolio()};
$('#pfNew').onclick=()=>{const name='תיק '+(CFG.pfs.length+1);CFG.pfs.push({id:uid(),name,h:[]});CFG.pfSel=CFG.pfs.at(-1).id;save();renderPortfolio();toast('נוצר '+name+'. אפשר לשנות שם בלחיצה כפולה על הכפתור.')};
document.addEventListener('dblclick',e=>{const b=e.target.closest('[data-pf]');if(!b)return;const pf=CFG.pfs.find(p=>p.id===b.dataset.pf);const inp=document.createElement('input');inp.value=pf.name;inp.style.width='120px';b.replaceWith(inp);inp.focus();const done=()=>{pf.name=inp.value.trim().slice(0,24)||pf.name;save();renderPortfolio()};inp.onblur=done;inp.onkeydown=k=>{if(k.key==='Enter')inp.blur()}});
$('#pfAi').onclick=async()=>{const out=$('#pfAiOut');out.hidden=false;if(!S.sample){out.textContent='ניתוח AI לא זמין בתצוגה הזו.';return}const pf=curPf();if(!pf.h.length){out.textContent='התיק ריק.';return}
  const lines=pf.h.map(h=>{const d=S.pf[h.sym];return `${h.sym}: כמות ${h.qty}, עלות ${h.cost}, מחיר ${d&&d.price?fmt(d.price):'?'} ${d?d.ccy:''}, ציון טכני ${d&&d.a?d.a.sc:'?'}, מגמה ${d&&d.a?d.a.trend:'?'}, RSI ${d&&d.a?fmt(d.a.r,0):'?'}`}).join('\n');
  await aiStream(out,`אתה מנהל תיקים ואנליסט טכני. כתוב בעברית, עד 220 מילים, בנקודות: מצב כללי של התיק "${pf.name}", פיזור וריכוזיות, סיכונים בולטים, אילו פוזיציות במגמה חלשה לפי הנתונים, ושאלות לבדיקה. בלי המלצת קנייה/מכירה. סיים ב"זה לא ייעוץ השקעות".\n${lines}\n${$('#risk').innerText.replace(/\n/g,' | ')}`,$('#pfAi'))};

/* ================= NEWS ================= */
async function loadNews(){if(!S.live){$('#nG').innerHTML=$('#nY').innerHTML='<div class="empty">חדשות זמינות רק עם חיבור Zapier פעיל.</div>';return}$('#newsBtn').disabled=true;
  try{const p=await zget('https://www.globes.co.il/webservice/rss/rssfeeder.asmx/FeederNode',{iID:'585'});S.news.g=dedupe(collectItems(p)).slice(0,25);renderNews('g')}catch(e){$('#nG').innerHTML=`<div class="empty">${esc(errTxt(e))}</div>`}
  const syms=[...new Set([...CFG.pfs.flatMap(p=>p.h.map(h=>h.sym)),CFG.sel,...CFG.wl.slice(0,6)])].slice(0,8);const all=[];
  for(const s of syms){try{const p=await zget('https://query1.finance.yahoo.com/v1/finance/search',{q:s.replace('.TA','').replace('-USD',''),newsCount:'6',quotesCount:'0'});collectItems(p).forEach(n=>{n.sym=s;all.push(n)})}catch(e){}}
  S.news.y=dedupe(all).sort((a,b)=>b.time-a.time).slice(0,40);renderNews('y');$('#newsBtn').disabled=false;hlog('NEWS',`${S.news.g.length} globes · ${S.news.y.length} yahoo`,'k')}
const dedupe=a=>{const m=new Map();a.forEach(n=>{if(safeUrl(n.link)&&!m.has(n.link))m.set(n.link,n)});return [...m.values()]};
function renderNews(k){const list=S.news[k];const el=k==='g'?$('#nG'):$('#nY');(k==='g'?$('#nGMeta'):$('#nYMeta')).textContent=list.length+' items';
  el.innerHTML=list.length?list.map(n=>`<div class="ni" ${k==='y'?'dir="ltr" style="text-align:left"':''}><a href="${esc(safeUrl(n.link))}" target="_blank" rel="noopener">${esc(n.title)}</a><div class="mt">${n.sym?`<span class="tag">${esc(n.sym)}</span>`:''}${n.pub?`<span>${esc(n.pub)}</span>`:''}<span>${n.time?new Date(n.time).toLocaleString('he-IL',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):''}</span></div></div>`).join(''):'<div class="empty">אין פריטים.</div>'}
$('#newsBtn').onclick=loadNews;

/* ================= JOBS ================= */
const AREAS={ashk:['אשקלון','שדרות','אשדוד','נתיבות','קריית גת','קרית גת','קריית מלאכי','חוף אשקלון','יבנה','גן יבנה','באר טוביה'],bs:['באר שבע','אופקים','נתיבות','דימונה','עומר','ערד','להבים','ירוחם'],center:['תל אביב','רמת גן','פתח תקווה','ראשון לציון','רחובות','חולון','בני ברק','ראש העין','לוד','גבעתיים','נס ציונה','מודיעין'],sharon:['הרצליה','רעננה','כפר סבא','נתניה','הוד השרון','רמת השרון'],jlm:['ירושלים','בית שמש','מבשרת','מודיעין'],north:['חיפה','יקנעם','כרמיאל','נצרת','עפולה','קריית שמונה','מגדל העמק','עכו','נהריה'],all:[]};
const PIPE=[['','—'],['saved','שמור'],['applied','הגשתי'],['interview','ראיון'],['rejected','נדחה']];
function parseDrushim(html){const doc=new DOMParser().parseFromString(html,'text/html');return [...doc.querySelectorAll('article[data-nagish="job-card-item"]')].map(a=>{const t=a.querySelector('[data-nagish="job-card-title"]');const co=a.querySelector('[class*="companyName"]');const meta=[...a.querySelectorAll('[class*="job-card-meta-module"][class*="__text"]')].map(e=>e.textContent.trim());const href=a.querySelector('a[data-testid="job-card-details-link"]')?.getAttribute('href')||'';const tags=[...a.querySelectorAll('[class*="tooltip"][class*="__item"]')].map(e=>e.textContent.trim());
  return {title:t?t.textContent.trim():'',company:co?co.textContent.replace(/‏/g,'').trim():'',loc:meta[0]||'',date:meta.at(-1)||'',meta:[...new Set(meta.slice(1,-1).concat(tags))],desc:a.querySelector('p[class*="description"]')?.textContent.trim()||'',url:/^\/job\/\d+/.test(href)?'https://www.drushim.co.il'+href:'',src:'דרושים'}}).filter(j=>j.title)}
function parseJobmaster(html){const doc=new DOMParser().parseFromString(html,'text/html');return [...doc.querySelectorAll('article.JobItem')].map(a=>{const t=a.querySelector('a.CardHeader');const href=t?.getAttribute('href')||'';const loc=a.querySelector('a[href^="/jobs/l-"]');const date=[...a.querySelectorAll('span.Gray')].map(s=>s.textContent.trim()).find(s=>/פורסם|לפני|\d\d\/\d\d/.test(s))||'';
  return {title:t?t.textContent.trim():'',company:(a.querySelector('.CompanyNameLink')?.textContent||'').trim(),loc:loc?loc.textContent.trim():'',date:date.replace('פורסם ',''),meta:[...a.querySelectorAll('a[href^="/jobs/q-"]')].map(x=>x.textContent.trim()).slice(0,4),desc:a.querySelector('.jobShortDescription')?.textContent.trim()||'',url:/^\/jobs\/checknum\.asp\?key=\d+/.test(href)?'https://www.jobmaster.co.il'+href:'',src:'JobMaster'}}).filter(j=>j.title)}
function scoreJob(j,kws,cities){let s=0;const L=j.loc+' '+j.meta.join(' ');const T=(j.title+' '+j.desc+' '+j.meta.join(' ')).toLowerCase();j.inArea=!cities.length||cities.some(c=>L.includes(c));j.hybrid=/היברידי|מרחוק|remote|מהבית/i.test(L+' '+j.desc);
  if(j.inArea)s+=45;else if(CFG.jf.hy&&j.hybrid)s+=24;const hit=kws.filter(k=>T.includes(k.toLowerCase())).length;s+=hit?Math.min(32,16+hit*8):4;if(/דק|שעה|שעות/.test(j.date))s+=23;else if(/יום|אתמול|ימים/.test(j.date))s+=15;else s+=6;return Math.min(100,s)}
async function scanJobs(manual){const jf=CFG.jf;const kws=jf.kw.split(/[,،;]/).map(x=>x.trim()).filter(Boolean).slice(0,6);if(!kws.length)return;const cities=AREAS[jf.area]||[];
  $('#jLinks').innerHTML=extLinks(kws[0],cities);if(!S.live){$('#jList').innerHTML='<div class="empty">סריקת משרות צריכה את חיבור Zapier. בתצוגה הזו הוא לא זמין, ולכן לא מוצגות משרות (לא ממציאים משרות).</div>';return}
  $('#jBtn').disabled=true;$('#jMeta').textContent='סורק…';const reqs=[];kws.forEach(k=>{reqs.push(['d',k]);reqs.push(['m',k,''])});kws.slice(0,3).forEach(k=>cities.slice(0,2).forEach(c=>reqs.push(['m',k,c])));
  const found=new Map();let errs=0,done=0;let i=0;
  const work=async()=>{while(i<reqs.length){const [src,k,c]=reqs[i++];try{const p=src==='d'?await zget('https://www.drushim.co.il/jobs/search/'+encodeURIComponent(k)+'/'):await zget('https://www.jobmaster.co.il/jobs/',c?{q:k,l:c}:{q:k});const html=dig(p,'html');if(!html)throw new Error('empty');(src==='d'?parseDrushim(html):parseJobmaster(html)).forEach(j=>{const key=j.url||(j.title+j.company);if(!found.has(key))found.set(key,j)})}catch(e){errs++;hlog('ERR',`jobs ${src==='d'?'drushim':'jobmaster'} "${k}${c?' '+c:''}" ${errTxt(e)}`,'x')}done++;$('#jMeta').textContent=`סורק ${done}/${reqs.length}…`}};
  await Promise.all([work(),work(),work()]);
  const ex=jf.ex.split(/[,،;]/).map(x=>x.trim()).filter(Boolean);let list=[...found.values()].filter(j=>!ex.some(w=>(j.title+' '+j.desc).includes(w))).filter(j=>!jf.scope||(j.meta.join(' ')+' '+j.desc).includes(jf.scope));
  list.forEach(j=>{j.sc=scoreJob(j,kws,cities);j.isNew=!!j.url&&!seen.has(j.url)});if(jf.only)list=list.filter(j=>j.inArea||(jf.hy&&j.hybrid));list.sort((a,b)=>b.sc-a.sc);S.jobs=list;
  const newOnes=list.filter(j=>j.isNew&&j.inArea);if(!manual&&newOnes.length){toast(`🔔 ${newOnes.length} משרות חדשות באזור: ${newOnes[0].title}`);hlog('JOBS',`${newOnes.length} new in area`,'k',newOnes[0].title,'NEW')}
  list.forEach(j=>j.url&&seen.add(j.url));LS.set('seen',[...seen].slice(-1500));renderJobs();$('#jBtn').disabled=false;
  $('#jMeta').textContent=`${list.length} משרות · ${list.filter(j=>j.isNew).length} חדשות · ${list.filter(j=>j.inArea).length} באזור · ${new Date().toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'})}${errs?' · '+errs+' שגיאות':''}`}
function renderJobs(){const pc={saved:0,applied:0,interview:0,rejected:0};Object.values(CFG.pipe).forEach(p=>{if(pc[p.st]!=null)pc[p.st]++});$('#pipe').innerHTML=PIPE.slice(1).map(([k,n])=>`<div><span class="note">${n}</span><b>${pc[k]}</b></div>`).join('');
  const cloud=(S.cloud&&S.cloud.jobs||[]).filter(cj=>!S.jobs.some(j=>j.url===cj.url)).map(j=>({...j,meta:j.meta||[],src:(j.src||'')+' · ענן',sc:j.sc||50}));const list=[...S.jobs,...cloud];
  $('#jList').innerHTML=list.length?list.slice(0,120).map(j=>{const st=CFG.pipe[j.url]?.st||'';return `<article class="job"><span class="sc" style="background:${scCol(j.sc)}">${j.sc}</span><h3>${safeUrl(j.url)?`<a href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.title)}</a>`:esc(j.title)}${j.isNew?'<span class="new">NEW</span>':''}</h3>${safeUrl(j.url)?`<select data-pipe="${esc(j.url)}" aria-label="סטטוס">${PIPE.map(([k,n])=>`<option value="${k}"${k===st?' selected':''}>${n}</option>`).join('')}</select>`:'<span></span>'}<div class="mt"><span>${esc(j.company||'חסוי')}</span><span class="${j.inArea?'up':''}">📍 ${esc(j.loc||'—')}</span>${(j.meta||[]).slice(0,3).map(m=>`<span>${esc(m)}</span>`).join('')}<span>${esc(j.date)}</span><span class="tag">${esc(j.src)}</span></div><p>${esc(j.desc)}</p></article>`}).join(''):'<div class="empty">לא נמצאו משרות. נסה מילים רחבות יותר או אזור רחב יותר.</div>';$('#jSrc').textContent='drushim · jobmaster'+(cloud.length?' · cloud':'')}
document.addEventListener('change',e=>{const s=e.target.closest('[data-pipe]');if(!s)return;const url=s.dataset.pipe;const j=S.jobs.find(x=>x.url===url)||{};if(!s.value)delete CFG.pipe[url];else CFG.pipe[url]={st:s.value,title:(j.title||'').slice(0,90),company:(j.company||'').slice(0,40),t:Date.now()};save();renderJobs()});
function extLinks(k,cities){const loc=cities[0]||'ישראל';const q=encodeURIComponent(k);const L=[['LinkedIn',`https://www.linkedin.com/jobs/search/?keywords=${q}&location=${encodeURIComponent(loc+', Israel')}`],['Facebook',`https://www.facebook.com/search/posts/?q=${encodeURIComponent('דרושים '+k+' '+loc)}`],['AllJobs',`https://www.alljobs.co.il/SearchResultsGuest.aspx?freetxt=${q}`],['Indeed',`https://il.indeed.com/jobs?q=${q}&l=${encodeURIComponent(loc)}`],['Google Jobs',`https://www.google.com/search?q=${encodeURIComponent('דרושים '+k+' '+loc)}&ibp=htl;jobs`],['GotFriends',`https://www.gotfriends.co.il/jobs/?q=${q}`]];return L.map(([n,u])=>`<a href="${esc(u)}" target="_blank" rel="noopener">${n}</a>`).join('')}
function jfToForm(){const j=CFG.jf;$('#jKw').value=j.kw;$('#jArea').value=j.area;$('#jScope').value=j.scope;$('#jEx').value=j.ex;$('#jHy').checked=j.hy;$('#jOnlyArea').checked=j.only}
function formToJf(){CFG.jf={kw:$('#jKw').value.trim(),area:$('#jArea').value,scope:$('#jScope').value,ex:$('#jEx').value.trim(),hy:$('#jHy').checked,only:$('#jOnlyArea').checked};save()}
$('#jForm').onsubmit=e=>{e.preventDefault();formToJf();scanJobs(true)};['#jHy','#jOnlyArea','#jArea','#jScope'].forEach(s=>$(s).addEventListener('change',()=>{formToJf();if(S.jobs.length){const kws=CFG.jf.kw.split(/[,،;]/).map(x=>x.trim()).filter(Boolean);S.jobs.forEach(j=>j.sc=scoreJob(j,kws,AREAS[CFG.jf.area]||[]));S.jobs.sort((a,b)=>b.sc-a.sc);renderJobs()}}));
function jobSchedule(){clearInterval(S.timers.jobs);if($('#jAuto').checked)S.timers.jobs=setInterval(()=>{if(!document.hidden)scanJobs(false)},20*60000)}$('#jAuto').onchange=jobSchedule;
$('#jAi').onclick=async()=>{const out=$('#jAiOut');out.hidden=false;if(!S.sample){out.textContent='דירוג AI לא זמין בתצוגה הזו.';return}if(!S.jobs.length){out.textContent='קודם סרוק משרות.';return}
  const list=S.jobs.slice(0,30).map((j,i)=>`${i+1}. ${j.title} | ${j.company} | ${j.loc} | ${j.date} | ${j.meta.join(', ')} | ${j.desc.slice(0,200)}`).join('\n');
  await aiStream(out,`אתה יועץ קריירה. כתוב בעברית. המועמד מחפש: "${CFG.jf.kw}" באזור "${$('#jArea').selectedOptions[0].textContent}". פרופיל: ${$('#jProf').value.trim()||'לא צוין'}.\nדרג את 6 המשרות המתאימות ביותר מהרשימה: מספר ושם, למה מתאים (שורה), פער אפשרי (שורה). אחר כך 3 טיפים קצרים לקורות החיים ולמכתב מקדים לפי המשרות. אל תמציא משרות.\n${list}`,$('#jAi'))};

/* ================= AI ================= */
async function aiStream(out,prompt,btn){out.hidden=false;out.textContent='חושב…';if(btn)btn.disabled=true;try{await S.sample(prompt,{modelTier:'default',onText:({text})=>{out.textContent=text}})}catch(e){out.textContent=e.code==='rate_limited'?'יותר מדי בקשות, נסה בעוד דקה.':e.code==='not_granted'?'צריך לאשר בקשות ל-Claude.':'נכשל: '+(e.message||e.code)}if(btn)btn.disabled=false}
$('#aiBtn').onclick=()=>{const d=sel();const out=$('#aiOut');if(!S.sample){out.hidden=false;out.textContent='ניתוח AI לא זמין בתצוגה הזו.';return}if(!d||!d.a)return;const a=d.a;
  const mtf=TFK.map(tf=>{const m=S.mtf[CFG.sel+'|'+tf];return m&&m.a?`${TF[tf][2]}:${m.a.sc}`:''}).filter(Boolean).join(', ');
  aiStream(out,`אתה אנליסט טכני בכיר. כתוב בעברית, עד 260 מילים, בכותרות קצרות: תמונת מצב, מגמה ומומנטום, רמות (תמיכה/התנגדות/פיבונאצ׳י), התאמה בין טווחי זמן, תרחיש שורי ותרחיש דובי עם רמות אישור/ביטול, מה לעקוב. בלי המלצת קנייה/מכירה; סיים ב"זה לא ייעוץ השקעות".
${d.sym} (${d.name}) · טווח ${TF[d.tf][2]} · ${d.live?'נתוני Yahoo':'סימולציה'} · מחיר ${fmt(a.last)} ${d.ccy} · ציון ${a.sc} (${a.verdict[0]})
שיטות: ${a.M.map(m=>`${m.name}=${m.val} (${fmt(m.vote*100,0)})`).join('; ')}
קבוצות: ${GROUPS.map(([k,n])=>`${n} ${fmt(a.G[k].v*100,0)}`).join(', ')}
ריבוי טווחים: ${mtf}
מונטה קרלו יציאה: ${EX?`P(TP) ${fmt(EX.pt*100,0)}% P(SL) ${fmt(EX.ps*100,0)}%`:'—'} · נחיל: P(up) ${SW?fmt(SW.p*100,0)+'%':'—'}
אסטרטגיה מנצחת בבדיקה: ${S.harness&&S.harness.best?`${S.harness.best.name} test ${fmt(S.harness.best.test,1)}%`:'—'}`,$('#aiBtn'))};

async function aiBrief(){const out=$('#briefOut');if(!S.sample){out.hidden=false;out.textContent='ניתוח AI לא זמין בתצוגה הזו.';return}const m=S.mkt;if(!m){out.hidden=false;out.textContent='קודם סריקה.';return}
  const top=(S.plans||[]).slice(0,8).map(p=>`${p.d.sym} ${p.long?'LONG':'SHORT'} ציון ${p.d.a.sc} כניסה ${fmt(p.e)} סטופ ${fmt(p.stop)} יעד ${fmt(p.tgt)} R:R ${fmt(p.rr,2)} פגיעה היסטורית ${p.P!=null?fmt(p.P*100,0)+'%':'?'} תוחלת ${p.ex!=null?fmt(p.ex,2)+'%':'?'} התאמת טווחים ${p.conf}`).join('\n');
  const lead=Object.values(S.data).filter(d=>d&&d.a&&d.tf===CFG.tf).sort((a,b)=>b.a.rsPct-a.a.rsPct).slice(0,6).map(d=>`${d.sym} RS ${fmt(d.a.rsPct,0)}`).join(', ');
  await aiStream(out,`אתה ראש דסק מסחר. כתוב תדריך בעברית, עד 300 מילים, בכותרות קצרות: מצב השוק (משטר ${m.reg}, VIX ${m.vx!=null?fmt(m.vx,1):'?'}, רוחב ${m.breadth!=null?fmt(m.breadth,0)+'%':'?'}, עולות/יורדות ${m.adv}/${m.dec}, מגמת S&P ${m.spT}), אמינות המודל לפי הבדיקה ההיסטורית (פגיעה בלונג ${m.pooled.longHit!=null?fmt(m.pooled.longHit*100,1)+'%':'?'} מול בסיס ${m.pooled.baseWin!=null?fmt(m.pooled.baseWin*100,0)+'%':'?'}, n=${m.pooled.longN}, מתאם ${fmt(m.pooled.corr,3)}), 3–5 הסטאפים הבולטים ולמה, מה עלול לשבור אותם, ומה לעקוב היום. בלי המלצת קנייה/מכירה; סיים ב"זה לא ייעוץ השקעות". טווח: ${TF[CFG.tf][2]}.\nסטאפים:\n${top||'אין'}\nחוזק יחסי מוביל: ${lead}`,$('#briefBtn'))}
/* ================= RESULTS: track record, leaderboard, grade, final report ================= */
let TRACK=LS.get('track',{items:[]});let trackDirty=false,trackSaving=false;
const dayKey=t=>new Date(t).toISOString().slice(0,10);
function recordPicks(){if(!S.live||CFG.tf!=='1d'||!S.plans)return;const today=dayKey(Date.now());const have=new Set(TRACK.items.map(p=>p.id));let n=0;
  S.plans.filter(p=>p.ex!=null&&p.ex>0&&p.P!=null&&!p.d.cached).slice(0,8).forEach(p=>{const id=today+':'+p.d.sym+':'+(p.long?'L':'S');if(have.has(id))return;
    TRACK.items.push({id,sym:p.d.sym,side:p.long?'L':'S',d:today,t:p.d.bars.at(-1).t,e:+p.e.toPrecision(7),stop:+p.stop.toPrecision(7),tgt:+p.tgt.toPrecision(7),sc:p.d.a.sc,P:+(p.P).toFixed(3),st:'open'});n++});
  if(n){trackDirty=true;hlog('TRACK',`${n} new picks recorded for forward tracking`,'k')}}
function evalTrack(){let ch=0;TRACK.items.forEach(p=>{if(p.st!=='open')return;const d=(CFG.tf==='1d'&&S.data[p.sym]&&S.data[p.sym].bars?S.data[p.sym]:null)||S.mtf[p.sym+'|1d']||S.pf[p.sym];if(!d||!d.bars)return;
  const after=d.bars.filter(b=>b.t>p.t);let res=null;for(let i=0;i<after.length;i++){const b=after[i];if(p.side==='L'){if(b.l<=p.stop){res=['loss',p.stop,b.t];break}if(b.h>=p.tgt){res=['win',p.tgt,b.t];break}}else{if(b.h>=p.stop){res=['loss',p.stop,b.t];break}if(b.l<=p.tgt){res=['win',p.tgt,b.t];break}}if(i>=19){res=['time',b.c,b.t];break}}
  const lastC=after.length?after.at(-1).c:p.e;p.bars=after.length;p.cur=+lastC.toPrecision(7);
  if(res){p.st=res[0];p.exit=+res[1].toPrecision(7);p.closedAt=res[2];p.r=+(((p.side==='L'?p.exit/p.e-1:1-p.exit/p.e)*100)-.3).toFixed(2);ch++}else p.u=+(((p.side==='L'?lastC/p.e-1:1-lastC/p.e)*100)).toFixed(2)});
  if(ch){trackDirty=true;hlog('TRACK',`${ch} picks closed`,'k')}
  const closed=TRACK.items.filter(p=>p.st!=='open');if(TRACK.items.length>400){const keep=TRACK.items.filter(p=>p.st==='open');TRACK.items=[...closed.slice(-(400-keep.length)),...keep]}
  saveTrack()}
async function saveTrack(){LS.set('track',TRACK);if(!trackDirty||!S.db||trackSaving)return;trackSaving=true;trackDirty=false;try{await S.db.doc('track/picks').set({items:TRACK.items,at:Date.now()})}catch(e){trackDirty=true}trackSaving=false}
async function loadTrack(){if(!S.db)return;try{const s=await S.db.doc('track/picks').get();if(s.exists){const it=(s.data().items||[]);const m=new Map(TRACK.items.map(p=>[p.id,p]));it.forEach(p=>{const l=m.get(p.id);if(!l||(l.st==='open'&&p.st!=='open'))m.set(p.id,p)});TRACK.items=[...m.values()].sort((a,b)=>a.t-b.t);LS.set('track',TRACK)}}catch(e){}}
function trackStats(){const c=TRACK.items.filter(p=>p.st!=='open');const o=TRACK.items.filter(p=>p.st==='open');const w=c.filter(p=>p.r>0);
  const sum=c.reduce((s,p)=>s+p.r,0);let eq=100,pk=100,dd=0;c.slice().sort((a,b)=>a.closedAt-b.closedAt).forEach(p=>{eq*=1+p.r/100/5;pk=Math.max(pk,eq);dd=Math.min(dd,eq/pk-1)});
  const exp=c.length?sum/c.length:null;const expP=c.length?c.reduce((s,p)=>s+p.P,0)/c.length:null;
  return {n:c.length,open:o.length,win:c.length?w.length/c.length:null,avg:exp,sum,dd:dd*100,expP,avgW:w.length?w.reduce((s,p)=>s+p.r,0)/w.length:null,avgL:c.length-w.length?c.filter(p=>p.r<=0).reduce((s,p)=>s+p.r,0)/(c.length-w.length):null,eq}}
/* ---- per-symbol harness for leaderboard (idle, chunked) ---- */
S.hx={};let hxQ=[],hxRun=false;
function harnessAll(){hxQ=Object.values(S.data).filter(d=>d&&d.a&&d.bars&&d.bars.length>=60&&d.tf===CFG.tf&&!/^\^/.test(d.sym)).map(d=>d.sym);if(!hxRun)hxStep()}
function hxStep(){const s=hxQ.shift();if(!s){hxRun=false;renderResults();return}hxRun=true;try{const h=runHarness(S.data[s]);if(h)S.hx[s]={tf:h.tf,at:Date.now(),kept:h.kept.map(k=>({name:k.name,fam:k.fam,test:k.test,sortino:k.sortino,p:k.p,pf:k.pf,win:k.win,dd:k.dd,folds:k.foldsPos})),fams:h.cands.map(k=>({fam:k.fam,kept:k.kept,test:k.test,bh:k.bhTest})),bh:h.cands[0]?h.cands[0].bhTest:0}}catch(e){}setTimeout(hxStep,25)}
const FAM={sma:'Trend · moving averages',rsi:'Mean reversion · RSI',brk:'Breakout · Donchian',macd:'Momentum · MACD',bb:'Mean reversion · Bollinger',tf:'Trend + flat filter',mom:'Momentum 20',eng:'ENGINE score'};
function leaderboard(){const H=Object.entries(S.hx).filter(([,h])=>h.tf===CFG.tf);const fam={};H.forEach(([s,h])=>h.fams.forEach(f=>{const a=fam[f.fam]||(fam[f.fam]={n:0,kept:0,sum:0,beat:0,syms:new Set()});a.n++;a.sum+=f.test;if(f.kept){a.kept++;a.syms.add(s)}if(f.test>f.bh)a.beat++}));
  const fams=Object.entries(fam).map(([k,a])=>({k,name:FAM[k]||k,n:a.n,keptPct:a.kept/a.n*100,avg:a.sum/a.n,beat:a.beat/a.n*100,syms:a.syms.size})).sort((a,b)=>b.keptPct-a.keptPct||b.avg-a.avg);
  const pairs=H.flatMap(([s,h])=>h.kept.map(k=>({s,...k}))).sort((a,b)=>a.p-b.p||b.sortino-a.sortino).slice(0,10);return {fams,pairs,n:H.length}}
function modelGrade(){const p=S.mkt&&S.mkt.pooled;if(!p||p.longN<30)return {g:'—',t:'מעט מדי נתונים לדירוג',cls:'ac'};const edge=(p.longHit-p.baseWin)*100,sedge=p.shortHit!=null?(p.shortHit-(1-p.baseWin))*100:0;
  let g='C',t='יתרון קטן מאוד – להתייחס בזהירות',cls='ac';if(p.corr<-.05||edge<-3){g='F';t='בטווח הזה הציון עבד הפוך – לא לסמוך עליו';cls='dn'}else if(edge<0){g='D';t='אין יתרון מעבר למקרה';cls='dn'}else if(edge>=5&&p.corr>=.08&&p.longN>=300){g='A';t='יתרון היסטורי ברור ועקבי';cls='up'}else if(edge>=2&&p.corr>=.04){g='B';t='יתרון היסטורי סביר';cls='up'}
  return {g,t,cls,edge,sedge}}
/* ---- render ---- */
function renderResults(){if(!$('#v-results'))return;renderIdeas();const m=S.mkt;const gr=modelGrade();const ts=trackStats();const lb=leaderboard();const plans=S.plans||[];const longs=plans.filter(p=>p.long).slice(0,6),shorts=plans.filter(p=>!p.long).slice(0,6);
  const pf=CFG.pfs.map(p=>pfSummary(p)).filter(Boolean);const jobsIn=S.jobs.filter(j=>j.inArea),jobsNew=S.jobs.filter(j=>j.isNew);const pc={saved:0,applied:0,interview:0};Object.values(CFG.pipe).forEach(p=>{if(pc[p.st]!=null)pc[p.st]++});
  const ds=Object.values(S.data).filter(d=>d&&d.tf===CFG.tf);const ok=ds.filter(d=>d.a&&!d.stale).length;
  // hero
  $('#rsRegime').innerHTML=m?`<span class="${m.cls}">${m.reg}</span>`:'—';$('#rsRegSub').textContent=m?`S&P ${m.spT||'—'} · VIX ${m.vx!=null?fmt(m.vx,1):'—'} · רוחב ${m.breadth!=null?fmt(m.breadth,0)+'%':'—'} · ${m.adv}↑ ${m.dec}↓`:'';
  $('#rsGrade').innerHTML=`<span class="${gr.cls}">${gr.g}</span>`;$('#rsGradeSub').textContent=gr.t+(gr.edge!=null?` · יתרון ${gr.edge>=0?'+':''}${fmt(gr.edge,1)} נק׳ אחוז מעל המקרה`:'');
  $('#rsTrack').innerHTML=ts.n?`<span class="${ts.avg>=0?'up':'dn'}">${fmt(ts.win*100,0)}%</span>`:'—';$('#rsTrackSub').textContent=ts.n?`${ts.n} עסקאות סגורות · ממוצע ${pct(ts.avg)} · ${ts.open} פתוחות`:`${ts.open} סיגנלים במעקב · ממתין לסגירות`;
  $('#rsData').innerHTML=`${ok}<small class="dim"> / ${ds.length}</small>`;$('#rsDataSub').textContent=`${S.live?'LIVE':'SIM'} · ${S.lastScan?'סריקה '+new Date(S.lastScan.at).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'}):'—'} · ${TF[CFG.tf][2]}`;
  $('#rsBottom').innerHTML=bottomLine(m,gr,ts,longs,shorts,pf,jobsIn,jobsNew).map(t=>`<li>${t}</li>`).join('');
  // picks
  const row=p=>`<tr data-s="${esc(p.d.sym)}"><td><b>${esc(short(p.d.sym))}</b></td><td><span class="sc" style="background:${scCol(p.d.a.sc)}">${p.d.a.sc}</span></td><td class="n">${fmt(p.e)}</td><td class="n dn">${fmt(p.stop)}</td><td class="n up">${fmt(p.tgt)}</td><td class="n">${fmt(p.rr,1)}</td><td class="n">${p.P!=null?fmt(p.P*100,0)+'%':'—'}</td><td class="n ${p.ex>=0?'up':'dn'}">${p.ex!=null?pct(p.ex):'—'}</td><td class="n">${p.qty!=null?fmt(p.qty,p.qty<10?2:0):'—'}</td></tr>`;
  $('#rsLong tbody').innerHTML=longs.map(row).join('')||'<tr><td colspan="9" class="empty">אין כרגע</td></tr>';$('#rsShort tbody').innerHTML=shorts.map(row).join('')||'<tr><td colspan="9" class="empty">אין כרגע</td></tr>';
  // track
  $('#rsTrStats').innerHTML=[['עסקאות סגורות',ts.n],['אחוז הצלחה',ts.win!=null?fmt(ts.win*100,1)+'%':'—'],['צפי לפי המודל',ts.expP!=null?fmt(ts.expP*100,0)+'%':'—'],['רווח ממוצע לעסקה',ts.avg!=null?pct(ts.avg):'—'],['רווח ממוצע / הפסד ממוצע',ts.avgW!=null?`${pct(ts.avgW)} / ${ts.avgL!=null?pct(ts.avgL):'—'}`:'—'],['סך הכל (סכום %)',ts.n?pct(ts.sum):'—'],['ירידה מקס׳ (20% לעסקה)',ts.n?fmt(ts.dd,1)+'%':'—'],['פתוחות',ts.open]].map(([k,v])=>`<div><span>${k}</span><b>${v}</b></div>`).join('');
  const tr=TRACK.items.slice().sort((a,b)=>b.t-a.t).slice(0,25);$('#rsTrack2 tbody').innerHTML=tr.length?tr.map(p=>`<tr data-s="${esc(p.sym)}"><td>${esc(p.d)}</td><td><b>${esc(short(p.sym))}</b></td><td class="${p.side==='L'?'up':'dn'}">${p.side==='L'?'LONG':'SHORT'}</td><td class="n">${fmt(p.e)}</td><td class="n">${fmt(p.stop)} / ${fmt(p.tgt)}</td><td class="${p.st==='win'?'up':p.st==='loss'?'dn':'ac'}">${{open:'פתוחה',win:'יעד ✓',loss:'סטופ ✗',time:'זמן'}[p.st]}</td><td class="n ${(p.r??p.u)>=0?'up':'dn'}">${p.r!=null?pct(p.r):p.u!=null?pct(p.u)+'*':'—'}</td><td class="n">${p.bars??0}</td></tr>`).join(''):`<tr><td colspan="8" class="empty">המעקב מתחיל כשסורקים בטווח יומי עם נתונים חיים. כל יום נשמרות עד 8 ההזדמנויות המובילות, והדף בודק מה קרה להן בפועל (יעד, סטופ או 20 ימים).</td></tr>`;
  // leaderboard
  $('#rsFam tbody').innerHTML=lb.fams.length?lb.fams.map(f=>`<tr><td>${esc(f.name)}</td><td class="n ${f.keptPct>=30?'up':''}">${fmt(f.keptPct,0)}%</td><td class="n ${f.avg>=0?'up':'dn'}">${pct(f.avg)}</td><td class="n">${fmt(f.beat,0)}%</td><td class="n">${f.syms}</td></tr>`).join(''):`<tr><td colspan="5" class="empty">מחשב…</td></tr>`;
  $('#rsPairs tbody').innerHTML=lb.pairs.length?lb.pairs.map(k=>`<tr data-s="${esc(k.s)}"><td><b>${esc(short(k.s))}</b></td><td>${esc(k.name)}</td><td class="n up">${pct(k.test)}</td><td class="n">${fmt(k.sortino,2)}</td><td class="n">${fmt(k.pf,2)}</td><td class="n">${k.folds}/3</td><td class="n up">${fmt(k.p,2)}</td></tr>`).join(''):`<tr><td colspan="7" class="empty">אין עדיין צמדים שעברו את כל המבחנים</td></tr>`;$('#rsLbMeta').textContent=`${lb.n} symbols tested · ${TF[CFG.tf][2]}`;
  // markets
  const grp={US:[],TA:[],CR:[]};ds.forEach(d=>{if(d.a&&!/^\^/.test(d.sym))grp[mkOf(d.sym)].push(d)});
  $('#rsMk').innerHTML=Object.entries(grp).map(([k,a])=>{const n=a.length;const av=n?a.reduce((s,d)=>s+d.a.sc,0)/n:null;const up=a.filter(d=>d.a.sc>=58).length,dn=a.filter(d=>d.a.sc<=42).length;const best=a.slice().sort((x,y)=>y.a.sc-x.a.sc)[0];return `<div class="mkc"><span>${{US:'ארה״ב',TA:'ת״א',CR:'קריפטו'}[k]}</span><b style="color:${av!=null?scCol(av):C.dim}">${av!=null?fmt(av,0):'—'}</b><div class="note">${n} סימולים · <span class="up">${up}↑</span> <span class="dn">${dn}↓</span>${best?` · מוביל ${esc(short(best.sym))}`:''}</div><div class="meter"><i style="width:${n?up/n*100:0}%;background:${C.up}"></i></div></div>`}).join('');
  // portfolios
  $('#rsPf').innerHTML=pf.length?pf.map(p=>`<div class="st"><i style="background:${p.pl>=0?C.up:C.dn}"></i><div style="flex:1"><b>${esc(p.name)}</b> · ${money(p.val)} · <span class="${p.pl>=0?'up':'dn'}">${p.pl>=0?'+':''}${money(p.pl)} (${pct(p.plp)})</span><div class="note">היום <span class="${p.day>=0?'up':'dn'}">${p.day>=0?'+':''}${money(p.day)}</span> · ציון משוקלל ${p.sc!=null?fmt(p.sc,0):'—'}${p.weak.length?' · חלשות: '+p.weak.map(esc).join(', '):''}</div></div></div>`).join(''):'<div class="note">אין החזקות בתיקים. מוסיפים בחדר "תיק".</div>';
  const hits=CFG.alerts.filter(a=>a.last&&Date.now()-a.last<864e5);$('#rsAl').textContent=hits.length?`🔔 ${hits.length} התראות הופעלו ב-24 השעות האחרונות`:'';
  // jobs
  $('#rsJobs').innerHTML=`<div class="stat"><div>נמצאו<b>${S.jobs.length}</b></div><div>באזור<b class="up">${jobsIn.length}</b></div><div>חדשות<b class="ac">${jobsNew.length}</b></div><div>הגשתי / ראיון<b>${pc.applied} / ${pc.interview}</b></div></div>`+(S.jobs.slice(0,5).map(j=>`<div class="st"><span class="sc" style="background:${scCol(j.sc)};min-width:30px;height:20px;font-size:11px">${j.sc}</span><div>${safeUrl(j.url)?`<a href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.title)}</a>`:esc(j.title)}<div class="note">${esc(j.company||'חסוי')} · ${esc(j.loc)} · ${esc(j.date)}</div></div></div>`).join('')||'<div class="note">עוד לא נסרקו משרות.</div>');
  // news
  $('#rsNews').innerHTML=[...S.news.g.slice(0,4),...S.news.y.slice(0,3)].map(n=>`<div class="st"><i style="background:${C.acc}"></i><div><a href="${esc(safeUrl(n.link))}" target="_blank" rel="noopener">${esc(n.title)}</a><div class="note">${n.sym?esc(n.sym)+' · ':''}${n.time?new Date(n.time).toLocaleString('he-IL',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}):''}</div></div></div>`).join('')||'<div class="note">החדשות נטענות בחדר "חדשות".</div>';
  drawTrackEq()}
function pfSummary(pf){if(!pf.h.length)return null;const fx=S.fx?S.fx.v:3.6;let val=0,cost=0,day=0,ws=0;const weak=[];pf.h.forEach(h=>{const d=S.pf[h.sym]||S.data[h.sym];if(!d||!d.bars)return;const k=d.ccy==='USD'?fx:1;const v=d.price*h.qty*k;val+=v;cost+=h.cost*h.qty*k;day+=(d.price-d.bars.at(-2).c)*h.qty*k;if(d.a){ws+=d.a.sc*v;if(d.a.sc<=42)weak.push(short(h.sym))}});if(!val)return null;return {name:pf.name,val,pl:val-cost,plp:(val/cost-1)*100,day,sc:ws/val,weak}}
function bottomLine(m,gr,ts,longs,shorts,pf,jobsIn,jobsNew){const L=[];
  if(m)L.push(`מצב השוק: <b class="${m.cls}">${m.reg}</b> — ${m.reg==='RISK-ON'?'מגמה חיובית ורוחב תומך':m.reg==='RISK-OFF'?'מגמה חלשה או תנודתיות גבוהה, כדאי להקטין סיכון':'תמונה מעורבת, סלקטיביות'}.`);
  L.push(`אמינות המודל בטווח ${TF[CFG.tf][2]}: <b class="${gr.cls}">ציון ${gr.g}</b> — ${gr.t}.`);
  if(longs.length)L.push(`ההזדמנויות המובילות ללונג: ${longs.slice(0,3).map(p=>`<b>${esc(short(p.d.sym))}</b> (${p.P!=null?fmt(p.P*100,0)+'%':'?'})`).join(', ')}.`);
  if(shorts.length)L.push(`החלשים ביותר: ${shorts.slice(0,3).map(p=>`<b>${esc(short(p.d.sym))}</b>`).join(', ')}.`);
  L.push(ts.n?`מעקב אמת על סיגנלים: ${fmt(ts.win*100,0)}% הצלחה ב-${ts.n} עסקאות, ממוצע ${pct(ts.avg)} לעסקה.`:`מעקב אמת: ${ts.open} סיגנלים פתוחים, עוד אין סגירות.`);
  pf.forEach(p=>L.push(`תיק ${esc(p.name)}: ${money(p.val)}, <span class="${p.pl>=0?'up':'dn'}">${p.pl>=0?'+':''}${pct(p.plp)}</span>${p.weak.length?`, פוזיציות חלשות: ${p.weak.map(esc).join(', ')}`:''}.`));
  if(S.jobs.length)L.push(`משרות: ${S.jobs.length} נמצאו, ${jobsIn.length} באזור, ${jobsNew.length} חדשות.`);
  return L}
function drawTrackEq(){const [x,W,H]=cx('cTrack');if(!x)return;const c=TRACK.items.filter(p=>p.st!=='open').sort((a,b)=>a.closedAt-b.closedAt);if(c.length<2)return noData(x,W,H,'equity of closed signals appears here');let e=100;const v=[100,...c.map(p=>e*=1+p.r/100/5)];const mx=Math.max(...v),mn=Math.min(...v);const X=i=>6+i/(v.length-1)*(W-50),Y=q=>6+(mx-q)/((mx-mn)||1)*(H-16);
  x.strokeStyle=C.ln;x.beginPath();x.moveTo(6,Y(100));x.lineTo(W-44,Y(100));x.stroke();path(x,v.map((q,i)=>[X(i),Y(q)]));x.strokeStyle=v.at(-1)>=100?C.up:C.dn;x.lineWidth=2;x.stroke();x.lineWidth=1;x.fillStyle=C.dim;x.font=mono(9.5);x.textAlign='left';x.fillText(fmt(v.at(-1),1),W-42,Y(v.at(-1))+3)}
function resultsText(){const m=S.mkt,gr=modelGrade(),ts=trackStats();const pl=S.plans||[];const L=[`ALPHA ENGINE · ${new Date().toLocaleString('he-IL')} · ${TF[CFG.tf][2]}`,`שוק: ${m?m.reg:'—'} (VIX ${m&&m.vx!=null?fmt(m.vx,1):'—'}, רוחב ${m&&m.breadth!=null?fmt(m.breadth,0)+'%':'—'})`,`אמינות מודל: ${gr.g} – ${gr.t}`,`מעקב אמת: ${ts.n?fmt(ts.win*100,0)+'% הצלחה ב-'+ts.n+' עסקאות, ממוצע '+pct(ts.avg):'אין סגירות עדיין'}`,'','ההזדמנויות המובילות:',...pl.slice(0,10).map((p,i)=>`${i+1}. ${p.d.sym} ${p.long?'לונג':'שורט'} · ציון ${p.d.a.sc} · כניסה ${fmt(p.e)} · סטופ ${fmt(p.stop)} · יעד ${fmt(p.tgt)} · סיכוי ${p.P!=null?fmt(p.P*100,0)+'%':'?'} · 1:${fmt(p.rr,1)}\n   למה: ${reasons(p).pro.slice(0,3).join('; ')}`),'',...CFG.pfs.map(pfSummary).filter(Boolean).map(p=>`תיק ${p.name}: ${money(p.val)} (${pct(p.plp)})`),S.jobs.length?`משרות: ${S.jobs.length} (${S.jobs.filter(j=>j.inArea).length} באזור)`:'','','ניתוח טכני ונתוני עבר, לא ייעוץ השקעות.'];return L.filter(x=>x!==undefined).join('\n')}
$('#rsCopy').onclick=async()=>{try{await navigator.clipboard.writeText(resultsText());toast('הסיכום הועתק')}catch(e){const o=$('#rsAiOut');o.hidden=false;o.textContent=resultsText()}};
$('#rsAi').onclick=()=>{const o=$('#rsAiOut');if(!S.sample){o.hidden=false;o.textContent='ניתוח AI לא זמין בתצוגה הזו.';return}const lb=leaderboard();aiStream(o,`אתה מנהל השקעות ראשי. כתוב "דוח מסכם" בעברית, עד 350 מילים, בכותרות: שורה תחתונה, מצב השוק, אמינות המערכת (כולל מעקב האמת וההבדל בינו לבין הבדיקה ההיסטורית), ההזדמנויות והסיכונים המובילים, אילו אסטרטגיות עובדות עכשיו, התיקים, משרות (אם יש), ומה לעשות בשבוע הקרוב כרשימת בדיקות. בלי המלצת קנייה/מכירה; סיים ב"זה לא ייעוץ השקעות".\n${resultsText()}\nאסטרטגיות לפי משפחה: ${lb.fams.map(f=>`${f.name}: נשארו ${fmt(f.keptPct,0)}%, ממוצע ${fmt(f.avg,1)}%`).join('; ')}\nצמדים מובילים: ${lb.pairs.slice(0,5).map(k=>`${k.s} ${k.name} ${fmt(k.test,1)}% p=${fmt(k.p,2)}`).join('; ')}`,$('#rsAi'))};


/* ---- ranked idea cards ---- */
let IDF='all';
const RSN={
 'EMA20 / SMA50 stack':(m,L)=>L?(m.vote>0?'מגמה עולה: המחיר מעל ממוצע 20, וממוצע 20 מעל 50':null):(m.vote<0?'מגמה יורדת: המחיר מתחת לממוצעים':null),
 'SMA50 / SMA200':(m,L)=>m.val==='golden'?'צלב זהב: ממוצע 50 מעל 200 (מגמה ארוכה חיובית)':'צלב מוות: ממוצע 50 מתחת ל-200',
 'ADX / DMI':m=>`מגמה ${parseFloat(m.val.split(' ')[1])>=25?'חזקה':'חלשה'} (${m.val.split(' +')[0]})`,
 'Parabolic SAR':(m)=>m.vote>0?'SAR מתחת למחיר – מגמה עולה פעילה':'SAR מעל המחיר – מגמה יורדת פעילה',
 'Ichimoku cloud':m=>({'above cloud':'מעל ענן איצ׳ימוקו','below cloud':'מתחת לענן איצ׳ימוקו','in cloud':'בתוך ענן איצ׳ימוקו (אזור החלטה)'}[m.val]),
 'RSI 14':m=>{const r=parseFloat(m.val);return r>70?`RSI ${m.val} – קנוי יתר`:r<30?`RSI ${m.val} – מכור יתר (פוטנציאל תיקון)`:r>55?`RSI ${m.val} – מומנטום חיובי`:r<45?`RSI ${m.val} – מומנטום שלילי`:`RSI ${m.val} – ניטרלי`},
 'MACD 12/26/9':m=>m.vote>0?'MACD חיובי ומתחזק':'MACD שלילי או נחלש',
 'Stochastic 14/3':m=>`סטוכסטי ${m.val}`,
 'CCI 20':m=>`CCI ${m.val}`,
 'ROC 12':m=>`שינוי של ${m.val} ב-12 נרות`,
 'Bollinger %B':m=>{const v=parseFloat(m.val);return v>1?'מעל רצועת בולינגר העליונה (מתוח)':v<0?'מתחת לרצועת בולינגר התחתונה (מתוח למטה)':`מיקום ${fmt(v*100,0)}% בתוך רצועת בולינגר`},
 'RSI divergence':m=>m.val==='bullish div'?'דיברגנס חיובי: המחיר בשפל חדש וה-RSI לא':m.val==='bearish div'?'דיברגנס שלילי: המחיר בשיא חדש וה-RSI לא':null,
 'Donchian 20':m=>m.vote>=.8?'פריצה לשיא 20 נרות':m.vote<=-.8?'שבירה לשפל 20 נרות':null,
 'Squeeze → break':m=>m.val==='SQUEEZE'?'כיווץ תנודתיות – תנועה חדה צפויה':null,
 'Range expansion':m=>m.vote?`נר רחב (${m.val}) בכיוון ${m.vote>0?'עולה':'יורד'}`:null,
 'OBV trend':m=>m.val==='accumulation'?'צבירה: נפח המסחר תומך בעליות (OBV)':'פיזור: נפח המסחר תומך בירידות (OBV)',
 'MFI 14':m=>`זרימת כסף MFI ${m.val}`,
 'VWAP (50)':m=>m.vote>0?`מעל VWAP (${m.val})`:`מתחת ל-VWAP (${m.val})`,
 'Volume spike':m=>m.vote?`קפיצת נפח ${m.val}`:null,
 'Pivot points':m=>m.vote>0?'מעל נקודת הפיבוט היומית':'מתחת לנקודת הפיבוט היומית',
 'Fibonacci position':m=>`${m.val.replace(' of range',' מהטווח')} (פיבונאצ׳י)`,
 'Support / resistance':m=>m.vote>0?`קרוב לתמיכה (${m.val.split(' · ')[0].replace('S ','')})`:m.vote<0?`קרוב להתנגדות (${m.val.split(' · ')[1].replace('R ','')})`:null,
 'Candlestick patterns':m=>m.val!=='none'?`תבנית נר: ${m.val}`:null,
 'Drawdown gate':m=>m.vote<0?`ירידה של ${m.val} מהשיא`:null,
 'Volatility regime':m=>m.vote<0?`תנודתיות גבוהה (${m.val})`:null};
function reasons(p){const a=p.d.a,L=p.long,dir=L?1:-1;const ms=a.M.filter(m=>m.vote*dir>0.15).sort((x,y)=>y.vote*dir-x.vote*dir);const pro=[];for(const m of ms){const f=RSN[m.name];const t=f?f(m,L):`${m.he}: ${m.val}`;if(t&&!pro.includes(t))pro.push(t);if(pro.length>=3)break}
  if(a.rsPct!=null&&(L?a.rsPct>=70:a.rsPct<=30))pro.push(`${L?'חזקה':'חלשה'} מהשוק (חוזק יחסי ${fmt(a.rsPct,0)})`);
  const c=a.cal,hit=L?c.longHit:c.shortHit,n=L?c.longN:c.shortN;if(hit!=null&&n>=15)pro.push(`בעבר בסימול הזה: ${fmt(hit*100,0)}% הצלחה אחרי ציון כזה (${n} מקרים)`);
  if(p.conf!=='—'){const [x,y]=p.conf.split('/');if(+x>=Math.ceil(+y*.66)&&+y>=3)pro.push(`מסכים ב-${p.conf} טווחי זמן`)}
  const con=a.M.filter(m=>m.vote*dir<-.3).sort((x,y)=>x.vote*dir-y.vote*dir).map(m=>{const f=RSN[m.name];return f?f(m,L):`${m.he}: ${m.val}`}).filter(Boolean).slice(0,1);
  if(S.mkt&&((L&&S.mkt.reg==='RISK-OFF')||(!L&&S.mkt.reg==='RISK-ON')))con.push(`נגד מצב השוק הכללי (${S.mkt.reg})`);
  return {pro:pro.slice(0,5),con:con.slice(0,2)}}
function renderIdeas(){const el=$('#ideas');if(!el)return;const all=(S.plans||[]).filter(p=>IDF==='all'||(IDF==='L'?p.long:!p.long));
  $('#idMeta').textContent=`${all.length} · טווח ${TF[CFG.tf][2]}`;
  if(!all.length){el.innerHTML=`<div class="empty">${S.scanning?'סורק…':'אין כרגע הזדמנויות שעוברות את הסינון (ציון קיצוני ויחס סיכוי-סיכון של 1 לפחות). אפשר להרחיב את יקום הסריקה בחדר "הגדרות".'}</div>`;return}
  el.innerHTML=all.slice(0,12).map((p,i)=>{const a=p.d.a,L=p.long;const col=L?C.up:C.dn;const lab=a.sc>=70?'לונג חזק':a.sc>=58?'לונג':a.sc<=30?'שורט חזק':'שורט';
    const lo=Math.min(p.stop,p.tgt,p.e,a.last),hi=Math.max(p.stop,p.tgt,p.e,a.last),pp=v=>((v-lo)/((hi-lo)||1)*100);
    const riskZ=[pp(Math.min(p.stop,p.e)),pp(Math.max(p.stop,p.e))],rewZ=[pp(Math.min(p.tgt,p.e)),pp(Math.max(p.tgt,p.e))];
    const leftLbl=L?['סטופ',p.stop,'dn']:['יעד',p.tgt,'up'],rightLbl=L?['יעד',p.tgt,'up']:['סטופ',p.stop,'dn'];const r=reasons(p);
    return `<article class="idea" data-s="${esc(p.d.sym)}" style="--side:${col}">
      <div class="rk">#${i+1}<small>${p.ex!=null?pct(p.ex):''}</small></div>
      <div class="who"><b>${esc(short(p.d.sym))}</b> <span class="dim" style="font-size:12px">${{US:'ארה״ב',TA:'ת״א',CR:'קריפטו'}[mkOf(p.d.sym)]}</span><span class="nm">${esc(p.d.name||'')}</span>
        <span class="tag2" style="background:${col}">${lab}</span><span class="sc" style="background:${scCol(a.sc)};height:22px;min-width:30px;font-size:12px">${a.sc}</span>
        <div style="margin-top:6px"><span class="px">${esc(p.d.cur)}${fmt(a.last)}</span> <span class="px ${a.chg>=0?'up':'dn'}" style="font-size:12.5px">${pct(a.chg)}</span></div>
        <div style="margin-top:4px">${spark(p.d.bars.slice(-40).map(x=>x.c),120,26)}</div></div>
      <div class="lv"><div class="lad"><div class="tr"><i style="left:${riskZ[0]}%;width:${riskZ[1]-riskZ[0]}%;background:${rgba(C.dn,.55)}"></i><i style="left:${rewZ[0]}%;width:${rewZ[1]-rewZ[0]}%;background:${rgba(C.up,.55)}"></i><span class="mk" style="left:calc(${pp(p.e)}% - 1px)" title="כניסה"></span></div>
          <div class="lb"><span class="${leftLbl[2]}">${fmt(leftLbl[1])}<small>${leftLbl[0]}</small></span><span class="ac">${fmt(p.e)}<small>כניסה</small></span><span class="${rightLbl[2]}">${fmt(rightLbl[1])}<small>${rightLbl[0]}</small></span></div></div>
        <div class="nums"><div><span>סיכוי</span><b>${p.P!=null?fmt(p.P*100,0)+'%':'—'}</b></div><div><span>סיכון:סיכוי</span><b>1:${fmt(p.rr,1)}</b></div><div><span>פוטנציאל</span><b class="up">${fmt(p.rew,1)}%</b></div><div><span>כמות</span><b>${fmt(p.qty,p.qty<10?2:0)}</b></div></div></div>
      <div class="why"><h4>למה?</h4><ul>${r.pro.map(t=>`<li class="ok">${esc(t)}</li>`).join('')}${r.con.map(t=>`<li class="risk">${esc(t)}</li>`).join('')}</ul></div>
    </article>`}).join('')}
$('#idSeg').addEventListener('click',e=>{const b=e.target.closest('button[data-f]');if(!b)return;IDF=b.dataset.f;$$('#idSeg button').forEach(x=>x.setAttribute('aria-pressed',x===b));renderIdeas()});
$('#ideas').addEventListener('click',e=>{const c=e.target.closest('.idea[data-s]');if(c){selectSym(c.dataset.s);location.hash='market'}});
$('#moreDet').addEventListener('toggle',()=>{if($('#moreDet').open)requestAnimationFrame(renderResults)});

/* ================= CONTROL ================= */
function renderWl(){$('#wl').innerHTML=CFG.wl.map(s=>`<span>${esc(s)}<button class="x" data-del-wl="${esc(s)}" aria-label="remove">×</button></span>`).join('');fillSymSel()}
function fillSymSel(){const el=$('#symSel');const cur=CFG.sel;el.innerHTML=[...new Set([cur,...CFG.wl])].map(s=>`<option ${s===cur?'selected':''}>${esc(s)}</option>`).join('')}
$('#symSel').onchange=e=>selectSym(e.target.value);
$('#ladder thead').addEventListener('click',e=>{const th=e.target.closest('th[data-sort]');if(!th)return;const k=th.dataset.sort;LSORT=LSORT.k===k?{k,dir:-LSORT.dir}:{k,dir:k==='sym'?1:-1};renderLadder()});
$('#ladQ').addEventListener('input',renderLadder);$('#ladSig').addEventListener('change',renderLadder);
$('#uni').value=CFG.uni||'wl';$('#uni').onchange=e=>{CFG.uni=e.target.value;save();renderLadder();scan()};
$('#briefBtn').onclick=aiBrief;
$('#wlForm').onsubmit=e=>{e.preventDefault();const s=$('#wlIn').value.trim().toUpperCase();if(!/^[A-Z0-9.^=-]{1,15}$/.test(s))return;if(!CFG.wl.includes(s))CFG.wl.push(s);save();renderWl();$('#wlIn').value='';loadOne(s).then(()=>{renderLadder();renderKpis()})};
document.addEventListener('click',e=>{let t;
  if(t=e.target.closest('[data-del-wl]')){CFG.wl=CFG.wl.filter(s=>s!==t.dataset.delWl);save();renderWl();renderLadder();return}
  if(t=e.target.closest('[data-del-h]')){curPf().h.splice(+t.dataset.delH,1);save();renderPortfolio();return}
  if(t=e.target.closest('[data-del-al]')){CFG.alerts=CFG.alerts.filter(a=>a.id!==t.dataset.delAl);save();renderAlerts();return}
  if(t=e.target.closest('[data-pf]')){CFG.pfSel=t.dataset.pf;save();loadPortfolio();return}
  if(t=e.target.closest('#ladder tbody tr[data-s], #pos tbody tr[data-s], #plans tbody tr[data-s], #v-results tbody tr[data-s]')){if(e.target.closest('button'))return;selectSym(t.dataset.s);if(t.closest('#pos')||t.closest('#v-results'))location.hash='market';return}
  if(t=e.target.closest('.card[data-g]')){location.hash='market';return}});
$('#every').onchange=e=>{CFG.every=+e.target.value;save();schedule()};
$('#acct').value=CFG.acct||100000;$('#riskPct').value=CFG.riskPct||1;['#acct','#riskPct'].forEach(s=>$(s).addEventListener('change',()=>{CFG.acct=+$('#acct').value||100000;CFG.riskPct=clamp(+$('#riskPct').value||1,.1,5);save();renderPlans();renderResults()}));
function segs(){$$('#tfSeg button').forEach(b=>{b.setAttribute('aria-pressed',b.dataset.tf===CFG.tf);b.onclick=()=>{CFG.tf=b.dataset.tf;save();$$('#tfSeg button').forEach(x=>x.setAttribute('aria-pressed',x===b));S.data={};renderLadder();scan()}});
  $$('#mkSeg button').forEach(b=>{b.setAttribute('aria-pressed',b.dataset.mk===S.mk);b.onclick=()=>{S.mk=b.dataset.mk;$$('#mkSeg button').forEach(x=>x.setAttribute('aria-pressed',x===b));renderLadder();scan()}});
  $$('#skinSeg button').forEach(b=>b.onclick=()=>{CFG.skin=b.dataset.s;save();applySkin()});
  $$('#tourTabs button').forEach(b=>b.onclick=()=>{tourMode=b.dataset.t;$$('#tourTabs button').forEach(x=>x.setAttribute('aria-pressed',x===b));drawTour()});
  ['#tpK','#slK','#hzK'].forEach(s=>$(s).addEventListener('change',runExit))}
function renderStatus(){const L=[[S.live,'נתוני שוק (Yahoo · מתעדכן כל שעה)',S.live?'פעיל':'לא זמין · מצב סימולציה'],[!!S.sample,'ניתוחי AI (Claude)',S.sample?'פעיל':'לא זמין'],[!!S.db,'שמירה בענן (תיקים, התראות, משרות)',S.db?'פעיל · נשמר בין מכשירים':'שמירה מקומית בלבד'],[!!(S.cloud&&S.cloud.at),'סריקת ענן אחרונה',S.cloud&&S.cloud.at?new Date(S.cloud.at).toLocaleString('he-IL'):'עוד לא רצה'],[NET.err<=NET.ok/10,'רשת',`${NET.ok} בקשות הצליחו · ${NET.retry} ניסיונות חוזרים · ${NET.err} כשלים · זמן ממוצע ${fmt(NET.ms/1000,1)} שנ׳`],[!!S.lastScan,'סריקה אחרונה',S.lastScan?`${S.lastScan.n-S.lastScan.errs}/${S.lastScan.n} סימולים · ${fmt(S.lastScan.ms/1000,1)} שנ׳ · ${new Date(S.lastScan.at).toLocaleTimeString('he-IL')}`:'—'],[BAD.size===0,'סימולים לא קיימים שסוננו',BAD.size?[...BAD].join(', '):'אין']];
  $('#status').innerHTML=L.map(([ok,n,v])=>`<div class="st"><i style="background:${ok?C.up:C.dn}"></i><div><b>${n}</b><div class="note">${esc(v)}</div></div></div>`).join('');
  const c=S.cloud;$('#cloud').innerHTML=c&&c.at?`<b>סריקת ענן אחרונה:</b> ${new Date(c.at).toLocaleString('he-IL')}<br>${esc(c.summary||'')}${c.market?`<div class="wl" style="margin-top:6px">${c.market.slice(0,12).map(m=>`<span style="padding:3px 8px">${esc(m.sym)} · ${esc(m.sc)} · <span class="${m.chg>=0?'up':'dn'}">${esc(pct(m.chg))}</span></span>`).join('')}</div>`:''}`:'עוד לא רצה סריקת ענן.'}

/* ================= routing / loop ================= */
function route(){const v=(location.hash||'#results').slice(1);const ok=['results','engine','market','portfolio','news','jobs','control'].includes(v)?v:'results';S.view=ok;$$('.view').forEach(e=>e.classList.toggle('on',e.id==='v-'+ok));$$('nav a[data-v]').forEach(a=>{if(a.dataset.v===ok)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
  requestAnimationFrame(()=>{drawAll();if(ok==='news'&&!S.news.g.length)loadNews();if(ok==='portfolio')loadPortfolio();if(ok==='jobs'&&!S.jobs.length&&S.live)scanJobs(true);if(ok==='control')renderStatus();if(ok==='results')renderResults()})}
addEventListener('hashchange',route);
function drawAll(){if(S.view==='results')drawTrackEq();if(S.view==='engine'){drawTour();drawRadar();drawPF();drawDD();drawMix();drawFlow();drawCal()}if(S.view==='market'){drawMain();drawExit();drawEdge();drawTape()}if(S.view==='portfolio')renderPortfolio()}
const RM=matchMedia('(prefers-reduced-motion: reduce)').matches;let lastF=0;
function loop(t){if(t-lastF>33){lastF=t;S.angle+=RM?0:.004;if(S.view==='engine')drawNet(t);if(S.view==='market')drawTorus()}requestAnimationFrame(loop)}
let rz=null;new ResizeObserver(()=>{clearTimeout(rz);rz=setTimeout(drawAll,120)}).observe(document.body);
setInterval(()=>{const n=new Date();$('#kClock').textContent=n.toISOString().slice(11,19);$('#dateTag').textContent='· '+n.toLocaleDateString('en-US',{month:'short',day:'numeric'}).toUpperCase()},1000);
function setLive(){const t=$('#liveTag');t.className='live'+(S.live?'':' sim');t.innerHTML='<i></i>'+(S.live?'LIVE':'SIMULATION')}

/* ================= boot ================= */
readSkin();applySkin();segs();renderWl();jfToForm();renderAlerts();renderLog();route();requestAnimationFrame(loop);$('#every').value=String(CFG.every);
hlog('BOOT','alpha engine online','k','26 methods · 7 groups · walk-forward harness · calibration');
{const n=loadCache();if(n){computeMarket();renderRegime();renderLadder();renderKpis();renderPlans();if(S.data[CFG.sel])renderSel();hlog('CACHE',`${n} symbols restored from last session`,'k')}}
(async()=>{
  const use=n=>window.claude&&window.claude.use?window.claude.use(n).catch(()=>null):Promise.resolve(null);
  const [mcp,sample,db]=await Promise.all([use('mcp'),use('sample'),use('db')]);S.mcp=mcp;S.sample=sample;S.db=db;S.live=!!mcp;
  if(db){try{const snap=await Promise.race([db.doc('cfg/main').get(),new Promise((_,r)=>setTimeout(()=>r(new Error('timeout')),10000))]);if(snap.exists){CFG=Object.assign({},DEF_CFG,snap.data());LS.set('cfg',CFG);applySkin();renderWl();jfToForm();renderAlerts();segs()}else flush();
      db.doc('cloud/latest').onSnapshot(s=>{if(s.exists){S.cloud=s.data();renderStatus();if(S.view==='jobs')renderJobs()}},()=>{})}catch(e){hlog('RISK','db: '+(e.code||e.message),'x')}}
  if(S.live){try{await fetchChart('SPY','1d');hlog('LINK','feed → yahoo ok','k')}catch(e){S.live=false;hlog('LINK','live data failed → simulation','x',errTxt(e))}}
  setLive();renderStatus();await loadTrack();evalTrack();renderResults();await loadOne(CFG.sel);renderSel();loadMTF();scan();schedule();getFx();
  
  if(S.live){setTimeout(()=>loadPortfolio().then(renderResults),5000)}
})();
}
