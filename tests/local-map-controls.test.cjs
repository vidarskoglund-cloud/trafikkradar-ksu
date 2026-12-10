const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
function fixture(camera=false,gesture=false){
 const actions=[];
 const source=src.slice(src.indexOf('function localMapControlAction('),src.indexOf('function holdManualMapControl(keepCenter=false){'));
 assert.ok(source.includes('function localMapControlAction'));
 const setup=new Function('actions','cameraPopupOpen','manualGestureActive',`
 let autoMapTransition=true,manualMapUntil=Date.now()+120000,explicitMapMode='auto',manualBannerTarget=null;
 const SMART_MAP_MANUAL_MS=120000,CENTER_RADIUS_NM=1.2; let centerFocusState={};
 let idleViewStartedAt=5,idleViewPhase=1,idleGlimpseSince=5,overflightIntroUntil=1,smartMapTarget={key:'fly:old',rank:4},smartMapChangedAt=1,smartMapLastTrafficAt=1,smartMapLastMoveAt=1;
 const planes=[],map={getSize:()=>({x:800,y:600}),stop:()=>actions.push('stop'),closePopup:()=>actions.push('close'),fitBounds:(bounds,opts)=>actions.push(['center',bounds,opts])};
 const kristiansundPoint=()=>[63.1103,7.7279],areaBounds=(...a)=>a,settings=()=>({});
 `+`
 function holdManualMapControl(keepCenter=false){actions.push('pause');realHoldManualMapControl(keepCenter);}
 function fitMap(){actions.push('resume');}
 function updateMapFocusStatus(){actions.push('status');}
 `+source+src.slice(src.indexOf('function holdManualMapControl(keepCenter=false){'),src.indexOf("map.on('zoomstart'",src.indexOf('function holdManualMapControl(keepCenter=false){'))).replace('function holdManualMapControl(keepCenter=false){','function realHoldManualMapControl(keepCenter=false){')+`
 return {run:localMapControlAction,hold:holdManualMapControl,state:()=>({explicitMapMode,manualMapUntil,smartMapTarget,smartMapLastMoveAt})};
 `);
 return {...setup(actions,camera,gesture),actions};
}
test('center starts with the approved 1.2 NM overview and isolates other auto camera paths',()=>{
 const f=fixture();assert.equal(f.run('center'),true);
 assert.deepEqual(f.actions,['stop','close',['center',[63.1103,7.7279,1.2],{padding:[20,20],maxZoom:14,animate:false}],'status']);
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

function vesselMotionFixture(key='257982900'){
 const a=src.indexOf('const vesselMarkers=new Map();'),b=src.indexOf('const VESSEL_HARBOR_CENTER=',a);
 assert.ok(a>=0&&b>a);
 const setup=new Function('nm','dist',src.slice(a,b)+';return {vesselMarkers,vesselAnimation,scheduleVesselMotion,vesselMotionFrame,VESSEL_TWEEN_MS,settleVesselMotion,paintVesselHeading}');
 const api=setup(x=>x,(a,b,c,d)=>Math.hypot(a-c,b-d)*60);
 const icon={style:{}};
 let pos={lat:63.11,lng:7.73};
 const marker={getLatLng:()=>pos,setLatLng:([lat,lng])=>{pos={lat,lng}},getElement:()=>({querySelector:()=>icon})};
 api.vesselMarkers.set(key,marker);
 return {api,marker,icon,key,position:()=>pos};
}
test('AIS marker follows received fix over 5 seconds; duplicate renders do not restart it',()=>{
 const {api,marker,icon,key,position}=vesselMotionFixture();
 const fix={lat:63.114,lon:7.734,speed:5,heading:90};
 api.scheduleVesselMotion(marker,key,fix,1000);
 assert.equal(api.VESSEL_TWEEN_MS,5000);
 api.vesselMotionFrame(2250);
 assert.ok(Math.abs(position().lat-63.111)<1e-9);
 api.scheduleVesselMotion(marker,key,fix,2250);
 assert.equal(api.vesselAnimation.get(key).started,1000);
 api.vesselMotionFrame(3500);
 assert.ok(Math.abs(position().lat-63.112)<1e-9);
 api.vesselMotionFrame(6000);
 assert.equal(position().lat,fix.lat);assert.equal(position().lng,fix.lon);
 assert.equal(icon.style.transform,'rotate(0deg)');assert.equal(api.vesselAnimation.size,0);
 api.vesselMotionFrame(31000);assert.equal(position().lat,fix.lat);
 api.scheduleVesselMotion(marker,key,{...fix,lat:fix.lat+0.00001},31001);
 assert.equal(position().lat,fix.lat+0.00001);assert.equal(api.vesselAnimation.size,0);
 api.scheduleVesselMotion(marker,key,{...fix,lat:63.115,speed:0},31002);
 assert.equal(position().lat,63.115);assert.equal(api.vesselAnimation.size,0);
 api.scheduleVesselMotion(marker,key,{...fix,lat:64},31003);
 assert.equal(position().lat,64);assert.equal(api.vesselAnimation.size,0);
});
test('new fix continues from displayed position and heading, without extrapolation',()=>{
 const {api,marker,key,position}=vesselMotionFixture('123');
 api.paintVesselHeading(marker,key,350);
 const fix={lat:63.114,lon:7.734,speed:5,heading:10};
 api.scheduleVesselMotion(marker,key,fix,1000);
 api.vesselMotionFrame(3500);
 assert.ok(Math.abs(marker._ksuVesselHeading)<1e-9);
 const current=position();
 api.scheduleVesselMotion(marker,key,{...fix,lat:63.116,heading:30},3500);
 assert.equal(api.vesselAnimation.get(key).from.lat,current.lat);
 assert.equal(api.vesselAnimation.get(key).from.heading,0);
 api.vesselMotionFrame(8500);
 assert.equal(position().lat,63.116);
 assert.equal(marker._ksuVesselHeading,30);
});
test('stationary duplicate, stale AIS and failed source stop ongoing animation',()=>{
 const {api,marker,key,position}=vesselMotionFixture();
 const fix={lat:63.114,lon:7.734,speed:5,heading:90};
 api.scheduleVesselMotion(marker,key,fix,1000);
 api.vesselMotionFrame(5000);
 api.scheduleVesselMotion(marker,key,{...fix,speed:0},5000);
 assert.equal(api.vesselAnimation.size,0);assert.equal(position().lat,fix.lat);
 const now=Date.parse('2026-12-07T10:00:00Z');
 api.scheduleVesselMotion(marker,key,{...fix,lat:63.116,msgtime:new Date(now-121000).toISOString()},now);
 assert.equal(api.vesselAnimation.size,0);assert.equal(position().lat,63.116);
 const fresh={...fix,lat:63.118,msgtime:new Date(now).toISOString()};
 api.scheduleVesselMotion(marker,key,fresh,now);
 assert.equal(api.vesselAnimation.size,1);
 api.settleVesselMotion();
 assert.equal(api.vesselAnimation.size,0);assert.equal(position().lat,fresh.lat);
 api.scheduleVesselMotion(marker,key,fresh,now+1000);
 assert.equal(api.vesselAnimation.size,0);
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
 assert.match(html,/\.live-map-controls\{[^}]*flex-direction:column!important;align-items:stretch;width:max-content/);
 assert.match(html,/@media\(pointer:coarse\)\{\.live-map-controls button\{min-height:40px\}/);
});

test('manual interaction leaves dynamic center mode; Auto resumes normally',()=>{
 const f=fixture();f.run('center');f.hold();
 assert.equal(f.state().explicitMapMode,'manual');
 assert.equal(f.state().manualMapUntil,Infinity);
 f.run('resume');assert.equal(f.state().explicitMapMode,'auto');
});
function centerFixture(){
 // Projected coordinates approximate a local tile plane; use actual Leaflet in live acceptance.
 const setup=new Function('src',[
 'const CENTER_RADIUS_NM=1.2,CENTER_MOVE_MS=10000,CENTER_EVENT_MS=25000,CENTER_ROTATE_MS=45000,CENTER_OVERVIEW_MS=10000;',
 'let size={x:800,y:600},zoom=12,center={lat:0,lng:0},moves=[],cameraPopupOpen=false,manualGestureActive=false,autoMapTransition=false;',
 'let centerFocusState={key:"normal",label:"",startedAt:0,lastMoveAt:0,seen:new Set(),size:"800x600"};',
 'let candidates=[],now=100000; const project=(p,z)=>{const a=Array.isArray(p)?p:[p.lat,p.lng];return {x:a[1]*2**z,y:-a[0]*2**z}};',
 'const map={getSize:()=>size,getBoundsZoom:()=>12,project,unproject:(p,z)=>({lat:-p.y/2**z,lng:p.x/2**z}),getZoomScale:(a,b)=>2**(a-b),getCenter:()=>center,distance:(a,b)=>Math.hypot(a.lat-b.lat,a.lng-b.lng)*111000,getZoom:()=>zoom,getBounds:()=>({pad:()=>({contains:()=>false})}),once:()=>{},setView:(c,z,o)=>{center=c;zoom=z;moves.push({c,z,o});autoMapTransition=false}};',
 'const L={point:(x,y)=>({x,y})},kristiansundPoint=()=>[0,0],areaBounds=()=>({getNorthWest:()=>[0.06,-0.06],getSouthEast:()=>[-0.06,0.06]}),window={matchMedia:()=>({matches:true})},updateMapFocusStatus=()=>{};',
 'const centerFocusCandidates=()=>candidates;',
 src.slice(src.indexOf('function chooseCenterFocus('),src.indexOf('function fitMap(list,s){')),
 'return {frame:centerFocusFrame,choose:chooseCenterFocus,fit:fitCenterMap,moves,state:centerFocusState,project,setCandidates:c=>{candidates=c},setSize:s=>{size=s},size:()=>size};'
 ].join('\n'));
 return setup(src);
}
test('center focus viewport stays within the original overview at all edges and screen ratios',()=>{
 const f=centerFixture();
 for(const [x,y] of [[800,600],[390,760],[1920,500]]){
  f.setSize({x,y});
  const base=f.frame(null),origin=f.project(base.center,base.zoom);
  for(const lat of [-0.15,-0.06,0,0.06,0.15])for(const lon of [-0.15,0,0.15])for(const event of [true,false]){
   const a=f.frame({lat,lon,event}),scale=2**(a.zoom-base.zoom),p=f.project(a.center,a.zoom);
   assert.ok(Math.abs(p.x/scale-origin.x)+x/(2*scale)<=x/2+1e-8);
   assert.ok(Math.abs(p.y/scale-origin.y)+y/(2*scale)<=y/2+1e-8);
  }
 }
});
test('center focus immediately returns to overview when target disappears, even inside movement cooldown',()=>{
 const f=centerFixture(),v={key:'bat:1',label:'Follows boat',lat:0.04,lon:0.04,rank:3};
 f.setCandidates([v]);f.fit([],100000);
 assert.equal(f.state.key,v.key);assert.equal(f.moves.at(-1).z,14);
 f.setCandidates([]);f.fit([],101000);
 assert.equal(f.state.key,'normal');assert.equal(f.moves.at(-1).z,12);
});
test('center prioritizes a local event once, then rotates between moving vessels',()=>{
 const f=centerFixture(),a={key:'bat:1',rank:3},b={key:'bat:2',rank:2},e={key:'water:1',rank:7,event:true};
 const state={key:a.key,startedAt:100000,seen:new Set()};
 assert.equal(f.choose([e,a,b],state,100100),e);
 state.key=e.key;state.startedAt=100100;state.seen.add(e.key);
 assert.equal(f.choose([e,a,b],state,110000),e);
 assert.equal(f.choose([e,a,b],state,125101),a);
 state.key=a.key;state.startedAt=130000;
 assert.equal(f.choose([a,b],state,175001),b);
});
test('center candidate selection rejects outside, stale and missing positions',()=>{
 const source=src.slice(src.indexOf('function centerFocusCandidates('),src.indexOf('function chooseCenterFocus('));
 const get=new Function('vessels','policeResolved','waterMapRows','thunderStrikes','lastSuccessfulAisAt','now',
 'const CENTER_RADIUS_NM=1.2,lastAisRefreshError="",waterMapCheckedAt=now,thunderLoadedAt=now,document={body:{dataset:{liveSource:"direct"}}};const cityFocusDistanceNm=(a,b)=>Math.hypot(a,b),mapTrafficLayerEnabled=()=>true,movingHarborVessel=v=>v,routineLocalFerry=()=>false,vesselKey=v=>v.key,vesselPositionStatus=t=>({state:t||"unknown"}),window={},smartPlaneIdentity=p=>"fly:"+p.hex,thunderAge=()=>0;'+source+';return centerFocusCandidates;');
 const now=1000000;
 const getCandidates=get([{key:'inside',lat:0.5,lon:0.5},{key:'outside',lat:1.3,lon:0},{key:'missing',lat:null,lon:0}],[],[],[],now,now);
 assert.deepEqual(getCandidates([{hex:'outside',lat:0,lon:2,alt:1000,gs:100}],now).map(c=>c.key),['bat:inside']);
 const stale=get([{key:'old',lat:0,lon:0}],[],[],[],now-91000,now);
 assert.deepEqual(stale([],now),[]);
});

test('single moving vessel periodically releases focus for a short overview',()=>{
 const f=centerFixture(),v={key:'bat:1',label:'Follows boat',lat:0.04,lon:0.04,rank:3};
 f.setCandidates([v]);f.fit([],100000);
 f.fit([],145000);assert.equal(f.state.key,'normal');assert.equal(f.moves.at(-1).z,12);
 f.fit([],150000);assert.equal(f.state.key,'normal');
 f.fit([],155000);assert.equal(f.state.key,v.key);assert.equal(f.moves.at(-1).z,14);
});
test('fresh AIS speed can trigger city focus before a second observation, stale AIS cannot',()=>{
 const source=src.slice(src.indexOf('function centerFocusCandidates('),src.indexOf('function chooseCenterFocus('));
 const now=1000000;
 const get=new Function('vessels','window','now',
 'const CENTER_RADIUS_NM=1.2,lastAisRefreshError="",lastSuccessfulAisAt=now,waterMapCheckedAt=now,thunderLoadedAt=now,document={body:{dataset:{liveSource:"direct"}}},policeResolved=[],waterMapRows=[],thunderStrikes=[];const cityFocusDistanceNm=(a,b)=>Math.hypot(a,b),mapTrafficLayerEnabled=()=>true,movingHarborVessel=()=>null,routineLocalFerry=()=>false,vesselKey=v=>v.key,vesselPositionStatus=t=>({state:t}),smartPlaneIdentity=p=>"fly:"+p.hex,thunderAge=()=>0;'+source+';return centerFocusCandidates([],now);');
 const choices=get([{key:'moving',lat:0.3,lon:0.3,speed:1.1,msgtime:'fresh'},{key:'stopped',lat:0,lon:0,speed:0.1,msgtime:'fresh'},{key:'old',lat:0,lon:0,speed:10,msgtime:'old'}],{KsuCenterMovingBuses:()=>[{vehicle_id:'inside',lat:0.5,lon:0.5},{vehicle_id:'outside',lat:2,lon:0}]},now);
 assert.deepEqual(choices.map(c=>c.key),['bat:moving','bus:inside']);
});
test('bus focus uses recently observed motion, not a bus stopped at a stop or stale source',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),source=html.slice(html.indexOf(' window.KsuCenterMovingBuses='),html.indexOf(' window.KsuBusDiagnostics='));
 const get=new Function('window','checkbox','error','lastSuccess','markers',source+';return window.KsuCenterMovingBuses;');
 const now=1000000,entry=(id,at_stop,age,speed)=>({v:{vehicle_id:id,at_stop,time:now-age,lat:63.11,lon:7.73},lastMovement:{at:now-age,estimatedKmh:speed}});
 const rows=new Map([['a',entry('a',false,10000,20)],['b',entry('b',true,10000,20)],['c',entry('c',false,50000,20)],['d',entry('d',false,10000,0)]]);
 assert.deepEqual(get({},{checked:true},false,now,rows)(now).map(v=>v.vehicle_id),['a']);
 assert.deepEqual(get({},{checked:true},true,now,rows)(now),[]);
 assert.deepEqual(get({},{checked:false},false,now,rows)(now),[]);
});

function busDirectionFixture(){
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const first=html.indexOf(' function busBearingBetween('),last=html.indexOf(' function icon(v){',first);
 assert.ok(first>=0&&last>first);
 return new Function(html.slice(first,last)+';return {busBearingBetween,busDirectionTarget,busTurnAngle,paintBusDirection};')();
}
test('bus arrow uses fresh Entur bearing including zero, and falls back to measured GPS direction',()=>{
 const {busBearingBetween,busDirectionTarget}=busDirectionFixture();
 const now=1000000,v={time:now-1000,speed_raw:5,bearing:0};
 assert.equal(busDirectionTarget(v,null,now),0);
 assert.equal(busDirectionTarget({...v,bearing:270},null,now),270);
 const p={lat:63.11,lon:7.73};
 assert.ok(Math.abs(busBearingBetween(p,{lat:63.12,lon:7.73}))<1e-8);
 assert.ok(Math.abs(busBearingBetween(p,{lat:63.1,lon:7.73})-180)<1e-8);
 const east=busBearingBetween(p,{lat:63.11,lon:7.74});
 assert.ok(Math.abs(east-90)<0.01);
 const m={at:v.time,speed:25,bearing:east};
 assert.equal(busDirectionTarget({...v,bearing:null,speed_raw:null},m,now),east);
 assert.equal(busDirectionTarget({...v,bearing:999},m,now),east);
 assert.equal(busDirectionTarget({...v,bearing:null},null,now),null);
});
test('bus arrow hides on stops, unknown motion, stale fixes and invalid GPS movement',()=>{
 const {busDirectionTarget}=busDirectionFixture();
 const now=1000000,v={time:now-1000,bearing:90,speed_raw:5};
 const m={at:v.time,speed:25,bearing:90};
 assert.equal(busDirectionTarget({...v,at_stop:true},m,now),null);
 assert.equal(busDirectionTarget({...v,speed_raw:0},m,now),null);
 assert.equal(busDirectionTarget({...v,time:now-61000},m,now),null);
 assert.equal(busDirectionTarget({...v,speed_raw:null},null,now),null);
 assert.equal(busDirectionTarget({...v,speed_raw:null}, {...m,speed:150},now),null);
 assert.equal(busDirectionTarget({...v,speed_raw:null}, {...m,at:v.time-10000},now),null);
});
test('bus arrow rotates by shortest arc, outside icon footprint; route stays upright',()=>{
 const {busTurnAngle,paintBusDirection}=busDirectionFixture();
 assert.equal(busTurnAngle(350,10,0.5),0);
 assert.equal(busTurnAngle(10,350,0.5),0);
 const attrs=new Map(),arrow={style:{},setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)};
 const row={heading:90,directionHalfW:28,directionHalfH:12.5,marker:{getElement:()=>({querySelector:()=>({querySelector:()=>arrow})})}};
 paintBusDirection(row);
 assert.equal(arrow.style.transform,'translate(-50%,-50%) rotate(90deg) translateY(-35px)');
 assert.equal(attrs.has('hidden'),false);
 row.heading=0;paintBusDirection(row);
 assert.equal(arrow.style.transform,'translate(-50%,-50%) rotate(0deg) translateY(-19.5px)');
 row.heading=null;paintBusDirection(row);assert.equal(attrs.has('hidden'),true);
});

