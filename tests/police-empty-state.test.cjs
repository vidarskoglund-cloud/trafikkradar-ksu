const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../police-status-v6.js'),'utf8');
const page=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function harness({response,fail=false}={}){
 const list={children:[],replaceChildren(){this.children=[]},append(el){this.children.push(el)}};
 const stamp={textContent:''};
 const document={
  getElementById:id=>id==='police-incidents'?list:id==='police-update'?stamp:null,
  createElement:tag=>({tag,textContent:'',className:'',children:[],append(...items){this.children.push(...items)}})
 };
 let resolveRequest;const request=new Promise(resolve=>resolveRequest=resolve);
 const sandbox={document,Date,Intl,String,Number,Array,window:{},AbortController,
  fetch:async()=>{await request;if(fail)throw Error('unavailable');return {ok:true,json:async()=>response}},
  setInterval:()=>0,setTimeout:()=>0,clearTimeout:()=>{},console:{warn:()=>{}}};
 vm.createContext(sandbox);vm.runInContext(source,sandbox);
 return {list,stamp,window:sandbox.window,settle:async()=>{resolveRequest();for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));}};
}
test('successful empty response reports no recent police messages',async()=>{
 const h=harness({response:{ok:true,incidents:[]}});await h.settle();
 assert.equal(h.list.children[0].textContent,'Ingen nye politimeldinger i området');
 assert.match(h.stamp.textContent,/Politiloggen/);
});
test('failure reports unavailable source, never falsely claims no messages',async()=>{
 const h=harness({fail:true});await h.settle();
 assert.equal(h.list.children[0].textContent,'Politiloggen er utilgjengelig akkurat nå');
 assert.equal(h.stamp.textContent,'Ikke oppdatert');
});
test('browser gets refreshed version of police status script',()=>{
 assert.match(page,/src="police-status-v6\.js\?v=\d+"/);
});

test('partial source result remains explicitly marked in current event snapshot',async()=>{
 const h=harness({response:{ok:true,partial:true,incidents:[]}});await h.settle();
 assert.equal(h.window.KsuPoliceStatus.localEvents().available,true);
 assert.equal(h.window.KsuPoliceStatus.localEvents().partial,true);
});

test('public police context extracts generic report and latest dated status without exposing narrative',()=>{
 const worker=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
 const a=worker.indexOf('function publicPoliceContext('),b=worker.indexOf('function corsHeaders()',a);
 assert.ok(a>=0&&b>a);
 const context=new Function(worker.slice(a,b)+';return publicPoliceContext')();
 const first={createdOn:'2026-12-03T15:10:00Z',text:'Melding om brann i en garasje. Personlige opplysninger og adresse 12.'};
 const latest={createdOn:'2026-12-03T15:30:00Z',text:'Brannen er slukket. <script>alert(1)</script>'};
 assert.deepEqual(context([latest,first],'brann'),{event_context:'Melding om bygningsbrann',latest_context:'Brannen er slukket',latest_context_at:'2026-12-03T15:30:00.000Z'});
 assert.deepEqual(context([{text:'Melding om båt i nød.'}],'redning'),{event_context:'Melding om fartøy med behov for assistanse'});
 assert.deepEqual(context([{text:'Melding om røykutvikling?'}],'brann'),{});
 assert.deepEqual(context([{text:'Melding om brann i bil er avkreftet.'}],'brann'),{});
 assert.deepEqual(context([{text:'Melding om brann i bil.'},{text:'Melding om brann i garasje.'}],'brann'),{});
 assert.deepEqual(context([first,{createdOn:'2026-12-03T15:30:00Z',text:'Brannen er ikke slukket.'}],'brann'),{event_context:'Melding om bygningsbrann'});
 assert.deepEqual(context([latest,{createdOn:'2026-12-03T15:40:00Z',text:'Ny situasjon undersøkes.'}],'brann'),{});
 assert.deepEqual(context([{createdOn:'2026-12-03T15:30:00Z',text:'Mulig elektrisk feil undersøkes som årsak til brannen.'}],'brann'),{latest_context:'Mulig elektrisk feil undersøkes som årsak',latest_context_at:'2026-12-03T15:30:00.000Z'});
 assert.deepEqual(context([{text:'En redningsmelding uten nærmere klassifisering.'}],'redning'),{});
 assert.match(worker,/classification!=='Trafikkontroll'\?publicPoliceContext\(messages,kind\):\{\}/);
 assert.match(worker,/workers\.dev\/police\?v=13/);
});
test('police popup shows optional public context and retains original source link and location caveat',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const a=app.indexOf('function policePublicContextMarkup('),b=app.indexOf('function renderPoliceAreaNotices()',a);
 assert.ok(a>=0&&b>a);
 const render=new Function('safeTrafficText',app.slice(a,b)+';return policePublicContextMarkup')(x=>String(x).replace(/</g,'&lt;').replace(/>/g,'&gt;'));
 assert.equal(render({}), '');
 assert.equal(render({latest_context:'Status',latest_context_at:'invalid'}),'');
 const markup=render({event_context:'Melding om røykutvikling',latest_context:'Brannen er slukket',latest_context_at:'2026-12-03T15:30:00Z'});
 assert.match(markup,/Melding om røykutvikling/);
 assert.match(markup,/Siste oppdatering 16:30/);
 assert.match(markup,/Kortversjon basert på Politiloggen/);
 assert.doesNotMatch(render({event_context:'<script>'}),/<script>/);
 const popup=app.slice(b,app.indexOf('function focusPoliceNotice()',b));
 assert.match(popup,/policePublicContextMarkup\(item\)/);
 assert.match(popup,/Omtrentlig plassering, ikke eksakt hendelsessted/);
 assert.match(popup,/Les originalmeldingen/);
});

