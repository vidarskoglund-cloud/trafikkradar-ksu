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
 assert.equal(a['259604000'].length,1);
});
test('impossible position jump starts a new segment',async()=>{
 const {advanceVesselTrails}=await moduleUnderTest();
 let a=advanceVesselTrails({},[ship(t)],t).tracks;
 a=advanceVesselTrails(a,[ship(t+30000,63.4,8.4)],t+30000).tracks;
 assert.equal(a['259604000'].length,1);
});
test('unavailable or invalid MMSI does not create a shared track',async()=>{
 const {advanceVesselTrails}=await moduleUnderTest();
 const a=advanceVesselTrails({},[{...ship(t),mmsi:'unknown'}],t).tracks;
 assert.equal(Object.keys(a).length,0);
});
