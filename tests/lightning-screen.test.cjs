const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createLightningScreen}=require('../map/lightning-screen.js');
const now=Date.parse('2026-12-10T10:00:00Z');
const strike=(at=now,d=10)=>({id:String(at),lat:d,lon:7,time:new Date(at).toISOString()});
const distance=(lat)=>lat;
test('fresh nearby episode displays once and lasts 30 seconds in all automatic profiles',()=>{
 const s=createLightningScreen();
 assert.equal(s.update([strike()],true,now,distance),true);
 assert.equal(s.current(now).latest.id,String(now));
 for(const mode of ['auto','center','profile:airport','profile:harbour','profile:bus','profile:events','profile:overview','profile:restaurants','profile:roads']){
  assert.equal(s.canFocus(now,{mode}),true,mode);
 }
 assert.equal(s.update([strike(now+10000)],true,now+10000,distance),false);
 assert.equal(s.current(now+29999).until,now+30000);
 assert.equal(s.current(now+30000),null);
 assert.equal(s.update([strike(now+60000)],true,now+60000,distance),false);
 assert.equal(s.update([strike(now+1900000)],true,now+1900000,distance),true);
});
test('old, distant, future and invalid observations do not trigger alerts',()=>{
 const s=createLightningScreen();
 assert.equal(s.update([strike(now-700000),strike(now,26),strike(now+61000),{lat:1,lon:2,time:'bad'}],true,now,distance),false);
 assert.equal(s.current(now),null);
});
test('manual, gesture, pause, popup and disabled layer preserve screen notice without automatic movement',()=>{
 const s=createLightningScreen();s.update([strike()],true,now,distance);
 for(const options of [{mode:'manual'},{paused:true},{gesture:true},{popup:true},{layer:false}]){
  assert.equal(s.canFocus(now,options),false);
  assert.ok(s.current(now));
 }
 s.markFocused();assert.equal(s.wasFocused(),true);
 s.release();assert.equal(s.wasFocused(),false);
 assert.equal(s.update([],false,now+1000,distance),false);
 assert.equal(s.current(now+1000),null);
 assert.equal(s.update([strike()],true,now+2000,distance),false);
});
test('screen integration reuses existing feed, respects automatic modes and provides a live region',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const fit=app.slice(app.indexOf('function fitMap(list,s)'),app.indexOf('function localMapControlAction'));
 assert.ok(fit.indexOf('focusLightningScreen(now,list)')<fit.indexOf("explicitMapMode==='center'"));
 assert.match(app,/syncLightningScreen\(thunderSourceHealth.lightning\)/);
 assert.match(app,/setInterval\(refreshThunder,60000\)/);
 assert.match(app,/fitCenterMap\(list,now,true\)/);
 assert.match(app,/fitProfileMap\(list,now,true\)/);
 assert.match(html,/id="lightning-screen-alert"/);
 assert.match(html,/id="lightning-screen-detail"/);
 assert.match(html,/src="map\/lightning-screen.js\?v=/);
});