test('sea notice describes found possible board and confirmed owner contact, not a rescue assumption',()=>{
 const worker=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
 const a=worker.indexOf('function publicPoliceContext('),b=worker.indexOf('function corsHeaders()',a);
 const context=new Function(worker.slice(a,b)+';return publicPoliceContext')();
 const first={createdOn:'2026-12-03T15:33:00Z',text:'Det er funnet et surfebrett eller lignende i fjøra nedenfor Freikollveien / Byskogen. Kontakt politiet på 02800 dersom du har opplysninger.'};
 const latest={createdOn:'2026-12-03T16:34:00Z',text:'Eier av brettet er kontaktet nå.'};
 assert.deepEqual(context([latest,first],'redning'),{event_context:'Funn av mulig surfebrett i fjæra',event_context_at:'2026-12-03T15:33:00.000Z',latest_context:'Eieren av brettet er kontaktet',latest_context_at:'2026-12-03T16:34:00.000Z'});
 assert.deepEqual(context([latest],'redning'),{});
 assert.deepEqual(context([{...first,text:'Det er ikke funnet et surfebrett i fjøra.'},latest],'redning'),{});
 assert.deepEqual(context([{...first,text:'Det er funnet et surfebrett i fjøra?'},latest],'redning'),{});
 assert.deepEqual(context([first,{...latest,text:'Eier av brettet er ikke kontaktet.'}],'redning'),{event_context:'Funn av mulig surfebrett i fjæra',event_context_at:'2026-12-03T15:33:00.000Z'});
 assert.match(worker,/classification==='Redningsmelding'&&category\.trim\(\)==='sjø'\?'Sjømelding':classification/);
});
test('police popup formats first and latest known timestamps in Oslo time',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const a=app.indexOf('function policePublicContextMarkup('),b=app.indexOf('function renderPoliceAreaNotices()',a);
 const render=new Function('safeTrafficText',app.slice(a,b)+';return policePublicContextMarkup')(String);
 const result=render({event_context:'Funn av mulig surfebrett i fjæra',event_context_at:'2026-12-03T15:33:00Z',latest_context:'Eieren av brettet er kontaktet',latest_context_at:'2026-12-03T16:34:00Z'});
 assert.match(result,/16:33/);assert.match(result,/17:34/);
 assert.match(result,/Eieren av brettet er kontaktet/);
});

