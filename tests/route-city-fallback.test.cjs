const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../map/route-city-fallback.js'),'utf8');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const worker=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
const ctx=vm.createContext({Number,String,Array,Math,Set});
vm.runInContext(source,ctx);
const airport={city:'Helsinki',country_code:'FI'};
const payload={results:[{name:'Helsinki',country_code:'FI',latitude:60.1699,longitude:24.9384}]};
test('verified city may be used as approximate geographic context',()=>{
 const p=ctx.routeCityCandidate(airport,payload);
 assert.deepEqual(Array.from(p),[60.1699,24.9384]);
});
test('never silently geocode a similarly named city in another country',()=>{
 assert.equal(ctx.routeCityCandidate(airport,{results:[{name:'Helsinki',country_code:'US',latitude:40,longitude:-80}]}),null);
 assert.equal(ctx.routeCityCandidate({city:'Paris'},{results:[
  {name:'Paris',country_code:'FR',latitude:48.85,longitude:2.35},
  {name:'Paris',country_code:'US',latitude:33.66,longitude:-95.5}]}),null);
});
test('reject nonmatching, invalid, and unnamed places',()=>{
 assert.equal(ctx.routeCityCandidate({city:'Kristiansund'}, {results:[{name:'Kristiansand',latitude:58.1,longitude:8}]}),null);
 assert.equal(ctx.routeCityCandidate({city:'Helsinki'}, {results:[{name:'Helsinki',latitude:999,longitude:10}]}),null);
 assert.equal(ctx.routeCityCandidate({},payload),null);
});
test('airport position remains preferred; city estimates always visibly labelled',()=>{
 assert.match(app,/const exact=airportCoords\(airport\)/);
 assert.match(app,/if\(exact\)return \{point:exact,approximate:false/);
 assert.match(app,/Omtrentlig byområde:/);
 assert.match(app,/if\(!fromResult\|\|!toResult\|\|!mapTrafficLayerEnabled\('aircraft'\)\)return/);
 assert.match(app,/overflightIntroPending\.add\(key\)/);
 assert.match(html,/route-city-fallback\.js\?v=1/);
 assert.ok(html.indexOf('route-city-fallback.js?v=1')<html.search(/src="app\.js\?v=[^"]+"/));
 assert.match(worker,/country_code: ap\.country_code \|\| ap\.country_iso_code \|\|/);
});
test('geocoding is free, cacheable and respects map manual override',()=>{
 assert.match(app,/geocoding-api\.open-meteo\.com\/v1\/search/);
 assert.match(app,/overflightCityLookups\.set\(key,lookup\)/);
 assert.match(app,/Date\.now\(\)<manualMapUntil/);
 assert.match(worker,/FLIGHTAWARE_MONTHLY_BUDGET_USD = 4\.50/);
});

test('confirmed code-only FIN19 HEL to DFW renders endpoints without _airports',()=>{
 assert.match(app,/function routeAirportPair\(p\)/);
 assert.match(app,/KNOWN_ROUTE_AIRPORTS/);
 assert.match(app,/HEL:\[60\.3172,24\.9633\]/);
 assert.match(app,/DFW:\[32\.8998,-97\.0403\]/);
 assert.match(app,/routeAirportEndpoint\(a\)\|\|overflightRoutePoint\(a\)/);
});
test('route drawing preserves manual zoom and avoids stale async endpoints',()=>{
 assert.match(app,/selectedRouteRevision/);
 assert.match(app,/revision!==selectedRouteRevision/);
 assert.match(app,/planeKey\(selected\)!==flightIdentity/);
 assert.match(app,/routeLayer\.clearLayers\(\)/);
 assert.match(app,/dashArray:'7 8'/);
 assert.match(app,/Omtrentlig byområde:/);
});

test('KSU and ENKB always use Kvernberget, including wrong provider coordinates and code-only endpoints',async()=>{
 const start=app.indexOf('function airportCoords(a){');
 const end=app.indexOf('// Missing airport coordinates',start);
 const routeStart=app.indexOf('async function overflightRoutePoint(airport){');
 const routeEnd=app.indexOf('async function showOverflightRouteIntro',routeStart);
 const resolve=new Function('mapAreas','airportLabel','fetch',app.slice(start,end)+app.slice(routeStart,routeEnd)+';return {airportCoords,overflightRoutePoint};')({airport:{lat:63.1118,lon:7.8245}},()=> 'KSU',()=>{throw Error('KSU must never be geocoded by city');});
 for(const a of [{iata:'KSU',lat:63.1103,lon:7.7279},{icao:'ENKB',city:'Kristiansund'},{code:'ksu'},{iata:'',icao:'enkb',latitude:0,longitude:0}]){
  assert.deepEqual(resolve.airportCoords(a),[63.1118,7.8245]);
  assert.deepEqual(await resolve.overflightRoutePoint(a),{point:[63.1118,7.8245],approximate:false,label:'KSU'});
 }
 assert.deepEqual(resolve.airportCoords({iata:'OSL',lat:60.1939,lon:11.1004}),[60.1939,11.1004]);
 assert.match(app,/let home=L\.marker\(\[mapAreas\.airport\.lat,mapAreas\.airport\.lon\]/);
 assert.match(app,/home\.setLatLng\(\[mapAreas\.airport\.lat,mapAreas\.airport\.lon\]\)/);
});

 test('neutral Sentrum marker uses city coordinates and only appears at zoom 10–15',()=>{
 const a=app.indexOf('const cityReferenceMarker='),b=app.indexOf('function updateHomeAirportMarker',a);
 assert.ok(a>=0&&b>a);
 let zoom=9,visible=false,point,options;
 const map={getZoom:()=>zoom,hasLayer:()=>visible,removeLayer:()=>{visible=false;}};
 const L={divIcon:x=>x,marker:(p,o)=>{point=p;options=o;return {addTo(){visible=true;}};}};
 const update=new Function('L','map','mapAreas',app.slice(a,b)+';return updateCityReferenceMarker;')(L,map,{city:{lat:63.1103,lon:7.7279},airport:{lat:63.1118,lon:7.8245}});
 assert.deepEqual(point,[63.1103,7.7279]);
 assert.equal(options.interactive,false);
 assert.match(options.icon.html,/>Sentrum</);
 for(const [z,wanted] of [[9,false],[10,true],[13,true],[15,true],[16,false],[12,true],[8,false]]){zoom=z;update();assert.equal(visible,wanted);}
 assert.match(app,/function updateHomeAirportMarker\(\)\{\s*updateCityReferenceMarker\(\)/);
 assert.match(html,/\.city-reference-marker\{/);
});
