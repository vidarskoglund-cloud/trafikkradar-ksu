const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const app=fs.readFileSync(require('node:path').join(__dirname,'../app.js'),'utf8');
const section=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)));
test('cruising unrelated aircraft does not claim to approach KSU',()=>{
 const c=vm.createContext({
  nm:x=>x,dist:()=>43,trackHistory:new Map(),planeKey:()=>'aircraft',
  movementDestination:()=>null,getTrackDeg:p=>p.track??0,bearingBetween:()=>210,
  angleDiff:()=>8,confirmedKsuArrival:()=>false,courseLabel:()=> 'sørvest',
  Number,Math,Date
 });
 vm.runInContext(app.match(/function confirmedGround\(p\)\{[^\n]+\}/)[0]+'\n'+section('function ksuMovementStatus','function movementText'),c);
 const result=c.ksuMovementStatus({d:43,alt:40025,track:208,vr:0,lat:63,lon:8});
 assert.equal(result.label,'Passerer regionen');
});
test('confirmed KSU approach gets supported status',()=>{
 const c=vm.createContext({
  nm:x=>x,dist:()=>40,trackHistory:new Map(),planeKey:()=>'plane',
  movementDestination:()=>null,getTrackDeg:p=>p.track,bearingBetween:()=>210,
  angleDiff:()=>8,confirmedKsuArrival:()=>true,courseLabel:()=> 'sørvest',
  Number,Math,Date
 });
 vm.runInContext(app.match(/function confirmedGround\(p\)\{[^\n]+\}/)[0]+'\n'+section('function ksuMovementStatus','function movementText'),c);
 assert.equal(c.ksuMovementStatus({d:42,alt:12000,track:208,vr:-100,lat:63,lon:8}).label,'På vei til KSU');
});
test('only aircraft owning automatic focus within 50 NM may extend its bounds',()=>{
 assert.match(app,/const focused=!mapTrafficLayerEnabled\('aircraft'\)\|\|selectedVesselTypeKey\|\|now<overflightLocalReturnUntil\?'':selected&&ksuDistanceNm\(selected\)<=MAX_AIRCRAFT_FOCUS_NM&&list\.find/);
 assert.match(app,/const focusedPoint=focused&&target\?\.key===smartPlaneIdentity\(focused\)&&ksuDistanceNm\(focused\)<=50/);
 assert.match(app,/if\(!bounds\.contains\(focusedPoint\)\)bounds\.extend\(focusedPoint\)/);
 assert.match(app,/if\(target\)bounds\.extend\(kristiansundPoint\(\)\)/);
 assert.match(app,/const focusedOutside=Boolean\(focusedPoint&&!inside\.contains\(focusedPoint\)\)/);
 assert.match(app,/now<manualMapUntil\)return/);
});
test('manual map button and its listener are removed',()=>{
 assert.doesNotMatch(app,/show-aircraft-on-map/);
 assert.doesNotMatch(app,/showSelectedAircraftOnMap/);
 assert.doesNotMatch(app,/updateShowAircraftOnMapButton/);
});
test('aircraft motion animation and existing smart-map targets remain intact',()=>{
 assert.match(app,/function animateAircraftMotion/);
 assert.match(app,/function smartMapCandidate/);
 assert.match(app,/function fitMap\(list,s\)/);
 assert.match(app,/if\(autoFit\) fitMap\(list,s\)/);
});

test('explicit Avinor departure or cancellation overrides a cached KSU arrival route',()=>{
 const check=new Function('ksuFlightInfo','confirmedRouteDestination',section('function confirmedKsuArrival(','function kristiansundPoint(')+';return confirmedKsuArrival')(p=>p.info,()=>({code:'KSU'}));
 assert.equal(check({info:{direction:'Avgang KSU',status:'Forsinket'}}),false);
 assert.equal(check({info:{direction:'Ankomst KSU',status:'Innstilt'}}),false);
 assert.equal(check({info:{direction:'Ankomst KSU',status:''}}),true);
 assert.equal(check({info:{direction:'Ankomst KSU',status:''},ksuFlight:{_inferredKsuMatch:true}}),false);
 assert.equal(check({}),true);
});
test('proximity banner agrees with matched aircraft detail and does not assume approach from destination alone',()=>{
 const banner={textContent:'',classList:{toggle(){}}};
 const c=vm.createContext({$:()=>banner,ksuDistanceNm:p=>p.d,isHelicopter:()=>true,ksuFlightInfo:p=>p.info,isGroundOrTaxi:()=>false,confirmedKsuArrival:()=>true,ksuOperationalStatus:p=>p.operational,ksuMovementStatus:p=>({label:p.movement}),Number,String});
 vm.runInContext(section('function withinKsuAlertArea(','// Lightweight local diagnostics'),c);
 const p={flight:'HKS417',type:'S92',d:7.1,alt:1600,gs:141,info:{direction:'Avgang KSU',status:'Forsinket'},operational:'Har forlatt Kvernberget'};
 c.renderProximityAlert([p]);assert.match(banner.textContent,/Har forlatt Kvernberget/);assert.doesNotMatch(banner.textContent,/innflyging/);
 c.renderProximityAlert([{...p,info:{direction:'Ankomst KSU',status:''},operational:'Planlagt ankomst KSU'}]);assert.match(banner.textContent,/Planlagt ankomst KSU/);
 c.renderProximityAlert([{...p,info:null,movement:'Flyr nordover'}]);assert.match(banner.textContent,/Fly med destinasjon KSU/);
 c.renderProximityAlert([{...p,info:null,movement:'Ser ut til å være på innflyging'}]);assert.match(banner.textContent,/På innflyging mot KSU/);
});
