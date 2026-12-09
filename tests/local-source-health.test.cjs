const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../'+name),'utf8');
const weather=read('weather.js'),headline=read('traffic-headline.js'),app=read('app.js'),html=read('index.html');
test('weather availability distinguishes fresh observations, forecasts and failed or expired snapshots',()=>{
 const a=weather.indexOf('function forecastFresh('),b=weather.indexOf('function timeLabel(',a);
 const c=weather.indexOf('function observedFresh('),d=weather.indexOf('function item(',c);
 const e=weather.indexOf('let weatherSnapshot='),f=weather.indexOf('function paint(data)',e);
 const fixture=new Function(weather.slice(a,b)+weather.slice(c,d)+weather.slice(e,f)+`
 return {health:weatherHealth,set(data,at,attempted){weatherSnapshot=data;weatherCheckedAt=at;weatherAttempted=attempted;}};
 `)();
 const now=Date.now();
 assert.deepEqual(fixture.health(now),{observation:'pending',forecast:'pending'});
 fixture.set({observation:{observed_at:new Date(now-1000).toISOString()},forecast:{valid_at:new Date(now+1000).toISOString()}},now,true);
 assert.deepEqual(fixture.health(now),{observation:'available',forecast:'available'});
 assert.deepEqual(fixture.health(now+26*60000),{observation:'unavailable',forecast:'unavailable'});
 fixture.set({observation:{observed_at:new Date(now-3*3600000).toISOString()},forecast:{valid_at:new Date(now).toISOString()}},now,true);
 assert.deepEqual(fixture.health(now),{observation:'unavailable',forecast:'available'});
 fixture.set(null,0,true);
 assert.deepEqual(fixture.health(now),{observation:'unavailable',forecast:'unavailable'});
});
test('source list distinguishes partial results and unavailable data without inferring absence of events',()=>{
 const root={children:[],replaceChildren(){this.children=[];},append(x){this.children.push(x);}};
 const doc={getElementById:()=>root,createElement:()=>({children:[],dataset:{},append(...a){this.children.push(...a);}})};
 const win={KsuAisOverview:()=>({state:'limited',count:29}),KsuTrafficHealth:()=>({aircraft:'available',vessels:'limited'}),KsuWeather:{weatherHealth:()=>({forecast:'available',observation:'unavailable'})}};
 const a=headline.indexOf("let sourceRenderKey="),b=headline.indexOf('function renderLocalEvents()',a);
 const render=new Function('document','window','waterCheckedAt',headline.slice(a,b)+';return renderSourceHealth')(doc,win,Date.now());
 render({available:true,partial:true},{complete:false},{available:true},{lightning:false,warnings:true});
 const states=Object.fromEntries(root.children.map(r=>[r.children[0].textContent,r.children[1].dataset.state]));
 assert.equal(root.children.length,13);
 assert.equal(states['Strøm · Mellom'],'not-connected');
 assert.equal(states['Flytider · Avinor'],'pending');
 assert.equal(states['Hurtigbåt · Entur'],'pending');
 assert.equal(states['Politiloggen'],'limited');
 assert.equal(states['Veitrafikk · DATEX'],'limited');
 assert.equal(states['Værprognose · MET'],'available');
 assert.equal(states['Målinger · Kvernberget'],'unavailable');
 assert.equal(states['Lynobservasjoner'],'unavailable');
 assert.equal(states['Fartøy · AIS'],'limited');
 assert.match(root.children.find(r=>r.children[0].textContent==='Fartøy · AIS').children[1].textContent,/29 fartøy/);
 assert.match(html,/id="live-source-health"/);
 assert.match(html,/ikke garanti for full dekning/);
});
test('traffic status differentiates available, stale and render errors',()=>{
 const a=app.indexOf('window.KsuTrafficHealth=()=>'),b=app.indexOf('// Compact, expandable map controls.',a);
 assert.ok(a>=0&&b>a);
 const win={};
 const doc={body:{dataset:{liveSource:'direct'}}};
 const now=Date.now();
 new Function('window','document','fiRescueLastSuccess','fiRescueLastAttempt','lastSuccessfulAisAt','lastAisRefreshError',app.slice(a,b))(win,doc,now,now,now,'');
 assert.deepEqual(win.KsuTrafficHealth(),{aircraft:'available',vessels:'available'});
 doc.body.dataset.liveSource='render-error';assert.equal(win.KsuTrafficHealth().aircraft,'limited');
 doc.body.dataset.liveSource='stale';assert.equal(win.KsuTrafficHealth().aircraft,'limited');
});

