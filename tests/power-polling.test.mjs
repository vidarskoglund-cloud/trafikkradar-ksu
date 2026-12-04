import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startPowerPolling} from '../map/power-polling.mjs';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('disabled polling schedules and requests nothing',()=>{
 const fail=()=>{throw Error('unexpected operation')};
 startPowerPolling({load:fail,schedule:fail}).stop();
});
test('enabled polling refreshes immediately and every five minutes, then stops',async()=>{
 let calls=0,refresh,cleared=false;const feeds=[];
 const handle=startPowerPolling({enabled:true,controller:{setFeed:d=>feeds.push(d)},load:async()=>({available:++calls>0}),schedule:(fn,ms)=>{assert.equal(ms,300000);refresh=fn;return 1},cancel:id=>{assert.equal(id,1);cleared=true}});
 await flush();assert.equal(calls,1);await refresh();assert.equal(calls,2);assert.equal(feeds.length,2);
 handle.stop();await refresh();assert.equal(calls,2);assert.equal(cleared,true);
});
test('failure produces unknown state and overlapping refreshes are skipped',async()=>{
 let calls=0,refresh,reject;const feeds=[];
 const handle=startPowerPolling({enabled:true,controller:{setFeed:d=>feeds.push(d)},load:()=>{calls++;return new Promise((_,r)=>{reject=r})},schedule:fn=>{refresh=fn;return 1},cancel:()=>{}});
 await refresh();assert.equal(calls,1);reject(Error('offline'));await flush();
 assert.deepEqual(feeds,[{available:false}]);handle.stop();
});
