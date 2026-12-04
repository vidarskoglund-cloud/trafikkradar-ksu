import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPowerBudget,createSharedPowerReader} from '../worker/src/power-budget.mjs';
function storage(){
 const records=new Map();
 return {get:async k=>structuredClone(records.get(k)),put:async(k,v)=>{records.set(k,structuredClone(v));}};
}
const good=()=>({available:true,activeKnown:true,activeCount:0,partial:false,planned:[]});
test('concurrent clients share one fetch and restarts respect durable budget',async()=>{
 const store=storage();let now=0,calls=0,release;
 const opts={storage:store,clock:()=>now,read:async()=>{calls++;return good()}};
 const read=createPowerBudget({...opts,read:async()=>{calls++;await new Promise(r=>release=r);return good()}});
 const requests=Array.from({length:20},()=>read());
 await new Promise(r=>setImmediate(r));assert.equal(calls,1);release();
 const result=await Promise.all(requests);assert.ok(result.every(r=>r.available));
 now=299999;assert.equal((await createPowerBudget(opts)()).available,true);assert.equal(calls,1);
 now=300000;await createPowerBudget(opts)();assert.equal(calls,2);
});
test('failed source persists budget and does not report normal operation',async()=>{
 const store=storage();let now=0,calls=0;
 const opts={storage:store,clock:()=>now,read:async()=>{calls++;throw Error('offline')}};
 assert.equal((await createPowerBudget(opts)()).activeKnown,false);
 now=1000;assert.equal((await createPowerBudget(opts)()).available,false);assert.equal(calls,1);
 now=300000;await createPowerBudget(opts)();assert.equal(calls,2);
});
test('reservation is written before any source fetch; storage failure closes gate',async()=>{
 let calls=0;
 const read=createPowerBudget({storage:{get:async()=>undefined,put:async()=>{throw Error('storage')}},read:async()=>{calls++;return good()}});
 assert.equal((await read()).available,false);assert.equal(calls,0);
});
test('unfinished reservation after restart blocks duplicate request',async()=>{
 const store=storage();let calls=0;
 await store.put('power-budget-v1',{nextAt:300000,result:null});
 const read=createPowerBudget({storage:store,clock:()=>100,read:async()=>{calls++;return good()}});
 assert.equal((await read()).available,false);assert.equal(calls,0);
});
test('cached scheduled area expires and changes status without new source request',async()=>{
 const store=storage();let now=0,calls=0;
 const read=createPowerBudget({storage:store,clock:()=>now,read:async()=>{calls++;return {...good(),planned:[{from:new Date(1000).toISOString(),to:new Date(2000).toISOString(),status:'planned'}]}}});
 assert.equal((await read()).planned[0].status,'planned');
 now=1000;assert.equal((await read()).planned[0].status,'scheduled-window');
 now=2000;assert.equal((await read()).planned.length,0);assert.equal(calls,1);
});
test('shared router defaults to off; enabled requires one named binding, no fallback',async()=>{
 let calls=0;
 const env={POWER_STORE:{idFromName:name=>{assert.equal(name,'mellom-global-v1');return name},get:()=>({fetch:async()=>{calls++;return Response.json(good())}})}};
 assert.equal((await createSharedPowerReader()(env)).state,'disabled');assert.equal(calls,0);
 const read=createSharedPowerReader({enabled:true});
 assert.equal((await read({})).available,false);
 assert.equal((await read(env)).available,true);assert.equal(calls,1);
});
