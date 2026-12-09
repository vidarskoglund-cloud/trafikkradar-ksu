import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createMellomReader} from '../worker/src/mellom-reader.mjs';
import {createPowerBudget,createSharedPowerReader} from '../worker/src/power-budget.mjs';
import {attachPowerLayer} from '../map/power-main-pilot.mjs';
import {startPowerPolling} from '../map/power-polling.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const src=read('worker/src/index.js');
const start=src.indexOf("if(url.pathname==='/power-outages'){");
const end=src.indexOf("if(url.pathname==='/power-source-check'){",start);
assert.ok(start>=0&&end>start);
const route=new (Object.getPrototypeOf(async function(){}).constructor)('request','url','readPowerPilot','corsHeaders','env',src.slice(start,end));
const request=new Request('https://example.test/power-outages');
const cors=()=>({'Content-Type':'application/json'});
const flush=()=>new Promise(r=>setImmediate(r));
test('simulated upstream through real route, poller and map controller; stale areas cleared',async()=>{
 let now=Date.parse('2026-12-04T12:00:00Z'),calls=0,refresh,mode='planned';
 const polygon=[[63.1,7.7],[63.11,7.72],[63.09,7.73]];
 const reader=createMellomReader({enabled:true,clock:()=>now,fetcher:async()=>{
  calls++;if(mode==='error')throw Error('offline');
  return Response.json({outages:mode==='unknown'?[{}]:[],plannedOutages:mode==='empty'?[]:[{showOnOutageMap:true,from:'2026-12-07T08:00:00Z',to:'2026-12-07T11:00:00Z',description:'Fiktiv test',polygon}]});
 }});
 const records=new Map();
 const budget=createPowerBudget({clock:()=>now,read:reader,storage:{get:async k=>structuredClone(records.get(k)),put:async(k,v)=>records.set(k,structuredClone(v))}});
 const env={POWER_STORE:{idFromName:n=>n,get:()=>({fetch:async()=>{const result=await budget();return Response.json(result,{status:result.available?200:503});}})}};
 const sharedRead=createSharedPowerReader({enabled:true});
 const existing={},layers=new Set([existing]),drawn=[];
 const map={hasLayer:l=>layers.has(l),removeLayer:l=>layers.delete(l)};
 const layer={addTo(){layers.add(this);return this},clearLayers(){drawn.length=0}};
 const shape=(p,o)=>({bindPopup(c){this.popup=c;return this},addTo(l){assert.equal(l,layer);drawn.push({p,o,popup:this.popup.textContent})}});
 const L={layerGroup:()=>layer,polygon:shape,marker:shape,divIcon:o=>o};
 const input={checked:true,addEventListener(){},removeEventListener(){}};
 const old=globalThis.document;globalThis.document={createElement:()=>({textContent:''})};
 let poll;
 try{
  const controller=attachPowerLayer({L,map,input,enabled:true});
  poll=startPowerPolling({enabled:true,controller,schedule:fn=>{refresh=fn;return 1},cancel:()=>{},load:async()=>{
   const r=await route(request,new URL(request.url),sharedRead,cors,env);
   if(!r.ok)throw Error('source failed');return r.json();
  }});
  await flush();assert.equal(calls,1);assert.equal(drawn.length,2);assert.equal(drawn[0].o.color,'#f59e0b');assert.match(drawn[0].popup,/Fiktiv test/);
  await refresh();assert.equal(calls,1);
  now+=300000;mode='unknown';await refresh();assert.equal(controller.getState(),'limited');
  now+=300000;mode='error';await refresh();assert.equal(controller.getState(),'unavailable');assert.equal(drawn.length,0);
  now+=300000;mode='empty';await refresh();assert.equal(controller.getState(),'available');assert.equal(drawn.length,0);
  assert.ok(layers.has(existing));controller.dispose();assert.deepEqual([...layers],[existing]);
 }finally{poll?.stop();globalThis.document=old}
});
test('actual entry points enable pilot and disclose limited scope',()=>{
 assert.match(src,/const POWER_SOURCE_ENABLED=true;/);
 assert.match(src,/createMellomReader\(\{enabled:POWER_SOURCE_ENABLED\}\)/);
 assert.match(read('app.js'),/const POWER_PILOT_ENABLED=true;/);
 assert.match(read('index.html'),/id="map-layer-power" checked/);
 assert.ok(read('traffic-headline.js').includes("['Strøm · Mellom',window.KsuPowerHealth?.()||'not-connected']"));
});