test('priority safety events recur without excluding ordinary headlines',()=>{
 const a=headline.indexOf('function chooseHeadline('),b=headline.indexOf('function cycle()',a);
 assert.ok(a>=0&&b>a);
 const p=headline.indexOf('function headlinePriority('),q=headline.indexOf('function collect()',p);
 const choose=new Function(headline.slice(p,q)+headline.slice(a,b)+';return chooseHeadline')();
 const water={priorityWater:true,message:'Kokeanbefaling'},red={category:'FAREVARSEL',severity:'red'},road={category:'VEGARBEID',level:3},fly={category:'FLY',level:3};
 const items=[red,water,road,fly];
 assert.deepEqual([0,1,2,3,4,5,6,7].map(i=>choose(items,i*12000)),[red,water,red,road,water,red,water,fly]);
 assert.equal(choose([road,fly],12000),fly);
 assert.equal(choose([water],12000),water);
 assert.match(headline,/priorityWater:!\['boil_advisory_lifted_reported','supply_restored_reported'\]\.includes/);
 const urgent=[{priorityResponse:true},{category:'POLITILOGGEN',state:'active'},{category:'LYN OG TORDEN'},{priorityPower:true}];
 assert.equal(choose([...urgent,road],0),urgent[0]);
 assert.equal(choose([...urgent,road],12000),urgent[1]);
 assert.equal(choose([...urgent,road],24000),urgent[2]);
 assert.equal(choose([...urgent,road],48000),urgent[3]);
 assert.match(headline,/show\(chooseHeadline\(items,now\)\)/);
});
test('footer sources are accessible in a native disclosure and map attribution stays visible',()=>{
 const footer=html.slice(html.indexOf('<footer aria-label='),html.indexOf('</footer>'));
 const sources=footer.match(/<details class="live-footer-sources"><summary>Datakilder og kreditering<\/summary>([\s\S]*?)<\/details>/);
 assert.ok(sources);
 for(const name of ['adsb.fi','Kystverket AIS','Meteorologisk institutt','Politiloggen','Leaflet','Open-Meteo'])assert.ok(sources[1].includes(name),name);
 const visible=footer.slice(footer.indexOf('</details>'));
 assert.match(visible,/openstreetmap\.org\/copyright/);
 assert.match(visible,/href="admin.html"/);
 assert.match(visible,/class="atc-link"/);
 assert.match(html,/\.live-footer-sources summary:focus-visible/);
});
test('desktop compact overview preserves readable event and weather contents',()=>{
 const a=html.indexOf('/* Phase 13:'),b=html.indexOf('/* Phase 15:',a);
 assert.ok(a>=0&&b>a);
 const css=html.slice(a,b);
 assert.match(css,/@media\(min-width:900px\) and \(display-mode:browser\)/);
 assert.match(css,/\.live-event-row\{padding:5px 0;gap:6px\}/);
 assert.match(css,/\.weather-primary b\{font-size:17px\}/);
 assert.doesNotMatch(css,/line-clamp|text-overflow:ellipsis/);
 assert.match(css,/\(pointer:coarse\)/);
 assert.match(css,/min-height:44px/);
});

