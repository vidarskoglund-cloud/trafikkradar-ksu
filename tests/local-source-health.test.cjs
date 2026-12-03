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
 const win={KsuTrafficHealth:()=>({aircraft:'available',vessels:'limited'}),KsuWeather:{weatherHealth:()=>({forecast:'available',observation:'unavailable'})}};
 const a=headline.indexOf("let sourceRenderKey="),b=headline.indexOf('function renderLocalEvents()',a);
 const render=new Function('document','window','waterCheckedAt',headline.slice(a,b)+';return renderSourceHealth')(doc,win,Date.now());
 render({available:true,partial:true},{complete:false},{available:true},{lightning:false,warnings:true});
 const states=Object.fromEntries(root.children.map(r=>[r.children[0].textContent,r.children[1].dataset.state]));
 assert.equal(root.children.length,12);
 assert.equal(states['Flytider · Avinor'],'pending');
 assert.equal(states['Hurtigbåt · Entur'],'pending');
 assert.equal(states['Politiloggen'],'limited');
 assert.equal(states['Veitrafikk · DATEX'],'limited');
 assert.equal(states['Værprognose · MET'],'available');
 assert.equal(states['Målinger · Kvernberget'],'unavailable');
 assert.equal(states['Lynobservasjoner'],'unavailable');
 assert.equal(states['Fartøy · AIS'],'limited');
 assert.match(html,/id="live-source-health"/);
 assert.match(html,/ikke garanti for full dekning/);
});
test('traffic status differentiates available, stale and render errors',()=>{
 const a=app.indexOf('window.KsuTrafficHealth=()=>'),b=app.indexOf('// Compact controls beside Leaflet',a);
 const win={};
 const doc={body:{dataset:{liveSource:'direct'}}};
 const now=Date.now();
 new Function('window','document','fiRescueLastSuccess','fiRescueLastAttempt','lastSuccessfulAisAt','lastAisRefreshError',app.slice(a,b))(win,doc,now,now,now,'');
 assert.deepEqual(win.KsuTrafficHealth(),{aircraft:'available',vessels:'available'});
 doc.body.dataset.liveSource='render-error';assert.equal(win.KsuTrafficHealth().aircraft,'limited');
 doc.body.dataset.liveSource='stale';assert.equal(win.KsuTrafficHealth().aircraft,'limited');
});

test('reported boil-water advice and red warnings recur without excluding ordinary headlines',()=>{
 const a=headline.indexOf('function chooseHeadline('),b=headline.indexOf('function cycle()',a);
 assert.ok(a>=0&&b>a);
 const choose=new Function(headline.slice(a,b)+';return chooseHeadline')();
 const water={priorityWater:true,message:'Kokeanbefaling'},red={severity:'red'},road={category:'VEGARBEID'},fly={category:'FLY'};
 const items=[red,water,road,fly];
 assert.deepEqual([0,1,2,3,4,5,6,7].map(i=>choose(items,i*12000)),[red,road,water,fly,red,road,water,fly]);
 assert.equal(choose([road,fly],12000),fly);
 assert.equal(choose([water],12000),water);
 assert.match(headline,/priorityWater:n\.incident_status==='boil_advisory_reported'/);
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
 const a=html.indexOf('/* Phase 13:'),b=html.indexOf('</style>',a);
 assert.ok(a>=0&&b>a);
 const css=html.slice(a,b);
 assert.match(css,/@media\(min-width:900px\) and \(display-mode:browser\)/);
 assert.match(css,/\.live-event-row\{padding:5px 0;gap:6px\}/);
 assert.match(css,/\.weather-primary b\{font-size:17px\}/);
 assert.doesNotMatch(css,/line-clamp|text-overflow:ellipsis/);
 assert.match(css,/\(pointer:coarse\)/);
 assert.match(css,/min-height:44px/);
});
