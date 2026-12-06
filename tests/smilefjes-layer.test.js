const assert=require('node:assert/strict');
const test=require('node:test');
const {parse,groupPlaces,grades,create,verifiedViolations,clusterPlaces}=require('../map/smilefjes-layer.js');
const place={id:'a',municipality:'1505',name:'Teststed',address:'Testgate 1',lat:63.11,lon:7.73,grade:0,inspectionDate:'2026-11-17'};
function dataset(places=[place]){return {schemaVersion:1,source:'Mattilsynet',municipality:'1505',candidateCount:places.length,mappedCount:places.length,omittedCount:0,places};}
test('grade mapping',()=>assert.deepEqual(grades.map(g=>g.face),['smile','smile','neutral','sad']));
test('valid data and shared address grouping',()=>{const d=dataset([place,{...place,id:'b',grade:2},{...place,id:'c',lat:63.12}]);assert.equal(parse(d),d);assert.deepEqual(groupPlaces(d).map(g=>g.length),[2,1]);});
test('reject invalid source and inconsistent counts',()=>{assert.throws(()=>parse({...dataset(),source:'unknown'}));assert.throws(()=>parse({...dataset(),mappedCount:0}));});
test('reject duplicate ids, wrong municipality, invalid grade, location and date',()=>{assert.throws(()=>parse(dataset([place,place])));for(const patch of [{municipality:'1506'},{grade:4},{lat:NaN},{lon:0},{inspectionDate:'2026-02-30'},{name:''}])assert.throws(()=>parse(dataset([{...place,...patch}])));});
test('layer disabled initially and no map movement',()=>{const layers=new Set();let requests=0;const map={hasLayer:x=>layers.has(x),removeLayer:x=>layers.delete(x)};const L={layerGroup:()=>({addTo:()=>layers.add('layer')})};const input={checked:true,addEventListener:()=>{}};const old=global.fetch;global.fetch=()=>{requests++;throw Error('unexpected request');};try{create(L,map,input,{textContent:''});assert.equal(input.checked,false);assert.equal(layers.size,0);assert.equal(requests,0);}finally{global.fetch=old;}});

test('official violation themes must agree with the overall inspection grade',()=>{
  const themes=[{name:'Lokaler og utstyr',grade:1}];
  assert.deepEqual(verifiedViolations({...place,grade:1,violationThemes:themes},'violationThemes'),themes);
  for(const rows of [undefined,[],[{name:'',grade:1}],[{name:'Test',grade:0}],[{name:'Test',grade:2}],[{name:'Test',grade:4}]])assert.equal(verifiedViolations({...place,grade:1,violationThemes:rows},'violationThemes'),null);
  assert.equal(verifiedViolations({...place,grade:2,violationThemes:themes},'violationThemes'),null);
  assert.deepEqual(verifiedViolations({...place,violations:[]},'violations'),[]);
});

test('cluster only nearby places when zoomed out, preserve exact locations at zoom 17',()=>{
  const d=dataset([place,{...place,id:'b',lat:63.1101},{...place,id:'c',lat:63.15},{...place,id:'d'}]);
  const project=p=>({x:(p.lat-63.11)*10000,y:0});
  assert.deepEqual(clusterPlaces(d,project,14).map(g=>g.map(p=>p.id)),[['a','d','b'],['c']]);
  assert.deepEqual(clusterPlaces(d,project,17).map(g=>g.map(p=>p.id)),[['a','d'],['b'],['c']]);
});

test('direct official restaurant link must match exact inspection object ID',()=>{
  const {restaurantUrl}=require('../map/smilefjes-layer.js');
  const p={id:'Z1603160810474212024DIQTF_Tilsynsobjekt',restaurantUrl:'https://smilefjes.mattilsynet.no/spisested/kristiansund_n/atlanten_cafe.Z1603160810474212024DIQTF/'};
  assert.equal(restaurantUrl(p),p.restaurantUrl);
  for(const value of [undefined,p.restaurantUrl.replace('https:','http:'),p.restaurantUrl.replace('smilefjes.mattilsynet.no','example.com'),p.restaurantUrl.replace('DIQTF','OTHER'),p.restaurantUrl+'?x=1',p.restaurantUrl.replace('/spisested/','/kommune/')])assert.equal(restaurantUrl({...p,restaurantUrl:value}),null);
  assert.equal(restaurantUrl({...p,id:'wrong'}),null);
});
