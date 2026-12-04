import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPowerPilot} from '../worker/src/power-pilot.mjs';
const source=readFileSync(new URL('../worker/src/index.js',import.meta.url),'utf8');
const start=source.indexOf("if(url.pathname==='/power-outages'){");
const end=source.indexOf("if(url.pathname==='/power-source-check'){",start);
assert.ok(start>=0&&end>start);
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const route=new AsyncFunction('request','url','readPowerPilot','corsHeaders','env',source.slice(start,end));
const cors=()=>({'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});
const req=(method='GET')=>new Request('https://example.test/power-outages',{method});
test('disabled route returns 503 and unknown status',async()=>{
 const r=await route(req(),new URL(req().url),createPowerPilot(),cors);
 assert.equal(r.status,503);assert.equal(r.headers.get('Cache-Control'),'no-store');
 const data=await r.json();assert.equal(data.state,'disabled');assert.equal(data.activeKnown,false);
});
test('route rejects POST without reading feed',async()=>{
 const r=await route(req('POST'),new URL(req().url),()=>{throw Error('unexpected read')},cors);
 assert.equal(r.status,405);assert.equal(r.headers.get('Allow'),'GET');
});
test('injected synthetic successful feed returns JSON',async()=>{
 const read=createPowerPilot({load:async()=>({outages:[],plannedOutages:[]})});
 const r=await route(req(),new URL(req().url),read,cors);
 assert.equal(r.status,200);assert.equal((await r.json()).activeCount,0);
});
test('production entry in test branch has no enabled upstream loader',()=>{
 assert.match(source,/const POWER_SOURCE_ENABLED=false;/);
 assert.match(source,/const readPowerPilot = createSharedPowerReader\(\{enabled:POWER_SOURCE_ENABLED\}\);/);
});
