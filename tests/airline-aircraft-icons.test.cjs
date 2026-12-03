const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const start=app.indexOf('const AIRLINE_ICON_STYLES=');
const end=app.indexOf('function planeKey(p)',start);
assert.ok(start>=0&&end>start);
const state=new Function('L','getTrackDeg','isHelicopter','localRelevant','specialFlightCategory','remoteGround',
 app.slice(start,end)+';return {planeIcon,aircraftAirlineIcon,helicopterIconCategory,militaryIconCategory};')(
 {divIcon:options=>options},
 p=>Number(p.track??0),
 p=>p.type==='S92',
 ()=>false,
 p=>(p.role==='ambulance'||p.flight==='BNOV')?{id:'ambulance',label:'Luftambulanse'}:p.role?{id:p.role,label:p.role}:null,
 p=>p.remoteGround===true
);
test('known airline ICAO callsigns receive matching map-only badges',()=>{
 for(const [flight,cls,label] of [
  ['WIF5AD','airline-wideroe','WF'],
  ['SAS2303','airline-sas','SK'],
  ['NOZ428','airline-norwegian','DY'],
  ['NAX102','airline-norwegian','DY']
 ]){
  const icon=state.planeIcon({flight,track:145,type:'DH8D'});
  assert.match(icon.className,new RegExp(cls));
  assert.ok(icon.html.includes('>'+label+'</span>'));
  assert.match(icon.html,/rotate\(145deg\)/);
  assert.deepEqual(icon.iconSize,[34,34]);
 }
});
test('unknown, incomplete and misleading callsigns retain generic aircraft style',()=>{
 for(const flight of ['ICE343','WIF','XWIF123','SAS-123','WIFLIGHT']){
  const icon=state.planeIcon({flight,track:18,type:'B738'});
  assert.equal(icon.className,'plane-wrap');
  assert.doesNotMatch(icon.html,/airline-marker-label/);
 }
});
test('helicopters cannot be branded as fixed-wing airline aircraft',()=>{
 const icon=state.planeIcon({flight:'WIF5AD',track:74,type:'S92'});
 assert.match(icon.className,/heli-general/);
 assert.match(icon.html,/helicopter/);
});
test('brand labels remain horizontal while aircraft itself rotates',()=>{
 const icon=state.planeIcon({flight:'SAS2303',track:210,type:'A320'});
 assert.match(icon.html,/rotate\(210deg\)/);
 assert.match(icon.html,/<\/div><span class="airline-marker-label"/);
 assert.match(html,/\.plane-wrap\.airline-known \.airline-marker-label/);
 assert.match(html,/\.plane-wrap\.is-selected\.airline-known \.plane-marker/);
 assert.match(html,/src="app\.js\?v=[^"]+"/);
});
test('classification does not introduce paid API or network lookups',()=>{
 assert.doesNotMatch(app.slice(start,end),/fetch\(|workers\.dev|FlightAware|\/route/);
});

test('helicopter category precedence and rotor silhouette',()=>{
 for(const [p,category] of [
  [{type:'S92',flight:'HKS123'},'offshore'],
  [{type:'S92',flight:'HKS123',role:'rescue'},'rescue'],
  [{type:'S92',flight:'HKS123',role:'military'},'military'],
  [{type:'S92',flight:'HKS123',role:'rescue',squawk:'7700'},'emergency'],
  [{type:'S92',flight:'N123AB'},'general']
 ]){
  const icon=state.planeIcon(p);
  assert.match(icon.className,new RegExp('heli-'+category));
  if(category==='offshore'||category==='general')assert.match(icon.html,/helicopter-badge/);
  else assert.match(icon.html,/heli-rotor/);
 }
});

test('verified air ambulance airplane receives a medical marker',()=>{
 for(const p of [{flight:'BNOV',type:'BE20',track:245},{flight:'MED123',role:'ambulance',type:'BE20',track:90}]){
  const icon=state.planeIcon(p);
  assert.match(icon.className,/medical-aircraft/);
  assert.match(icon.html,/medical-insignia/);
  assert.match(icon.html,/Luftambulansefly/);
  assert.doesNotMatch(icon.html,/airline-marker-label/);
 }
});
test('medical helicopter has rotors and distinct badge; emergency overrides it',()=>{
 const heli=state.planeIcon({type:'S92',role:'ambulance',track:180});
 assert.match(heli.className,/heli-ambulance/);
 assert.match(heli.html,/heli-rotor/);
 assert.match(heli.html,/medical-insignia/);
 assert.match(heli.html,/rotate\(180deg\)/);
 const emergency=state.planeIcon({type:'S92',role:'ambulance',squawk:'7700'});
 assert.match(emergency.className,/heli-emergency/);
 assert.doesNotMatch(emergency.html,/medical-insignia/);
});
test('medical CSS and other traffic icons remain separate',()=>{
 assert.doesNotMatch(html,/medical-marker-badge/);
 assert.match(html,/\.plane-wrap\.medical-aircraft/);
 assert.match(html,/\.plane-wrap\.heli-ambulance/);
 assert.match(state.planeIcon({flight:'SAS123',type:'A320'}).className,/airline-sas/);
 assert.match(state.planeIcon({type:'S92',role:'rescue'}).className,/heli-rescue/);
 assert.match(state.planeIcon({type:'S92',flight:'HKS123'}).className,/heli-offshore/);
});

test('medical cross is integrated inside aircraft SVG and not a detached map marker',()=>{
 for(const p of [{flight:'BNOV',type:'BE20'},{type:'S92',role:'ambulance'}]){
  const icon=state.planeIcon(p);
  assert.match(icon.html,/<g class="medical-insignia">/);
  assert.match(icon.html,/<\/g><\/svg>\s*<\/div>/);
  assert.doesNotMatch(icon.html,/<span class="medical-marker-badge"/);
  assert.equal(icon.iconSize[0],34);
 }
});

test('air ambulances carry alternating blue strobes inside the aircraft SVG',()=>{
 for(const p of [{flight:'BNOV',type:'BE20',track:245},{type:'S92',role:'ambulance',track:75}]){
  const icon=state.planeIcon(p);
  assert.match(icon.html,/medical-blue-beacons/);
  assert.match(icon.html,/beacon-left/);
  assert.match(icon.html,/beacon-right/);
  assert.match(icon.html,/<\/g><\/svg>\s*<\/div>/);
  assert.doesNotMatch(icon.html,/<span class="medical-blue-beacons"/);
 }
 assert.doesNotMatch(state.planeIcon({type:'B738',flight:'SAS123'}).html,/medical-blue-beacons/);
 assert.doesNotMatch(state.planeIcon({type:'S92',role:'rescue'}).html,/medical-blue-beacons/);
 assert.match(html,/@keyframes medical-strobe-left/);
 assert.match(html,/@keyframes medical-strobe-right/);
 assert.match(html, /prefers-reduced-motion:reduce/);
});

test('verified military aircraft use transport, fighter and helicopter shapes',()=>{
 for(const [p,cls] of [
  [{type:'F35',role:'military'},'military-fighter'],
  [{type:'C130',role:'military'},'military-fixed'],
  [{type:'P8',role:'military'},'military-fixed'],
  [{type:'S92',role:'military'},'military-heli']
 ]){
  const icon=state.planeIcon(p);
  assert.match(icon.className,new RegExp(cls));
  assert.match(icon.html,/military-insignia/);
 }
 assert.match(state.planeIcon({type:'F35',role:'military'}).html,/fighter-body/);
 assert.doesNotMatch(state.planeIcon({type:'F35'}).className,/military-fighter/);
});
test('new helicopter rotor is recognizable and emergency overrides military',()=>{
 const heli=state.planeIcon({type:'S92',role:'military'});
 for(const component of ['heli-skids','heli-rotor','heli-tail-rotor','heli-windshield'])
   assert.match(heli.html,new RegExp(component));
 const emergency=state.planeIcon({type:'S92',role:'military',squawk:'7700'});
 assert.match(emergency.className,/heli-emergency/);
 assert.doesNotMatch(emergency.html,/military-insignia/);
});

test('remote ground styling is smaller and subdued without changing heading',()=>{
 const icon=state.planeIcon({type:'A320',flight:'SAS123',track:90,remoteGround:true});
 assert.match(icon.html,/rotate\(90deg\) scale\(\.65\)/);
 assert.match(icon.html,/opacity:\.7/);
});
