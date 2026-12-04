const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
function fixture(camera=false,gesture=false){
 const actions=[];
 const source=src.slice(src.indexOf('function localMapControlAction('),src.indexOf('function holdManualMapControl(){'));
 assert.ok(source.includes('function localMapControlAction'));
 const setup=new Function('actions','cameraPopupOpen','manualGestureActive',`
 let autoMapTransition=true,manualMapUntil=Date.now()+300000,manualVesselSelectionUntil=Date.now()+300000,manualAircraftKey='old';
 let idleViewStartedAt=5,idleViewPhase=1,idleGlimpseSince=5,overflightIntroUntil=1,smartMapTarget={key:'fly:old',rank:4},smartMapChangedAt=1,smartMapLastTrafficAt=1,smartMapLastMoveAt=1;
 const planes=[],map={stop:()=>actions.push('stop'),closePopup:()=>actions.push('close'),fitBounds:(bounds,opts)=>actions.push(['center',bounds,opts])};
 const kristiansundPoint=()=>[63.1103,7.7279],areaBounds=(...a)=>a,settings=()=>({});
 `+`
 function holdManualMapControl(){manualMapUntil=Date.now()+300000;actions.push('pause');}
 function fitMap(){actions.push('resume');}
 function updateMapFocusStatus(){actions.push('status');}
 `+source+`
 return {run:localMapControlAction,state:()=>({manualMapUntil,manualVesselSelectionUntil,manualAircraftKey,smartMapTarget,smartMapLastMoveAt})};
 `);
 return {...setup(actions,camera,gesture),actions};
}
test('center uses the city and retains a five-minute manual pause',()=>{
 const f=fixture();assert.equal(f.run('center'),true);
 assert.deepEqual(f.actions,['stop','close','pause',['center',[63.1103,7.7279,3],{padding:[28,28],maxZoom:14,animate:false}],'status']);
 assert.ok(f.state().manualMapUntil-Date.now()>299000);
});
test('resume clears manual pause and stale focus before evaluating current traffic',()=>{
 const f=fixture();assert.equal(f.run('resume'),true);
 assert.equal(f.state().manualMapUntil,0);assert.equal(f.state().manualVesselSelectionUntil,0);assert.equal(f.state().manualAircraftKey,'');assert.equal(f.state().smartMapLastMoveAt,0);
 assert.deepEqual(f.state().smartMapTarget,{key:'normal',rank:0});
 assert.deepEqual(f.actions,['stop','close','resume','status']);
});
test('camera, active gesture and unknown action cannot change map',()=>{
 for(const f of [fixture(true),fixture(false,true)]){
  assert.equal(f.run('center'),false);assert.equal(f.run('resume'),false);assert.equal(f.actions.length,0);
 }
 const f=fixture();assert.equal(f.run('unknown'),false);assert.equal(f.actions.length,0);
});


test('city overview reduces routine vessel labels below zoom 14',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const source=src.slice(src.indexOf('function updateVesselLabelDensity(){'),src.indexOf("map.on('zoomend',()=>{document.getElementById('map').classList.toggle('wide-map'"));
 const calls=[];let zoom=12;
 const run=new Function('document','map',source+'\nreturn updateVesselLabelDensity;')({getElementById:()=>({classList:{toggle:(...a)=>calls.push(a)}})},{getZoom:()=>zoom});
 run();zoom=14;run();zoom=9;run();
 assert.deepEqual(calls,[['compact-vessel-labels',true],['compact-vessel-labels',false],['compact-vessel-labels',true]]);
 assert.equal((src.match(/updateVesselLabelDensity\(\);/g)||[]).length,2);
 assert.ok(html.includes('.compact-vessel-labels .vessel-wrap:not(.is-focused):not(:hover):not(:focus-within) :is(.fast-ferry-label,.coastal-ship-label,.vessel-priority-label,.vessel-secondary-label){display:none}'));
});

