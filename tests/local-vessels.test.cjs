const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const registry=require('../local-vessels.js');
const registrySource=fs.readFileSync(path.join(__dirname,'../local-vessels.js'),'utf8');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const samples=[
 {mmsi:'258375000',imo:'9267596',name:'RO CHIEF',file:'ro-chief',category:'servicefartoy',label:'Brønnbåt (havbruk)'},
 {mmsi:'257086160',name:'LILFIX',file:'lilfix',category:'slepebat',label:'Arbeidsbåt / slepebåt'},
 {mmsi:'257083000',name:'FRAMNAES',file:'framnaes',category:'lokalferge',label:'Sundbåt – Framnæs'},
 {mmsi:'257037570',name:'AQUA KING',file:'aqua-king',category:'servicefartoy',label:'Servicefartøy (havbruk)'},
 {mmsi:'259014530',imo:'9923683',name:'MULTI ELECTRIC',file:'multi-electric',category:'servicefartoy',label:'Servicefartøy (havbruk)'},
 {mmsi:'257096170',imo:'9894911',name:'FRØY JUNIOR',file:'froy-junior',category:'servicefartoy',label:'Servicefartøy (havbruk)'},
 {mmsi:'259047520',imo:'1061116',name:'TAREFJORD',file:'tarefjord',category:'fiskefartoy',label:'Taretråler'},
 {mmsi:'257066890',name:'VÅGØY',file:'vaagoy',category:'fiskefartoy',label:'Taretråler'}
];

test('each verified AIS identity selects its own photograph and vessel role',()=>{
 for(const sample of samples){
  const found=registry.identify(sample);
  assert.equal(found?.photo,'images/vessels/'+sample.file+'.jpg');
  assert.equal(found.category,sample.category);
  assert.equal(found.label,sample.label);
  assert.equal(registry.identify({mmsi:Number(sample.mmsi)})?.mmsi,sample.mmsi);
 }
});

test('namesakes, conflicting identifiers and conflicting names never select local photos',()=>{
 for(const sample of samples){
  assert.equal(registry.identify({name:sample.name}),null);
  assert.equal(registry.identify({...sample,mmsi:'999999999'}),null);
  assert.equal(registry.identify({...sample,name:'OTHER VESSEL'}),null);
  if(sample.imo)assert.equal(registry.identify({...sample,imo:'9999999'}),null);
 }
 assert.equal(registry.identify(null),null);
 assert.equal(registry.identify({}),null);
});

test('exact IMO works only without MMSI and zero IMO is treated as unavailable AIS metadata',()=>{
 assert.equal(registry.identify({name:'MULTI ELECTRIC',imo:9923683})?.mmsi,'259014530');
 assert.equal(registry.identify({mmsi:'257096170',imo:9923683}),null);
 assert.equal(registry.identify({mmsi:'000000000',imo:9923683}),null);
 assert.equal(registry.identify({mmsi:'259014530',imo:0})?.name,'Multi Electric');
});

test('explicit Norwegian and AIS ASCII aliases retain exact identity requirements',()=>{
 for(const name of ['VÅGØY','VAAGOEY','VAAGOY','VAGOY','vågøy'])
  assert.equal(registry.identify({mmsi:'257066890',name})?.name,'Vågøy');
 for(const name of ['FRØY JUNIOR','FROY JUNIOR','FROEY JUNIOR','  Frøy   Junior  '])
  assert.equal(registry.identify({mmsi:'257096170',name})?.name,'Frøy Junior');
 assert.equal(registry.identify({mmsi:'257066890',name:'VÅGØY II'}),null);
 assert.equal(registry.identify({mmsi:'257096170',name:'FRØY'}),null);
});

function presentation(){
 const context=vm.createContext({
  map:{getZoom:()=>14},selectedVesselTypeKey:'',
  slowHarborVessel:v=>v.stationary===true,
  vesselKey:v=>String(v.mmsi||v.name||''),
  vesselHeading:v=>Number(v.heading??v.course??0),
  escapeVesselText:x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  compactHarbourVessel:()=>false,sharedHarbourStay:()=>null,
  formatAisTime:()=>'',vesselMovementContext:()=>({detail:'AIS'}),
  vesselDimensionIllustration:()=>'<svg></svg>',
  L:{divIcon:options=>options}
 });
 vm.runInContext(registrySource,context);
 const iconsStart=app.indexOf('const FEATURED_FAST_FERRIES=');
 const iconsEnd=app.indexOf('// Rotate through nearby AIS vessels',iconsStart);
 const popupStart=app.indexOf('function vesselDetail(v){');
 const popupEnd=app.indexOf('const AIRCRAFT_TYPE_INFO=',popupStart);
 const cardStart=app.indexOf('function vesselTypeCard(v){');
 const cardEnd=app.indexOf('let lastTypeCardIdentity=',cardStart);
 assert.ok(iconsStart>=0&&iconsEnd>iconsStart&&popupStart>=0&&popupEnd>popupStart&&cardStart>=0&&cardEnd>cardStart);
 vm.runInContext(app.slice(iconsStart,iconsEnd)+app.slice(popupStart,popupEnd)+app.slice(cardStart,cardEnd),context);
 return context;
}

test('map, popup and selected panel agree on the verified role without changing AIS data',()=>{
 const view=presentation();
 for(const sample of samples){
  const input=Object.freeze({...sample,category:'slepebat',heading:72,lat:63.1,lon:7.7,speed:0});
  const icon=view.vesselIcon(input);
  assert.match(icon.className,new RegExp('vessel-wrap-'+sample.category+'(?: |$)'));
  assert.match(icon.html,/rotate\(72deg\)/);
  assert.equal(view.vesselKind(input),sample.label);
  assert.ok(view.vesselDetail(input).includes(sample.label));
  assert.ok(view.vesselTypeCard(input).includes(sample.label));
  assert.equal(input.category,'slepebat');
  assert.equal(input.lat,63.1);
  assert.equal(input.lon,7.7);
 }
});