test('expandable control panel preserves independent group preferences and delegates layer changes',()=>{
 const begin=src.indexOf('const MAP_PANEL_KEY='),end=src.indexOf('(function(){',begin);
 assert.ok(begin>=0&&end>begin);
 const {normalizeMapPanelState,mapPanelSetLayer,MAP_PANEL_LAYERS}=new Function(src.slice(begin,end)+';return {normalizeMapPanelState,mapPanelSetLayer,MAP_PANEL_LAYERS};')();
 assert.deepEqual(normalizeMapPanelState(null),{open:true,modes:true,layers:false,profiles:false});
 assert.deepEqual(normalizeMapPanelState({open:false,modes:false,layers:true,unknown:1}),{open:false,modes:false,layers:true,profiles:false});
 assert.deepEqual(normalizeMapPanelState({open:'false',modes:0,layers:'true'}),{open:true,modes:true,layers:false,profiles:false});
 const events=[],input={checked:true,disabled:false,dispatchEvent:e=>events.push([e.type,e.bubbles,input.checked])};
 assert.equal(mapPanelSetLayer(input,false),true);
 assert.equal(mapPanelSetLayer(input,false),false);
 assert.equal(input.checked,false);
 input.disabled=true;
 assert.equal(mapPanelSetLayer(input,true),false);
 assert.equal(mapPanelSetLayer(null,true),false);
 assert.deepEqual(events,[['change',true,false]]);
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const ids=[...html.matchAll(/<input type="checkbox" id="map-layer-([^"]+)"/g)].map(m=>m[1]).sort();
 assert.deepEqual(MAP_PANEL_LAYERS.map(x=>x[0]).sort(),ids);
});
test('map panel scrolling and touch controls do not initiate manual map gestures',()=>{
 const a=src.indexOf("gestureSurface.addEventListener('touchstart'"),b=src.indexOf("map.on('dragend'",a);
 assert.ok(a>=0&&b>a);
 const gestures=src.slice(a,b);
 assert.equal((gestures.match(/event\.target\.closest\?\.\('\.live-map-controls'\)/g)||[]).length,3);
 assert.match(src,/L\.DomEvent\.disableClickPropagation\(root\);L\.DomEvent\.disableScrollPropagation\(root\)/);
});
test('panel can collapse independently and stays synchronized with original layer checkboxes',()=>{
 const a=src.indexOf('const MAP_PANEL_KEY=');
 const nodes=new Map(),timers=[],actions=[],saved=new Map(),inputs={};
 class Element{
  constructor(tag,cls=''){this.tag=tag;this.cls=cls;this.children=[];this.attrs={};this.listeners={};this.dataset={};this.style={};this.classList={add:x=>{this.cls+=' '+x;}};}
  set id(v){nodes.set(v,this);}
  append(x){this.children.push(x);}
  setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(k,v){(this.listeners[k]??=[]).push(v);}
  dispatchEvent(e){for(const fn of this.listeners[e.type]||[])fn(e);}
  click(){this.dispatchEvent({type:'click'});}
 }
 const L={control:()=>({addTo(){this.root=this.onAdd();return this;}}),DomUtil:{create:(t,c,p)=>{const n=new Element(t,c);p?.append(n);return n;}},DomEvent:{disableClickPropagation(){},disableScrollPropagation(){}}};
 const document={getElementById:id=>nodes.get(id),createTextNode:s=>s};
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 for(const m of html.matchAll(/<input type="checkbox" id="map-layer-([^"]+)"([^>]*)>/g)){
  const n=new Element('input');n.id='map-layer-'+m[1];n.checked=/\bchecked\b/.test(m[2]);n.disabled=false;inputs[m[1]]=n;
 }
 const map={getSize:()=>({x:500,y:360}),on(){}};
 const localStorage={getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)};
 const setup=new Function('L','document','map','localStorage','setInterval','localMapControlAction',
 "let cameraPopupOpen=false,manualGestureActive=false,explicitMapMode='auto',manualMapUntil=0,centerFocusState={};"+src.slice(src.indexOf('const MAP_FOCUS_PROFILES='),src.indexOf('function profileStatusText('))+src.slice(a));
 setup(L,document,map,localStorage,f=>timers.push(f),v=>actions.push(v));
 const body=nodes.get('ksu-map-panel-body'),modes=nodes.get('ksu-map-panel-modes'),layers=nodes.get('ksu-map-panel-layers');
 assert.equal(body.hidden,false);assert.equal(modes.hidden,false);assert.equal(layers.hidden,true);
 body.children[2].click();assert.equal(layers.hidden,false);
 const bus=layers.children[2].children[0];
 assert.equal(bus.checked,true);
 bus.checked=false;bus.dispatchEvent({type:'change'});assert.equal(inputs.buses.checked,false);
 inputs.buses.checked=true;inputs.buses.dispatchEvent({type:'change'});assert.equal(bus.checked,true);
 inputs.buses.disabled=true;timers[0]();assert.equal(bus.disabled,true);
 body.children[0].click();assert.equal(modes.hidden,true);assert.equal(layers.hidden,false);
 assert.deepEqual(JSON.parse(saved.get('ksu-map-control-panel-v1')),{open:true,modes:false,layers:true,profiles:false});
 modes.children[0].click();assert.deepEqual(actions,['center']);
});

