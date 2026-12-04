import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMellomReader} from '../worker/src/mellom-reader.mjs';
const json=()=>Response.json({outages:[],plannedOutages:[]});
test('disabled reader never calls upstream',async()=>{
 const read=createMellomReader({fetcher:async()=>{throw Error('unexpected fetch')}});
 assert.equal((await read()).state,'disabled');
});
test('enabled reader uses verified public route and caches',async()=>{
 let calls=0,now=0;
 const read=createMellomReader({enabled:true,clock:()=>now,fetcher:async(url,opts)=>{
   calls++;assert.ok(url.startsWith('https://powerapi.prod.hub.quant.embriq.no/outage/'));
   assert.equal(opts.redirect,'manual');assert.equal(opts.method,'GET');return json();
 }});
 assert.equal((await read()).activeCount,0);await read();assert.equal(calls,1);
 now=300000;await read();assert.equal(calls,2);
});
test('redirect, HTML or failed response does not report normal operation',async()=>{
 for(const make of [()=>new Response(null,{status:302}),()=>new Response('<html>',{headers:{'content-type':'text/html'}}),()=>new Response(null,{status:403})]){
  const r=await createMellomReader({enabled:true,fetcher:async()=>make()})();
  assert.equal(r.available,false);assert.equal(r.activeKnown,false);
 }
});
test('failure backoff prevents repeated source calls for five minutes',async()=>{
 let now=0,calls=0;
 const read=createMellomReader({enabled:true,clock:()=>now,fetcher:async()=>{calls++;if(calls===1)throw Error('network');return json()}});
 assert.equal((await read()).available,false);
 now=299999;await read();assert.equal(calls,1);
 now=300000;assert.equal((await read()).available,true);assert.equal(calls,2);
});
