// deterministic RNG so boundary tests don't flake
let _s=123456789;Math.random=()=>{_s|=0;_s=_s+0x6D2B79F5|0;let t=Math.imul(_s^_s>>>15,1|_s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
// Qatary v2.0 engine tests: station zones, no-overshoot, passed-station history.
// Simulates Luxor -> Sohag runs with stops, GPS dropouts and braking profiles.
const {Net,Tracker,Alarm,loc,unloc}=require('./core2.js');
const NET=JSON.parse(require('fs').readFileSync('net.json'));
const net=new Net(NET);let fails=0;
const ok=(c,m)=>{if(!c){fails++;console.log('FAIL',m)}else console.log('ok  ',m)};
const find=ar=>net.S.find(s=>s.ar===ar);
const rnd=()=>(Math.random()-.5)*2;

// Build route geometry + station progress along it
function routeOf(a,b){
  const A=net.snapAll(find(a).lat,find(a).lon,800)[0],B=find(b);
  const r=net.route({e:A.e,o:A.o},{e:B.e,o:B.off},0);
  const pts=net.routePoints(r);const cum=[0];
  for(let i=1;i<pts.length;i++)cum.push(cum[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
  const stProg={};for(const x of net.stationsOnRoute(r))stProg[x.s.ar]=x.d;
  return {r,pts,cum,total:cum[cum.length-1],stProg,B};
}
function ptAt(R,d){const dd=Math.max(0,Math.min(d,R.total));let i=1;while(i<R.cum.length-1&&R.cum[i]<dd)i++;const f=(dd-R.cum[i-1])/((R.cum[i]-R.cum[i-1])||1);return [R.pts[i-1][0]+f*(R.pts[i][0]-R.pts[i-1][0]),R.pts[i-1][1]+f*(R.pts[i][1]-R.pts[i-1][1])]}

// Speed profile: list of {to:distance, v:cruise, stop:secondsAtThatDistance}
function makeProfile(R,stops,cruise=28){
  // stops: [{d, dwell}] sorted; returns function speedAt(d, stoppedFor)
  return {stops,cruise};
}
// Runner: steps the train along the route with accel/decel, feeds fixes every 2s.
function run(R,{stops=[],cruise=28,dropouts=[],startD=0,startStation=null,minutes=10,noise=8,onStep=null,destId=null}={}){
  const tr=new Tracker(net);tr.setDest(destId!=null?destId:R.B.id);const al=new Alarm();al.arm(minutes);
  let t=Date.UTC(2026,11,8,12,0,0),d=startD,v=0,dwell=0,fired=null;
  const stopMap=new Map(stops.map(s=>[Math.round(s.d),s.dwell]));
  const log=[];
  const acc=0.6,dec=0.5;
  for(let k=0;k<20000;k++){
    t+=2000;
    // target speed: brake for next stop within braking distance
    let target=cruise,stopNow=null;
    for(const s of stops){const rem=s.d-d;if(!s.done&&rem>0){const vAllow=Math.sqrt(2*dec*Math.max(0,rem-4));if(v>vAllow)target=Math.min(target,vAllow);if(rem<25&&v<6.5)stopNow=s}}
    if(dwell>0){dwell-=2;v=0}
    else if(stopNow){stopNow.done=true;d=stopNow.d;v=0;dwell=stopNow.dwell}
    else{
      if(v<target)v=Math.min(target,v+acc*2);else v=Math.max(target,v-dec*2);
      d+=v*2;
    }
    if(d>R.total+800)break;
    const inDrop=dropouts.some(([a,b])=>d>a&&d<b);
    if(!inDrop){
      const p=ptAt(R,d);const ll=unloc([p[0]+rnd()*noise,p[1]+rnd()*noise]);
      tr.update({lat:ll[0],lon:ll[1],acc:8,speed:Math.max(0,v+rnd()*0.8),t});
    }
    const st=tr.state(t);const ev=al.eval(st,t);
    if(ev&&!fired)fired={trueRem:R.total-d,trueEtaMin:null,rem:ev.rem,t};
    log.push({t,d,v,st});
    if(onStep)onStep({t,d,v,st,tr,al});
    if(st.phase==='arrived'&&d>R.total-600)break;
  }
  return {tr,al,fired,log};
}

// ---------- Test 1: Qena overshoot regression (the reported bug) ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const qenaD=R.stProg['قنا'];
  ok(qenaD>30000,'route Luxor->Sohag, Qena at '+(qenaD/1000).toFixed(0)+' km');
  let maxProgDuringDrop=0,qenaPassedEarly=false,atQena=false,departed=false;
  const dropStart=qenaD-2500, dropEnd=qenaD-50; // GPS dies 2.5 km before Qena, returns just before the platform stop
  const {log}=run(R,{stops:[{d:qenaD,dwell:70},{d:R.stProg['سوهاج'],dwell:40}],dropouts:[[dropStart,dropEnd]],onStep:({d,st,tr})=>{
    if(d>dropStart&&d<qenaD+50){maxProgDuringDrop=Math.max(maxProgDuringDrop,st.prog||0)}
    const q=st.stations.find(x=>x.s.ar==='قنا');
    if(q&&q.status==='passed'&&d<qenaD+400)qenaPassedEarly=true;
    if(st.phase==='at_station'&&st.atStation&&st.atStation.ar==='قنا')atQena=true;
    for(const e of tr.drainEvents()){if(e.type==='departed'&&e.station.ar==='قنا')departed=true}
  }});
  ok(maxProgDuringDrop<=qenaD+150,'no overshoot during GPS dropout (max prog '+(maxProgDuringDrop/1000).toFixed(2)+' km vs Qena '+(qenaD/1000).toFixed(2)+')');
  ok(!qenaPassedEarly,'Qena not marked passed before the train actually left it');
  ok(atQena,'AT_STATION(Qena) reached after fixes resume at the platform');
  ok(departed,'departed event fired when leaving Qena');
  const last=log[log.length-1].st;
  ok(last.phase==='arrived','arrived at Sohag (phase='+last.phase+')');
  const passedNames=last.stations.filter(x=>x.status==='passed').map(x=>x.s.ar);
  ok(passedNames.includes('قنا')&&passedNames.includes('دشنا'),'passed list keeps Qena and Dishna: '+passedNames.slice(0,8).join('، '));
  ok(last.stations.every(x=>x.status!=='passed'||x.tPass),'every passed station carries a passing time');
}

// ---------- Test 2: trip starts AT Qena station (screenshot 2) ----------
{
  const R=routeOf('قنا','سوهاج');
  const tr=new Tracker(net);tr.setDest(R.B.id);
  let t=Date.UTC(2026,11,8,12,18,0);let st=null;
  for(let k=0;k<6;k++){t+=2000;const p=ptAt(R,60);const ll=unloc([p[0]+rnd()*6,p[1]+rnd()*6]);tr.update({lat:ll[0],lon:ll[1],acc:9,speed:0,t});st=tr.state(t)}
  ok(st.phase==='at_station','starting at Qena platform -> at_station (got '+st.phase+')');
  ok(st.atStation&&st.atStation.ar==='قنا','atStation is Qena');
  ok(st.origin&&st.origin.ar==='قنا','origin is Qena');
  ok(st.next&&st.next.ar==='أولاد عمر','next station after Qena is أولاد عمر (got '+(st.next&&st.next.ar)+')');
  ok(st.distNext>10000&&st.distNext<22000,'distance to أولاد عمر sane: '+(st.distNext/1000).toFixed(1)+' km');
}

// ---------- Test 3: pass-through station with dropout spanning it ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const dishnaD=R.stProg['دشنا'];
  let dishnaAt=false,dishnaPassedAt=null;
  const {log}=run(R,{stops:[],dropouts:[[dishnaD-600,dishnaD+600]],onStep:({d,st})=>{
    if(st.atStation&&st.atStation.ar==='دشنا')dishnaAt=true;
    const q=st.stations.find(x=>x.s.ar==='دشنا');
    if(q&&q.status==='passed'&&dishnaPassedAt==null)dishnaPassedAt=d;
  }});
  ok(!dishnaAt,'pass-through at speed never becomes AT_STATION');
  ok(dishnaPassedAt!=null&&dishnaPassedAt>dishnaD+400,'Dishna marked passed only after confirmed beyond zone (at +'+Math.round(dishnaPassedAt-dishnaD)+' m)');
}

// ---------- Test 4: alarm still fires ~10 min before Sohag ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const qenaD=R.stProg['قنا'];
  const {fired}=run(R,{stops:[{d:qenaD,dwell:60}],minutes:10});
  ok(!!fired,'alarm fired on Luxor->Sohag run');
  if(fired){const etaMin=fired.rem/28/60;ok(etaMin>6&&etaMin<14,'alarm rem corresponds to ~10 min at cruise ('+etaMin.toFixed(1)+' min)')}
}

// ---------- Test 5: next-station never skips ahead during braking dropout ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const qenaD=R.stProg['قنا'];
  let skipped=false;
  run(R,{stops:[{d:qenaD,dwell:50}],dropouts:[[qenaD-3000,qenaD-100]],onStep:({d,st})=>{
    if(d<qenaD-300&&st.next&&st.next.ar==='أولاد عمر')skipped=true;
  }});
  ok(!skipped,'next station stays Qena while approaching it (no skip to أولاد عمر)');
}


