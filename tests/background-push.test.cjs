const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const source=read('worker/src/push-aircraft.js');
const worker=read('worker/src/index.js'),app=read('app.js'),html=read('index.html');
const {pushCategories,validPushSubscription,advanceAircraftPush,selectAircraftPush}=new Function(source.replace(/^export /gm,'')+';return {pushCategories,validPushSubscription,advanceAircraftPush,selectAircraftPush}')();
test('only explicitly supported categories opt in',()=>{
 assert.deepEqual(pushCategories(null),[]);
 assert.deepEqual(pushCategories(['police','aircraft25','aircraft25']),['aircraft25']);
 assert.deepEqual(pushCategories(['aircraft50','aircraft25']),['aircraft50','aircraft25']);
 assert.match(worker,/Array\.isArray\(data\?\.categories\)\?pushCategories\(data.categories\):pushCategories\(old\?\.categories\)/);
});
test('validated push endpoints reject arbitrary URLs and malformed keys',()=>{
 const keys={p256dh:'A'.repeat(87),auth:'B'.repeat(22)};
 for(const endpoint of ['https://web.push.apple.com/Q','https://fcm.googleapis.com/fcm/send/Q','https://updates.push.services.mozilla.com/wpush/v2/Q'])assert.equal(validPushSubscription({endpoint,keys}),true);
 for(const endpoint of ['http://web.push.apple.com/Q','https://web.push.apple.com.evil.test/Q','https://127.0.0.1/Q','https://fcm.googleapis.com:123/Q','https://test@web.push.apple.com/Q'])assert.equal(validPushSubscription({endpoint,keys}),false);
 assert.equal(validPushSubscription({endpoint:'https://web.push.apple.com/Q',keys:{}}),false);
});
test('baseline, threshold hysteresis, short reception gaps and deduplication',()=>{
 let t=1000000;
 const step=(old,observations,seconds=60)=>advanceAircraftPush(old,observations,t+=seconds*1000);
 const p=d=>({key:'a123bc',distance:d,label:'TEST1'});
 let r=step(null,[p(20)]);assert.equal(r.events.length,0);
 r=step(r.state,[p(51)]);assert.equal(r.events.length,0);
 r=step(r.state,[p(53)]);assert.equal(r.events.length,0);
 r=step(r.state,[p(49)]);assert.deepEqual(r.events.map(e=>e.category),['aircraft50']);
 r=step(r.state,[p(24)]);assert.deepEqual(r.events.map(e=>e.category),['aircraft25']);
 r=step(r.state,[p(26)]);assert.equal(r.events.length,0);
 r=step(r.state,[]);assert.equal(r.events.length,0);
 r=step(r.state,[p(24)]);assert.equal(r.events.length,0);
 r=step(r.state,[p(60)]);assert.equal(r.events.length,0);
 r=step(r.state,[p(20)]);assert.deepEqual(r.events.map(e=>e.category),['aircraft25','aircraft50']);
 assert.deepEqual(selectAircraftPush(r.events,['aircraft50','aircraft25']).map(e=>e.category),['aircraft25']);
 assert.deepEqual(selectAircraftPush(r.events,['aircraft50']).map(e=>e.category),['aircraft50']);
 assert.deepEqual(selectAircraftPush(r.events,[]),[]);
 r=step(r.state,[p(20)],360);assert.equal(r.events.length,0);
});
test('one scheduled shared snapshot; real server test and separate sound',()=>{
 const scheduled=worker.slice(worker.indexOf('async scheduled(controller'));
 assert.equal((scheduled.match(/https:\/\/track-store\/aircraft-shared/g)||[]).length,1);
 assert.match(scheduled,/age>60/);
 assert.match(scheduled,/sent>=20/);
 assert.match(worker,/redirect:"error"/);
 assert.match(worker,/last_test\|\|0\)<60000/);
 assert.match(worker,/Access-Control-Allow-Methods": "GET, POST, OPTIONS"/);
 assert.match(app,/\/push\/test/);
 assert.doesNotMatch(app,/function check50NmNotifications/);
 assert.match(app,/function proximityCrossings/);
 for(const id of ['push-aircraft50','push-aircraft25','push-test','push-category-save','push-category-status'])assert.equal(html.split('id="'+id+'"').length,2);
});