test('compact overview never hides a priority safety event and supports expansion',()=>{
 const a=headline.indexOf('function headlinePriority('),b=headline.indexOf('function collect()',a);
 const c=headline.indexOf('function visibleLocalEvents('),d=headline.indexOf('function renderLocalEvents()',c);
 assert.ok(a>=0&&b>a&&c>=0&&d>c);
 const pick=new Function(headline.slice(a,b)+headline.slice(c,d)+';return visibleLocalEvents')();
 const urgent=[{priorityResponse:true},{category:'LYN OG TORDEN'},{priorityWater:true}];
 const roads=[{level:3,category:'VEGARBEID'},{level:3,category:'TRAFIKKMELDING'}];
 assert.deepEqual(pick([...roads,...urgent],false,2),urgent);
 assert.deepEqual(pick([urgent[0],...roads],false,2),[urgent[0],roads[0]]);
 assert.deepEqual(pick([...roads,...urgent],true,2),[...roads,...urgent]);
 assert.match(headline,/compact\?2:4/);
 assert.match(headline,/Meldingsdetaljer/);
 assert.match(html,/<summary id="local-source-summary">/);
});
test('one-screen desktop layout keeps expandable weather and prioritized object visible',()=>{
 const a=html.indexOf('/* Phase 15:'),b=html.indexOf('/* Phase 15 follow-up:',a);
 assert.ok(a>=0&&b>a);
 const css=html.slice(a,b);
 assert.match(css,/#immersive-sheet-content\{order:-3\}/);
 assert.match(css,/\.weather-side\{order:-2\}/);
 assert.match(css,/\.live-schedule-group\{order:-1/);
 assert.match(weather,/details\.className='weather-overview-details'/);
 assert.match(weather,/if\(compact\)compactWeatherOverview\(root,data,expanded\)/);
 assert.match(weather,/details\.open=expanded/);
 assert.match(weather,/Ingen fersk METAR/);
 assert.doesNotMatch(css,/overflow:hidden|line-clamp/);
});

test('normal AIS counts are in source details, not in main overview; stale and unavailable states remain visible',()=>{
 const a=app.indexOf('function aisOverview('),b=app.indexOf('function syncAisOverview()',a);
 assert.ok(a>=0&&b>a);
 const setup=new Function('lastSuccessfulAisAt','lastAisRefreshError','vessels',app.slice(a,b)+';return aisOverview');
 const now=Date.now(),list=[{},{}];
 assert.deepEqual(setup(now,'',list)(now),{state:'available',count:2,message:'AIS fra Kystverket · data mottatt'});
 assert.equal(setup(now,'',[])(now).count,0);
 assert.equal(setup(now-120000,'',list)(now).state,'limited');
 assert.equal(setup(now,'error',list)(now).state,'limited');
 assert.equal(setup(now-610000,'error',list)(now).count,null);
 assert.equal(setup(now-610000,'error',list)(now).state,'unavailable');
 assert.equal(setup(0,'',[])(now).state,'pending');
 assert.match(html,/#vessel-live-status\[data-state="available"\]\{display:none!important\}/);
 assert.match(html,/grid-template-areas:"map stats" "map aircraft" "settings settings"/);
 assert.match(app,/map\.invalidateSize\(\{pan:false\}\)/);
});

test('weather summary keeps measured and forecast values separate, with gusts and explicit unavailable status',()=>{
 const a=weather.indexOf('function format('),b=weather.indexOf('function item(',a);
 const c=weather.indexOf('function compactWeatherRows('),d=weather.indexOf('function compactWeatherOverview(',c);
 assert.ok(a>=0&&b>a&&c>=0&&d>c);
 const rows=new Function(weather.slice(a,b)+weather.slice(c,d)+';return compactWeatherRows')();
 const now=Date.parse('2026-12-03T11:00:00Z');
 const data={forecast:{valid_at:new Date(now).toISOString(),temperature_c:8.2,wind_mps:10.3,gust_mps:null},observation:{observed_at:new Date(now-60000).toISOString(),temperature_c:8,wind_mps:11.8,gust_mps:17}};
 const result=rows(data,now);
 assert.equal(result[0].title,'Sentrum · prognose');
 assert.equal(result[0].temperature,'8.2 °C');assert.equal(result[0].wind,'10.3 m/s');assert.equal(result[0].gust,'');
 assert.equal(result[1].title,'Kvernberget · målt');
 assert.equal(result[1].temperature,'8.0 °C');assert.equal(result[1].gust,'17.0 m/s');
 assert.equal(rows(data,now+3*3600000)[1].fresh,false);
 assert.ok(rows(null,now).every(x=>!x.fresh&&x.temperature==='–'&&x.gust===''));
 assert.match(weather,/row\.fresh\?row\.temperature\+' · '\+row\.wind:'Ikke tilgjengelig'/);
 assert.match(weather,/details\.append\(summary,\.\.\.cards\)/);
 assert.match(html,/\.weather-overview-details summary:focus-visible/);
});

test('settings open a native modal outside the map grid and preserve every existing control',()=>{
 const dialog=html.match(/<dialog id="map-settings-panel"[^>]*>([\s\S]*?)<\/dialog>/);
 assert.ok(dialog);
 assert.ok(html.indexOf('</main>')<dialog.index);
 assert.match(html,/<button type="button" class="live-settings-link" aria-haspopup="dialog" aria-controls="map-settings-panel">/);
 for(const id of ['notify','proximity-sound','map-layer-aircraft','map-layer-vessels','map-layer-cameras','map-layer-aquaculture','map-layer-traffic','map-layer-police','map-layer-thunder','map-layer-water','photo-identify']){
  assert.ok(dialog[1].includes('id="'+id+'"'),id);
  assert.equal(html.split('id="'+id+'"').length,2,id+' is unique');
 }
 assert.equal((dialog[1].match(/<form method="dialog">/g)||[]).length,2);
 assert.match(html,/\.map-settings-dialog::backdrop/);
 assert.match(html,/\.map-settings-body\{[^}]*overflow-y:auto/);
 assert.match(html,/grid-template-areas:"map stats" "map aircraft"\}/);
 const begin=html.indexOf("  const panel=document.getElementById('map-settings-panel');");
 const end=html.indexOf(' })();',begin);
 assert.ok(begin>=0&&end>begin);
 const handlers={};let opened=0,focused=0;
 const panel={open:false,showModal(){this.open=true;opened++;},addEventListener(k,fn){handlers[k]=fn;}};
 const trigger={addEventListener(k,fn){handlers[k]=fn;},focus(){focused++;}};
 new Function('document',html.slice(begin,end))({getElementById:()=>panel,querySelector:()=>trigger});
 handlers.click();handlers.click();assert.equal(opened,1);
 handlers.close();assert.equal(focused,1);
});

test('desktop and ordinary mobile combine object and timetable, restoring card in fullscreen',()=>{
 assert.match(html,/<div id="desktop-aircraft-target"><\/div><div id="avinor-list-side"/);
 assert.match(html,/<div id="desktop-vessel-target"><\/div><div class="traffic-timetable-label">Hurtigbåt<\/div><div id="speedboat-list-side"/);
 const a=html.indexOf("  const home=document.getElementById('immersive-sheet-content');"),b=html.indexOf(' })();',a);
 assert.ok(a>=0&&b>a);
 const target={dataset:{},parentElement:null};
 const make=()=>({append(node){node.parentElement=this;}});
 const home=make(),air=make(),sea=make();home.querySelector=()=>target;target.parentElement=home;
 const media={matches:true,addEventListener(k,fn){this.change=fn;}},classes=new Set();
 const doc={body:{classList:{contains:key=>classes.has(key)}},fullscreenElement:null,
 getElementById:id=>({'immersive-sheet-content':home,'desktop-aircraft-target':air,'desktop-vessel-target':sea,'type-info':{dataset:{photoIdentity:'aircraft:test'}}})[id],addEventListener(){}};
 const win={matchMedia:()=>media};
 let changeClass;class Observer{constructor(fn){changeClass=fn;}observe(){}}
 new Function('document','window','MutationObserver',html.slice(a,b))(doc,win,Observer);
 assert.equal(target.parentElement,air);
 win.KsuPlaceTrafficCard('vessel');assert.equal(target.parentElement,sea);
 media.matches=false;media.change();assert.equal(target.parentElement,home);
 media.matches=true;media.change();assert.equal(target.parentElement,sea);
 classes.add('radar-immersive');changeClass();assert.equal(target.parentElement,home);
 classes.clear();changeClass();assert.equal(target.parentElement,sea);
 win.KsuPlaceTrafficCard('none');assert.equal(target.dataset.kind,'none');
 assert.match(app,/window\.KsuPlaceTrafficCard\?\.\(vessel\?'vessel':p\?'aircraft':'none'\)/);
 assert.match(html,/\.live-schedule-heading\{display:none\}/);
});

test('only unavailable critical connected sources raise a compact warning',()=>{
 const a=headline.indexOf('function criticalSourceGaps('),b=headline.indexOf('function renderSourceHealth(',a);
 assert.ok(a>=0&&b>a);
 const gaps=new Function(headline.slice(a,b)+';return criticalSourceGaps')();
 assert.deepEqual(gaps([['Politiloggen','unavailable'],['Vannmeldinger','available'],['Lynobservasjoner','unavailable'],['Tordenvarsler','available'],['Strøm · Mellom','not-connected'],['Veitrafikk · DATEX','limited']]),['Politiloggen','Lynobservasjoner']);
 assert.deepEqual(gaps([['Politiloggen','limited'],['Vannmeldinger','available'],['Strøm · Mellom','not-connected']]),[]);
 const local=html.match(/<section id="local-events"[\s\S]*?<\/section>/)[0];
 assert.match(local,/<div class="local-events-heading"><h2[^>]*>Lokale hendelser<\/h2><button id="local-events-more"/);
 assert.doesNotMatch(local,/id="local-source-details"|id="live-source-health"/);
 const dialog=html.match(/<dialog id="map-settings-panel"[\s\S]*?<\/dialog>/)[0];
 assert.match(dialog,/id="local-source-details"/);
 assert.match(dialog,/id="live-source-health"/);
 assert.match(html,/id="source-warning" type="button" hidden/);
 assert.match(headline,/warning\.hidden=!gaps\.length/);
 assert.match(html,/details\.open=true;\s*details\.querySelector\('summary'\)\?\.focus/);
});

test('inline map action shares event heading, appears only for known locations and retains accessible action descriptions',()=>{
 const a=headline.indexOf(' for(const [index,x] of shown.entries())'),b=headline.indexOf(' if(!shown.length)',a);
 assert.ok(a>=0&&b>a);
 function element(tag){return {tag,children:[],dataset:{},attributes:{},append(...nodes){this.children.push(...nodes)},setAttribute(k,v){this.attributes[k]=v},addEventListener(k,fn){this[k]=fn}};}
 const doc={createElement:element},list=element('list'),calls=[];
 const items=[{category:'VANN OG AVLØP',message:'Vannmelding',mapSource:'water',mapId:'w1'},{category:'FAREVARSEL',message:'Farevarsel',mapSource:'warning',mapId:'a1'},{category:'VEGARBEID',message:'Ukjent sted'}];
 const win={matchMedia:()=>({matches:false}),KsuLocalEventMap:{show(...args){calls.push(args);return args[0]==='water'}}};
 new Function('document','window','shown','mapAvailable','localList','compact','headlinePriority',headline.slice(a,b))(doc,win,items,[true,true,false],list,false,()=>0);
 const line=list.children[0].children[1].children[1],button=line.children[1];
 assert.equal(line.className,'live-event-title-line');
 assert.equal(button.tag,'button');assert.equal(button.textContent,'Kart');
 assert.equal(button.attributes['aria-label'],'Vis på kart: Vannmelding');
 button.click();assert.deepEqual(calls,[['water','w1']]);
 const warning=list.children[1].children[1].children[1].children[1];
 assert.equal(warning.attributes['aria-label'],'Vis varselområde: Farevarsel');
 warning.click();assert.equal(warning.disabled,true);assert.equal(warning.title,'Sted ikke tilgjengelig');
 assert.equal(list.children[2].children[1].children[1].children.length,1);
 assert.match(html,/\.live-event-title-line\{display:flex/);
 assert.match(html,/\.live-event-locate\{[^}]*min-height:24px/);
 assert.match(html,/@media\(pointer:coarse\)\{\.live-event-locate\{min-height:44px\}/);
});

test('automatic aircraft details stop at 50 NM while explicit manual selection remains available',()=>{
 const a=app.indexOf('function automaticAircraftDetailEligible('),b=app.indexOf('function render(autoFit=false)',a);
 assert.ok(a>=0&&b>a);
 const choose=new Function('ksuDistanceNm','planeKey','smartPlaneIdentity','MAX_AIRCRAFT_FOCUS_NM',app.slice(a,b)+';return chooseAircraftDetail')(p=>p.d,p=>p.hex,p=>'fly:'+p.hex,50);
 const far={hex:'fin7',d:74.6},near={hex:'wf',d:12},edge={hex:'edge',d:50},lost={hex:'lost',d:1,signalLost:true};
 assert.equal(choose([far],far,'fly:fin7','',100,0),null);
 assert.equal(choose([far,edge],far,'','',100,0),edge);
 assert.equal(choose([far,near],far,'fly:fin7','',100,0),near);
 assert.equal(choose([far,near],near,'fly:wf','fin7',100,200),far);
 assert.equal(choose([far,near],far,'','fin7',200,200),near);
 assert.equal(choose([lost],lost,'fly:lost','lost',100,200),null);
 assert.match(app,/manualAircraftKey=planeKey\(p\)/);
 assert.match(app,/const shown=chooseAircraftDetail\(/);
});
test('header diagnostics and tracking status occupy separate bounded rows',()=>{
 const a=html.indexOf('/* Keep settings, source warning and tracking status');
 const css=html.slice(a,html.indexOf('</style>',a));
 assert.match(css,/grid-template-rows:auto auto/);
 assert.match(css,/\.source-warning-wrap\{grid-column:1;grid-row:1/);
 assert.match(css,/#status\{grid-column:1\/-1;grid-row:2/);
 assert.match(css,/max-height:100%;overflow:hidden/);
});

test('desktop sections have consistent headings without nested vessel frames',()=>{
 assert.match(html,/<h3 class="traffic-section-heading">Flytrafikk <small>Kvernberget/);
 assert.match(html,/<h3 class="traffic-section-heading">Sjøtrafikk <small>Kristiansund/);
 assert.match(html,/<h3 class="traffic-section-heading">Vær <small>Kristiansund/);
 const css=html.slice(html.indexOf('/* Consistent desktop traffic sections'),html.lastIndexOf('</style>'));
 assert.match(css,/\.vessel-detail\{border:0;background:transparent/);
 assert.match(css,/\[data-ais-freshness="fresh"\]\{display:none\}/);
 assert.match(css,/\[data-ais-freshness="unknown"\]\{color:/);
 assert.match(app,/Nærmer seg havneområdet · anløp ikke bekreftet/);
});

test('notification toggle stops local alerts and unsubscribes background push, persists and re-enables separately from sound',async()=>{
 const a=app.indexOf('const NOTIFICATION_PREF_KEY='),b=app.indexOf('async function requestNotifications()',a);
 assert.ok(a>=0&&b>a);
 const values=new Map(),button={setAttribute(k,v){this[k]=v}},note={setAttribute(k,v){this[k]=v}};
 let subscription,stopped=0,closed=0,fail=false;
 const reg={pushManager:{getSubscription:async()=>subscription},getNotifications:async()=>[{close(){closed++}}]};
 subscription={unsubscribe:async()=>{if(fail)throw Error('test');stopped++;subscription=null;return true;}};
 const make=new Function('window','Notification','navigator','localStorage','$',app.slice(a,b)+
  'async function requestNotifications(){setNotificationPreference(true);notificationStopFailed=false;} return {notificationsEnabled,toggleNotifications,renderNotificationButton};');
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
 const permission={permission:'granted'},win={Notification:permission},nav={serviceWorker:{getRegistration:async()=>reg}};
 const api=make(win,permission,nav,storage,k=>k==='notify'?button:note);
 api.renderNotificationButton();assert.equal(button.textContent,'Varsling: på');
 await api.toggleNotifications();assert.equal(api.notificationsEnabled(),false);assert.equal(stopped,1);assert.equal(closed,1);
 assert.equal(button.textContent,'Varsling: av');
 const reopened=make(win,permission,nav,storage,k=>k==='notify'?button:note);
 assert.equal(reopened.notificationsEnabled(),false);
 await reopened.toggleNotifications();assert.equal(reopened.notificationsEnabled(),true);
 fail=true;subscription={unsubscribe:async()=>{throw Error('test')}};
 await reopened.toggleNotifications();assert.equal(reopened.notificationsEnabled(),false);assert.match(button.textContent,/prøv stopp igjen/);assert.equal(note['data-warning'],'true');
 subscription=null;await reopened.toggleNotifications();assert.equal(button.textContent,'Varsling: av');assert.equal(note['data-warning'],'false');
 assert.doesNotMatch(app,/function check50NmNotifications/);
 assert.doesNotMatch(app,/function notifyAircraft/);
 assert.match(app,/function proximityCrossings/);
 assert.match(html,/id="notify" type="button" aria-pressed="false"/);
 assert.match(html,/id="proximity-sound"/);
});

test('ordinary mobile reuses one traffic overview with map first and no redundant navigation',()=>{
 const a=html.indexOf('/* Mobile Live overview:'),b=html.indexOf('</style>',a);
 assert.ok(a>=0&&b>a);
 const css=html.slice(a,b);
 assert.match(css,/@media\(max-width:899px\) and \(display-mode:browser\)/);
 assert.match(css,/main>#stats\{order:-2/);
 assert.match(css,/main>#map\{order:0;height:54svh/);
 assert.doesNotMatch(html,/<nav class="mobile-quick-nav"/);
 assert.match(css,/main>\.local-events-overview\{order:2/);
 assert.match(css,/main>\.nearest-panel\{order:3;display:flex!important/);
 assert.match(css,/main>#mobile-departures,[\s\S]*?main>#mobile-weather,[\s\S]*?\.road-status-side\{display:none!important\}/);
 assert.match(css,/\.map-settings-dialog\{width:calc\(100% - 16px\)/);
 for(const id of ['map','local-events','air-traffic-section','sea-traffic-section','weather-section']){
  assert.equal(html.split('id="'+id+'"').length,2,id+' unique');
 }
 assert.match(html,/matchMedia\('\(min-width:900px\) and \(min-height:640px\) and \(display-mode:browser\), \(max-width:899px\) and \(display-mode:browser\), \(min-width:900px\) and \(min-height:640px\) and \(display-mode:standalone\), \(max-width:899px\) and \(display-mode:standalone\)'\)/);
 assert.match(app,/const desktopSidebar=window\.matchMedia\('\(min-width:900px\), \(max-width:899px\) and \(display-mode:browser\), \(max-width:899px\) and \(display-mode:standalone\)'\)/);
 assert.match(headline,/const compact=window\.matchMedia\('\(display-mode:browser\), \(display-mode:standalone\)'\)/);
 assert.match(headline,/const defaultRows=visibleLocalEvents\(items,false,compact\?2:4\)/);
 assert.match(html,/id="mobile-radar-toggle"/);
});

test('shared settings preserve switches, touch targets, warnings and keyboard focus on PC and mobile',()=>{
 const a=html.indexOf('/* Compact mobile settings:'),b=html.indexOf('</style>',a);
 assert.ok(a>=0&&b>a);
 const css=html.slice(a,b);
 assert.match(css,/\.settings-toggle\{[^}]*min-height:44px/);
 assert.match(css,/\.settings-toggle\[aria-pressed="true"\]::after/);
 assert.ok(css.indexOf('.settings-toggle[aria-pressed="true"]')<css.indexOf('@media(max-width:899px)'));
 assert.match(css,/@media\(min-width:900px\)\{\s*\.map-settings-dialog \.settings-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/\.map-layer-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/\.map-layer-grid label\{[^}]*min-height:44px/);
 assert.match(css,/#notification-note:not\(\[data-warning="true"\]\):not\(\[data-help="true"\]\)/);
 assert.match(css,/#notification-note\[data-warning="true"\]\{color:/);
 assert.match(html,/id="map-settings-title" tabindex="-1" autofocus/);
 assert.match(html,/\.map-settings-dialog :focus-visible\{outline:2px/);
 assert.match(html,/<details class="settings-advanced"><summary>Avanserte funksjoner<\/summary>[\s\S]*?id="sound-note"/);
 const dialog=html.match(/<dialog id="map-settings-panel"[\s\S]*?<\/dialog>/)[0];
 for(const id of ['notify','proximity-sound','local-source-details','photo-identify','thunder-feed-status','live-source-health']){
  assert.equal(dialog.split('id="'+id+'"').length,2,id+' remains unique');
 }
 assert.match(app,/note\.setAttribute\('data-warning',String\(notificationStopFailed\)\)/);
});

test('iOS browser notification switch guides installation without permission or blocking alert',async()=>{
 const a=app.indexOf('const NOTIFICATION_PREF_KEY='),b=app.indexOf('// Flight alerts are sent by the server only.',a);
 assert.ok(a>=0&&b>a);
 const make=new Function('window','navigator','Notification','localStorage','$','alert','subscribeBackgroundPush',app.slice(a,b)+';return {renderNotificationButton,requestNotifications,notificationNeedsInstallation};');
 for(const ua of ['Mozilla/5.0 (iPhone) EdgiOS/143.0','Mozilla/5.0 (Macintosh)']){
  let clicked=0,requested=0;
  const button={setAttribute(k,v){this[k]=v}},note={setAttribute(k,v){this[k]=v}};
  const nav={userAgent:ua,maxTouchPoints:5,standalone:false};
  const permission={permission:'default',requestPermission:async()=>{requested++;return 'denied'}};
  const win={Notification:permission,matchMedia:()=>({matches:false})};
  const nodes={notify:button,'notification-note':note,'pwa-install-button':{click(){clicked++}}};
  const api=make(win,nav,permission,{getItem:()=>null,setItem:()=>{}},k=>nodes[k],()=>{throw Error('unexpected alert')},async()=>false);
  api.renderNotificationButton();
  assert.equal(note['data-help'],'true');
  assert.match(note.textContent,/Kristiansund Live.*Nærhetslyd/);
  await api.requestNotifications();
  assert.equal(clicked,1);assert.equal(requested,0);
  nav.standalone=true;
  api.renderNotificationButton();
  assert.equal(note['data-help'],'false');
  await api.requestNotifications();
  assert.equal(requested,1);
 }
});

test('every browser layout rule also matches installed standalone mode without changing fullscreen rules',()=>{
 const media=[...html.matchAll(/@media\s*([^{\n]+)\{/g)].map(m=>m[1].trim());
 const browser=media.filter(q=>q.includes('(display-mode:browser)'));
 assert.ok(browser.length>=30);
 for(const q of browser){
  const parts=q.split(',').map(x=>x.trim());
  for(const part of parts.filter(x=>x.includes('(display-mode:browser)'))){
   assert.ok(parts.includes(part.replace('(display-mode:browser)','(display-mode:standalone)')),q);
  }
 }
 assert.ok(media.some(q=>q.includes('(display-mode:fullscreen)')&&!q.includes('(display-mode:standalone)')));
 assert.match(html,/traffic-headline\.js\?v=\d+/);
});

test('grouped flight card suppresses its redundant heading without changing immersive card',()=>{
 assert.match(html,/#desktop-aircraft-target #aircraft-panel-title\{display:none\}/);
 assert.match(html,/<h3 class="traffic-section-heading">Flytrafikk <small>Kvernberget<\/small><\/h3><div id="desktop-aircraft-target">/);
 assert.match(html,/<div id="immersive-sheet-content"><div class="mobile-target-card"><h2 id="aircraft-panel-title">/);
 assert.doesNotMatch(html,/(?:^|\n)\s*#aircraft-panel-title\{display:none/);
});
