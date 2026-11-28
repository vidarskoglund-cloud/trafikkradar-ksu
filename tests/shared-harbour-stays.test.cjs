const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
async function moduleUnderTest(){
 const source=fs.readFileSync(path.join(__dirname,'../worker/src/harbour-stays.js'),'utf8');
 return import('data:text/javascript,'+encodeURIComponent(source));
}
const t=Date.parse('2026-11-28T18:00:00Z');
const ship=(at,speed=0,lat=63.112747,lon=7.7326984)=>({
 mmsi:'259604000',name:'FJORDPRINSESSEN',speed,lat,lon,msgtime:new Date(at).toISOString()
});
test('one shared visit is confirmed from consecutive AIS positions',async()=>{
 const {advanceHarbourStays,publicHarbourStays}=await moduleUnderTest();
 let result=advanceHarbourStays(null,[ship(t)],t);
 assert.equal(Object.keys(publicHarbourStays(result.state,t).active).length,0);
 result=advanceHarbourStays(result.state,[ship(t+4*60000)],t+4*60000);
 const stay=publicHarbourStays(result.state,t+4*60000).active['259604000'];
 assert.equal(stay.kind,'quay');
 assert.equal(stay.duration_minutes,4);
});
test('same AIS fix cannot extend an existing period',async()=>{
 const {advanceHarbourStays,publicHarbourStays}=await moduleUnderTest();
 let state=advanceHarbourStays(null,[ship(t)],t).state;
 state=advanceHarbourStays(state,[ship(t)],t+4*60000).state;
 assert.equal(Object.keys(publicHarbourStays(state,t+4*60000).active).length,0);
});
test('vessel moving from an observed berth creates one historical event',async()=>{
 const {advanceHarbourStays,publicHarbourStays}=await moduleUnderTest();
 let state=advanceHarbourStays(null,[ship(t)],t).state;
 state=advanceHarbourStays(state,[ship(t+4*60000)],t+4*60000).state;
 state=advanceHarbourStays(state,[ship(t+5*60000,4)],t+5*60000).state;
 assert.equal(Object.keys(publicHarbourStays(state,t+5*60000).active).length,0);
 assert.equal(state.history.length,1);
});
test('a stationary vessel outside the harbour is not considered a berth',async()=>{
 const {advanceHarbourStays,publicHarbourStays}=await moduleUnderTest();
 let state=advanceHarbourStays(null,[ship(t,0,63.3,7.7)],t).state;
 state=advanceHarbourStays(state,[ship(t+4*60000,0,63.3,7.7)],t+4*60000).state;
 assert.equal(Object.keys(publicHarbourStays(state,t+4*60000).active).length,0);
});
test('the common harbour zone is not mislabeled as a certified quay',async()=>{
 const {advanceHarbourStays,publicHarbourStays}=await moduleUnderTest();
 let state=advanceHarbourStays(null,[ship(t,0,63.110,7.785)],t).state;
 state=advanceHarbourStays(state,[ship(t+4*60000,0,63.110,7.785)],t+4*60000).state;
 assert.equal(publicHarbourStays(state,t+4*60000).active['259604000'].kind,'harbor');
});
