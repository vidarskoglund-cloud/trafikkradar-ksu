const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const worker=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const weather=fs.readFileSync(path.join(__dirname,'../weather.js'),'utf8');
const start=worker.indexOf('function validatedWeatherAlertGeometry(');
const end=worker.indexOf('export default',start);
assert.ok(start>=0&&end>start);
const validate=new Function(worker.slice(start,end)+';return validatedWeatherAlertGeometry')();
const ring=[[7.5,63],[8,63],[8,63.4],[7.5,63]];
const geometry={type:'Polygon',coordinates:[ring]};
test('MET geometry keeps original polygons and multipolygons',()=>{
 assert.deepEqual(validate(geometry),geometry);
 const multi={type:'MultiPolygon',coordinates:[[ring],[ring]]};
 assert.deepEqual(validate(multi),multi);
});
test('invalid, open, oversized and non-area geometry cannot create a map area',()=>{
 for(const g of [null,{type:'Point',coordinates:[7,63]},{type:'Polygon',coordinates:[[[7,63],[8,63],[8,64],[7,64]]]},{type:'Polygon',coordinates:[[[7,93],[8,63],[8,64],[7,93]]]},{type:'Polygon',coordinates:[Array.from({length:50001},()=>[7,63])]}]){
  assert.equal(validate(g),null);
 }
});
function fixture(){
 const now=Date.now(),rows=[{id:'w1',level:'orange',title:'Vind',area:'Testområde',start:new Date(now-1000).toISOString(),end:new Date(now+60000).toISOString(),geometry}];
 const makeGroup=()=>({layers:[],getLayers(){return this.layers;},clearLayers(){this.layers=[];}});
 const thunderLayer=makeGroup(),weatherAlertLayer=makeGroup();
 const window={KsuWeather:{mapAlerts:()=>rows}};
 const L={geoJSON:(feature,options)=>({feature,options,getBounds:()=>({isValid:()=>true}),bindPopup(){return this;},addTo(group){group.layers.push(this);return this;}})};
 const document={createElement:()=>({textContent:'',append(){}})};
 const a=app.indexOf('let weatherAlertRenderKey='),b=app.indexOf('function drawThunder(){',a);
 assert.ok(a>=0&&b>a);
 new Function('window','L','document','thunderLayer','weatherAlertLayer','setInterval',app.slice(a,b))(window,L,document,thunderLayer,weatherAlertLayer,()=>{});
 return {rows,thunderLayer,weatherAlertLayer,api:window.KsuWeatherMap};
}
test('official warning is selectable by exact ID and duplicate thunder polygon is suppressed',()=>{
 const f=fixture();f.api.refresh();
 assert.equal(f.weatherAlertLayer.layers.length,1);
 assert.deepEqual(f.api.find('w1').feature.geometry,geometry);
 assert.equal(f.api.find('unknown'),null);
 f.thunderLayer.layers.push({options:{localEventKind:'warning',localEventId:'w1'}});
 f.api.refresh();assert.equal(f.weatherAlertLayer.layers.length,0);
 f.thunderLayer.clearLayers();f.api.refresh();assert.equal(f.weatherAlertLayer.layers.length,1);
});
test('expired or geometry-free warnings cannot create selectable area',()=>{
 const f=fixture();f.api.refresh();f.rows[0].end=new Date(Date.now()-1000).toISOString();
 assert.equal(f.api.find('w1'),null);f.api.refresh();assert.equal(f.weatherAlertLayer.layers.length,0);
 f.rows[0].end=new Date(Date.now()+60000).toISOString();f.rows[0].geometry=null;
 f.api.refresh();assert.equal(f.api.find('w1'),null);
 assert.match(weather,/mapAlerts/);
 assert.match(weather,/localAlerts/);
});