test('AIS marker catches up to received fix within 800 ms; duplicate renders do not restart it',()=>{
 const a=src.indexOf('const vesselMarkers=new Map();'),b=src.indexOf('const VESSEL_HARBOR_CENTER=',a);
 assert.ok(a>=0&&b>a);
 const setup=new Function('nm','dist',src.slice(a,b)+';return {vesselMarkers,vesselAnimation,scheduleVesselMotion,vesselMotionFrame,VESSEL_TWEEN_MS}');
 const api=setup(x=>x,(a,b,c,d)=>Math.hypot(a-c,b-d)*60);
 const icon={style:{}};
 let pos={lat:63.11,lng:7.73};
 const marker={getLatLng:()=>pos,setLatLng:([lat,lng])=>{pos={lat,lng}},getElement:()=>({querySelector:()=>icon})};
 const key='257982900';api.vesselMarkers.set(key,marker);
 const fix={lat:63.114,lon:7.734,speed:5,heading:90};
 api.scheduleVesselMotion(marker,key,fix,1000);
 assert.equal(api.VESSEL_TWEEN_MS,800);
 api.vesselMotionFrame(1400);
 assert.ok(pos.lat>63.11&&pos.lat<fix.lat);
 api.scheduleVesselMotion(marker,key,fix,1400);
 assert.equal(api.vesselAnimation.get(key).started,1000);
 api.vesselMotionFrame(1800);
 assert.equal(pos.lat,fix.lat);assert.equal(pos.lng,fix.lon);
 assert.equal(icon.style.transform,'rotate(0deg)');assert.equal(api.vesselAnimation.size,0);
 api.scheduleVesselMotion(marker,key,{...fix,lat:fix.lat+0.00001},1900);
 assert.equal(pos.lat,fix.lat+0.00001);assert.equal(api.vesselAnimation.size,0);
 api.scheduleVesselMotion(marker,key,{...fix,lat:63.115,speed:0},2000);
 assert.equal(pos.lat,63.115);assert.equal(api.vesselAnimation.size,0);
 api.scheduleVesselMotion(marker,key,{...fix,lat:64},2100);
 assert.equal(pos.lat,64);assert.equal(api.vesselAnimation.size,0);
});

test('persistent vessel names are restricted to focus at all zooms, and camera marker is smaller and approximate',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const css=html.slice(html.indexOf('/* Only the focused vessel'),html.lastIndexOf('</style>'));
 assert.match(css,/\.vessel-wrap:not\(\.is-focused\)/);
 for(const label of ['fast-ferry-label','sundbat-label','coastal-ship-label','vessel-priority-label','vessel-secondary-label','vessel-focus-label'])assert.ok(css.includes('.'+label),label);
 assert.match(css,/display:none!important/);
 assert.match(src,/root\.classList\.toggle\('is-focused',focused\)/);
 assert.match(src,/id:'vagen',title:'Vågen',lat:63\.121800,lon:7\.733055,[^}]*approximate:true/);
 assert.match(src,/Omtrentlig plassering på land · kamerastativ ikke verifisert/);
 const a=src.indexOf('function harborCameraIcon()'),b=src.indexOf('function renderHarborCameras()',a);
 const icon=new Function('L',src.slice(a,b)+';return harborCameraIcon()')({divIcon:x=>x});
 assert.deepEqual(icon.iconSize,[26,26]);
 assert.deepEqual(icon.iconAnchor,[13,13]);
 assert.match(html,/\.harbor-camera-icon\{[^}]*width:26px;height:26px/);
});

test('real manual hold is renewed for five minutes on each gesture',()=>{
 const a=src.indexOf('function holdManualMapControl(){'),b=src.indexOf("map.on('zoomstart'",a);
 let now=1000000;
 const setup=new Function('Date','cameraPopupOpen','updateMapFocusStatus','let manualMapUntil=0,overflightIntroUntil=1,idleViewStartedAt=1,idleViewPhase=1;'+src.match(/const SMART_MAP_MANUAL_MS=\d+;/)[0]+src.slice(a,b)+';return {hold:holdManualMapControl,until:()=>manualMapUntil};');
 const f=setup({now:()=>now},false,()=>{});
 f.hold();assert.equal(f.until(),1300000);
 now+=240000;f.hold();assert.equal(f.until(),1540000);
});
test('automatic fitting and legacy following stop during manual hold',()=>{
 for(const name of ['fitMap','followNearest','focusIdleCandidate']){
  const a=src.indexOf('function '+name+'('),b=src.indexOf('\n}',a)+2;
  const code=src.slice(a,b);
  assert.match(code,/manualGestureActive\|\|(?:Date\.now\(\)|now)<manualMapUntil/);
 }
 assert.match(src,/if\(lookupRoute\)\{\s*holdManualMapControl\(\)/);
 assert.match(src,/marker\.on\('click',\(\)=>\{\s*holdManualMapControl\(\)/);
});
