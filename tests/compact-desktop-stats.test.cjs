const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
test('compact desktop row places vessel status to left and aircraft counters to right',()=>{
 assert.match(html,/#vessel-live-status\{grid-area:rule/);
 assert.match(html,/#stats\{grid-area:stats/);
 assert.match(html,/"rule stats"\s*"map aircraft"/);
 assert.match(html,/@media\(min-width:900px\) and \(display-mode:browser\)/);
});
test('existing live stat bindings and fullscreen controls remain intact',()=>{
 for(const id of ['vessel-live-status','count','closest','updated','fs-count','fs-closest','fs-updated','map','cards','type-info'])
   assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(app,/\$\('count'\)/);
 assert.match(app,/\$\('closest'\)/);
 assert.match(app,/\$\('updated'\)/);
 assert.match(html,/@media\(min-width:900px\) and \(display-mode:fullscreen\)/);
});
test('no status data fetch or source logic is changed',()=>{
 assert.match(html,/id="adsb-source-label"/);
 assert.match(html,/id="vessel-live-status"/);
 assert.doesNotMatch(html,/<script[^>]+src="vessel-wikidata\.js/);
 assert.match(html,/vessel-photos\.js/);
});

test('aircraft count and closest distance use identical valid received positions',()=>{
 const a=app.indexOf('function aircraftSnapshotStats('),b=app.indexOf('function render(autoFit=',a);
 assert.ok(a>=0&&b>a);
 const stats=new Function('ksuDistanceNm',app.slice(a,b)+';return aircraftSnapshotStats')(p=>p.distance);
 assert.deepEqual(stats([{distance:57.4},{distance:49.8},{distance:35.2}]),{nearCount:2,closestText:'35.2 NM'});
 assert.deepEqual(stats([{distance:50},{distance:50.1}]),{nearCount:1,closestText:'50.0 NM'});
 assert.deepEqual(stats([{distance:57.4},{distance:1,signalLost:true},{distance:NaN},null]),{nearCount:0,closestText:'57.4 NM'});
 assert.deepEqual(stats([]),{nearCount:0,closestText:'–'});
 const animation=app.slice(app.indexOf('function animateAircraftMotion('),app.indexOf('function nextRefreshMs('));
 assert.doesNotMatch(animation,/\$\('(?:fs-)?closest'\)/);
 assert.match(app,/const localCount=aircraftSnapshotStats\(planes\)\.nearCount/);
});
test('narrow local-event popup limits text width while retaining source link',()=>{
 assert.match(html,/@media\(max-width:600px\)\{\.live-event-popup \.leaflet-popup-content\{max-width:calc\(100vw - 108px\)/);
 assert.match(app,/Les originalmeldingen/);
});
