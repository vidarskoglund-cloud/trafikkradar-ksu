/* Public Politiloggen notices for Kristiansund.
   Privacy-safe: no incident narratives, persons or exact inferred locations. */
(function(){
'use strict';
const URL='https://flyradar-ksu.vidar-skoglund.workers.dev/police';
const REFRESH=60*1000;
const POLICE_UI_VERSION='12';
const list=document.getElementById('police-incidents');
const stamp=document.getElementById('police-update');
let incidents=[],lastGood=0,healthy=false,partial=false;
function isTrafficControl(i){return /trafikk?kontroll|fartskontroll|hastighetskontroll/i.test(String(i.label||''));}
function eventLabel(i){return String(i.label||categoryName(i.category)).slice(0,44);}
function maxAge(i){return isTrafficControl(i)?30*60000:i.active?6*3600000:24*3600000;}
function policeUrl(i){
 const id=String(i.id||'');
 return /^[a-zA-Z0-9_-]{4,70}$/.test(id)?'https://www.politiet.no/politiloggen/hendelse/'+encodeURIComponent(id):'';
}
function clock(value){
 const t=Date.parse(value||'');
 return Number.isFinite(t)?new Intl.DateTimeFormat('nb-NO',
  {hour:'2-digit',minute:'2-digit',timeZone:'Europe/Oslo'}).format(t):'';
}
function validCategory(kind){return ['trafikk','brann','redning','orden','annen'].includes(kind);}
function categoryName(kind){
 return kind==='brann'?'Brann':kind==='trafikk'?'Trafikk':kind==='orden'?'Ro og orden':kind==='redning'?'Redning':'Politihendelse';
}
function localTime(value){const t=Date.parse(value||'');return Number.isFinite(t)?t:0;}
// Compare the displayed Oslo clock as an independent safety guard too.
// Some source timestamps can be updated independently of the incident time;
// a traffic-control notice must not remain visible when its displayed time
// is already several hours old. Avoid inventing a precise incident location.
function osloClockMinutes(value){
 const parsed=Date.parse(value||'');
 if(!Number.isFinite(parsed))return null;
 const parts=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',
   hourCycle:'h23',timeZone:'Europe/Oslo'}).formatToParts(parsed);
 const hour=Number(parts.find(p=>p.type==='hour')?.value);
 const minute=Number(parts.find(p=>p.type==='minute')?.value);
 return Number.isFinite(hour)&&Number.isFinite(minute)?hour*60+minute:null;
}
function trafficControlAgeOk(i,now){
 if(!isTrafficControl(i))return true;
 const event=osloClockMinutes(i.updated_at);
 const clockNow=osloClockMinutes(new Date(now).toISOString());
 if(event===null||clockNow===null)return false;
 // Local clock rollover is allowed, but the older timestamp guard still
 // rejects events from prior days at the same clock time.
 return ((clockNow-event+1440)%1440)<30;
}
function recent(){
 const now=Date.now();
 return incidents.filter(i=>validCategory(i.category)&&
  now-localTime(i.updated_at)>=0&&now-localTime(i.updated_at)<maxAge(i)&&
  localTime(i.updated_at)<=now+300000&&trafficControlAgeOk(i,now));
}
function render(){
 if(!list)return;
 const current=recent().sort((a,b)=>Number(!isTrafficControl(b)&&b.active)-Number(!isTrafficControl(a)&&a.active));
 list.replaceChildren();
 if(stamp)stamp.textContent=healthy?'Politiloggen v'+POLICE_UI_VERSION+' · '+clock(new Date().toISOString()):'Ikke oppdatert';
 if(!healthy){
  const el=document.createElement('div');el.className='police-empty';
  el.textContent='Politiloggen er utilgjengelig akkurat nå';list.append(el);return;
 }
 if(!current.length){
  const el=document.createElement('div');el.className='police-empty';
  el.textContent='Ingen nye politimeldinger i området';list.append(el);return;
 }
 for(const item of current){
  const row=document.createElement('div');row.className='police-row';
  const main=document.createElement('span');main.className='police-row-title';
  const area=String(item.public_place||item.landmark||item.street||item.area||'Kristiansund').slice(0,45);
  const link=policeUrl(item);
  const content=eventLabel(item)+' · '+area;
  if(link){
   const anchor=document.createElement('a');
   anchor.href=link;anchor.target='_blank';anchor.rel='noopener noreferrer';
   anchor.textContent=content;
   main.append(anchor);
  }else main.textContent=content;
  const when=document.createElement('span');when.className='police-row-time';
  when.textContent=clock(item.updated_at)+(item.active?'':' · avsluttet');
  row.append(main,when);list.append(row);
 }
 const note=document.createElement('small');note.className='police-note';
 note.textContent='Kilde: Politiloggen · ikke nødvendigvis pågående · område, ikke eksakt sted.'+(partial?' Delvis datasett.':'');
 list.append(note);
}
window.KsuPoliceStatus={
 localEvents(){
  if(!healthy||Date.now()-lastGood>180000)return {available:false,partial:false,items:[]};
  return {available:true,partial,items:recent().map(item=>({
    level:isTrafficControl(item)?7:item.active?(['trafikk','brann','redning'].includes(item.category)?2:4):6,category:'POLITILOGGEN',
    message:eventLabel(item)+' · '+String(item.public_place||item.landmark||item.street||item.area||'Kristiansund').slice(0,60),
    detail:clock(item.updated_at)+' · '+(item.active?'Pågående ifølge Politiloggen':'Avsluttet ifølge Politiloggen'),
    state:item.active?'active':'ended',url:policeUrl(item),...((item.map_eligible===false&&item.area_only!==true)||isTrafficControl(item)?{}:{mapSource:'police',mapId:item.id})
  }))};
 },
 headlines(){
  if(!healthy||Date.now()-lastGood>180000)return [];
  return recent().filter(item=>!isTrafficControl(item)&&
     Date.now()-localTime(item.updated_at)<(item.active?2*3600000:30*60000))
   .slice(0,2).map(item=>({
    level:item.active?0:6,state:item.active?'active':'ended',
    category:'POLITILOGGEN',
    message:eventLabel(item)+' · '+String(item.public_place||item.landmark||item.street||item.area||'Kristiansund').slice(0,45),
    detail:'Politiloggen '+clock(item.updated_at)+' · '+(item.active?'Pågående':'Avsluttet'),url:policeUrl(item)
   }));
 }
};
const announced=new Set();
try{for(const id of JSON.parse(sessionStorage.getItem('ksu-police-announced')||'[]'))announced.add(id);}catch(_){}
const newsQueue=[];let newsShowing=false;
function showNextPoliceNews(){
 if(newsShowing||!newsQueue.length)return;
 newsQueue.sort((a,b)=>(a.priority??0)-(b.priority??0));
 const item=newsQueue.shift();newsShowing=true;
 const color=({trafikk:'#ef4444',brann:'#f59e0b',redning:'#60a5fa'})[item.category]||'#f59e0b';
 const box=document.createElement('aside');
 box.setAttribute('role','status');
 box.style.cssText='position:fixed;z-index:100000;top:calc(env(safe-area-inset-top,0px) + 58px);left:50%;transform:translateX(-50%);width:min(420px,calc(100vw - 28px));box-sizing:border-box;background:#102638;color:#fff;border:1px solid #506273;border-left:5px solid '+color+';border-radius:12px;padding:12px 42px 12px 14px;box-shadow:0 5px 22px #0006;font:15px system-ui,sans-serif;';
 const tag=document.createElement('div');tag.textContent=(item.noticeType||'NY HENDELSE')+' · '+(item.source||'POLITILOGGEN');tag.style.cssText='font-size:11px;font-weight:700;color:'+color;
 const title=document.createElement('div');title.textContent=item.title||eventLabel(item)+' – Kristiansund';title.style.cssText='font-weight:700;margin:4px 0';
 const place=document.createElement('div');place.textContent=String(item.public_place||item.landmark||item.street||item.area||'Kristiansund');
 const time=document.createElement('small');time.textContent=clock(item.updated_at)+' · '+(item.source||'Politiet');time.style.color='#b9d0df';
 const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Lukk nyhetsvarsel');close.style.cssText='position:absolute;right:8px;top:8px;background:transparent;color:white;border:0;font-size:25px;cursor:pointer;padding:4px 8px';
 const bar=document.createElement('div');bar.style.cssText='height:3px;background:'+color+';margin-top:10px;transform-origin:left;transition:transform '+(item.policeEventId?30:15)+'s linear';
 box.append(tag,title,place,time,close);if(item.policeEventId){const link=policeUrl({id:item.policeEventId});if(link){const a=document.createElement('a');a.href=link;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Les hendelsesforløpet hos politiet';a.style.cssText='display:block;color:#b9d0ff;margin-top:8px';box.append(a);}}box.append(bar);document.body.append(box);
 let timer;function dismiss(){clearTimeout(timer);box.remove();newsShowing=false;showNextPoliceNews();}
 close.onclick=dismiss;timer=setTimeout(dismiss,item.policeEventId?30000:15000);
 requestAnimationFrame(()=>requestAnimationFrame(()=>{bar.style.transform='scaleX(0)';}));
}
window.KsuNews={publish(item){
 if(!item?.id||announced.has(item.id))return;
 announced.add(item.id);newsQueue.push(item);
 try{sessionStorage.setItem('ksu-police-announced',JSON.stringify([...announced].slice(-200)));}catch(_){}
 showNextPoliceNews();
}};
let policeBaseline=false;
const policeVersions=new Map();
function announcePoliceNews(){
 const now=Date.now();
 for(const item of recent()){
  if(!item.id||isTrafficControl(item))continue;
  const id=String(item.id),version=String(item.updated_at)+'|'+String(item.active);
  const previous=policeVersions.get(id);
  policeVersions.set(id,version);
  if(previous===version||now-localTime(item.updated_at)>30*60000)continue;
  if(!policeBaseline)continue;
  const key='police:'+id+':'+version;
  if(announced.has(key))continue;
  announced.add(key);
  for(let n=newsQueue.length-1;n>=0;n--)if(newsQueue[n].policeEventId===id)newsQueue.splice(n,1);
  newsQueue.push({...item,id:key,policeEventId:id,noticeType:!item.active?'AVSLUTTET':previous?'OPPDATERT HENDELSE':'NY HENDELSE'});
 }
 policeBaseline=true;
 try{sessionStorage.setItem('ksu-police-announced',JSON.stringify([...announced].slice(-200)));}catch(_){}
 showNextPoliceNews();
}
async function refresh(){
 try{
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),18000);
  let response;
  try{response=await fetch(URL,{cache:'no-store',credentials:'omit',signal:controller.signal});}
  finally{clearTimeout(timer);}
  if(!response.ok)throw Error('HTTP '+response.status);
  const json=await response.json();
  if(!json.ok||!Array.isArray(json.incidents))throw Error('Uventet API-svar');
  incidents=json.incidents.filter(i=>i&&validCategory(i.category)&&
   typeof i.updated_at==='string'&&typeof i.area==='string');
  healthy=true;partial=json.partial===true;lastGood=Date.now();
  window.KsuPoliceMap?.update(recent());
  announcePoliceNews();
 }catch(error){
  healthy=false;
  console.warn('Politiloggen kan ikke oppdateres:',error);
  // No stale pins when upstream is unavailable.
  window.KsuPoliceMap?.update([]);
 }
 render();
}
render();void refresh();
setInterval(refresh,REFRESH);
setInterval(render,60000);
})();
