import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attachPowerLayer} from '../map/power-main-pilot.mjs';

function harness(){
 const layers=new Set(), listeners=new Map(),drawn=[];
 const map={hasLayer:l=>layers.has(l),removeLayer:l=>layers.delete(l)};
 const layer={addTo(m){assert.equal(m,map);layers.add(this);return this},clearLayers(){drawn.length=0}};
 const shape=p=>({bindPopup(c){this.popup=c},addTo(l){assert.equal(l,layer);drawn.push(p)}});
 const L={layerGroup:()=>layer,polygon:shape,marker:shape,divIcon:o=>o};
 const input={checked:true,disabled:false,addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:k=>listeners.delete(k)};
 return {map,L,input,layers,listeners,drawn};
}
test('default disabled never displays supplied feed or attaches layer',()=>{
 const h=harness(),c=attachPowerLayer(h);
 assert.equal(h.input.disabled,true);assert.equal(h.input.checked,false);
 assert.equal(c.getState(),'not-connected');
 c.setFeed({available:true,activeKnown:true,activeCount:0,planned:[{polygon:[[60,5],[60.1,5],[60,5.1]]}]});
 h.input.checked=true;h.listeners.get('change')();
 assert.equal(h.layers.size,0);assert.equal(h.drawn.length,0);
});
test('enabled layer can be toggled independently and disposed',()=>{
 const h=harness(),c=attachPowerLayer({...h,enabled:true});
 assert.equal(h.layers.size,1);assert.equal(h.input.disabled,false);
 h.input.checked=false;h.listeners.get('change')();assert.equal(h.layers.size,0);
 h.input.checked=true;h.listeners.get('change')();assert.equal(h.layers.size,1);
 c.dispose();assert.equal(h.layers.size,0);assert.equal(h.listeners.size,0);
});
test('enabled controller clears stale areas on source failure',()=>{
 const h=harness(),c=attachPowerLayer({...h,enabled:true});const old=globalThis.document;
 globalThis.document={createElement:()=>({textContent:''})};
 try{
 c.setFeed({available:true,activeKnown:true,activeCount:0,planned:[{from:'2026-12-07T08:00:00Z',to:'2026-12-07T11:00:00Z',description:'Fiktiv test',status:'planned',polygon:[[60,5],[60.1,5],[60,5.1]]}]});
 assert.equal(h.drawn.length,2);assert.equal(c.getState(),'available');
 c.setFeed({available:false});assert.equal(h.drawn.length,0);assert.equal(c.getState(),'unavailable');
 }finally{globalThis.document=old}
});
