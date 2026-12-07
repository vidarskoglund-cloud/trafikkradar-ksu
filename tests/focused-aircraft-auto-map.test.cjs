const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const start=src.indexOf('function fitMap(list,s){');
const end=src.indexOf('// User map gestures',start);
assert.ok(start>0&&end>start);
const code=src.slice(start,end);
const candidateStart=src.indexOf('function smartMapCandidate(list)');
const candidateEnd=src.indexOf('// Limited secondary interest',candidateStart);
assert.ok(candidateStart>0&&candidateEnd>candidateStart);
const policy=src.match(/const LOCAL_FOCUS_NM=25, MAX_AIRCRAFT_FOCUS_NM=50;[\s\S]*?function localFocusRank\(rank,d\)\{[^\n]+\}/)?.[0];
assert.ok(policy);
function setup({offscreen=true,manual=false,lost=false,distanceNm=51.5,cityDistance=distanceNm,localEvent=false,waterEvent=false,responseRole=null}={}){
 const now=Date.now();
 const chosen={hex:'a1',lat:offscreen?64.5:63.11,lon:offscreen?10:7.8,signalLost:lost,d:distanceNm,cityDistance,alt:2000,gs:180};
 const changes={extended:[],fit:[],fly:[],banner:[]};
 class Bounds {
  constructor(points){this.points=points.map(p=>[Number(p[0]),Number(p[1])]);}
  contains(p){
   const lat=Number(p[0]),lon=Number(p[1]);
   const latitudes=this.points.map(x=>x[0]),longitudes=this.points.map(x=>x[1]);
   return lat>=Math.min(...latitudes)-0.001&&lat<=Math.max(...latitudes)+0.001&&
     lon>=Math.min(...longitudes)-0.001&&lon<=Math.max(...longitudes)+0.001;
  }
  extend(p){this.points.push(p);changes.extended.push(p);return this;}
  getNorthEast(){return [Math.max(...this.points.map(p=>p[0])),Math.max(...this.points.map(p=>p[1]))];}
  getSouthWest(){return [Math.min(...this.points.map(p=>p[0])),Math.min(...this.points.map(p=>p[1]))];}
 }
 const map={
  getBounds:()=>({pad:()=>({contains:p=>p[0]>63&&p[0]<63.2&&p[1]>7.6&&p[1]<8})}),
  getBoundsZoom:()=>8,getZoom:()=>11,
  once:()=>{},
  flyToBounds:(bounds,opts)=>changes.fly.push({bounds,opts}),
  fitBounds:(bounds,opts)=>changes.fit.push({bounds,opts})
 };
 const ctx=vm.createContext({
  Date,Number,Math,L:{latLngBounds:p=>new Bounds(p),point:(a,b)=>[a,b]},
  map,mapAreas:{city:{lat:63.11,lon:7.8}},
  planes:[chosen],selected:chosen,selectedVesselTypeKey:'',
  ksuDistanceNm:()=>distanceNm,render:()=>{},renderProximityAlert:()=>changes.banner.push(ctx.smartMapTarget?.key),manualVesselSelectionUntil:now+60000,
  explicitMapMode:'auto',manualMapUntil:manual?now+60000:0,
  smartMapTarget:{key:'normal',rank:0},smartMapChangedAt:0,
  smartMapLastTrafficAt:0,smartMapLastMoveAt:0,
  cameraPopupOpen:false,manualGestureActive:false,focusPoliceNotice:()=>false,
  overflightIntroUntil:0,overflightLocalReturnUntil:0,harbourMovementEvent:null,
  mapTrafficLayerEnabled:key=>key==='aircraft',vessels:[],
  thunderCandidate:()=>localEvent?{key:'thunder:local',rank:20,d:12,points:[[63.25,7.9],[63.11,7.8]],maxZoom:12}:null,
  waterNoticeCandidate:()=>waterEvent?{key:'water:test',rank:20,d:11,points:[[63.25,7.9],[63.11,7.8]],maxZoom:14}:null,passingFocusHistory:new Map(),
  kristiansundPoint:()=>[63.11,7.8],thunderDistance:()=>cityDistance*1.852,
  smartPlaneIdentity:p=>'fly:'+p.hex,smartGroundStillSince:new Map(),
  ksuFlightInfo:()=>({direction:'Ankomst KSU'}),confirmedKsuArrival:()=>true,ksuApproachContext:()=>null,
  getTrackDeg:()=>180,bearingBetween:()=>180,angleDiff:()=>0,
  ksuMovementStatus:()=>({label:'Nærmer seg KSU'}),specialFlightCategory:()=>responseRole,isGroundOrTaxi:()=>false,
  movingHarborVessel:()=>null,rankAircraftMapFocus:()=>5,
  idleAircraftGlimpse:()=>null,
  idleGlimpseSince:null,SMART_MAP_RETURN_DELAY_MS:15000,
  SMART_MAP_HOLD_MS:30000,SMART_MAP_MOVE_COOLDOWN_MS:15000,
  planeKey:p=>p.hex,areaBounds:()=>new Bounds([[63,7.6],[63.2,8]]),
  window:{matchMedia:()=>({matches:true})},autoMapTransition:false
 });
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../map/focus-target.js'),'utf8'),ctx);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../map/focus-motion-decision.js'),'utf8'),ctx);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../map/aircraft-focus-priority.js'),'utf8'),ctx);
 vm.runInContext(policy,ctx);
 vm.runInContext(src.slice(candidateStart,candidateEnd),ctx);
 vm.runInContext(code,ctx);
 return {ctx,chosen,changes};
}
test('a selected aircraft at 51.5 NM cannot widen the automatic map',()=>{
 const {ctx,chosen,changes}=setup();
 assert.equal(ctx.smartMapCandidate([chosen]).length,0);
 ctx.fitMap([chosen],{});
 assert.equal(changes.extended.length,0);
 assert.equal(changes.fit.length,1);
 assert.equal(changes.fit[0].bounds.contains([chosen.lat,chosen.lon]),false);
});
test('the 50 NM boundary admits an eligible aircraft, but rejects targets just outside it',()=>{
 for(const distanceNm of [49.9,50,50.1]){
  const {ctx,chosen}=setup({distanceNm});
  assert.equal(ctx.smartMapCandidate([chosen]).length,distanceNm<=50?1:0);
 }
 const {ctx,chosen}=setup({distanceNm:49,cityDistance:51});
 assert.equal(ctx.smartMapCandidate([chosen]).length,0);
});
test('local thunder wins over an otherwise higher-ranked 40 NM arrival',()=>{
 const {ctx,chosen,changes}=setup({distanceNm:40,localEvent:true});
 ctx.fitMap([chosen],{});
 assert.equal(ctx.smartMapTarget.key,'thunder:local');
 assert.equal(changes.banner.at(-1),'thunder:local');
 assert.equal(changes.fit[0].bounds.contains([chosen.lat,chosen.lon]),false);
 assert.equal(changes.fit[0].bounds.contains([63.11,7.8]),true);
});
test('eligible local arrival retains Kristiansund and its own position in the bounds',()=>{
 const {ctx,chosen,changes}=setup({distanceNm:15});
 ctx.fitMap([chosen],{});
 assert.equal(ctx.smartMapTarget.key,'fly:a1');
 assert.equal(changes.banner.at(-1),'fly:a1');
 assert.equal(changes.fit[0].bounds.contains([chosen.lat,chosen.lon]),true);
 assert.equal(changes.fit[0].bounds.contains([63.11,7.8]),true);
});
test('lost aircraft cannot claim focus',()=>{
 const {ctx,chosen}=setup({distanceNm:10,lost:true});
 assert.equal(ctx.smartMapCandidate([chosen]).length,0);
});
test('manual zoom or pan pauses automatic reframing',()=>{
 const {ctx,chosen,changes}=setup({manual:true,distanceNm:10});
 ctx.fitMap([chosen],{});
 assert.equal(changes.fit.length+changes.fly.length,0);
});
test('route-wide intro is no longer invoked automatically',()=>{
 assert.equal((src.match(/showOverflightRouteIntro\(/g)||[]).length,1);
});
test('obsolete map button remains removed',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 assert.doesNotMatch(src,/show-aircraft-on-map/);
 assert.doesNotMatch(src,/updateShowAircraftOnMapButton/);
 assert.doesNotMatch(html,/show-aircraft-on-map/);
});

