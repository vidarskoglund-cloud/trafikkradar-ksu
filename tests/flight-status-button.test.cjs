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
function bannerFixture(){
 const banner={textContent:'',hidden:true,dataset:{},classList:{remove(){}},replaceChildren(...nodes){this.textContent=nodes.map(n=>n.textContent).join(' · ');}};
 const enabled=new Set(['aircraft']);
 const c=vm.createContext({
  $:id=>id==='proximity-alert'?banner:null,
  document:{createElement:()=>({textContent:'',style:{}})},
  manualMapUntil:0,manualBannerTarget:null,policeFocusUntil:0,
  smartMapTarget:{key:'fly:target'},
  mapTrafficLayerEnabled:key=>enabled.has(key),
  planeKey:p=>p.hex,smartPlaneIdentity:p=>'fly:'+p.hex,
  ksuDistanceNm:p=>p.d,isHelicopter:p=>p.type==='S92',
  ksuFlightInfo:p=>p.info,ksuMovementStatus:p=>({label:p.movement}),
  ksuParkedState:()=>null,ksuGroundContext:()=>null,nm:x=>x,
  Number,String,Date
 });
 // Exercise the same operational-status function used in the aircraft details.
 vm.runInContext(section('function validRouteAirport(','function routeText(')+section('function routeAirportPair(','function drawRoute(')+section('function ksuOperationalStatus(','function base64UrlToUint8Array(')+
  section('function withinKsuAlertArea(','// Lightweight local diagnostics'),c);
 return {c,banner,enabled};
}
test('focused aircraft banner agrees with detail status and retains uncertainty about approach',()=>{
 const {c,banner}=bannerFixture();
 const p={hex:'target',flight:'HKS417',type:'S92',d:7.1,alt:1600,gs:141,
  info:{direction:'Avgang KSU',status:'Forsinket'},movement:'Har forlatt KSU'};
 c.renderProximityAlert([p]);
 assert.match(banner.textContent,/Har forlatt Kvernberget/);
 assert.doesNotMatch(banner.textContent,/innflyging/);
 assert.equal(banner.hidden,false);
 const cases=[
  [{...p,info:{direction:'Ankomst KSU',status:''},movement:'Flyr nordover'},'Planlagt ankomst KSU'],
  [{...p,info:null,movement:'Flyr nordover'},'Flyr nordover'],
  [{...p,info:null,movement:'Ser ut til å være på innflyging'},'Ser ut til å være på innflyging'],
  [{...p,info:{direction:'Ankomst KSU',status:''},movement:'Ser ut til å være på innflyging'},'På innflyging til Kvernberget']
 ];
 for(const [plane,expected] of cases){
  c.renderProximityAlert([plane]);
  assert.equal(c.ksuOperationalStatus(plane),expected);
  assert.ok(banner.textContent.includes(expected));
  if(expected==='Flyr nordover')assert.doesNotMatch(banner.textContent,/innflyging|destinasjon KSU/);
 }
});
test('banner follows the active target and hides when that aircraft is removed, stale or disabled',()=>{
 const {c,banner,enabled}=bannerFixture();
 const target={hex:'target',flight:'HKS417',type:'S92',d:7.1,movement:'Flyr nordover'};
 const other={hex:'other',flight:'SAS999',d:2,movement:'På vei til KSU'};
 c.renderProximityAlert([other,target]);
 assert.match(banner.textContent,/HKS417/);assert.doesNotMatch(banner.textContent,/SAS999/);
 c.renderProximityAlert([other]);assert.equal(banner.hidden,true);
 c.renderProximityAlert([other,{...target,signalLost:true}]);assert.equal(banner.hidden,true);
 c.renderProximityAlert([target]);assert.equal(banner.hidden,false);
 enabled.delete('aircraft');
 c.renderProximityAlert([target]);assert.equal(banner.hidden,true);
 enabled.add('aircraft');c.smartMapTarget={key:'normal'};
 c.renderProximityAlert([other,target]);assert.equal(banner.hidden,true);
});
test('manual banner target overrides automatic focus only while the manual selection is active',()=>{
 const {c,banner}=bannerFixture();
 const target={hex:'target',flight:'HKS417',type:'S92',d:7.1,movement:'Flyr nordover'};
 const other={hex:'other',flight:'SAS999',d:2,movement:'På vei til KSU'};
 c.manualMapUntil=Date.now()+60000;
 c.manualBannerTarget={source:'aircraft',id:'other'};
 c.renderProximityAlert([target,other]);
 assert.match(banner.textContent,/SAS999/);assert.doesNotMatch(banner.textContent,/HKS417/);
 c.manualBannerTarget=null;
 c.renderProximityAlert([target,other]);assert.equal(banner.hidden,true);
 c.manualMapUntil=0;
 c.renderProximityAlert([target,other]);
 assert.equal(banner.hidden,false);assert.match(banner.textContent,/HKS417/);
});
