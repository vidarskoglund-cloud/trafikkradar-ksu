const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../vessel-berth-stay.js'),'utf8');
function harness(){
 const memory=new Map();
 const context={window:{},localStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)},Date,Math,JSON,Number,String,Array};
 vm.runInNewContext(code,context);
 return context.window.KsuBerthStay;
}
const at=Date.parse('2026-11-28T12:00:00Z');
const vessel=(time,speed=0,lat=63.116005,lon=7.731658)=>({
 mmsi:'257123456',msgtime:new Date(time).toISOString(),speed,lat,lon
});
test('needs multiple fresh AIS positions over at least three minutes',()=>{
 const api=harness();api.observe([vessel(at)],at);
 assert.equal(api.status(vessel(at),at),null);
 api.observe([vessel(at+4*60000)],at+4*60000);
 const stay=api.status(vessel(at+4*60000),at+4*60000);
 assert.equal(stay.quay,'Vedkaia-området');
 assert.equal(stay.minutes,4);
});
test('does not interpret missing speed or stationary offshore position as a berth',()=>{
 const api=harness();
 api.observe([vessel(at,null)],at);
 api.observe([vessel(at+4*60000,null)],at+4*60000);
 assert.equal(api.status(vessel(at+4*60000,null),at+4*60000),null);
 api.observe([vessel(at+5*60000,0,63.20,7.50)],at+5*60000);
 assert.equal(api.status(vessel(at+5*60000,0,63.20,7.50),at+5*60000),null);
});
test('clears berth observation after AIS departure',()=>{
 const api=harness();
 api.observe([vessel(at)],at);
 api.observe([vessel(at+4*60000)],at+4*60000);
 api.observe([vessel(at+5*60000,3)],at+5*60000);
 assert.equal(api.status(vessel(at+5*60000,3),at+5*60000),null);
});
test('repeated positions and stale AIS cannot extend an observed stay',()=>{
 const api=harness();api.observe([vessel(at)],at);
 api.observe([vessel(at)],at+4*60000);
 assert.equal(api.status(vessel(at),at+4*60000),null);
});

test('records stationary AIS in the wider harbour without declaring a quay',()=>{
 const api=harness();
 const first=vessel(at,0,63.110,7.785);
 const last=vessel(at+4*60000,0,63.110,7.785);
 api.observe([first],at);
 api.observe([last],at+4*60000);
 const stay=api.status(last,at+4*60000);
 assert.equal(stay.quay,'Kristiansund havneområde');
 assert.equal(stay.kind,'harbor');
 assert.match(api.label(stay),/Mulig opphold i havneområdet/);
 assert.doesNotMatch(api.label(stay),/Mulig kaiopphold/);
});
test('does not record still vessels beyond Kristiansund harbour core',()=>{
 const api=harness();
 const first=vessel(at,0,63.22,7.75);
 const last=vessel(at+4*60000,0,63.22,7.75);
 api.observe([first],at);
 api.observe([last],at+4*60000);
 assert.equal(api.status(last,at+4*60000),null);
});