test('public roadway hazard appears in local events without exposing individual details',async()=>{
 const now=new Date().toISOString();
 const h=harness({response:{ok:true,incidents:[{id:'26vnxq',category:'orden',label:'Hendelse i veibanen',street:'Kaibakken',area:'Kristiansund',updated_at:now,active:true}]}});
 await h.settle();
 const items=h.window.KsuPoliceStatus.localEvents().items;
 assert.equal(items.length,1);
 assert.equal(items[0].message,'Hendelse i veibanen · Kaibakken');
 assert.equal(items[0].mapId,'26vnxq');
});
test('worker recognizes public road hazards and Kaibakken without copying narrative',()=>{
 const worker=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
 const a=worker.indexOf('function publicOrderRoadHazard('),b=worker.indexOf('function publicPoliceContext(',a);
 const hazard=new Function(worker.slice(a,b)+';return publicOrderRoadHazard')();
 assert.equal(hazard('Politiet har fått melding om en person som har sjanglet uti veibanen ved Kaibakken.'),true);
 assert.equal(hazard('Politiet rykket ut etter melding om musikkstøy.'),false);
 assert.equal(hazard('Krangling mellom samboere.'),false);
 const x=worker.indexOf('const suffix='),y=worker.indexOf('const streetMatch=',x);
 const patterns=new Function(worker.slice(x,y)+';return {streetPattern,areaPattern}')();
 assert.equal('ved Kaibakken.'.match(patterns.streetPattern)[1],'Kaibakken');
 assert.equal('Kaibakken'.match(patterns.areaPattern)[1],'Kaibakken');
 assert.equal('ved Rådhusplassen.'.match(patterns.streetPattern)[1],'Rådhusplassen');
 assert.equal('ved Helsings gate.'.match(patterns.streetPattern)[1],'Helsings gate');
 assert.match(worker,/const roadHazard=kind==='orden'&&publicOrderRoadHazard\(publicText\)/);
});

test('all recent official categories appear, but private events and controls do not expose map links',async()=>{
 const now=new Date().toISOString();
 const h=harness({response:{ok:true,incidents:[
 {id:'test1',category:'annen',label:'Tyveri',area:'Kristiansund',map_eligible:false,updated_at:now,active:true},
 {id:'test2',category:'orden',label:'Ro og orden',area:'Kristiansund',map_eligible:false,updated_at:now,active:true},
 {id:'test3',category:'trafikk',label:'Trafikkontroll',area:'Kristiansund',map_eligible:false,updated_at:now,active:false}
 ]}});await h.settle();
 const items=h.window.KsuPoliceStatus.localEvents().items;
 assert.equal(items.length,3);
 assert.ok(items.every(i=>!i.mapSource&&!i.mapId));
 assert.equal(items[0].message,'Tyveri · Kristiansund');
 assert.equal(items[1].message,'Ro og orden · Kristiansund');
});

