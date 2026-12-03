const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const boat=fs.readFileSync(path.join(__dirname,'../speedboat-schedule.js'),'utf8');
test('Avinor health distinguishes initial, valid, outdated and failed schedules',()=>{
 const a=app.indexOf('let avinorGeneratedAt='),b=app.indexOf('window.KsuFlightSchedule=',a);
 assert.ok(a>=0&&b>a);
 const f=new Function(app.slice(a,b)+`
 return {health:avinorBoardHealth,set(at,failed,attempted){avinorGeneratedAt=at;avinorFetchFailed=failed;avinorAttempted=attempted;}};
 `)();
 const now=Date.now();
 assert.equal(f.health(now),'pending');
 f.set(now,false,true);assert.equal(f.health(now),'available');
 f.set(now-26*60000,false,true);assert.equal(f.health(now),'limited');
 f.set(now,true,true);assert.equal(f.health(now),'limited');
 f.set(now-121*60000,false,true);assert.equal(f.health(now),'unavailable');
 f.set(now+6*60000,false,true);assert.equal(f.health(now),'unavailable');
});
test('Entur failure stays visible until successful refresh or expiry',()=>{
 const a=boat.indexOf('let lastCalls='),b=boat.indexOf('function text(value)',a);
 assert.ok(a>=0&&b>a);
 const f=new Function(boat.slice(a,b)+`
 return {health,set(at,failed,done){lastUpdated=at;lastFailed=failed;attempted=done;}};
 `)();
 const now=Date.now();
 assert.equal(f.health(now),'pending');
 f.set(now,false,true);assert.equal(f.health(now),'available');
 f.set(now,true,true);assert.equal(f.health(now+60000),'limited');
 assert.equal(f.health(now+30*60000),'unavailable');
 f.set(now+60000,false,true);assert.equal(f.health(now+60000),'available');
});