// ---------- Test 6: re-anchor preserves passed stations + totals (Girga report) ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const girgaD=R.stProg['جرجا'];
  let checked=false, histOk=false, totalOk=false, progOk=false;
  run(R,{stops:[{d:girgaD,dwell:40}],onStep:({d,st,tr})=>{
    if(!checked && st.phase==='at_station' && st.atStation && st.atStation.ar==='جرجا'){
      checked=true;
      const totalBefore=st.total, progBefore=st.prog;
      tr.buildRoute(tr.pos); // force re-anchor at Girga
      const st2=tr.state(Date.now());
      const names=st2.stations.map(x=>x.s.ar);
      histOk = names.includes('قنا') && names.includes('نجع حمادي') && st2.stations.find(x=>x.s.ar==='قنا').status==='passed';
      totalOk = Math.abs(st2.total-totalBefore)<50;
      progOk = Math.abs(st2.prog-progBefore)<300;
    }
  }});
  ok(checked,'reached Girga at_station for re-anchor test');
  ok(histOk,'passed stations survive re-anchor (قنا/نجع حمادي still listed as passed)');
  ok(totalOk,'trip total preserved across re-anchor');
  ok(progOk,'travelled distance preserved across re-anchor');
}

// ---------- Test 7: ETA while stopped uses cruise speed, not crawl ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const girgaD=R.stProg['جرجا'];
  let etaMin=null;
  run(R,{stops:[{d:girgaD,dwell:60}],onStep:({d,st})=>{
    if(st.phase==='at_station' && st.atStation && st.atStation.ar==='جرجا' && st.eta!=null) etaMin=st.eta/60;
  }});
  ok(etaMin!=null && etaMin>18 && etaMin<70,'stopped-at-Girga ETA to Sohag sane ('+(etaMin?etaMin.toFixed(0):'?')+' min for ~35 km)');
}

