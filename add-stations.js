// Add verified stations to net.json: project coords onto nearest edge, rebuild net.js.
// Usage: node add-stations.js stations.json   (array of {ar,en,lat,lon})
const fs=require('fs');
const {Net}=require('./core2.js');
const NET=JSON.parse(fs.readFileSync('net.json'));
const net=new Net(NET);
const add=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
let nextId=9100000001;
for(const s of add){
  if(NET.stations.some(x=>x.ar===s.ar)){console.log('skip exists',s.ar);continue}
  const c=net.snapAll(s.lat,s.lon,3000)[0];
  if(!c){console.log('NO EDGE within 3km for',s.ar);continue}
  const st={ar:s.ar,en:s.en,lat:+s.lat.toFixed(5),lon:+s.lon.toFixed(5),e:c.e,o:Math.round(c.o),d:Math.round(c.off),id:nextId++};
  NET.stations.push(st);
  console.log('added',s.ar,'edge',c.e,'off',Math.round(c.o),'dist',Math.round(c.off),'m');
}
fs.writeFileSync('net.json',JSON.stringify(NET));
fs.writeFileSync('www/net.js','var NET='+JSON.stringify(NET)+';\n');
console.log('stations now',NET.stations.length);