test('empty selection and invalid coordinates cannot trigger an overflight lookup',()=>{
 const context=vm.createContext({selected:null,Date,Number,nm:km=>km/1.852,dist:()=>18.52});
 const begin=src.indexOf('function ksuDistanceNm(p){');
 const end=src.indexOf('\n}',begin)+2;
 assert.ok(begin>=0&&end>begin);
 vm.runInContext(src.slice(begin,end),context);
 const overflightStart=src.indexOf('function isHighOverflight(p){');
 const overflightEnd=src.indexOf('function routeLookupScope',overflightStart);
 vm.runInContext(src.slice(overflightStart,overflightEnd),context);
 const queueStart=src.indexOf('function queueOverflightRouteLookup(');
 const queueEnd=src.indexOf('// At most one automatic paid-eligible',queueStart);
 vm.runInContext(src.slice(queueStart,queueEnd),context);
 for(const p of [null,undefined,{}, {lat:null,lon:7.8},{lat:63.1,lon:''}]){
  assert.equal(Number.isNaN(context.ksuDistanceNm(p)),true);
 }
 assert.equal(context.ksuDistanceNm({lat:63.1,lon:7.8}),10);
 assert.equal(context.isHighOverflight(null),false);
 assert.doesNotThrow(()=>context.queueOverflightRouteLookup());
});

test('local thunder and water preempt ordinary local arrival, without changing manual pause',()=>{
 for(const [options,key] of [[{localEvent:true},'thunder:local'],[{waterEvent:true},'water:test']]){
  const {ctx,chosen}=setup({distanceNm:15,...options});
  ctx.fitMap([chosen],{});
  assert.equal(ctx.smartMapTarget.key,key);
  const manual=setup({distanceNm:15,manual:true,...options});
  manual.ctx.fitMap([manual.chosen],{});
  assert.equal(manual.changes.fit.length+manual.changes.fly.length,0);
 }
});
test('response service inside the 50 NM boundary has higher rank than ordinary local traffic',()=>{
 const {ctx,chosen}=setup({distanceNm:40,responseRole:{id:'rescue',rank:4.8}});
 assert.equal(ctx.smartMapCandidate([chosen])[0].rank,20);
 assert.ok(ctx.localFocusRank(20,40)>ctx.localFocusRank(3,5));
 const outside=setup({distanceNm:50.1,responseRole:{id:'rescue',rank:4.8}});
 assert.equal(outside.ctx.smartMapCandidate([outside.chosen]).length,0);
});
