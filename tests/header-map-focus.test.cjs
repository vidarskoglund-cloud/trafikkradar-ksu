const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const begin=src.indexOf('function mapFocusStatusText(');
const end=src.indexOf('function smartPlaneIdentity(',begin);
assert.ok(begin>=0&&end>begin);
const code=src.slice(begin,end);
function setup({target=null,manual=false,plane=null,vessel=null,source='direct'}={}){
 const header={textContent:'',className:''},fullscreen={textContent:''};
 const bannerCalls=[];
 const now=Date.parse('2026-11-22T19:00:00Z');
 const body={dataset:{liveSource:source}};
 const ctx=vm.createContext({
  Date,Number,String,smartMapTarget:target,
  explicitMapMode:'auto',manualMapUntil:manual?now+60000:0,
  planes:plane?[plane]:[],
  vessels:vessel?[vessel]:[],
  renderProximityAlert:list=>bannerCalls.push(list),
  smartPlaneIdentity:p=>'fly:'+(p.hex||p.flight||p.reg),
  IDLE_NEARBY_AIRPORTS:[{code:'MOL',label:'Molde Årø',lat:62.7447,lon:7.2625}],
  idleAirportDistanceNm:()=>100,
  vesselKey:v=>String(v.mmsi),
  document:{body},
  $:id=>id==='status'?header:id==='fs-status'?fullscreen:null
 });
 vm.runInContext(code,ctx);
 return {ctx,now,header,fullscreen,bannerCalls};
}
test('ship focus header tracks actual AIS vessel even if a stale flight is selected',()=>{
 const v={mmsi:'259883000',name:'HOPSFJORD',lat:63.12,lon:7.7};
 const t=setup({target:{key:'bat:259883000'},vessel:v,
  plane:{hex:'a1',flight:'SAS1326',signalLost:false}});
 assert.equal(t.ctx.mapFocusStatusText(t.now),'Følger fartøy HOPSFJORD');
 t.ctx.updateMapFocusStatus(t.now);
 assert.match(t.header.textContent,/^Følger fartøy HOPSFJORD · /);
 assert.doesNotMatch(t.header.textContent,/SAS1326|fly innen 50 NM/);
 assert.equal(t.fullscreen.textContent,t.header.textContent);
 assert.equal(t.bannerCalls.length,1);
 assert.equal(t.bannerCalls[0],t.ctx.planes);
});
test('aircraft target uses current live flight number and not old selection',()=>{
 const p={hex:'a1',flight:'SAS4434',signalLost:false};
 const t=setup({target:{key:'fly:a1'},plane:p});
 assert.equal(t.ctx.mapFocusStatusText(t.now),'Følger fly SAS4434');
});
test('idle glimpses do not pretend to follow; no target produces overview',()=>{
 const p={hex:'a1',flight:'WIF77',signalLost:false};
 assert.equal(setup({target:{key:'glimt:fly:a1'},plane:p}).ctx.mapFocusStatusText(Date.now()),'Viser fly WIF77');
 assert.equal(setup().ctx.mapFocusStatusText(Date.now()),'Oversikt Kristiansund');
 assert.equal(setup({target:{key:'bat:removed'}}).ctx.mapFocusStatusText(Date.now()),'Oversikt Kristiansund');
});
test('manual navigation and stale sources cannot misleadingly claim automatic focus',()=>{
 const t=setup({target:{key:'fly:a1'},plane:{hex:'a1',flight:'SAS1326'},manual:true});
 assert.equal(t.ctx.mapFocusStatusText(t.now),'Kartvisning valgt manuelt');
 t.ctx.updateMapFocusStatus(t.now);
 assert.match(t.header.textContent,/Kartvisning valgt manuelt/);
 assert.equal(t.bannerCalls[0],t.ctx.planes);
 const stale=setup({target:{key:'fly:a1'},plane:{hex:'a1',flight:'SAS1326'},source:'stale'});
 stale.header.textContent='Flydata · viser sist kjente data';
 stale.ctx.updateMapFocusStatus(stale.now);
 assert.equal(stale.header.textContent,'Flydata · viser sist kjente data');
 assert.equal(stale.bannerCalls.length,1);
 assert.equal(stale.bannerCalls[0],stale.ctx.planes);
});
test('real source code updates status after the map picks a focus, not from arbitrary selected flights',()=>{
 assert.match(src,/if\(autoFit\) fitMap\(list,s\);\s*updateMapFocusStatus\(\)/);
 assert.doesNotMatch(src,/\$\('status'\)\.textContent=`\$\{localCountNow\} fly innen 50 NM/);
 assert.doesNotMatch(src,/const followText=followed\?/);
 assert.match(src,/map\.on\('dragstart',[^\n]*updateMapFocusStatus\(\)/);
});

test('verified remote Oslo or Bergen KSU flight is labeled as an arrival during a quiet glance',()=>{
 const p={hex:'a1',flight:'WIF576',signalLost:false,
   ksuFlight:{arr_dep:'A',airport:'BGO',flight_id:'WF576'}};
 const t=setup({target:{key:'glimt:fly:a1'},plane:p});
 assert.equal(t.ctx.mapFocusStatusText(t.now),'Viser KSU-ankomst fra BGO: WIF576');
});

test('background refresh preserves current focus or source warning instead of flashing loading text',()=>{
 const a=src.indexOf('  let s=settings();',src.indexOf('async function refresh(){'));
 const b=src.indexOf('  home.setLatLng',a);
 assert.ok(a>=0&&b>a);
 const prepare=new Function('document','$','settings',src.slice(a,b));
 for(const state of ['direct','stale','unavailable','render-error']){
  const header={textContent:'Existing status',className:'ok'};
  prepare({body:{dataset:{liveSource:state}}},()=>header,()=>({}));
  assert.equal(header.textContent,'Existing status');
  assert.equal(header.className,'ok');
 }
 const header={textContent:'Starter…',className:'muted'};
 prepare({body:{dataset:{}}},()=>header,()=>({}));
 assert.equal(header.textContent,'Henter…');
});
test('unchanged map focus does not rewrite the header text',()=>{
 const t=setup({target:{key:'bat:123'},vessel:{mmsi:'123',name:'AMALIE',lat:63.1,lon:7.7}});
 t.ctx.updateMapFocusStatus(t.now);
 const original=t.header.textContent;
 let writes=0;
 Object.defineProperty(t.header,'textContent',{get:()=>original,set:()=>{writes++}});
 t.ctx.updateMapFocusStatus(t.now+1000);
 assert.equal(writes,0);
 assert.equal(t.bannerCalls.length,2);
 assert.ok(t.bannerCalls.every(list=>list===t.ctx.planes));
});
