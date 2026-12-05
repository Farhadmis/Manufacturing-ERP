// @ts-nocheck
/* AUTO-PORTED from planning.html (ppc-code). Same algorithm; dates use a wall-clock-as-UTC model for Asia/Dhaka
   so results do not depend on the server time zone. Do not edit the algorithm here without editing the page too. */

export const TZ = 'Asia/Dhaka';
export const OFF = 6 * 36e5;                       // Asia/Dhaka is a fixed UTC+6 (no DST)
const nowWall = ms => new Date((ms == null ? Date.now() : ms) + OFF);
const nk=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,''),p2=n=>String(n).padStart(2,'0'),num=v=>+String(v).replace(/,/g,'')||0;
// A "wall" Date has UTC fields equal to the Dhaka wall clock, so every getUTC* below reads local factory time
const ymd=d=>d.getUTCFullYear()+'-'+p2(d.getUTCMonth()+1)+'-'+p2(d.getUTCDate());
const tstr=d=>{d=new Date(Math.round(d/6e4)*6e4);return ymd(d)+(d.getUTCHours()||d.getUTCMinutes()?' '+p2(d.getUTCHours())+':'+p2(d.getUTCMinutes()):'')};
function dt(v){if(v===''||v==null)return null;if(typeof v=='number')return new Date(Math.round((v-25569)*864e5));v=String(v).trim();const m=v.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(.*)$/);if(m)v=m[3]+'-'+p2(m[2])+'-'+p2(m[1])+m[4];if(v.length<=10)v+='T00:00';v=v.replace(' ','T');
const zoned=/(Z|[+-]\d\d:?\d\d)$/.test(v.slice(10));const d=zoned?new Date(+new Date(v)+OFF):new Date(v+'Z');return isNaN(d)?null:d}

