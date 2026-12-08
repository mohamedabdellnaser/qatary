// jsdom UI test for Qatary 2.2.0 screens/drawer/online features
const fs=require('fs');
const {JSDOM}=require('/tmp/qtest/node_modules/jsdom');
const html=fs.readFileSync(__dirname+'/www/index.html','utf8')
  .replace('<script src="net.js"></script>','<script>'+fs.readFileSync(__dirname+'/www/net.js','utf8')+'</script>')
  .replace('<script src="core2.js"></script>','<script>'+fs.readFileSync(__dirname+'/www/core2.js','utf8')+'</script>');
let fails=0; const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m); if(!c)fails++};
const fetched=[];
const dom=new JSDOM(html,{url:'https://mohamedabdellnaser.github.io/qatary/',runScripts:'dangerously',pretendToBeVisual:true,
  beforeParse(w){
    w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:(t,p)=>p==='canvas'?{}:(()=>{}),set:()=>true});
    w.fetch=async(u)=>{fetched.push(String(u));
      if(String(u).includes('version.json'))return{ok:true,json:async()=>({version:'2.2.0',code:15})};
      if(String(u).includes('net.json'))return{ok:true,json:async()=>JSON.parse(fs.readFileSync(__dirname+'/net.json','utf8'))};
      if(String(u).includes('open-meteo'))return{ok:true,json:async()=>({current:{temperature_2m:21.4,weather_code:0}})};
      return{ok:false}};
    Object.defineProperty(w.navigator,'onLine',{get:()=>true});
  }});
const w=dom.window, d=w.document;
const vis=id=>{const el=d.getElementById(id);return el&&el.style.display!=='none'};
setTimeout(async()=>{
  try{
    ok(vis('scrHome'),'home screen visible at boot');
    ok(!vis('scrPicker'),'picker hidden at boot');
    ok(d.getElementById('destCardT').textContent.includes('اختر'),'dest card prompts choice');
    ok(!d.body.innerHTML.includes('يعمل دون إنترنت'),'no offline label anywhere');
    // drawer
    d.getElementById('menuBtn').click();
    ok(d.getElementById('drawer').classList.contains('open'),'drawer opens from menu button');
    d.querySelector('.drItem[data-go="settings"]').click();
    ok(vis('scrSettings'),'settings screen opens from drawer');
    ok(!d.getElementById('drawer').classList.contains('open'),'drawer closes on nav');
    const repBefore=d.getElementById('setRepeat').textContent;
    d.getElementById('setRepeat').click();
    ok(d.getElementById('setRepeat').textContent!==repBefore,'repeat setting toggles');
    ok(JSON.parse(w.localStorage.getItem('qSet')).repeat===false,'setting persisted');
    ok(d.getElementById('dataInfo').textContent.includes('٢٩٤')||d.getElementById('dataInfo').textContent.includes('294'),'data info shows 294 stations');
    // picker flow
    d.querySelector('#scrSettings .backBtn').click();
    ok(vis('scrHome'),'back returns home');
    d.getElementById('destCard').click();
    ok(vis('scrPicker'),'picker opens from dest card');
    const q=d.getElementById('q');
    q.value='بشتيل'; q.dispatchEvent(new w.Event('input',{bubbles:true}));
    ok(d.getElementById('slist').textContent.includes('بشتيل'),'search finds بشتيل');
    q.value='القاهرة'; q.dispatchEvent(new w.Event('input',{bubbles:true}));
    ok(d.getElementById('slist').textContent.includes('رمسيس'),'search القاهرة finds رمسيس');
    q.value='سوهاج'; q.dispatchEvent(new w.Event('input',{bubbles:true}));
    const row=[...d.querySelectorAll('#slist .si')].find(b=>b.textContent.includes('سوهاج'));
    ok(!!row,'Sohag row present');
    row.click();
    ok(vis('scrHome'),'pick returns home');
    ok(d.getElementById('destCardT').textContent.includes('سوهاج'),'dest card shows سوهاج');
    ok(!d.getElementById('go').disabled,'start enabled after pick');
    await new Promise(r=>setTimeout(r,900));
    ok(d.getElementById('wxLine').textContent.includes('٢١')||d.getElementById('wxLine').textContent.includes('21'),'weather line shows temperature');
    ok(fetched.some(u=>u.includes('open-meteo')),'weather fetched online');
    ok(fetched.some(u=>u.includes('version.json')),'update check ran');
    ok(fetched.some(u=>u.includes('net.json')),'data update check ran');
    // log screen
    d.getElementById('menuBtn').click();
    d.querySelector('.drItem[data-go="log"]').click();
    ok(vis('scrLog'),'log screen opens');
    ok(d.getElementById('logList').textContent.includes('لسه مفيش رحلات'),'empty log message');
    // about screen
    d.getElementById('menuBtn').click();
    d.querySelector('.drItem[data-go="about"]').click();
    ok(vis('scrAbout'),'about screen opens');
    ok(d.getElementById('scrAbout').textContent.includes('2.2.0'),'about shows 2.2.0');
    // start trip -> setup hides
    d.getElementById('menuBtn').click();
    d.querySelector('.drItem[data-go="home"]').click();
    d.getElementById('go').click();
    await new Promise(r=>setTimeout(r,900));
    ok(d.getElementById('setup').style.display==='none','setup hides on trip start');
    ok(vis('sheet'),'trip sheet visible');
  }catch(e){console.log('ERROR',e.stack);fails++}
  console.log(fails?'FAILURES '+fails:'ALL PASS');
  process.exit(fails?1:0);
},800);
