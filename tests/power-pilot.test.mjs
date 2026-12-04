import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPowerPilot} from '../worker/src/power-pilot.mjs';
const empty = () => ({outages:[],plannedOutages:[]});
test('disabled by default',async()=> {
 const r=await createPowerPilot()();
 assert.equal(r.state,'disabled'); assert.equal(r.activeKnown,false);
});
test('cache expires at five minutes',async()=>{
 let now=0,calls=0;
 const read=createPowerPilot({clock:()=>now,load:async()=>{calls++;return empty()}});
 await read(); now=299999; await read(); assert.equal(calls,1);
 now=300000; await read(); assert.equal(calls,2);
});
test('concurrent reads share one request',async()=>{
 let calls=0,release;
 const gate=new Promise(resolve=>{release=resolve});
 const read=createPowerPilot({load:async()=>{calls++;await gate;return empty()}});
 const a=read(),b=read();release();
 assert.deepEqual(await a,await b);assert.equal(calls,1);
});
test('failed refresh never reports zero active outages',async()=>{
 let now=0,calls=0;
 const read=createPowerPilot({clock:()=>now,load:async()=>{if(calls++)throw Error('offline');return empty()}});
 assert.equal((await read()).activeCount,0);
 now=300000;const r=await read();assert.equal(r.available,false);assert.equal(r.activeKnown,false);
});
test('malformed response is unavailable',async()=>{
 const r=await createPowerPilot({load:async()=>({outages:[]})})();
 assert.equal(r.state,'unavailable');
});
test('cached planned events expire independently of cache',async()=>{
 let now=0,calls=0;
 const read=createPowerPilot({clock:()=>now,load:async()=>{calls++;return {outages:[],plannedOutages:[{showOnOutageMap:true,from:'1970-01-01T00:00:01Z',to:'1970-01-01T00:00:02Z',polygon:[[60,5],[60.01,5],[60,5.01]]}]}}});
 assert.equal((await read()).planned.length,1);now=2000;
 assert.equal((await read()).planned.length,0);assert.equal(calls,1);
});
