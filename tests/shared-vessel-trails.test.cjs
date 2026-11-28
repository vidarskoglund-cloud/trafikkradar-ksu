const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
async function moduleUnderTest(){
 const source=fs.readFileSync(path.join(__dirname,'../worker/src/vessel-trails.js'),'utf8');
 return import('data:text/javascript,'+encodeURIComponent(source));
}
const t=Date.parse('2026-11-28T19:00:00Z');
const ship=(at,lat=63.1127,lon=7.7327)=>({
 mmsi:'259604000',msgtime:new Date(at).toISOString(),lat,lon
});
test('same AIS observation is not appended twice',async()=>{
 const {advanceVesselTrails}=await moduleUnderTest();
 let a=advanceVesselTrails({},[ship(t)],t).tracks;
 a=advanceVesselTrails(a,[ship(t)],t+30000).tracks;
 assert.equal(a['259604000'].length,1);
});
test('distinct fresh AIS positions build one shared trail',async()=>{
 const {advanceVesselTrails,publicVesselTrails}=await moduleUnderTest();
 let a=advanceVesselTrails({},[ship(t)],t).tracks;
 a=advanceVesselTrails(a,[ship(t+30000,63.113,7.733)],t+30000).tracks;
 assert.equal(publicVesselTrails(a,t+30000).tracks['259604000'].length,2);
});
test('coverage time gap starts a new segment and never bridges it',async()=>{
 const {advanceVesselTrails}=await moduleUnderTest();
 let a=advanceVesselTrails({},[ship(t)],t).tracks;
 a=advanceVesselTrails(a,[ship(t+5*60000,63.113,7.733)],t+5*60000).tracks;
 assert.equal(a['259604000'].length,2);
 assert.equal(a['259604000'][1].breakBefore,true);
});
test('impossible position jump starts a new segment',async()=>{
 const {advanceVesselTrails}=await moduleUnderTest();
 let a=advanceVesselTrails({},[ship(t)],t).tracks;
 a=advanceVesselTrails(a,[ship(t+30000,63.4,8.4)],t+30000).tracks;
 assert.equal(a['259604000'].length,2);
 assert.equal(a['259604000'][1].breakBefore,true);
});
test('unavailable or invalid MMSI does not create a shared track',async()=>{
 const {advanceVesselTrails}=await moduleUnderTest();
 const a=advanceVesselTrails({},[{...ship(t),mmsi:'unknown'}],t).tracks;
 assert.equal(Object.keys(a).length,0);
});

test('shared store keeps up to 120 minutes and expires older fixes',async()=>{
 const {advanceVesselTrails,publicVesselTrails}=await moduleUnderTest();
 const base=t+120*60000;
 let state=advanceVesselTrails({},[ship(base-119*60000)],base).tracks;
 state=advanceVesselTrails(state,[ship(base-118*60000,63.113,7.733)],base).tracks;
 assert.equal(publicVesselTrails(state,base).tracks['259604000'].length,2);
 state=advanceVesselTrails(state,[ship(base+3*60000,63.114,7.734)],base+3*60000).tracks;
 assert.ok(state['259604000'].every(p=>p.at>=base-117*60000));
});
test('shared output advertises 120-minute retention',async()=>{
 const {publicVesselTrails}=await moduleUnderTest();
 assert.equal(publicVesselTrails({},t).keep_minutes,120);
});
