const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
function fixture(camera=false,gesture=false){
 const actions=[];
 const source=src.slice(src.indexOf('function localMapControlAction('),src.indexOf('function holdManualMapControl(){'));
 assert.ok(source.includes('function localMapControlAction'));
 const setup=new Function('actions','cameraPopupOpen','manualGestureActive',`
 let autoMapTransition=true,manualMapUntil=Date.now()+120000;
 let idleViewStartedAt=5,idleViewPhase=1,idleGlimpseSince=5,overflightIntroUntil=1,smartMapTarget={key:'fly:old',rank:4},smartMapChangedAt=1,smartMapLastTrafficAt=1,smartMapLastMoveAt=1;
 const planes=[],map={stop:()=>actions.push('stop'),closePopup:()=>actions.push('close'),fitBounds:(bounds,opts)=>actions.push(['center',bounds,opts])};
 const kristiansundPoint=()=>[63.1103,7.7279],areaBounds=(...a)=>a,settings=()=>({});
 `+`
 function holdManualMapControl(){manualMapUntil=Date.now()+120000;actions.push('pause');}
 function fitMap(){actions.push('resume');}
 function updateMapFocusStatus(){actions.push('status');}
 `+source+`
 return {run:localMapControlAction,state:()=>({manualMapUntil,smartMapTarget,smartMapLastMoveAt})};
 `);
 return {...setup(actions,camera,gesture),actions};
}
test('center uses the city and retains a two-minute manual pause',()=>{
 const f=fixture();assert.equal(f.run('center'),true);
 assert.deepEqual(f.actions,['stop','close','pause',['center',[63.1103,7.7279,3],{padding:[28,28],maxZoom:14,animate:false}],'status']);
 assert.ok(f.state().manualMapUntil>Date.now());
});
test('resume clears manual pause and stale focus before evaluating current traffic',()=>{
 const f=fixture();assert.equal(f.run('resume'),true);
 assert.equal(f.state().manualMapUntil,0);assert.equal(f.state().smartMapLastMoveAt,0);
 assert.deepEqual(f.state().smartMapTarget,{key:'normal',rank:0});
 assert.deepEqual(f.actions,['stop','close','resume','status']);
});
test('camera, active gesture and unknown action cannot change map',()=>{
 for(const f of [fixture(true),fixture(false,true)]){
  assert.equal(f.run('center'),false);assert.equal(f.run('resume'),false);assert.equal(f.actions.length,0);
 }
 const f=fixture();assert.equal(f.run('unknown'),false);assert.equal(f.actions.length,0);
});
