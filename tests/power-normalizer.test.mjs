import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePlannedPower as normalize } from '../worker/src/power-normalizer.mjs';

// Synthetic geometry; no actual network infrastructure identifiers.
const now = Date.parse('2026-12-04T12:00:00Z');
const event = { showOnOutageMap: true, from: '2026-12-07T08:00:00Z',
  to: '2026-12-07T11:00:00Z', description: ' Test maintenance ',
  polygon: [[60,5],[60.01,5],[60,5.01]] };
const payload = (plannedOutages = [], outages = []) => ({ plannedOutages, outages });
test('valid future event, coordinates and UTC preserved', () => {
  const r = normalize(payload([event]), now);
  assert.equal(r.available,true); assert.equal(r.activeCount,0);
  assert.equal(r.planned.length,1); assert.equal(r.planned[0].status,'planned');
  assert.deepEqual(r.planned[0].polygon,event.polygon);
  assert.equal(r.planned[0].from,'2026-12-07T08:00:00.000Z');
  assert.equal(r.planned[0].description,'Test maintenance');
});
test('scheduled window is not proof of actual power failure', () => {
  assert.equal(normalize(payload([event]),Date.parse(event.from)).planned[0].status,'scheduled-window');
});
test('expired and hidden events excluded', () => {
  assert.equal(normalize(payload([event]),Date.parse(event.to)).planned.length,0);
  assert.equal(normalize(payload([{...event,showOnOutageMap:false}]),now).planned.length,0);
});
test('malformed time or coordinates flagged partial', () => {
  const r=normalize(payload([{...event,from:'invalid'},{...event,polygon:[[91,5],[60,5],[60,6]]}]),now);
  assert.equal(r.rejected,2); assert.equal(r.partial,true); assert.equal(r.planned.length,0);
});
test('missing feed cannot be interpreted as zero outages', () => {
  for(const v of [null,{}, {outages:[]}]) {
    const r=normalize(v,now); assert.equal(r.available,false); assert.equal(r.activeKnown,false);
  }
});
test('unknown active outage format not interpreted as normal', () => {
  const r=normalize(payload([], [{unknown:true}]),now);
  assert.equal(r.activeKnown,false); assert.equal(r.activeCount,null); assert.equal(r.partial,true);
});
test('successful empty feed distinct from failure', () => {
  const r=normalize(payload(),now);
  assert.equal(r.available,true); assert.equal(r.activeKnown,true); assert.equal(r.activeCount,0);
});
