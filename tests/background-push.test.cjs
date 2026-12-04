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
