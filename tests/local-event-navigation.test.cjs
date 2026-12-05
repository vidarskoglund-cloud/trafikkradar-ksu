const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
function fixture(){
 const now=Date.now(), effects=[],road={lat:63.11,lon:7.73,place:'Test gate',message:'Vegarbeid',end:new Date(now+3600000).toISOString()};
 const police={options:{localEventId:'p1'},getLatLng:()=>[63.11,7.73],openPopup:()=>effects.push('police-popup')};
 const strike={options:{localEventId:'l1',localEventKind:'lightning'},getLatLng:()=>[63.12,7.74],openPopup:()=>effects.push('lightning-popup')};
 const bounds={isValid:()=>true};
 const warning={options:{localEventId:'w1',localEventKind:'warning'},getBounds:()=>bounds};
 const state={lightning:true,warnings:true};
 const currentTrafficNotices=[road];
 const policeResolved=[{item:{id:'p1',active:false,updated_at:new Date(now).toISOString()}}];
 const thunderStrikes=[{id:'l1',time:new Date(now).toISOString()}];
 const thunderWarnings=[{properties:{id:'w1',end:new Date(now+3600000).toISOString()}}];
 const window={KsuThunderStatus:()=>state,KsuRoadStatus:{getCurrentSnapshot:()=>({complete:true})}};
 const checkbox={checked:false,dispatchEvent:()=>effects.push('enable')};
 const roadLayers=[];
 const map={hasLayer:()=>true,stop:()=>effects.push('stop'),getContainer:()=>({scrollIntoView:()=>effects.push('scroll')}),invalidateSize:()=>{},getZoom:()=>9,setView:(p,z)=>effects.push(['point',p,z]),fitBounds:(b,o)=>effects.push(['area',b,o])};
 const roadSource=src.slice(src.indexOf('function roadEventId('),src.indexOf('let selectedRoadEventId='));
 const navigation=src.slice(src.indexOf('function localEventMarker('),src.indexOf('const norwayAirports='));
 assert.ok(roadSource.includes('function roadEventId'));
 assert.ok(navigation.includes('window.KsuLocalEventMap='));
 new Function('window','document','map','Event','holdManualMapControl','autoMapTransition','cameraPopupOpen','waterMapCheckedAt','policeResolved','policeNoticeLayer','waterNoticeLayer','thunderLayer','thunderStrikes','thunderWarnings','thunderAge','currentTrafficNotices','trafficNoticeLayer','renderTrafficNotices',roadSource+'\nlet selectedRoadEventId=null,manualBannerTarget=null; const planes=[],renderProximityAlert=()=>{};\n'+navigation)(
 window,{getElementById:()=>checkbox},map,class{},()=>effects.push('manual'),true,false,now,policeResolved,{getLayers:()=>[police]},{getLayers:()=>[]},{getLayers:()=>[strike,warning]},thunderStrikes,thunderWarnings,r=>(Date.now()-Date.parse(r.time))/60000,currentTrafficNotices,{getLayers:()=>roadLayers},()=>{roadLayers.splice(0,roadLayers.length,{options:{localEventId:window.KsuLocalEventMap.roadId(road)},openPopup:()=>effects.push('road-popup')});});
 return {api:window.KsuLocalEventMap,effects,road,state,bounds,window,policeResolved,thunderStrikes};
}
test('source identity, coordinates and freshness gate navigation',()=>{
 const f=fixture(), id=f.api.roadId(f.road);
 assert.ok(id);assert.equal(f.api.roadId({...f.road,lat:null}),null);
 assert.equal(f.api.roadId({...f.road,lon:0}),null);
 assert.equal(f.api.has('traffic',id),true);
 assert.equal(f.api.show('traffic','unknown'),false);
 assert.equal(f.effects.length,0);
 f.window.KsuRoadStatus.getCurrentSnapshot=()=>null;
 assert.equal(f.api.has('traffic',id),false);
 f.policeResolved[0].item.updated_at=new Date(Date.now()-4*3600000).toISOString();
 assert.equal(f.api.has('police','p1'),true);
 f.policeResolved[0].item.updated_at=new Date(Date.now()-25*3600000).toISOString();
 assert.equal(f.api.has('police','p1'),false);
 f.policeResolved[0].item.active=true;
 f.policeResolved[0].item.updated_at=new Date(Date.now()-7*3600000).toISOString();
 assert.equal(f.api.has('police','p1'),false);
 f.state.lightning=false;assert.equal(f.api.has('lightning','l1'),false);
});
test('road navigation prioritizes source point and opens popup with manual pause',()=>{
 const f=fixture();assert.equal(f.api.show('traffic',f.api.roadId(f.road)),true);
 assert.deepEqual(f.effects,['enable','stop','manual','scroll',['point',[63.11,7.73],13],'road-popup']);
});
test('lightning is a point, official warning is an area, never a guessed marker',()=>{
 const f=fixture();assert.equal(f.api.show('lightning','l1'),true);
 assert.ok(f.effects.includes('lightning-popup'));
 assert.equal(f.api.has('warning','l1'),false);
 f.effects.length=0;assert.equal(f.api.show('warning','w1'),true);
 assert.ok(f.effects.some(e=>Array.isArray(e)&&e[0]==='area'&&e[1]===f.bounds));
 assert.ok(!f.effects.some(e=>Array.isArray(e)&&e[0]==='point'));
 f.state.warnings=false;assert.equal(f.api.has('warning','w1'),false);
});

