import {test} from 'node:test';
import assert from 'node:assert/strict';
import {powerOverview} from '../map/power-overview.mjs';
test('counts planned polygons, not duplicate groups',()=>{
 const result=powerOverview({state:'available',activeCount:0,groups:[{from:'2026-12-07T08:00:00Z',to:'2026-12-07T11:00:00Z',description:'Test',polygons:[[],[]]}]});
 assert.equal(result.summary,'Strøm · Mellom – 0 aktive meldt · 2 planlagte områder');assert.equal(result.rows.length,1);assert.equal(result.rows[0].count,2);
});
test('distinguishes unknown active status and unavailable feed',()=>{
 assert.match(powerOverview({state:'limited',activeCount:null,groups:[]}).summary,/aktive ikke bekreftet/);
 assert.match(powerOverview({state:'unavailable',groups:[]}).summary,/data ikke tilgjengelig/);
});