test('standard profiles share a geographic and weighted candidate policy',()=>{
 const start=src.indexOf('const MAP_FOCUS_PROFILES='),end=src.indexOf('function collectProfileCandidates(',start);
 const {MAP_FOCUS_PROFILES,rankProfileCandidates,chooseProfileFocus}=new Function(src.slice(start,end)+';return {MAP_FOCUS_PROFILES,rankProfileCandidates,chooseProfileFocus};')();
 const p=MAP_FOCUS_PROFILES.airport;
 const rows=[{key:'fly:regular',category:'ksuFlight',lat:63.1118,lon:7.8245},{key:'fly:sar',category:'response',lat:63.12,lon:7.8245},{key:'fly:far',category:'response',lat:64,lon:7.8245},{key:'bus:1',category:'bus',lat:63.1118,lon:7.8245},{key:'bad',category:'response',lat:null,lon:0}];
 const choices=rankProfileCandidates(p,rows,(a,b,c,d)=>Math.hypot(a-c,b-d)*60);
 assert.deepEqual(choices.map(c=>c.key),['fly:sar','fly:regular']);
 const state={key:'fly:regular',startedAt:1000,seen:new Set()};
 assert.equal(chooseProfileFocus(choices,state,2000).key,'fly:sar');
 assert.deepEqual(rankProfileCandidates(MAP_FOCUS_PROFILES.restaurants,rows,()=>0),[]);
 assert.equal(MAP_FOCUS_PROFILES.overview.static,true);
 assert.equal(Object.keys(MAP_FOCUS_PROFILES).length,7);
});
test('profiles hold routine focus, cycle, and do not repeat already viewed events',()=>{
 const start=src.indexOf('function chooseProfileFocus('),end=src.indexOf('function collectProfileCandidates(',start);
 const choose=new Function(src.slice(start,end)+';return chooseProfileFocus;')();
 const a={key:'bus:1',level:3},b={key:'bus:2',level:3},event={key:'power:1',level:3,event:true};
 let state={key:a.key,startedAt:1000,seen:new Set()};
 assert.equal(choose([a,b],state,20000),a);
 assert.equal(choose([a,b],state,46000),b);
 assert.equal(choose([a],state,46000),null);
 state={key:'normal',startedAt:46000,seen:new Set()};
 assert.equal(choose([a],state,50000),null);
 assert.equal(choose([a],state,56000),a);
 state={key:event.key,startedAt:1000,seen:new Set([event.key])};
 assert.equal(choose([event],state,20000),event);
 assert.equal(choose([event],state,26000),null);
});