test('traffic rows target only existing live markers and uniquely matched flights',()=>{
 const a=src.indexOf('function trafficObjectTarget('),b=src.indexOf('function nextRefreshMs(',a);
 assert.ok(a>=0&&b>a);
 const actions=[],window={},listeners={};
 const marker={getLatLng:()=>[63.1,7.8],fire:e=>actions.push(e),openPopup:()=>actions.push('popup')};
 const flight={flight_id:'SK2305',uniqueId:'f1',status_code:'',schedule_time:'2026-12-03T18:00:00Z'};
 const plane={hex:'abc',ksuFlight:flight},vessel={mmsi:'123'};
 const planes=[plane],vessels=[vessel],avinorFlights=[flight];
 const map={hasLayer:()=>true,getZoom:()=>9,stop:()=>actions.push('stop'),closePopup:()=>{},getContainer:()=>({scrollIntoView:()=>actions.push('scroll')}),invalidateSize:()=>{},setView:(point,zoom)=>actions.push([point,zoom])};
 const document={getElementById:()=>null,addEventListener:(e,f)=>listeners[e]=f};
 const setup=new Function('window','document','planes','vessels','avinorFlights','motionMarkers','vesselMarkers','map','holdManualMapControl','render','syncVesselSelectionMarkers','updateMapFocusStatus', 'const vesselKey=v=>v.mmsi,planeKey=p=>p.hex,avinorFlightKey=f=>f.uniqueId,upcomingSchedule=()=>true,SMART_MAP_MANUAL_MS=120000; let cameraPopupOpen=false,manualGestureActive=false,autoMapTransition=true,manualAircraftKey="",selectedVesselTypeKey="",manualVesselSelectionUntil=0,selected=null,manualBannerTarget=null;'+src.slice(a,b)+';return window.KsuTrafficObjectMap;');
 const api=setup(window,document,planes,vessels,avinorFlights,new Map([['abc',{marker}]]),new Map([['123',marker]]),map,()=>actions.push('manual'),()=>actions.push('render'),()=>{},()=>{});
 assert.equal(api.has('flight','f1'),true);
 assert.equal(api.has('aircraft','abc'),true);
 assert.equal(api.has('vessel','123'),true);
 assert.equal(api.has('flight','unknown'),false);
 assert.equal(api.has('speedboat','800'),false);
 assert.match(api.attrs('flight','f1'),/data-live-map-kind="flight"/);
 assert.equal(api.attrs('flight','unknown'),'');
 assert.equal(api.show('flight','f1'),true);
 assert.deepEqual(actions,['stop','manual','scroll',[[63.1,7.8],10],'render']);
 actions.length=0;assert.equal(api.show('vessel','123'),true);
 assert.deepEqual(actions,['manual','scroll',[[63.1,7.8],12],'click','popup']);
 plane.signalLost=true;assert.equal(api.has('aircraft','abc'),false);assert.equal(api.show('flight','f1'),false);
 plane.signalLost=false;flight._inferredKsuMatch=true;assert.equal(api.has('flight','f1'),false);
 delete flight._inferredKsuMatch;planes.push({hex:'def',ksuFlight:flight});assert.equal(api.has('flight','f1'),false);
 planes.pop();flight.status_code='C';assert.equal(api.has('flight','f1'),false);
 assert.equal(typeof listeners.click,'function');assert.equal(typeof listeners.keydown,'function');
});