test('named public order venues are admitted without admitting generic or private addresses',()=>{
 const worker=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
 const a=worker.indexOf('function publicPolicePlace('),b=worker.indexOf('function publicPoliceContext(',a);
 const place=new Function(worker.slice(a,b)+';return publicPolicePlace')();
 assert.equal(place('Nordmøre Stadion'),'Nordmøre Stadion');
 assert.equal(place('Kristiansund, Nordmøre Stadion'),'Nordmøre Stadion');
 assert.equal(place('Kristiansund idrettshall'),'Kristiansund idrettshall');
 for(const value of ['Kristiansund','Stadion','Privat bolig','Magnar Isaksens vei 1','Nordmøre Stadion 12',''])assert.equal(place(value),null,value);
 assert.match(worker,/roadHazard\|\|\(kind==='orden'&&Boolean\(publicPlace\)\)/);
 assert.match(worker,/public_place:mapEligible&&classification!=='Trafikkontroll'\?publicPlace:null/);
});
test('public venue lookup accepts only exact unique local public features, with reviewed stadium fallback',async()=>{
 const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const a=app.indexOf('const POLICE_PUBLIC_VENUES='),b=app.indexOf('const POLICE_DISTRICT_POINTS=',a);
 let requested=[],rows=[],total=1;
 const resolve=new Function('fetch','cityFocusDistanceNm','LOCAL_FOCUS_NM',app.slice(a,b)+';return resolvePolicePublicPlace')(
   async url=>{requested.push(String(url));return {ok:true,json:async()=>({metadata:{totaltAntallTreff:total},navn:rows})}},
   ()=>1,25);
 const venue=await resolve('Nordmøre Stadion');
 assert.equal(venue.name,'Nordmøre stadion');
 assert.equal(venue.lat,63.12482);assert.equal(venue.lon,7.71824);
 assert.equal((await resolve('Kristiansund stadion')).lon,venue.lon);
 assert.equal(requested.length,0);
 const record={skrivemåte:'Test idrettshall',navneobjekttype:'idrettshall',kommuner:[{kommunenummer:'1505'}],stedsnummer:123,representasjonspunkt:{nord:63.11,øst:7.73,koordsys:4258}};
 rows=[{...record,navneobjekttype:'bolig'}];assert.equal(await resolve('Test idrettshall'),null);
 rows=[{...record,kommuner:[{kommunenummer:'1554'}]}];assert.equal(await resolve('Test idrettshall'),null);
 rows=[record,{...record,stedsnummer:124}];assert.equal(await resolve('Test idrettshall'),null);
 rows=[record];total=51;assert.equal(await resolve('Test idrettshall'),null);
 total=1;const hit=await resolve('Test idrettshall');
 assert.equal(hit.source,'Kartverket');assert.equal(hit.lat,63.11);
 assert.match(requested.at(-1),/knr=1505/);
 assert.equal((await resolve('Test idrettshall 12')),null);
});
test('closed stadium order event exposes location and map link without personal details',async()=>{
 const h=harness({response:{ok:true,incidents:[{id:'stadion1',category:'orden',label:'Ordensforstyrrelse',area:'Nordmøre Stadion',public_place:'Nordmøre Stadion',map_eligible:true,updated_at:new Date().toISOString(),active:false}]}});
 await h.settle();const item=h.window.KsuPoliceStatus.localEvents().items[0];
 assert.equal(item.message,'Ordensforstyrrelse · Nordmøre Stadion');
 assert.equal(item.state,'ended');assert.equal(item.mapId,'stadion1');
});

 test('first public timestamp is independent of latest thread update',()=>{
 const worker=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
 const a=worker.indexOf('function firstPoliceMessageAt('),b=worker.indexOf('function publicPoliceContext(',a);
 const first=new Function(worker.slice(a,b)+';return firstPoliceMessageAt')();
 const latest=Date.parse('2026-12-04T08:14:00Z');
 assert.equal(first({},[{createdOn:'2026-12-04T08:14:00Z'},{publishedOn:'2026-12-04T07:13:00Z',updatedOn:'2026-12-04T08:14:00Z'}],latest),'2026-12-04T07:13:00.000Z');
 assert.equal(first({createdOn:'2026-12-04T07:13:00Z'},[],latest),'2026-12-04T07:13:00.000Z');
 assert.equal(first({},[{updatedOn:'2026-12-04T08:14:00Z'}],latest),null);
 assert.equal(first({},[{createdOn:'2026-12-04T09:15:00Z'}],latest),null);
 assert.match(worker,/first_at:firstPoliceMessageAt\(row,messages,timestamp\)/);
});
test('map timeline displays first, last and status with date across days',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const a=app.indexOf('function policeTimelineMarkup('),b=app.indexOf('function policeEventIcon(',a);
 const render=new Function(app.slice(a,b)+';return policeTimelineMarkup')();
 const html=render({first_at:'2026-12-04T07:13:00Z',updated_at:'2026-12-04T08:14:00Z',active:false});
 assert.match(html,/Første melding: .*08:13/);
 assert.match(html,/Siste oppdatering: .*09:14/);
 assert.match(html,/Status: Avsluttet/);
 assert.match(render({updated_at:'2026-12-04T08:14:00Z',active:true}),/Første melding: Ikke oppgitt/);
 assert.match(render({first_at:'2026-12-03T22:30:00Z',updated_at:'2026-12-04T08:14:00Z',active:true}),/03[./]12/);
 assert.match(app.slice(app.indexOf('function renderPoliceAreaNotices('),app.indexOf('function focusPoliceNotice()')),/policeTimelineMarkup\(item\)/);
});

 test('Public order context retains generic facts without private details',()=>{
 const worker=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
 const a=worker.indexOf('function publicPoliceContext('),b=worker.indexOf('function corsHeaders()',a);
 const context=new Function(worker.slice(a,b)+';return publicPoliceContext')();
 assert.deepEqual(context([{createdOn:'2026-12-13T00:15:00Z',text:'Politipatrulje kom over en slåsskamp på et privat arrangement på Rensvik. Patruljen fikk skilt partene før noen ble skadet. Privat adresse 12.'}],'orden'),{event_context:'Slåsskamp på privat arrangement',latest_context:'Partene ble skilt før noen ble skadet',latest_context_at:'2026-12-13T00:15:00.000Z'});
 });