test('unregistered vessels and existing priority vessels retain their presentation',()=>{
 const view=presentation();
 const fixtures=[
  {name:'OTHER',mmsi:'123456789',shipType:70,course:12},
  {name:'TAREFJORD',mmsi:'999999999',category:'fiskefartoy',course:28},
  {name:'EKSPRESSEN',mmsi:'258416000',category:'hurtigbat',course:93},
  {name:'ANGVIK',mmsi:'257982900',course:5},
  {name:'RESCUE',mmsi:'257641000',rescue:{rs:'RS 160'},course:115}
 ];
 const withRegistry=fixtures.map(v=>JSON.stringify(view.vesselIcon(v)));
 delete view.KsuLocalVessels;
 const withoutRegistry=fixtures.map(v=>JSON.stringify(view.vesselIcon(v)));
 assert.deepEqual(withRegistry,withoutRegistry);
});


test('BB Orca has an exact verified identity and aquaculture role and selects its local photo',()=>{
 const sample={mmsi:'257812000',imo:'9367011',name:'BB ORCA',heading:72,lat:63.1,lon:7.7,speed:0};
 const found=registry.identify(sample);
 assert.equal(found?.name,'BB Orca');
 assert.equal(found.category,'servicefartoy');
 assert.equal(found.label,'Avlusningsfartøy (havbruk)');
 assert.equal(found.photo,'images/vessels/bb-orca.jpg');
 assert.equal(registry.identify({imo:9367011})?.photo,found.photo);
 const photo=fs.readFileSync(path.join(__dirname,'..',found.photo));
 assert.deepEqual(Array.from(photo.subarray(0,3)),[0xff,0xd8,0xff]);
 assert.equal(registry.identify({name:'BB ORCA'}),null);
 assert.equal(registry.identify({...sample,mmsi:'999999999'}),null);
 assert.equal(registry.identify({...sample,imo:'9999999'}),null);
 assert.equal(registry.identify({...sample,name:'OTHER'}),null);
 assert.equal(registry.identify({imo:9367011})?.mmsi,'257812000');
 const view=presentation();
 assert.match(view.vesselIcon(sample).className,/vessel-wrap-servicefartoy/);
 assert.equal(view.vesselKind(sample),found.label);
 assert.ok(view.vesselDetail(sample).includes(found.label));
 assert.ok(view.vesselTypeCard(sample).includes(found.label));
 const photoSource=fs.readFileSync(path.join(__dirname,'../vessel-photos.js'),'utf8');
 assert.match(photoSource,/if\(!vessel\?\.photo\)return null/);
});


test('Kvikk requires exact MMSI and uses the local passenger vessel presentation',()=>{
 const input={mmsi:'257398700',name:'KVIKK',heading:72,lat:63.1,lon:7.7,speed:0};
 const found=registry.identify(input);
 assert.equal(found?.name,'Kvikk');
 assert.equal(found.category,'lokalferge');
 assert.equal(found.label,'Lokalt passasjerfartøy (Gripruta)');
 assert.equal(found.photo,'images/vessels/kvikk.jpg');
 assert.equal(registry.identify({name:'KVIKK'}),null);
 assert.equal(registry.identify({...input,mmsi:'999999999'}),null);
 assert.equal(registry.identify({...input,name:'OTHER'}),null);
 const view=presentation();
 assert.match(view.vesselIcon(input).className,/vessel-wrap-lokalferge/);
 assert.equal(view.vesselKind(input),found.label);
 assert.ok(view.vesselDetail(input).includes(found.label));
 assert.ok(view.vesselTypeCard(input).includes(found.label));
});


test('Framnæs accepts both verified name spellings but never a namesake',()=>{
 for(const name of ['FRAMNAES','FRAMNÆS']) assert.equal(registry.identify({mmsi:'257083000',name})?.photo,'images/vessels/framnaes.jpg');
 assert.equal(registry.identify({mmsi:'999999999',name:'FRAMNAES'}),null);
});

test('Fjordprinsessen uses its verified photograph without overriding its fast-ferry presentation',()=>{
 const sample={mmsi:'259604000',imo:'9196735',name:'FJORDPRINSESSEN',category:'hurtigbat',course:93};
 const found=registry.identify(sample);
 assert.equal(found?.photo,'images/vessels/fjordprinsessen.jpg');
 assert.equal(registry.identify({...sample,imo:0})?.photo,found.photo);
 assert.equal(registry.identify({imo:sample.imo})?.photo,found.photo);
 assert.equal(registry.identify({name:sample.name}),null);
 assert.equal(registry.identify({...sample,mmsi:'999999999'}),null);
 assert.equal(registry.identify({...sample,imo:'9999999'}),null);
 assert.equal(registry.identify({...sample,name:'FJORDPRINSEN'}),null);
 assert.equal(found.category,undefined);
 assert.equal(found.label,undefined);
 const photo=fs.readFileSync(path.join(__dirname,'..',found.photo));
 assert.deepEqual([...photo.subarray(0,3)],[0xff,0xd8,0xff]);
 const view=presentation();
 const withPhoto=JSON.stringify(view.vesselIcon(sample));
 const withLabel=view.vesselKind(sample);
 delete view.KsuLocalVessels;
 assert.equal(withPhoto,JSON.stringify(view.vesselIcon(sample)));
 assert.equal(withLabel,view.vesselKind(sample));
});
