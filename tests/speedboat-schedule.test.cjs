const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const file=fs.readFileSync(path.join(__dirname,'../speedboat-schedule.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function initialize(){
 const ctx={console,Date,Math,Number,String,
  window:{},document:{getElementById:()=>null}};
 vm.runInNewContext(file,ctx);
 return ctx.window.KsuSpeedboatSchedule;
}
const sched=initialize();
const time='2026-11-22T18:00:00+01:00';
const when=Date.parse(time);
function call(options={}){
 return {serviceJourney:{line:{publicCode:'800',transportMode:'water'}},
  forBoarding:true,forAlighting:false,realtime:false,cancellation:false,predictionInaccurate:false,
  aimedDepartureTime:'2026-11-22T19:30:00+01:00',
  expectedDepartureTime:'2026-11-22T19:30:00+01:00',
  destinationDisplay:{frontText:'Trondheim'},...options};
}
test('flight and speedboat boards are grouped on desktop and mobile',()=>{
 assert.match(html,/<div class="live-schedule-group">[\s\S]*?id="avinor-list-side"[\s\S]*?id="speedboat-list-side"/);
 assert.match(html,/<section id="mobile-departures" class="schedule">[\s\S]*?id="avinor-list"[\s\S]*?id="speedboat-list"/);
 assert.match(html,/speedboat-schedule\.js\?v=\d+/);
});
test('only AtB speedboat routes 800/805 are shown, not bus or another line',()=>{
 const rows=sched.toRows([call(),call({serviceJourney:{line:{publicCode:'801',transportMode:'water'}}}),
  call({serviceJourney:{line:{publicCode:'800',transportMode:'bus'}}})],when);
 assert.equal(rows.length,1);
 assert.equal(rows[0].code,'800');
 assert.equal(rows[0].direction,'AVG');
 assert.equal(rows[0].changed,false);
 assert.equal(sched.toRows([call({serviceJourney:{line:{publicCode:'805',transportMode:'water'}}})],when)[0].code,'805');
});
test('a revised time is shown as such only for realtime and actual change',()=>{
 const revised='2026-11-22T19:45:00+01:00';
 let rows=sched.toRows([call({realtime:true,expectedDepartureTime:revised})],when);
 assert.equal(rows[0].changed,true);assert.equal(rows[0].delayed,true);
 rows=sched.toRows([call({realtime:false,expectedDepartureTime:revised})],when);
 assert.equal(rows[0].changed,false);
 rows=sched.toRows([call({realtime:true,expectedDepartureTime:revised,predictionInaccurate:true})],when);
 assert.equal(rows[0].changed,false);
});
test('arrival-only calls and confirmed cancelled departures are supported; completed calls are ignored',()=>{
 const arr=call({forBoarding:false,forAlighting:true,aimedArrivalTime:'2026-11-22T19:15:00+01:00',expectedArrivalTime:'2026-11-22T19:15:00+01:00'});
 const rows=sched.toRows([arr,call({cancellation:true}),call({actualDepartureTime:'2026-11-22T19:30:00+01:00'})],when);
 assert.equal(rows.length,2);assert.equal(rows[0].direction,'ANK');assert.equal(rows[1].cancelled,true);assert.equal(rows[1].direction,'AVG');
});
test('no vessel identity or timetable is guessed from AIS',()=>{
 assert.doesNotMatch(file,/\bTR?ANEN\b/);
 assert.match(file,/No ship\/vessel assignment is inferred/);
 assert.match(file,/ET-Client-Name/);
 assert.match(file,/geocoder\/v3\/autocomplete/);
 assert.match(file,/workers\.dev\/speedboat/);
});
test('only exact named Kristiansund speedboat stop is accepted',()=>{
 const valid={properties:{id:'NSR:StopPlace:999',names:{default:'Kristiansund hurtigbåtkai'}},geometry:{coordinates:[7.73,63.11]}};
 assert.equal(sched.pickKristiansundQuay([valid]),'NSR:StopPlace:999');
 assert.equal(sched.pickKristiansundQuay([{...valid,geometry:{coordinates:[10,59]}}]),null);
 assert.equal(sched.pickKristiansundQuay([valid,valid]),null);
});

test('Entur GraphQL query uses documented serviceJourney line and asks for both arrivals and departures',()=>{
 assert.match(file,/estimatedCalls\(timeRange:86400,numberOfDepartures:80,arrivalDeparture:both\)/);
 assert.match(file,/serviceJourney\{line\{publicCode transportMode\}\}/);
 assert.match(file,/call\?\.serviceJourney\?\.line/);
 assert.doesNotMatch(file,/^\s*line\{publicCode transportMode\}/m);
});

test('cached additional timetables may be expanded without changing the default two-row summary',()=>{
 const rows=[call(),call({aimedDepartureTime:'2026-11-22T20:30:00+01:00'}),call({aimedDepartureTime:'2026-11-22T21:30:00+01:00'})];
 assert.equal(sched.toRows(rows,when).length,2);
 assert.equal(sched.toRows(rows,when,6).length,3);
 assert.match(file,/Flere båttider/);
 assert.match(file,/rows\.slice\(0,2\)/);
 assert.match(file,/compact\?nextBoatPair\(rows\)/);
});

test('compact boat summary includes a next arrival and departure even with several earlier arrivals',()=>{
 const a=file.indexOf('function nextBoatPair('),b=file.indexOf('function rowHtml(',a);
 assert.ok(a>=0&&b>a);
 const choose=new Function(file.slice(a,b)+';return nextBoatPair')();
 const rows=[{direction:'ANK',when:1},{direction:'ANK',when:2},{direction:'AVG',when:3}];
 assert.deepEqual(choose(rows),[rows[0],rows[2]]);
 assert.deepEqual(choose(rows.slice(0,2)),rows.slice(0,2));
});
