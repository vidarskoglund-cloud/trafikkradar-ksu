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
 let autoMapTransition=true,manualMapUntil=Date.now()+120000,explicitMapMode='auto',manualBannerTarget=null;
 const SMART_MAP_MANUAL_MS=120000;
 let idleViewStartedAt=5,idleViewPhase=1,idleGlimpseSince=5,overflightIntroUntil=1,smartMapTarget={key:'fly:old',rank:4},smartMapChangedAt=1,smartMapLastTrafficAt=1,smartMapLastMoveAt=1;
 const planes=[],map={stop:()=>actions.push('stop'),closePopup:()=>actions.push('close'),fitBounds:(bounds,opts)=>actions.push(['center',bounds,opts])};
 const kristiansundPoint=()=>[63.1103,7.7279],areaBounds=(...a)=>a,settings=()=>({});
 `+`
 function holdManualMapControl(){actions.push('pause');realHoldManualMapControl();}
 function fitMap(){actions.push('resume');}
 function updateMapFocusStatus(){actions.push('status');}
 `+source+src.slice(src.indexOf('function holdManualMapControl(){'),src.indexOf("map.on('zoomstart'",src.indexOf('function holdManualMapControl(){'))).replace('function holdManualMapControl(){','function realHoldManualMapControl(){')+`
 return {run:localMapControlAction,hold:holdManualMapControl,state:()=>({explicitMapMode,manualMapUntil,smartMapTarget,smartMapLastMoveAt})};
 `);
 return {...setup(actions,camera,gesture),actions};
}
test('center uses the approved 1.2 NM view and stays fixed until Auto',()=>{
 const f=fixture();assert.equal(f.run('center'),true);
 assert.deepEqual(f.actions,['stop','close','pause','status',['center',[63.1103,7.7279,1.2],{padding:[20,20],maxZoom:14,animate:false}],'status']);
 assert.equal(f.state().explicitMapMode,'center');
 assert.equal(f.state().manualMapUntil,Infinity);
 f.run('resume');assert.equal(f.state().explicitMapMode,'auto');assert.equal(f.state().manualMapUntil,0);
});
test('manual mode persists; gestures in auto retain a bounded two-minute pause',()=>{
 const f=fixture();assert.equal(f.run('manual'),true);
 assert.equal(f.state().explicitMapMode,'manual');assert.equal(f.state().manualMapUntil,Infinity);
 f.run('resume');const before=Date.now();f.hold();
 assert.ok(f.state().manualMapUntil>=before+120000&&f.state().manualMapUntil<=Date.now()+120000);
});
test('resume clears manual pause and stale focus before evaluating current traffic',()=>{
 const f=fixture();assert.equal(f.run('resume'),true);
 assert.equal(f.state().manualMapUntil,0);assert.equal(f.state().smartMapLastMoveAt,0);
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

 test('map controls stack on the left and retain touch target height',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 assert.match(src,/L\.control\(\{position:'topleft'\}\)/);
 assert.match(html,/\.live-map-controls\{flex-direction:column!important;align-items:stretch;width:max-content\}/);
 assert.match(html,/@media\(pointer:coarse\)\{\.live-map-controls button\{min-height:40px\}\}/);
});
