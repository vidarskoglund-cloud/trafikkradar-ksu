import {test} from 'node:test';
import assert from 'node:assert/strict';
import {powerMapModel,formatPowerTime,renderPowerPilot,powerIconPoint} from '../map/power-pilot.mjs';
const item={from:'2026-12-08T08:00:00Z',to:'2026-12-08T12:00:00Z',description:'Synthetic maintenance',status:'planned',polygon:[[60,5],[60.01,5],[60,5.01]]};
const feed=(planned=[],extra={})=>({available:true,activeKnown:true,activeCount:0,planned,...extra});
test('same maintenance grouped while preserving polygons',()=>{
 const r=powerMapModel(feed([item,{...item,polygon:[[61,5],[61.01,5],[61,5.01]]}]));
 assert.equal(r.groups.length,1);assert.equal(r.groups[0].polygons.length,2);
 assert.equal(r.groups[0].autoFocus,false);assert.equal(r.groups[0].color,'#f59e0b');
});
test('different time or description not grouped',()=>{
 assert.equal(powerMapModel(feed([item,{...item,description:'Other'},{...item,to:'2026-12-08T13:00:00Z'}])).groups.length,3);
});
test('unavailable and incomplete sources not shown as normal',()=>{
 assert.equal(powerMapModel({available:false}).activeCount,null);
 assert.equal(powerMapModel(feed([],{activeKnown:false,partial:true})).state,'limited');
 assert.equal(powerMapModel(feed([],{activeKnown:false})).activeCount,null);
});
test('Oslo winter and summer time',()=>{
 assert.match(formatPowerTime('2026-12-08T08:00:00Z'),/09:00/);
 assert.match(formatPowerTime('2026-07-08T08:00:00Z'),/10:00/);
});
test('renderer uses safe text, clears previous polygons, no focus',()=>{
 const old=globalThis.document;
 const added=[];let clears=0;let popup;
 globalThis.document={createElement:()=>({textContent:''})};
 try{
 const layer={clearLayers(){clears++}};
 const shape=(points,options,type)=>({bindPopup(content){popup=content;this.popup=content},addTo(target){assert.equal(target,layer);added.push({points,options,type,popup:this.popup})}});
 const L={polygon:(p,o)=>shape(p,o,'polygon'),marker:(p,o)=>shape(p,o,'marker'),divIcon:o=>o};
 renderPowerPilot(L,layer,powerMapModel(feed([{...item,description:'<img onerror=bad>'}])));
 assert.equal(clears,1);assert.equal(added.length,2);assert.equal(added[0].type,'polygon');assert.equal(added[1].type,'marker');assert.equal(added[1].options.title,'Mellom – planlagt strømstans');assert.match(added[1].popup.textContent,/<img onerror=bad>/);assert.match(added[1].options.icon.html,/<svg/);assert.match(popup.textContent,/<img onerror=bad>/);
 renderPowerPilot(L,layer,powerMapModel({available:false}));assert.equal(clears,2);
 }finally{globalThis.document=old}
});

test('icon stays within a concave street area, not inside the empty bounding-box center',()=>{
 const concave=[[0,0],[0,4],[1,4],[1,1],[3,1],[3,4],[4,4],[4,0]];
 const [lat,lon]=powerIconPoint([concave]);
 assert.ok(lat>=0&&lat<=4&&lon>=0&&lon<=4);
 assert.ok(lat<=1||lat>=3||lon<=1);
 assert.equal(powerIconPoint([]),null);
});
test('one marker per grouped notice with multiple polygons',()=>{
 const old=globalThis.document;globalThis.document={createElement:()=>({textContent:''})};
 const drawn=[];const shape=type=>({bindPopup(){},addTo(){drawn.push(type)}});
 try{renderPowerPilot({polygon:()=>shape('polygon'),marker:()=>shape('marker'),divIcon:o=>o},{clearLayers(){}},powerMapModel(feed([item,{...item,polygon:[[61,5],[61.01,5],[61,5.01]]}])));assert.deepEqual(drawn,['polygon','polygon','marker']);}finally{globalThis.document=old;}
});
