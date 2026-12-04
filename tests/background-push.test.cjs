const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const source=read('worker/src/push-aircraft.js');
const worker=read('worker/src/index.js'),app=read('app.js'),html=read('index.html');
const {pushCategories,validPushSubscription,advanceAircraftPush,selectAircraftPush,advancePolicePush,publicAircraftRole,LOCAL_PUSH_SOURCES,localPushSnapshot,advanceLocalPush}=new Function(source.replace(/^export /gm,'')+';return {pushCategories,validPushSubscription,advanceAircraftPush,selectAircraftPush,advancePolicePush,publicAircraftRole,LOCAL_PUSH_SOURCES,localPushSnapshot,advanceLocalPush}')();
test('only explicitly supported categories opt in',()=>{
 assert.deepEqual(pushCategories(null),[]);
 assert.deepEqual(pushCategories(['police','aircraft25','aircraft25','unknown']),['aircraft25','police']);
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
 const run=async(events,delivery=201,sourceOk=true,sourceAge=0)=>{
  const logs=[],tasks=[],calls=[];
  const now=Date.now();
  const reply=data=>Response.json(data);
  const stub={fetch:async(url)=>{
   calls.push(url);
   if(url.endsWith('/aircraft-shared'))return sourceOk?reply({ok:true,generated_at_ms:now,source_updated_at_ms:now-sourceAge,source_server:'Flydataserver 1',proxy_status:{server1:{status:200,reason:'ok'}},ac:[{hex:'abcdef',lat:63.1,lon:7.8,seen_pos:2},{hex:'123456',lat:63.1,lon:7.8,seen_pos:80}]}):new Response(null,{status:503});
   if(url.endsWith('/aircraft-push-state'))return reply({events});
   if(url.endsWith('/subscriptions'))return reply({subscriptions:[{subscription:{endpoint:'https://web.push.apple.com/private-endpoint'},categories:['aircraft50','aircraft25']}]});
   throw new Error('unexpected request');
  }};
  const env={TRACK_STORE:{get:()=>stub,idFromName:()=>1}};
  const ctx={waitUntil:p=>tasks.push(p)};
  new Function('env','ctx','console','keyFor','distanceNm','KSU','aircraftLabel','pushReady','selectAircraftPush','deliverPush','safePushErrorName','publicAircraftRole',worker.slice(start,end))(env,ctx,{log:(...a)=>logs.push(a),warn:()=>{}},a=>a.hex,()=>20,{lat:63,lon:7},()=> 'test-flight',()=>true,selectAircraftPush,async()=>{if(delivery instanceof Error)throw delivery;return delivery},()=> 'Error',publicAircraftRole);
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
 assert.equal(idle.summary.source,'Flydataserver 1');
 assert.equal(idle.summary.proxyStatus.server1.status,200);
 const old=await run([],201,true,59000);assert.equal(old.summary.eligible,0);
 const event={category:'aircraft25',key:'abcdef',distance:20,label:'test-flight'};
 const accepted=await run([event]);assert.equal(accepted.summary.events25,1);
 assert.equal(accepted.summary.subscribers,1);assert.equal(accepted.summary.attempted,1);
 assert.equal(accepted.summary.accepted,1);assert.equal(accepted.summary.failed,0);
 const rejected=await run([event],403);assert.equal(rejected.summary.failed,1);assert.equal(rejected.summary.accepted,0);
 const failed=await run([event],new Error('private-endpoint'));assert.equal(failed.summary.failed,1);
 const unavailable=await run([],201,false);assert.equal(unavailable.summary.stage,'source-unavailable');assert.equal(unavailable.summary.sourceStatus,503);
});

test('worker reuses the exact browser flight server pair and verifies both once',async()=>{
 const a=worker.indexOf('const FLIGHT_DATA_SERVERS='),b=worker.indexOf('// Kvernberget METAR',a);
 assert.ok(a>=0&&b>a);
 const {servers,readPair}=new Function(worker.slice(a,b)+';return {servers:FLIGHT_DATA_SERVERS,readPair:readFlightServers}')();
 const browserURLs=[...app.matchAll(/\{name:'Flydataserver [12]',url:'([^']+)'/g)].map(m=>m[1]);
 assert.deepEqual(servers.map(s=>s.url),browserURLs);
 const now=Date.parse('2026-12-04T11:00:00Z'),clock=()=>now,calls=[];
 const valid=()=>Response.json({ok:true,updated:new Date(now-5000).toISOString(),ac:[{hex:'abcdef'}]});
 const send=async(url,options)=>{calls.push(url);assert.equal(options.redirect,'error');return valid()};
 const initial=await readPair({},true,send,clock);
 assert.deepEqual(calls,browserURLs);assert.equal(initial.verifiedBoth,true);
 assert.equal(initial.selected.server,'Flydataserver 1');
 assert.equal(initial.selected.sourceAt,now-5000);
 assert.equal(initial.diagnostics.server2.status,200);
 calls.length=0;
 const normal=await readPair({},false,send,clock);
 assert.deepEqual(calls,[browserURLs[0]]);assert.equal(normal.selected.server,'Flydataserver 1');
 calls.length=0;
 const failover=await readPair({},false,async url=>{calls.push(url);return url===browserURLs[0]?new Response(null,{status:503}):valid()},clock);
 assert.equal(failover.selected.server,'Flydataserver 2');
 assert.deepEqual(calls,browserURLs);assert.equal(failover.diagnostics.server1.status,503);
 calls.length=0;
 const backedOff=await readPair(failover.cooldown,false,send,clock);
 assert.deepEqual(calls,[browserURLs[1]]);assert.equal(backedOff.diagnostics.server1.reason,'cooldown');
 const stale=await readPair({},false,async url=>url===browserURLs[0]?Response.json({ok:true,updated:new Date(now-61000).toISOString(),ac:[]}):valid(),clock);
 assert.equal(stale.selected.server,'Flydataserver 2');assert.equal(stale.diagnostics.server1.reason,'stale-or-future-snapshot');
 const invalid=await readPair({},false,async()=>Response.json({ok:true,updated:new Date(now).toISOString()}),clock);
 assert.equal(invalid.selected,null);assert.equal(invalid.diagnostics.server1.reason,'invalid-format');
 const empty=await readPair({},false,async()=>Response.json({ok:true,updated:new Date(now).toISOString(),ac:[]}),clock);
 assert.equal(empty.selected.server,'Flydataserver 1');assert.deepEqual(empty.selected.ac,[]);
 const shared=worker.slice(worker.indexOf('url.pathname === "/aircraft-shared"'),worker.indexOf('url.pathname === "/update"'));
 assert.doesNotMatch(shared,/opendata\.adsb\.fi/);
 assert.match(shared,/aircraftProxyVerifiedV1/);
 assert.match(shared,/source_updated_at_ms/);
});

test('police push uses opt-in, first baseline, freshness, generic labels and thread deduplication',()=>{
 const start=Date.parse('2026-12-04T11:00:00Z');
 const row=(id,at,extra={})=>({id,category:'trafikk',updated_at:new Date(at).toISOString(),active:true,area:'private address',text:'private narrative',...extra});
 const baseline=advancePolicePush(null,[row('known-1',start)],start);
 assert.deepEqual(baseline.events,[]);
 const now=start+300000;
 const result=advancePolicePush(baseline.state,[row('known-1',now),row('new-1',now),row('old-1',now-720000),row('closed-1',now,{active:false}),row('new-2',now,{category:'constructor'}),row('new-1',now)],now);
 assert.deepEqual(result.events,[{key:'new-1',category:'police',title:'Trafikkmelding'},{key:'new-2',category:'police',title:'Politihendelse'}]);
 assert.ok(!JSON.stringify(result).includes('private'));
 const partial=advancePolicePush(result.state,[],now+300000);
 assert.deepEqual(advancePolicePush(partial.state,[row('new-1',now+600000)],now+600000).events,[]);
 assert.deepEqual(advancePolicePush(partial.state,[row('after-gap',now+1500000)],now+1500000).events,[]);
 assert.match(html,/id="push-police"/);
 assert.match(app,/PUSH_CATEGORY_KEYS=\['aircraft50','aircraft25','police','water','roads','weather','lightning','rescue','ambulance'\]/);
});
test('scheduled police delivery is independent, skips source without opt-in and deduplicates using existing public source',async()=>{
 const a=worker.indexOf('// Police is independent of the aircraft source'),b=worker.indexOf('// Stagger the remaining public source checks',a);
 assert.ok(a>=0&&b>a);
 const run=async(opted,minute)=>{
  const now=Date.now(),calls=[],tasks=[],logs=[],sent=[];
  const stub={fetch:async(url,options)=>{
    calls.push(url);
    if(url.endsWith('/subscriptions'))return Response.json({subscriptions:opted?[{subscription:{endpoint:'test'},categories:['police']}]:[]});
    if(url.endsWith('/police-push-state')){
     const payload=JSON.parse(options.body);
     assert.equal(payload.incidents[0].area,undefined);
     return Response.json({events:[{key:'test-1',title:'Brannmelding',category:'police'}]});
    }
    throw Error('unexpected');
  }};
  const self={fetch:async request=>{calls.push(new URL(request.url).pathname);return Response.json({ok:true,checked_at:new Date(now).toISOString(),location_scope:'Kristiansund kommune',incidents:[{id:'test-1',category:'brann',active:true,updated_at:new Date(now).toISOString(),area:'private'}]});}};
  const execute=new Function('env','ctx','controller','pushReady','deliverPush','safePushErrorName','console',worker.slice(a,b));
  execute.call(self,{TRACK_STORE:{get:()=>stub,idFromName:()=>1}},{waitUntil:p=>tasks.push(p)},{scheduledTime:Date.UTC(2026,11,4,11,minute)},()=>true,async(env,sub,title,body,tag)=>{sent.push({title,body,tag});return 201},()=> 'Error',{log:(...x)=>logs.push(x)});
  await Promise.all(tasks);
  return {calls,sent,logs};
 };
 assert.deepEqual((await run(true,1)).calls,[]);
 const none=await run(false,5);assert.equal(none.calls.length,1);assert.equal(none.logs[0][1].stage,'no-opt-in');
 const sent=await run(true,5);assert.ok(sent.calls.includes('/police'));assert.equal(sent.sent.length,1);assert.equal(sent.logs[0][1].accepted,1);
 assert.ok(!JSON.stringify(sent.sent).includes('private'));
});

test('phase two source snapshots reject stale or unverified data and deduplicate local notices',()=>{
 const now=Date.parse('2026-12-04T11:00:00Z'),iso=t=>new Date(t).toISOString(),checked_at=iso(now);
 const read=(category,fields,time=now)=>localPushSnapshot(category,{ok:true,checked_at:iso(time),...fields},time,()=>20);
 assert.deepEqual(pushCategories(['water','roads','weather','lightning','rescue','ambulance','power']),['water','roads','weather','lightning','rescue','ambulance']);
 const water=read('water',{notices:[{id:'1234',title:'untrusted text'}]});
 assert.equal(water.events.length,1);assert.equal(water.events[0].title,'Ny vannmelding');
 const base=advanceLocalPush(null,water,'water');assert.deepEqual(base.events,[]);
 const fresh=read('water',{notices:[{id:'1234'},{id:'5678'}]},now+300000);
 const next=advanceLocalPush(base.state,fresh,'water');assert.equal(next.events.length,1);
 assert.deepEqual(advanceLocalPush(next.state,read('water',{notices:[{id:'5678'}]},now+600000),'water').events,[]);
 assert.equal(localPushSnapshot('water',{ok:true,checked_at:iso(now-1000000),notices:[]},now,()=>20),null);
 const road={place:'Nordsundbrua',message:'Veien er stengt',start:iso(now-60000),end:iso(now+60000),validity:'active'};
 const roads=read('roads',{roads:{Nordsundbrua:[road]},local:[road,{...road,message:'Ikke stengt'},{...road,place:'expired',end:iso(now-1)},{...road,place:'planned',start:iso(now+60000)},{...road,place:'unverified',validity:null}]});
 assert.equal(roads.events.length,1);
 assert.equal(read('roads',{stale:true,roads:{},local:[]}),null);
 const alerts=read('weather',{alerts:[{id:'a',title:'Vind',area:'Kristiansund',level:'orange',start:iso(now),end:iso(now+3600000)},{id:'b',level:'yellow',start:iso(now),end:iso(now+3600000)}]});
 assert.equal(alerts.events.length,1);assert.equal(alerts.events[0].title,'Oransje MET-farevarsel');
 const strike=t=>({lat:63.1,lon:7.8,time:iso(t)});
 const stormBase=advanceLocalPush(null,read('lightning',{lightning:{state:'ok',strikes:[]}}),'lightning');
 const storm=advanceLocalPush(stormBase.state,read('lightning',{lightning:{state:'ok',strikes:[strike(now+300000)]}},now+300000),'lightning');
 assert.equal(storm.events.length,1);
 assert.deepEqual(advanceLocalPush(storm.state,read('lightning',{lightning:{state:'ok',strikes:[strike(now+600000)]}},now+600000),'lightning').events,[]);
 assert.equal(read('lightning',{lightning:{state:'unavailable',strikes:[]}}),null);
 assert.equal(new Set(LOCAL_PUSH_SOURCES.map(x=>x.offset%5)).size,4);
 for(const id of ['water','roads','weather','lightning','rescue','ambulance'])assert.match(html,new RegExp('id="push-'+id+'"'));
});
test('special role opt-in is generic, evidence-based and does not replay aircraft on upgrade',()=>{
 assert.equal(publicAircraftRole({flight:'HKS483',t:'S92'}),null);
 assert.equal(publicAircraftRole({ownOp:'Air Ambulance Service'}),'ambulance');
 assert.equal(publicAircraftRole({flight:'SAR123'}),'rescue');
 let t=1000000;
 const p=(distance,role)=>({key:'abcdef',distance,role,label:'TEST'});
 let r=advanceAircraftPush({at:t-60000,items:{}},[p(20,'rescue')],t);
 assert.deepEqual(r.events.map(e=>e.category),['aircraft25','aircraft50']);
 r=advanceAircraftPush(r.state,[p(30,'rescue')],t+=60000);
 r=advanceAircraftPush(r.state,[p(20,'rescue')],t+=60000);
 assert.equal(selectAircraftPush(r.events,['rescue','aircraft25'])[0].category,'rescue');
 assert.equal(selectAircraftPush(r.events,['aircraft25'])[0].category,'aircraft25');
 assert.deepEqual(selectAircraftPush(r.events,['ambulance']),[]);
 assert.equal(r.events.find(e=>e.category==='rescue').label,undefined);
});