const M={
cal:['Shift Plan Calendar','date=Date;month=Month;woff=Weekly Off?|weeklyoff;wstatus=Work Status|workstatus;morning=Morning Shift|morning|mshift;night=Night Shift|night|nshift'],
ord:['Order','article=Article;buyer=Buyer;model=Model;priority=Priority|originalpriority;ntp=Need to Produce|nettoproduce|ntp;urgent=Urgent|urgentorder;color=Color;order=Order|orderqty;stock=Stock;budget=Budget;p1=1st Priority;p2=2nd Priority;p3=3rd Priority;p4=4th Priority;p5=5th Priority;p6=6th Priority;p7=7th Priority;p8=8th Priority;p9=9th Priority;p10=10th Priority;p11=11th Priority'],
spc:['Special Requirement','article=Article;model=Model;tool=Tool;qty=Qty;lead=Lead Time (Days)|leadtime;delivery=Required By|deliverydate|delivery;status=Status;remark=Remark'],
lc:['LC & Delivery Date','article=Article;model=Model;delivery=Delivery Date;lcqty=LC Quantity|lcqty;delqty=Delivery Quantity|deliveryqty'],
mc:['Machine List','mc=Machine No|machinenumber|mc|mcno;ton=Tonnage;grp=Group No|group|groupnumber;bay=Bay|location|baynumber|locationbay;status=Machine Status|status'],
tool:['Tool List','article=Article|articlenumber;model=Model;tool=Tool No|toolnumber|toolid;cavity=Cavity;cycle=Cycle Time|cycletime;daily=Daily Capacity;tg=Tonnage Group'],
map:['Model-wise Tool & Machine','article=Article|articlenumber;model=Model;tool=Tool No|toolnumber|toolid;cavity=Cavity;cycle=Cycle Time|cycletime;daily=Daily Capacity;comp=Compatible MCs|compatiblemc|compatiblemachines|machines'],
cmb:['Combined Tool','tool=Tool No|toolnumber|toolid;article=Article;model=Model'],
tm:['Tool Maintenance','tool=Tool No|toolnumber;from=Date & Time From|datetimefrom|from;to=Date & Time To|datetimeto|to;shift=Shift;dur=Maintenance Duration|duration;status=Maintenance Status|status;reason=Maintenance Reason|reason'],
mm:['Machine Maintenance','mc=Machine No|machinenumber|mc;from=Date & Time From|datetimefrom|from;to=Date & Time To|datetimeto|to;shift=Shift;dur=Maintenance Duration|duration;status=Maintenance Status|status;reason=Maintenance Reason|reason'],
co:['Changeover','mc=Machine No|machinenumber|mc;fart=From ART|fromarticle;tart=To ART|toarticle;fmodel=From Model;tmodel=To Model;from=From Date & Time|datetimefrom|from;to=To Date & Time|datetimeto|to;dur=Changeover Duration|duration;shift=Shift;status=Changeover Status|status;reason=Changeover Reason|reason;article=Article;model=Model;hours=Changeover Time|time|hours'],
run:['Today Running','mc=Machine No|machinenumber|mc;article=Article;model=Model;tool=Tool No|toolnumber']};
const CO={};for(const id in M)CO[id]=M[id][1].split(';').map(s=>{const[k,r]=s.split('='),q=r.split('|');const a=[nk(k),nk(q[0]),...q.slice(1).map(nk)];({article:['art','artno'],model:['modelname'],tool:['toolid','toolno'],mc:['mcno','machineno'],grp:['tonnagegroup'],status:['mcstatus'],daily:['daycapacity']}[k]||[]).forEach(x=>a.push(x));return{k,l:q[0],a}});
function imp(id,rows){const C=CO[id];return rows.map(r=>{const m={},o={};for(const k in r)m[nk(k)]=r[k] instanceof Date?tstr(r[k]):r[k];C.forEach(c=>{o[c.k]='';for(const a of c.a)if(m[a]!==undefined&&m[a]!==''){o[c.k]=m[a];break}});return o}).filter(o=>C.some(c=>o[c.k]!==''))}
const isw=v=>!/hol|off|clos|^no|false|^0/i.test(v);
function coHrs(S,mc,k){const K=(a,m)=>nk(a)+'|'+nk(m),dh=r=>{const a=dt(r.from),b=dt(r.to);return a&&b&&b>a?(b-a)/36e5:num(r.hours)},L=S.d.co.filter(r=>K(r.tart||r.article,r.tmodel||r.model)==k&&(r.hours||/complete|done/i.test(r.status))&&dh(r)>0).sort((a,b)=>String(b.to||'').localeCompare(String(a.to||''))),r=L.find(r=>r.mc&&nk(r.mc)==nk(mc))||L.find(r=>!r.mc&&!r.from);return r?dh(r):2}
function coFill(S,r){if(r.from&&!r.to&&!/complete|done/i.test(r.status)){const a=dt(r.from);if(a)return Object.assign({},r,{to:tstr(new Date(+a+coHrs(S,r.mc,nk(r.tart)+'|'+nk(r.tmodel))*36e5))})}return r}
function plan(S,nowMs){
S.pins=S.pins||{};const D=S.d,st=new Date(S.set.start+'T00:00:00Z'),N=Math.min(800,+S.set.days||365),H=N*24,T0=+st,hr=d=>(d-T0)/36e5,K=(a,m)=>nk(a)+'|'+nk(m);
const h0=Math.max(0,Math.ceil(hr(nowWall(nowMs))));
const cal={};if(!S.set.nocal)D.cal.forEach(r=>{const d=dt(r.date);if(d){const k=ymd(d);cal[k+'M']=r.morning;cal[k+'N']=r.night}});
const ok=new Uint8Array(H);
for(let h=0;h<H;h++){const o=h%24,m=o>=6&&o<18,d=new Date(T0+(Math.floor(h/24)-(o<6?1:0))*864e5),v=cal[ymd(d)+(m?'M':'N')];ok[h]=(v===undefined||v==='')?(d.getUTCDay()!==5?1:0):(isw(v)?1:0)}
const mark=(r,arr)=>{const a=dt(r.from),b=dt(r.to);if(!a||!b)return;const e=hr(b)+(String(r.to).length<=10?24:0),sh=nk(r.shift);for(let h=Math.max(0,Math.floor(hr(a)));h<Math.min(H,e);h++){const o=h%24,m=o>=6&&o<18;if(!sh||sh[0]=='b'||sh[0]=='a'||(sh[0]=='m'||sh[0]=='d')==m)arr[h]=1}};
const MC={},NM={};
D.mc.forEach(r=>{const id=String(r.mc).trim();if(!id)return;let b=String(r.bay||'Bay-01').trim();if(/^\d+$/.test(b))b='Bay-'+p2(b);MC[id]={id,bay:b,grp:nk(r.grp),act:!/non|inact|disab|down|break|^off/i.test(r.status),occ:new Uint8Array(H),mb:new Uint8Array(H),bl:[],ef:h0,l0:'',last:'',lastE:-1};NM[nk(id)]=id});
const R={};D.run.forEach(r=>{const id=NM[nk(r.mc)];if(id){R[id]={key:K(r.article,r.model),tool:String(r.tool).trim()};MC[id].last=MC[id].l0=R[id].key}});const rk=new Set(Object.values(R).map(r=>r.key));
D.mm.forEach(r=>{if(/complete|done/i.test(r.status))return;const m=MC[NM[nk(r.mc)]];if(m)mark(r,m.mb)});
const TL={},tl=t=>TL[t]||(TL[t]={occ:new Uint8Array(H),b:new Uint8Array(H)});
D.tm.forEach(r=>{if(!/complete|done/i.test(r.status))mark(r,tl(String(r.tool).trim()).b)});
const OP={};D.map.forEach(r=>{const cv=num(r.cavity),k=K(r.article,r.model);(OP[k]=OP[k]||[]).push({tool:String(r.tool).trim(),cav:cv,daily:num(r.daily)||(num(r.cycle)?Math.floor(cv*86400/num(r.cycle)):0),comp:String(r.comp).split(/[,;|\s]+/).filter(Boolean)})});
const inMap=new Set(Object.keys(OP));
D.tool.forEach(r=>{const k=K(r.article,r.model);if(inMap.has(k))return;const cv=num(r.cavity);(OP[k]=OP[k]||[]).push({tool:String(r.tool).trim(),cav:cv,daily:num(r.daily)||(num(r.cycle)?Math.floor(cv*86400/num(r.cycle)):0),comp:Object.values(MC).filter(m=>!r.tg||m.grp==nk(r.tg)).map(m=>m.id)})});
const coh=(mc,k)=>coHrs(S,mc,k);D.co.forEach(r=>{r=coFill(S,r);if(r.from&&r.to&&!/complete|done/i.test(r.status)){const m=MC[NM[nk(r.mc)]];if(m)mark(r,m.mb)}});
const J={};D.ord.forEach(r=>{const n=num(r.ntp);if(!r.article||n<=0)return;const k=K(r.article,r.model),urg=/^(y|yes|1|true|urgent)/i.test(r.urgent),q=[0,0,0,0,0],lot=i=>i<=3?1:i<=6?2:i<=8?3:4;let left=n;
for(let i=1;i<=11&&left>0;i++){const v=Math.min(num(r['p'+i]),left);q[lot(i)]+=v;left-=v}
if(left>0)q[q.some(x=>x)?4:lot(num(r.priority)||11)]+=left;
q.forEach((v,l)=>{if(v<=0)return;const t=urg?0:l,id=k+'#'+t,j=J[id]||(J[id]={id,k,art:r.article,model:r.model,buyer:r.buyer,ntp:0,tier:t,urg,pq:0,mcs:new Set,tools:new Set,end:0});j.ntp+=v})});
const jobs=Object.values(J);
jobs.forEach(j=>{j.sp=D.spc.some(r=>K(r.article,r.model)==j.k&&/progress/i.test(r.status))?1:0;const ds=D.lc.filter(r=>K(r.article,r.model)==j.k).map(r=>+dt(r.delivery)).filter(Boolean);j.del=ds.length?Math.min(...ds):9e15});
jobs.sort((a,b)=>a.tier-b.tier||b.sp-a.sp||a.del-b.del);if(Object.keys(S.pins).length)jobs.sort((a,b)=>(rk.has(b.k)?1:0)-(rk.has(a.k)?1:0));
const lockOf={};Object.entries(S.locks).forEach(([m,k])=>(lockOf[k]=lockOf[k]||[]).push(m));
const efh=m=>{while(m.ef<H&&(!ok[m.ef]||m.occ[m.ef]||m.mb[m.ef]))m.ef++;return m.ef},predOf=(m,hh)=>{let k=m.l0,be=-1;for(const b of m.bl)if(b.e<=hh&&b.e>=be){be=b.e;k=b.k}return k};
function place(j,m,o,rem){const t=tl(o.tool),rate=o.daily/24,pn=S.pins[j.id]||{},pf=pn.from&&!rk.has(j.k)&&dt(pn.from),pt=pn.to&&dt(pn.to),fH=pf?Math.ceil(hr(pf)):null,tH=pt?Math.floor(hr(pt)):null,lim=h=>tH==null||h<tH;let h=fH!=null?Math.max(efh(m),fH):efh(m),q=0,seg=null;
const fr=h=>ok[h]&&!m.occ[h]&&!m.mb[h]&&!t.occ[h]&&!t.b[h];
const close=()=>{if(!seg)return;seg.e=h;seg.qty=Math.round(q);if(seg.type=='pl'){j.pq+=seg.qty;j.mcs.add(m.id);j.tools.add(o.tool);j.end=Math.max(j.end,h);j.st=j.st==null?seg.s:Math.min(j.st,seg.s)}m.bl.push(seg);if(seg.e>=m.lastE){m.lastE=seg.e;m.last=j.k}seg=null;q=0};
const mk=ty=>({s:h,type:ty,k:j.k,art:j.art,model:j.model,tool:o.tool});
/* changeover is needed whenever the block just before this hour on the machine belongs to another article/model (also when filling an earlier gap) */
const cof=()=>{const pk=predOf(m,h);if(!pk||pk==j.k)return;let need=coh(m.id,j.k);while(h<H&&need>0&&lim(h)){if(fr(h)){if(!seg)seg=mk('co');m.occ[h]=t.occ[h]=1;need--}else close();h++}close()};
while(h<H&&lim(h)&&(rem>1e-6||(!S.set.block&&seg&&h%24!=6&&h%24!=18))){const o8=h%24;if(seg&&(o8==6||o8==18))close();
if(fr(h)){if(!seg){const h1=h;cof();if(h!=h1)continue;seg=mk('pl')}const x=rem>1e-6?Math.min(rate,rem):rate;q+=x;rem-=x;m.occ[h]=t.occ[h]=1}else close();h++}
close();return Math.max(rem,0)}
jobs.forEach(j=>{const ops=(OP[j.k]||[]).slice().sort((a,b)=>b.cav-a.cav);let rem=j.ntp;j.why=ops.length?'':'No tool/machine mapping';
const sc=m=>{const e=efh(m),pk=predOf(m,e);return e+(pk&&pk!=j.k?coh(m.id,j.k):0)-(pk==j.k?24:0)};
for(const o of ops){if(rem<=1e-6)break;if(!o.daily){j.why='Capacity missing';continue}
let cs=o.comp.map(c=>MC[NM[nk(c)]]).filter(m=>m&&m.act&&(!S.locks[m.id]||S.locks[m.id]==j.k));
if(lockOf[j.k])cs=cs.filter(m=>S.locks[m.id]==j.k);
if(!cs.length){j.why='No active / unlocked compatible machine';continue}
cs.sort((a,b)=>sc(a)-sc(b));
for(const m of cs){if(rem<=1e-6)break;rem=place(j,m,o,rem)}}
if(rem>1e-6&&!j.why)j.why=(S.pins[j.id]&&S.pins[j.id].to)?'Not completed by the manual Finish To date':'Capacity exhausted within horizon'});
Object.values(MC).forEach(m=>{const f=m.bl.filter(b=>b.type=='pl').sort((a,b)=>a.s-b.s)[0];if(R[m.id]&&f&&f.k==R[m.id].key&&f.s<h0+24)f.type='run'});
return{H,T0,h0,ok,MC,R,jobs,N}}