test('push diagnostics distinguish payload, fetch and provider failures without secrets',async()=>{
 const start=worker.indexOf('function pushReady('),end=worker.indexOf('export class TrackStore',start);
 assert.ok(start>=0&&end>start);
 const env={VAPID_PUBLIC_KEY:'PUBLIC-SECRET-FIXTURE',VAPID_PRIVATE_KEY:'PRIVATE-SECRET-FIXTURE',VAPID_SUBJECT:'mailto:private@example.test'};
 const sub={endpoint:'https://web.push.apple.com/private-endpoint',keys:{p256dh:'private-p256dh',auth:'private-auth'}};
 const run=async(build,send)=>{
  const logs=[];
  const deliver=new Function('buildPushPayload','fetch','validPushSubscription','console',worker.slice(start,end)+';return deliverPush')(build,send,()=>true,{warn:(...args)=>logs.push(args)});
  let status;try{status=await deliver(env,sub,'title','body','tag')}catch{}
  const serialized=JSON.stringify(logs);
  for(const secret of ['PRIVATE-SECRET','PUBLIC-SECRET','private@example','private-endpoint','private-p256dh','private-auth','raw-error'])assert.ok(!serialized.includes(secret),secret);
  return {status,logs};
 };
 const fail=()=>{throw new DOMException('raw-error private-auth','DataError')};
 const payload=await run(fail,()=>{assert.fail('fetch must not run')});
 assert.deepEqual(payload.logs,[['Push delivery diagnostic',{stage:'payload',errorName:'DataError'}]]);
 const network=await run(()=>({}),()=>{throw new TypeError('raw-error private-endpoint')});
 assert.deepEqual(network.logs,[['Push delivery diagnostic',{stage:'fetch',errorName:'TypeError'}]]);
 const reply=reason=>new Response(JSON.stringify({reason}),{status:403,headers:{'content-type':'application/json','content-length':String(JSON.stringify({reason}).length)}});
 const rejected=await run(()=>({}),()=>reply('BadJwtToken'));
 assert.equal(rejected.status,403);
 assert.deepEqual(rejected.logs,[['Push delivery diagnostic',{stage:'provider',status:403,reason:'BadJwtToken'}]]);
 const unknown=await run(()=>({}),()=>reply('private-endpoint'));
 assert.deepEqual(unknown.logs,[['Push delivery diagnostic',{stage:'provider',status:403}]]);
 const accepted=await run(()=>({}),()=>new Response(null,{status:201}));
 assert.equal(accepted.status,201);assert.deepEqual(accepted.logs,[]);
});

test('scheduled aircraft diagnostics report one aggregate summary for idle, delivery and source failure',async()=>{
 const start=worker.indexOf('// Use the existing once-per-minute shared aircraft request');
 const end=worker.indexOf('\n  }\n};',start);
 assert.ok(start>=0&&end>start);
 const run=async(events,delivery=201,sourceOk=true)=>{
  const logs=[],tasks=[],calls=[];
  const now=Date.now();
  const reply=data=>Response.json(data);
  const stub={fetch:async(url)=>{
   calls.push(url);
   if(url.endsWith('/aircraft-shared'))return sourceOk?reply({ok:true,generated_at_ms:now,ac:[{hex:'abcdef',lat:63.1,lon:7.8,seen_pos:2},{hex:'123456',lat:63.1,lon:7.8,seen_pos:80}]}):new Response(null,{status:503});
   if(url.endsWith('/aircraft-push-state'))return reply({events});
   if(url.endsWith('/subscriptions'))return reply({subscriptions:[{subscription:{endpoint:'https://web.push.apple.com/private-endpoint'},categories:['aircraft50','aircraft25']}]});
   throw new Error('unexpected request');
  }};
  const env={TRACK_STORE:{get:()=>stub,idFromName:()=>1}};
  const ctx={waitUntil:p=>tasks.push(p)};
  new Function('env','ctx','console','keyFor','distanceNm','KSU','aircraftLabel','pushReady','selectAircraftPush','deliverPush','safePushErrorName',worker.slice(start,end))(env,ctx,{log:(...a)=>logs.push(a),warn:()=>{}},a=>a.hex,()=>20,{lat:63,lon:7},()=> 'test-flight',()=>true,selectAircraftPush,async()=>{if(delivery instanceof Error)throw delivery;return delivery},()=> 'Error');
  await Promise.all(tasks);
  assert.equal(logs.length,1);assert.equal(logs[0][0],'Aircraft push cycle');
  assert.ok(!JSON.stringify(logs).includes('private-endpoint'));
  assert.ok(!JSON.stringify(logs).includes('test-flight'));
  return {summary:logs[0][1],calls};
 };
 const idle=await run([]);
 assert.equal(idle.summary.stage,'no-new-events');
 assert.equal(idle.summary.sourceRows,2);assert.equal(idle.summary.eligible,1);
 assert.equal(idle.summary.within25,1);assert.equal(idle.summary.within50,1);
 assert.equal(idle.calls.length,2);
 const event={category:'aircraft25',key:'abcdef',distance:20,label:'test-flight'};
 const accepted=await run([event]);assert.equal(accepted.summary.events25,1);
 assert.equal(accepted.summary.subscribers,1);assert.equal(accepted.summary.attempted,1);
 assert.equal(accepted.summary.accepted,1);assert.equal(accepted.summary.failed,0);
 const rejected=await run([event],403);assert.equal(rejected.summary.failed,1);assert.equal(rejected.summary.accepted,0);
 const failed=await run([event],new Error('private-endpoint'));assert.equal(failed.summary.failed,1);
 const unavailable=await run([],201,false);assert.equal(unavailable.summary.stage,'source-unavailable');assert.equal(unavailable.summary.sourceStatus,503);
});