test('passive districts expose only a reviewed broad location, never a private address',()=>{
 const worker=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
 const a=worker.indexOf('function publicPoliceDistrict('),b=worker.indexOf('function publicPoliceContext(',a);
 const district=new Function(worker.slice(a,b)+';return publicPoliceDistrict')();
 const text='Politipatrulje kom over en slåsskamp på et privat arrangement på Rensvik. Patruljen fikk skilt partene før noen ble skadet.';
 assert.equal(district('Kristiansund, Frei',[{text}],'orden'),'Rensvik');
 assert.equal(district('Frei',[{text:'En person bor på Rensvik.'}],'orden'),'Frei');
 assert.equal(district('Rensvik 12',[{text}],'orden'),null);
 assert.equal(district('Kristiansund',[{text}],'orden'),null);
 assert.equal(district('Nordlandet',[],'annen'),'Nordlandet');
 assert.match(worker,/area_only:areaOnly/);
});
test('passive district marker resolves only reviewed areas without geocoding private text',async()=>{
 const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const a=app.indexOf('const POLICE_DISTRICT_POINTS='),b=app.indexOf('let policeResolved=',a);
 let calls=0;
 const {resolve,passive}=new Function('KNOWN_POLICE_AREAS','fetch',app.slice(a,b)+';return {resolve:resolvePoliceDistrict,passive:passivePoliceArea}')([],async()=>{calls++;throw Error('not expected')});
 const row={map_eligible:false,area_only:true,category:'orden',label:'Ro og orden',area:'Rensvik',street:'Private address 12'};
 assert.equal(passive(row),true);
 assert.equal(passive({...row,label:'Trafikkontroll'}),false);
 assert.equal(passive({...row,area_only:false}),false);
 const location=await resolve(row.area);
 assert.equal(location.name,'Rensvik');assert.equal(location.areaOnly,true);
 assert.equal(location.lat,63.10006);assert.equal(location.lon,7.82494);
 assert.equal(await resolve('Rensvik 12'),null);
 assert.equal(calls,0);
 assert.match(app,/passivePoliceArea\(item\)\?await resolvePoliceDistrict\(item.area\):/);
 assert.match(app,/=>!area\.areaOnly&&item\.active&&item\.category/);
 assert.equal((app.match(/if\(!area\.areaOnly&&item\.active&&age>=0&&age<30\*60000\)add\('police/g)||[]).length,2);
 assert.match(app,/Områdemarkør – ikke hendelsessted/);
});
test('a recent ended district event is clickable but unknown private events remain list-only',async()=>{
 const now=new Date().toISOString();
 const h=harness({response:{ok:true,incidents:[
 {id:'area1',category:'orden',label:'Ro og orden',area:'Rensvik',area_only:true,map_eligible:false,updated_at:now,active:false},
 {id:'area2',category:'orden',label:'Ro og orden',area:'Kristiansund',area_only:false,map_eligible:false,updated_at:now,active:false}
 ]}});
 await h.settle();
 const items=h.window.KsuPoliceStatus.localEvents().items;
 assert.equal(items[0].message,'Ro og orden · Rensvik');
 assert.equal(items[0].mapId,'area1');assert.equal(items[1].mapId,undefined);
});