// ---------- Test 8: snapshot/restore keeps history ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const girgaD=R.stProg['جرجا'];
  let snap=null;
  const {tr}=run(R,{stops:[{d:girgaD,dwell:30}],onStep:({d,st,tr})=>{
    if(!snap && st.phase==='at_station' && st.atStation && st.atStation.ar==='جرجا') snap=tr.snapshot();
  }});
  ok(!!snap && snap.passed.length>=5,'snapshot captured passed stations ('+(snap?snap.passed.length:0)+')');
  if(snap){
    const tr2=new Tracker(net); tr2.setDest(R.B.id); tr2.restoreTrip(snap);
    ok(tr2.history.length>=5,'restoreTrip rebuilt history ('+tr2.history.length+' stations)');
  }
}


// ---------- Test 9: retarget preserves history ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const qenaD=R.stProg['قنا'];
  let done=false, okHist=false, okDest=false;
  run(R,{stops:[{d:qenaD,dwell:30}],onStep:({d,st,tr})=>{
    if(!done && st.phase==='at_station' && st.atStation && st.atStation.ar==='قنا'){
      done=true;
      const girga=find('جرجا'); tr.retarget(girga.id);
      const st2=tr.state(Date.now());
      okHist = st2.stations.some(x=>x.s.ar==='الأقصر'||x.status==='passed') && st2.stations.filter(x=>x.status==='passed').length>=3;
      okDest = st2.stations.some(x=>x.isDest && x.s.ar==='جرجا');
    }
  }});
  ok(done && okHist,'retarget to Girga keeps passed-station history');
  ok(okDest,'retarget sets Girga as destination');
}

// ---------- Test 10: passing through destination at speed -> passed_dest, not arrived ----------
{
  const R=routeOf('الأقصر','أسيوط');
  let sawArrived=false, sawPassed=false;
  run(R,{stops:[],destId:find('سوهاج').id,onStep:({d,st})=>{
    if(st.phase==='arrived')sawArrived=true;
    if(st.phase==='passed_dest')sawPassed=true;
  }});
  ok(!sawArrived,'non-stop pass through Sohag never declares arrived');
  ok(sawPassed,'non-stop pass through Sohag declares passed_dest');
}

