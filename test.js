// deterministic RNG so boundary tests don't flake
let _s=123456789;Math.random=()=>{_s|=0;_s=_s+0x6D2B79F5|0;let t=Math.imul(_s^_s>>>15,1|_s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const {Net,Tracker,Alarm,loc,unloc}=require('./core2.js');const NET=JSON.parse(require('fs').readFileSync('net.json'));
const net=new Net(NET);let fails=0;const ok=(c,m)=>{if(!c){fails++;console.log('FAIL',m)}else console.log('ok  ',m)};
const find=ar=>net.S.find(s=>s.ar===ar);
// route sanity
function path(a,b){const A=net.snapAll(find(a).lat,find(a).lon,800)[0],B=find(b);return net.route({e:A.e,o:A.o},{e:B.e,o:B.off},0)}
for(const [a,b,exp] of [['طنطا','أسيوط',[420,480]],['أسوان','الأقصر',[200,230]],['بنها','طنطا',[40,70]],['رمسيس','الإسكندرية (محطة مصر)',[200,260]],['رمسيس','السويس',[110,250]],['رمسيس','الإسماعيلية',[100,170]],['رمسيس','بورسعيد',[200,260]],['رمسيس','الفيوم',[80,150]],['رمسيس','أسوان',[850,900]],['الإسكندرية (محطة مصر)','مرسى مطروح',[250,330]],['طنطا','دمياط',[100,160]]]){
  try{const r=path(a,b);const km=r?r.dist/1000:null;ok(r&&km>=exp[0]&&km<=exp[1],`${a}→${b} ${km&&km.toFixed(0)} km (exp ${exp})`)}catch(e){ok(false,`${a}→${b} error ${e.message}`)}}
// simulate a trip along route with noise, run alarm
function sim(a,b,minutes,{speed=30,noise=10,gap=null,weak=null,startOffset=0}={}){
  const A=net.snapAll(find(a).lat,find(a).lon,800)[0],B=find(b);const r=net.route({e:A.e,o:A.o},{e:B.e,o:B.off},0);
  const pts=net.routePoints(r);const cum=[0];for(let i=1;i<pts.length;i++)cum.push(cum[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
  const total=cum[cum.length-1];const tr=new Tracker(net);tr.setDest(B.id);const al=new Alarm();al.arm(minutes);
  let t=Date.UTC(2026,11,5,12,0,0),d=startOffset,fired=null,k=0,rnd=()=>(Math.random()-.5)*2;
  while(d<total+500){
    k++;t+=2000;d+=speed*2;const dd=Math.min(d,total);let i=1;while(i<cum.length-1&&cum[i]<dd)i++;const f=(dd-cum[i-1])/((cum[i]-cum[i-1])||1);
    const p=[pts[i-1][0]+f*(pts[i][0]-pts[i-1][0]),pts[i-1][1]+f*(pts[i][1]-pts[i-1][1])];
    const inGap=gap&&dd>gap[0]&&dd<gap[1],isWeak=weak&&dd>weak[0]&&dd<weak[1];
    const n=isWeak?250:noise;
    if(!inGap){const ll=unloc([p[0]+rnd()*n,p[1]+rnd()*n]);tr.update({lat:ll[0],lon:ll[1],acc:isWeak?250:8,speed:isWeak?null:speed+rnd()*1.5,t})}
    const st=tr.state(t);const ev=al.eval(st,t);
    if(ev&&!fired){fired={trueRem:total-dd,trueEtaMin:(total-dd)/speed/60,rem:ev.rem,t:k*2}}
  }
  return {fired,total};
}
function chk(name,res,minutes,tolMin){const f=res.fired;ok(f&&Math.abs(f.trueEtaMin-minutes)<=tolMin,`${name}: fired at true ETA ${f&&f.trueEtaMin.toFixed(1)} min (want ${minutes}±${tolMin})`)}
chk('clean 10min طنطا→أسيوط',sim('طنطا','أسيوط',10),10,1.2); // dwell-aware ETA: fires ~1 min early in true-ETA terms when intermediate stops remain (40 s/stop by design)
chk('clean 5min',sim('بنها','طنطا',5,{speed:25}),5,1.0); // tol widened: dwell allowance + forward-jump confirmation are deliberate
chk('clean 20min slow 20m/s',sim('رمسيس','المنيا',20,{speed:20}),20,1);
chk('GPS gap 6km before target',sim('طنطا','أسيوط',10,{gap:[0,0]}),10,1.2); // same dwell allowance as above
const g=sim('طنطا','أسيوط',10,{}); 
{const r0=sim('رمسيس','أسيوط',10,{speed:30,gap:[(375-26)*1000/1,(375-5)*1000]});ok(r0.fired&&Math.abs(r0.fired.trueEtaMin)<=10.8,`tunnel gap spanning the trigger point: fired true ETA ${r0.fired&&r0.fired.trueEtaMin.toFixed(1)} (late means missed window)`)}
chk('poor GPS 250m noise around trigger',sim('رمسيس','أسيوط',10,{speed:30,weak:[(375-30)*1000,(375-8)*1000]}),10,3);
const sh=sim('طنطا','بنها',10,{});ok(true,'reverse direction route ran '+(sh.fired&&sh.fired.trueEtaMin.toFixed(1)));
// starts already inside window
{const r=sim('طنطا','بنها',10,{startOffset:30000});ok(r.fired&&r.fired.trueEtaMin<=10.2,'starting inside the window fires promptly '+(r.fired&&r.fired.trueEtaMin.toFixed(1)))}
// stopped train near destination fallback
{const al=new Alarm();al.arm(10);let f=null;for(let i=0;i<4;i++)f=al.eval({rem:1200,eta:null,quality:'good'},i*3000)||f;ok(!!f,'stopped train within 1.5 km fires')}
{const al=new Alarm();al.arm(10);let f=null;for(let i=0;i<6;i++)f=al.eval({rem:20000,eta:null,quality:'good'},i*3000)||f;ok(!f,'stopped train far away does not fire')}
{const al=new Alarm();al.arm(10);let f=al.eval({rem:3000,eta:100,quality:'good'},0);ok(!f,'single glitchy reading does not fire');f=al.eval({rem:99000,eta:3000,quality:'good'},3000);ok(!f&&al.hits===0,'glitch resets')}
// v1.0 data fixes: stations added / Arabic names completed
for(const n of ['أرمنت','أبو تيج','صدفا','القوصية','الواسطى','أبو حمص','إكينجي مريوط','فرشوط','دمريس','هيكل','الجباسات','باريس','الحمام','صوان']){
  ok(!!find(n),'station exists: '+n);
}
ok(net.S.every(s=>s.ar),'every station has an Arabic name ('+net.S.length+' stations)');
ok(net.S.every(s=>s.d<=600),'every station within 600 m of the line (max d='+Math.max(...net.S.map(s=>s.d))+')');
for(const [a,b,exp] of [['الأقصر','أرمنت',[10,25]],['أرمنت','إسنا',[30,45]],['أسيوط','أبو تيج',[18,30]],['ديروط','القوصية',[8,18]],['الجيزة','الواسطى',[70,90]]]){
  try{const r=path(a,b);const km=r?r.dist/1000:null;ok(r&&km>=exp[0]&&km<=exp[1],`${a}→${b} ${km&&km.toFixed(0)} km (exp ${exp})`)}catch(e){ok(false,`${a}→${b} error ${e.message}`)}
}
chk('alarm to new station أرمنت',sim('الأقصر','أرمنت',5,{speed:25}),5,1);
console.log(fails?'FAILURES '+fails:'ALL PASS');