test('only built-in focus profiles and independent layer controls remain',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 assert.doesNotMatch(src,/personalFocusProfiles|personalFocusAreas|MAP_FAVORITES_KEY|openPersonalProfileEditor|openPersonalAreaEditor|openMapFavoritesEditor/);
 assert.doesNotMatch(html,/id="(?:personal-profile-dialog|personal-area-dialog|map-favorites-dialog)"/);
 assert.match(src,/const MAP_FOCUS_PROFILES=Object\.freeze/);
 assert.match(src,/mapPanelSetLayer/);
});


test('AIS snapshot rejects nationwide empty or invalid data, but accepts genuine local zero',()=>{
 const a=src.indexOf('function validateAisSnapshot('),b=src.indexOf('function syncAisOverview(',a);
 const api=new Function(src.slice(a,b)+';let lastSuccessfulAisAt=100000,lastAisRefreshError="",vessels=[];return {validateAisSnapshot,aisOverview,set:(rows,error)=>{vessels=rows;lastAisRefreshError=error;}};')();
 for(const j of [{ok:true,vessels:[],diagnostic:{upstream_rows:0,parsed_coordinates:0}},{ok:true,vessels:[],diagnostic:{upstream_rows:30,parsed_coordinates:0}},{ok:false,vessels:[]},{ok:true}])assert.throws(()=>api.validateAisSnapshot(j));
 assert.deepEqual(api.validateAisSnapshot({ok:true,vessels:[],diagnostic:{upstream_rows:20,parsed_coordinates:20}}),[]);
 assert.equal(api.aisOverview(101000).state,'available');
 assert.match(api.aisOverview(101000).message,/ingen fartøy/);
 api.set([{mmsi:'1'}],'empty source');
 assert.equal(api.aisOverview(160000).state,'limited');
 assert.equal(api.aisOverview(700001).state,'unavailable');
 api.set([],'empty source');assert.equal(api.aisOverview(101000).state,'unavailable');
});
test('AIS failure retains last good snapshot, does not observe departures, and clears only after ten minutes',async()=>{
 const a=src.indexOf('function validateAisSnapshot('),b=src.indexOf('function aisOverview(',a);
 const c=src.indexOf('async function loadVessels('),d=src.indexOf('async function loadOffshore(',c);
 const calls=[],good=[{mmsi:'1'}];let now=100000,body={ok:true,vessels:good,diagnostic:{upstream_rows:100,parsed_coordinates:100}};
 const noop=()=>{},hit=k=>()=>calls.push(k);
 const api=new Function('fetch','Date','console','AbortController','setTimeout','clearTimeout','calls','hit','noop',src.slice(a,b)+
 'let vessels=[],lastSuccessfulAisAt=0,lastAisRefreshError="",harbourMovementEvent={key:"1"},manualVesselSelectionUntil=0,selectedVesselTypeKey="",selected=null,planes=[];const vesselLayer={clearLayers:hit("clear")},vesselGuideLayer={clearLayers:noop},vesselMarkers=new Map(),updateVesselMotionHistory=hit("history"),updateSharedHarbourStays=hit("stays"),updateSharedVesselTrails=hit("trails"),observeHarbourDepartures=hit("observe"),renderVessels=hit("render"),autoSelectHarborVessel=noop,updateTypeCard=noop,fitMap=hit("fit"),settings=noop,queueImmersiveTargetVisibility=noop,syncAisOverview=noop,settleVesselMotion=hit("settle"),syncVesselSelectionMarkers=noop,$=noop;'+src.slice(c,d)+';return {loadVessels,state:()=>({vessels,lastSuccessfulAisAt,lastAisRefreshError,harbourMovementEvent})};')(
 async()=>({ok:true,json:async()=>body}),{now:()=>now},{warn:noop},AbortController,()=>1,noop,calls,hit,noop);
 const first=api.loadVessels();await api.loadVessels();await first;assert.deepEqual(api.state().vessels,good);
 assert.equal(calls.filter(x=>x==='stays').length,1);assert.equal(calls.filter(x=>x==='history').length,1);
 now+=15000;calls.length=0;await api.loadVessels();assert.ok(calls.includes('history'));assert.ok(!calls.includes('stays'));assert.ok(!calls.includes('trails'));
 now+=15000;body={ok:true,vessels:[],diagnostic:{upstream_rows:0,parsed_coordinates:0}};calls.length=0;
 await api.loadVessels();assert.deepEqual(api.state().vessels,good);assert.equal(api.state().lastSuccessfulAisAt,115000);assert.equal(api.state().harbourMovementEvent,null);assert.deepEqual(calls,['settle','fit']);
 now=715001;await api.loadVessels();assert.deepEqual(api.state().vessels,[]);assert.ok(calls.includes('clear'));
 now+=30000;body={ok:true,vessels:[],diagnostic:{upstream_rows:100,parsed_coordinates:100}};await api.loadVessels();
 assert.equal(api.state().lastAisRefreshError,'');assert.equal(api.state().lastSuccessfulAisAt,now);
});
test('Worker never caches or observes empty nationwide AIS or entirely invalid coordinates',async()=>{
 const worker=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
 const a=worker.indexOf('if (url.pathname === "/vessels")'),b=worker.indexOf('if (url.pathname === "/route")',a);
 assert.ok(a>=0&&b>a);
 const run=new Function('url','caches','fetch','env','ctx','normalizeVesselFeature','distanceNm','KSU','corsHeaders','console','return (async()=>{'+worker.slice(a,b)+'})()');
 for(const [data,expected] of [[{type:'FeatureCollection',features:[]},502],[{unexpected:[]},502],[{features:[{}]},502],[{features:[{lat:60,lon:5}]},200]]){
  const calls=[],jobs=[];
  const response=await run({pathname:'/vessels'},{default:{match:async()=>null,put:async()=>calls.push('cache')}},async()=>({ok:true,json:async()=>data}),{}, {waitUntil:p=>jobs.push(p)},x=>Number.isFinite(x.lat)?x:null,()=>200,{lat:63.1,lon:7.8},()=>({}),{warn(){}});
  await Promise.all(jobs);
  assert.equal(response.status,expected);
  const json=await response.json();assert.equal(json.ok,expected===200);
  assert.deepEqual(calls,expected===200?['cache']:[]);
  if(expected===200){assert.equal(json.count,0);assert.equal(json.diagnostic.upstream_rows,1);}
  else assert.equal(response.headers.get('Cache-Control'),'no-store');
 }
});
