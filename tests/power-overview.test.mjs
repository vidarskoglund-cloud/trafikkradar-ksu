import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {powerOverview,renderPowerOverview} from '../map/power-overview.mjs';
import {powerMapModel} from '../map/power-pilot.mjs';
const polygon=[[63.1,7.7],[63.11,7.72],[63.09,7.73]];
const planned={from:'2026-12-10T08:00:00Z',to:'2026-12-10T11:00:00Z',description:'Fiktiv test',status:'planned',polygon};
test('Mellom groups same notice, counts planned areas and separates unplanned status',()=>{
 const model=powerMapModel({available:true,activeKnown:true,activeCount:0,planned:[planned,planned]});
 const result=powerOverview(model);
 assert.equal(result.summary,'Strøm · Mellom – 0 uplanlagte brudd meldt · 2 planlagte områder');
 assert.equal(result.rows.length,1);assert.equal(result.rows[0].count,2);
 assert.equal(result.rows[0].state,'Planlagt');
});
test('scheduled window does not imply confirmed power loss',()=>{
 const model=powerMapModel({available:true,activeKnown:false,planned:[{...planned,status:'scheduled-window'}]});
 const result=powerOverview(model);
 assert.match(result.summary,/uplanlagte brudd ikke bekreftet/);
 assert.equal(result.rows[0].state,'Planlagt tidsrom pågår');
 assert.match(result.rows[0].period,/09:00/);
});
test('unavailable feed clears previous messages and does not claim zero outages',()=>{
 const status={},list={rows:[],replaceChildren(){this.rows=[]},append(p){this.rows.push(p)}};
 const original=globalThis.document;globalThis.document={createElement:()=>({})};
 try{
  renderPowerOverview(powerMapModel({available:true,activeKnown:true,activeCount:0,planned:[planned]}),status,list);
  assert.equal(list.rows.length,1);assert.match(list.rows[0].textContent,/Fiktiv test/);
  renderPowerOverview(powerMapModel({available:false}),status,list);
  assert.equal(list.rows.length,0);assert.match(status.textContent,/data ikke tilgjengelig/);
 }finally{globalThis.document=original}
});
test('main page uses existing power polling and renders the same snapshot',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const app=read('app.js'),html=read('index.html');
 assert.equal((app.match(/startPowerPolling\(\{/g)||[]).length,1);
 assert.equal((app.match(/workers\.dev\/power-outages/g)||[]).length,1);
 assert.match(app,/renderPowerOverview\(model,document\.getElementById\('power-overview-status'\)/);
 assert.match(html,/id="power-overview-status"/);
 assert.match(html,/id="power-overview-list"/);
 assert.match(html,/https:\/\/mellom\.no\/driftsmeldinger\//);
});