export { plan, imp, M, nk, num, ymd, tstr, dt, nowWall, isw };
export const todayDhaka = ms => ymd(nowWall(ms));

/* ---- same as setAll() in the page, for the Admin "PPC.xlsx" upload (src) ---- */
const SKIP = ['spc','co','tm','mm'];          // user-entered modules, never replaced by an upload
export function importSrc(S, src, ms) {
  const o = {};
  for (const id in M) { const nm = Object.keys(src.sheets).find(n => nk(M[id][0]) == nk(n)); if (nm) o[id] = src.sheets[nm] }
  const c = [];
  for (const id in M) { if (SKIP.includes(id)) continue; S.d[id] = o[id] ? imp(id, o[id]) : []; c.push(M[id][0] + ': ' + S.d[id].length) }
  S.locks = {}; S.set.start = todayDhaka(ms);
  return c;
}

/* ---- compact, JSON-safe snapshot of a plan ---- */
const wall = (T0, h) => tstr(T0 + h * 36e5);
export function snapshot(S, P, extra) {
  const un = P.jobs.filter(j => j.pq < j.ntp * .998), T = ['Urgent','Lot 1','Lot 2','Lot 3','Lot 4'];
  return {
    ...extra, tz: TZ, planStart: S.set.start, horizonDays: P.N, fromHour: P.h0,
    summary: { jobs: P.jobs.length, fullyPlanned: P.jobs.length - un.length, notFullyPlanned: un.length },
    jobs: P.jobs.map(j => ({ id: j.id, category: T[j.tier], special: !!j.sp, art: j.art, model: j.model, buyer: j.buyer || '', ntp: j.ntp, planned: Math.round(j.pq),
      machines: [...j.mcs], tools: [...j.tools], from: j.st != null ? wall(P.T0, j.st) : null, to: j.end ? wall(P.T0, j.end) : null,
      status: j.pq >= j.ntp * .998 ? 'Planned' : (j.pq ? 'Partial' : 'Unplanned'), why: j.pq >= j.ntp * .998 ? '' : j.why, pinned: !!(S.pins && S.pins[j.id]) })),
    machines: Object.values(P.MC).map(m => ({ id: m.id, bay: m.bay, active: m.act, lock: S.locks[m.id] || null,
      blocks: m.bl.slice().sort((a, b) => a.s - b.s).map(b => ({ type: b.type, art: b.art, model: b.model, tool: b.tool, qty: b.qty, from: wall(P.T0, b.s), to: wall(P.T0, b.e) })) }))
  };
}