// ---------- Test 11: long stop before dest does not fire alarm early ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const sohagD=R.stProg['سوهاج'];
  let firedDuringStop=false, firedAfter=false;
  const stopD=sohagD-6000;
  run(R,{stops:[{d:stopD,dwell:600}],dropouts:[[sohagD-9000,stopD-10]],minutes:5,onStep:({d,v,st,al})=>{
    if(Math.abs(d-stopD)<60 && v===0 && al.fired) firedDuringStop=true;
    if(d>stopD+500 && al.fired) firedAfter=true;
  }});
  ok(!firedDuringStop,'alarm does not fire during a 10-min stop 6 km before Sohag (fixes resume at the stop)');
  ok(firedAfter,'alarm fires after departure toward Sohag');
}

// ---------- Test 12: full Aswan -> Ramses run ----------
{
  const R=routeOf('أسوان','رمسيس');
  let last=null;
  const {fired}=run(R,{stops:[{d:R.stProg['رمسيس'],dwell:40}],minutes:10,onStep:({st})=>{last=st}});
  const names=last.stations.map(x=>x.s.ar);
  ok(['أسوان','الأقصر','قنا','نجع حمادي','سوهاج','أسيوط'].every(n=>names.includes(n)),'Aswan->Ramses lists major stations: '+names.slice(0,6).join('، '));
  ok(!!fired,'alarm fired on Aswan->Ramses');
  ok(last.phase==='arrived','arrived at Ramses (phase='+last.phase+')');
}

// ---------- Test 13: Cairo -> Alexandria run ----------
{
  const R=routeOf('رمسيس','الإسكندرية (محطة مصر)');
  let last=null;
  const {fired}=run(R,{stops:[{d:R.stProg['الإسكندرية (محطة مصر)'],dwell:40}],minutes:10,onStep:({st})=>{last=st}});
  ok(!!fired,'alarm fired on Ramses->Alexandria');
  ok(last.phase==='arrived','arrived at Alexandria (phase='+last.phase+')');
}

// ---------- Test 14: restore with destination already passed -> passedDest ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const tr=new Tracker(net); tr.setDest(R.B.id);
  tr.restoreTrip({base:R.stProg['سوهاج']+1000, cruiseV:20, passed:[{id:R.B.id, prog:R.stProg['سوهاج'], tPass:Date.now()-60000, tAt:null}]});
  ok(tr.passedDest===true,'restoreTrip with dest in passed history sets passedDest');
}


// ---------- Test 15: ديروط present on Luxor->Ramses ----------
{
  const R=routeOf('الأقصر','رمسيس');
  let last=null; run(R,{onStep:({st})=>{last=st}});
  ok(last.stations.some(x=>x.s.ar==='ديروط'),'ديروط listed on Luxor->Ramses');
  ok(last.stations.some(x=>x.s.ar==='سوهاج'),'سوهاج listed on Luxor->Ramses');
}

// ---------- Test 16: GPS dropout before dest never declares arrival from extrapolation ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const sohagD=R.stProg['سوهاج'];
  let sawArrived=false, sawApproaching=false;
  run(R,{dropouts:[[sohagD-650,sohagD+2000]],onStep:({d,st})=>{
    if(st.phase==='arrived')sawArrived=true;
    if(d>sohagD-700&&st.phase==='approaching')sawApproaching=true;
  }});
  ok(!sawArrived,'no arrival declared during GPS dropout spanning the destination');
}

// ---------- Test 17: passed stations are sticky across a backward correction ----------
{
  const R=routeOf('الأقصر','سوهاج');
  const qenaD=R.stProg['قنا'];
  let unpassed=false, sawPassed=false;
  run(R,{stops:[{d:qenaD,dwell:30}],onStep:({d,st})=>{
    const q=st.stations.find(x=>x.s.ar==='قنا');
    if(q&&q.status==='passed')sawPassed=true;
    if(sawPassed&&q&&q.status!=='passed')unpassed=true;
  }});
  ok(sawPassed&&!unpassed,'Qena stays passed for the rest of the trip');
}

console.log(fails?'FAILURES '+fails:'ALL PASS');
process.exit(fails?1:0);
