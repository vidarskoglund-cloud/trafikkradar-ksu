/* Kristiansund hurtigbåtkai: AtB line 800, planned and real-time stop calls
 * from Entur. No ship/vessel assignment is inferred from AIS or stop times.
 * Entur APIs are open under NLOD and require an ET-Client-Name header. */
(function(){
'use strict';
const CLIENT='vidarskoglund-trafikkradar';
const REFRESH_MS=10*60*1000;
const ENTUR='https://api.entur.io';
const WAIT_MS=12000;
let lastCalls=null,lastUpdated=0,stopId=null,lastFailed=false,attempted=false;
function health(now=Date.now()){
 if(!attempted)return 'pending';
 if(!lastUpdated||now-lastUpdated>=30*60000)return 'unavailable';
 return lastFailed||now-lastUpdated>25*60000?'limited':'available';
}
function text(value){return String(value??'').trim();}
function clock(value){
 const time=typeof value==='number'&&Number.isFinite(value)?value:Date.parse(text(value));
 return Number.isFinite(time)?new Date(time).toLocaleTimeString('no-NO',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Oslo'}):'–';
}
function escapeHtml(value){
 return text(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function pickKristiansundQuay(features){
 const choices=(features||[]).filter(f=>{
  const p=f?.properties||{};
  const n=text(p.names?.default||p.name||p.names?.display||p.label).toLowerCase();
  const id=text(p.id||f.id);
  const coordinates=f?.geometry?.coordinates;
  // Require the named speedboat quay and a bounded geographic match.
  return /^NSR:StopPlace:\d+$/.test(id)&&
    n.includes('kristiansund')&&/hurtigbåt|hurtigbat/i.test(n)&&
    Array.isArray(coordinates)&&Math.abs(Number(coordinates[1])-63.112)<0.12&&
    Math.abs(Number(coordinates[0])-7.73)<0.20;
 });
 return choices.length===1?text(choices[0].properties.id||choices[0].id):null;
}
async function fetchJson(url,init={}){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),WAIT_MS);
 try{
  const response=await fetch(url,{...init,credentials:'omit',signal:controller.signal,
   headers:{'ET-Client-Name':CLIENT,...init.headers}});
  if(!response.ok)throw new Error('HTTP '+response.status);
  return await response.json();
 }finally{clearTimeout(timer);}
}
async function findStop(){
 if(stopId)return stopId;
 const url=ENTUR+'/geocoder/v3/autocomplete?'+new URLSearchParams({
  q:'Kristiansund hurtigbåtkai',lang:'no',limit:'8',layers:'stopPlace'
 });
 const info=await fetchJson(url);
 stopId=pickKristiansundQuay(info.features);
 if(!stopId){
  // Names can be indexed differently; a second short search is safe because
  // the same strict name + geographic coordinates are required for acceptance.
  const fallback=await fetchJson(ENTUR+'/geocoder/v3/autocomplete?'+
    new URLSearchParams({q:'Kristiansund',lang:'no',limit:'30',layers:'stopPlace'}));
  stopId=pickKristiansundQuay(fallback.features);
 }
 if(!stopId)throw new Error('Fant ikke entydig stoppested for Kristiansund hurtigbåtkai');
 return stopId;
}
const BOARD_QUERY=`query KristiansundSpeedboat($id:String!){
 stopPlace(id:$id){
  id name
  estimatedCalls(timeRange:86400,numberOfDepartures:80,arrivalDeparture:both){
   aimedArrivalTime expectedArrivalTime actualArrivalTime
   aimedDepartureTime expectedDepartureTime actualDepartureTime
   forAlighting forBoarding realtime cancellation predictionInaccurate
   serviceJourney{line{publicCode transportMode}}
   destinationDisplay{frontText}
  }
 }
}`;
async function fetchBoard(){
 // Entur lookup is performed through our Worker to avoid browser CORS
 // and handle aliases of Kristiansund hurtigbåtkai / trafikkterminal.
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),24000);
 try{
  const response=await fetch('https://flyradar-ksu.vidar-skoglund.workers.dev/speedboat',{
   cache:'no-store',credentials:'omit',signal:controller.signal
  });
  if(!response.ok){
   const body=await response.json().catch(()=>({}));
   throw new Error(text(body.reason)||'Hurtigbåt HTTP '+response.status);
  }
  const data=await response.json();
  if(!data.ok||!Array.isArray(data.calls))throw new Error(text(data.reason)||'Ugyldig Entur-svar');
  return data.calls;
 }finally{clearTimeout(timer);}
}

function toRows(calls,now=Date.now(),limit=2){
 const results=[];
 for(const call of calls||[]){
  const line=call?.serviceJourney?.line;
  if(!['800','805'].includes(text(line?.publicCode)))continue;

  if(line.transportMode&&!['water','ferry'].includes(line.transportMode))continue;
  const label=text(call.destinationDisplay?.frontText)||'Rute 800';
  for(const [direction,allowed,aimed,expected,actual] of [
   ['ANK',call.forAlighting,call.aimedArrivalTime,call.expectedArrivalTime,call.actualArrivalTime],
   ['AVG',call.forBoarding,call.aimedDepartureTime,call.expectedDepartureTime,call.actualDepartureTime]]){
   if(allowed===false||actual||(call.cancellation===true&&(direction!=='AVG'||allowed!==true)))continue;
   const planned=Date.parse(text(aimed));
   const latest=Date.parse(text(expected));
   const hasPlan=Number.isFinite(planned);
   if(!hasPlan)continue;
   const changed=Boolean(call.cancellation!==true&&call.realtime&&!call.predictionInaccurate&&Number.isFinite(latest)&&
     Math.abs(latest-planned)>=60000);
   const display=changed?latest:planned;
   if(display<now-5*60000||display>now+26*3600000)continue;
   results.push({direction,when:display,planned,changed,
    realtime:Boolean(call.cancellation!==true&&call.realtime&&!call.predictionInaccurate),cancelled:call.cancellation===true,label,
    delayed:changed&&latest>planned,code:text(line.publicCode)});
  }
 }
 return results.sort((a,b)=>a.when-b.when)
  .filter((row,i,all)=>all.findIndex(r=>r.direction===row.direction&&r.when===row.when&&r.label===row.label)===i)
  .slice(0,limit);
}
function nextBoatPair(rows){
 const arrival=rows.find(x=>x.direction==='ANK'),departure=rows.find(x=>x.direction==='AVG');
 const chosen=[arrival,departure].filter(Boolean);
 for(const row of rows){if(chosen.length>=2)break;if(!chosen.includes(row))chosen.push(row);}
 return chosen.sort((a,b)=>a.when-b.when);
}
function rowHtml(row){
 const tag=row.direction==='ANK'?'Ankomst':'Avgang';
 const note=row.cancelled?'Innstilt':row.changed
   ?(row.delayed?'Forsinket · ':'Tid endret · ')+'planlagt '+clock(row.planned)
   :(row.realtime?'Sanntidsdata · ':'Planlagt tid · ')+tag.toLowerCase();
 return `<div class="speedboat-row ${row.direction==='ANK'?'is-arrival':''} ${row.cancelled?'is-cancelled':''}">
  <span class="speedboat-direction">${row.direction}</span>
  <div class="speedboat-main"><strong>${escapeHtml(row.code)}</strong> <small>${escapeHtml(tag)} · ${escapeHtml(row.label)}</small>
  <small>${escapeHtml(note)}</small></div>
  <div class="speedboat-clock"><strong>${clock(row.when)}</strong>
   <small${!row.changed?' data-unchanged="true"':''}>${row.changed?'Ny tid':'Planlagt'}</small></div>
 </div>`;
}
function render(){
 const nodes=['speedboat-list-side','speedboat-list'].map(id=>document.getElementById(id)).filter(Boolean);
 if(!nodes.length)return;
 const rows=toRows(lastCalls||[],Date.now(),Infinity);
 const state=health();
 for(const node of nodes){
 const compact=node.id==='speedboat-list-side';
 const chosen=compact?nextBoatPair(rows):rows.slice(0,2);
 const html=state==='pending'?'<div class="schedule-empty">Henter rutetider fra Entur…</div>':state==='unavailable'?'<div class="schedule-empty">Oppdaterte rutetider fra Entur er ikke tilgjengelige.</div>':(chosen.length?chosen.map(rowHtml).join(''):'<div class="schedule-empty">Ingen kommende avganger eller ankomster for rute 800/805 i mottatt rutetabell.</div>')+(state==='limited'?'<small class="live-schedule-source" data-state="limited">Siste rutetider kan være utdaterte.</small>':'');
  const expanded=Boolean(node.querySelector?.('.schedule-more')?.open);
  const extra=state==='available'||state==='limited'?rows.filter(row=>!chosen.includes(row)).slice(0,4):[];
  node.innerHTML=html+(extra.length?'<details class="schedule-more"'+(expanded?' open':'')+'><summary>Flere båttider ('+extra.length+')</summary>'+extra.map(rowHtml).join('')+'</details>':'');
 }
}
async function refresh(){
 try{
  const calls=await fetchBoard();
  lastCalls=calls;
  lastUpdated=Date.now();lastFailed=false;attempted=true;
  for(const call of calls){
   const code=text(call?.serviceJourney?.line?.publicCode),planned=Date.parse(call.aimedDepartureTime||'');
   if(call.cancellation!==true||call.forBoarding===false||!['800','805'].includes(code)||!Number.isFinite(planned)||planned<Date.now()-300000||planned>Date.now()+24*3600000)continue;
   window.KsuNews?.publish({id:'boat:'+code+'|'+planned+'|'+text(call.destinationDisplay?.frontText),priority:2,category:'sjo',source:'ENTUR',title:'Hurtigbåt '+code+' innstilt',area:text(call.destinationDisplay?.frontText)+' · planlagt '+clock(planned),updated_at:new Date().toISOString()});
  }
  render();
 }catch(err){
  console.warn('Hurtigbåtruter fra Entur er ikke tilgjengelige:',err);
  lastFailed=true;attempted=true;render();
 }
}
window.KsuSpeedboatSchedule={toRows,pickKristiansundQuay,render,refresh,health};
if(typeof document!=='undefined'&&(document.getElementById('speedboat-list-side')||document.getElementById('speedboat-list'))){
 void refresh();
 setInterval(refresh,REFRESH_MS);
 setInterval(render,60000);
}
})();
