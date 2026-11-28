const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const file=fs.readFileSync(path.join(__dirname,'../worker/src/redningsselskapet-registry.js'),'utf8');
async function registry(){
 return import('data:text/javascript,'+encodeURIComponent(file));
}
test('identifies verified RS craft by exact MMSI only',async()=>{
 const {rescueIdentity}=await registry();
 assert.equal(rescueIdentity({mmsi:'257641000'}).rs,'RS 160');
 assert.equal(rescueIdentity({mmsi:'259343000'}).rs,'RS 111');
 assert.equal(rescueIdentity({mmsi:'257904900'}).rs,'RS 128');
 assert.equal(rescueIdentity({mmsi:'258235500'}).rs,'RS 142');
 assert.equal(rescueIdentity({name:'RS 160 Horn Rescue'}),null);
 assert.equal(rescueIdentity({mmsi:'257641001',name:'RS 160 Horn Rescue'}),null);
});
test('all registered IDs are unique nine-digit MMSI',async()=>{
 const {REDNINGSSELSKAPET_MMSI}=await registry();
 const ids=Object.keys(REDNINGSSELSKAPET_MMSI);
 assert.ok(ids.length>=12);
 assert.ok(ids.every(id=>/^\\d{9}$/.test(id)));
 assert.equal(new Set(ids).size,ids.length);
});
test('Worker retains fresh rescue craft with stopped AIS and does not add requests',()=>{
 const src=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
 assert.match(src,/rescueIdentity\\(v\\).*d<=110.*recentAisFix/s);
 assert.match(src,/category:rescue\\?"redningsskoyte":category/);
 assert.match(src,/Boolean\\(row\\.rescue\\)/);
});
test('Map shows rescue icon before slow harbour icon',()=>{
 const src=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const i=src.indexOf('function vesselIcon(v){');
 const j=src.indexOf('function vesselKind(',i);
 const slice=src.slice(i,j);
 assert.ok(slice.indexOf('if(v?.rescue?.rs)')>=0);
 assert.ok(slice.indexOf('if(v?.rescue?.rs)')<slice.indexOf('if(slowHarborVessel(v))'));
 assert.match(src,/if\\(v\\?\\.rescue\\?\\.rs\\)return true/);
});
