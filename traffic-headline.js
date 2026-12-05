/* Fixed-height, non-scrolling live headlines. Only observed/qualified events. */
(function(){
'use strict';
const banner=document.getElementById('traffic-headline');
const tag=document.getElementById('traffic-headline-tag');
const title=document.getElementById('traffic-headline-title');
const note=document.getElementById('traffic-headline-note');
if(!banner||!tag||!title||!note)return;
const fallback={category:'OVERSIKT',message:'Lokaloversikten oppdateres automatisk',detail:'Trafikk, vær og lokale meldinger fra tilgjengelige kilder'};
let activeKey='',shownSince=0;
function short(value,length){return String(value||'').replace(/\s+/g,' ').trim().slice(0,length);}
function roadHeadlines(){
 const snapshot=window.KsuRoadStatus?.getCurrentSnapshot?.();
 if(!snapshot)return [];
 const now=Date.now(),all=[...Object.values(snapshot.roads||{}).flat(),...(snapshot.local||[])],seen=new Set(),out=[];
 for(const e of all){
  const place=short(e?.place,95),message=short(e?.message,120);
  if(!place||!message)continue;
  const start=Date.parse(e.start||''),end=Date.parse(e.end||'');
  if(Number.isFinite(end)&&end<now)continue;
  const planned=Number.isFinite(start)&&start>now;
  if(planned&&start-now>24*3600000)continue;
  const category=/stengt|stengning|closed/i.test(message)?'VEITRAFIKK':/veg(?:-|\s*)arbeid|veiarbeid|maintenanceworks/i.test(message+' '+e.type)?'VEGARBEID':'TRAFIKKMELDING';
  const placeName=place.replace(/^(?:[RF]v\.?\s*\d+|E\s*\d+)\s+/i,'').split(/\s+i Kristiansund|\s+-\s+/i)[0].slice(0,50);
  const key=placeName.toLowerCase()+'|'+category;
  if(seen.has(key))continue;seen.add(key);
  out.push({level:category==='VEITRAFIKK'&&!planned?1:planned?5:3,
   category:planned?'PLANLAGT':category,
   message:(planned?'Planlagt: ':'Registrert: ')+placeName,
   detail:message+' · '+(planned?'Planlagt innen 24 timer':'DATEX · aktuell status ikke bekreftet'),mapSource:'traffic',mapId:window.KsuLocalEventMap?.roadId(e)});
 }
 return out.slice(0,3);
}
let waterNotices=[],waterCheckedAt=0;
async function refreshWaterNotices(){
 try{
  const r=await fetch('https://flyradar-ksu.vidar-skoglund.workers.dev/water-notices',{signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('HTTP '+r.status);
  const data=await r.json();
  if(!data.ok||!Array.isArray(data.notices))throw Error('Invalid feed');
  waterNotices=data.notices.filter(n=>n.live_visible!==false&&typeof n.title==='string'&&typeof n.url==='string'&&n.url.startsWith('https://www.kristiansund.kommune.no/aktuelt/')).slice(0,2);
  waterCheckedAt=Date.now();
 }catch(_){waterNotices=[];waterCheckedAt=0;}
}
function waterHeadlines(){
 if(Date.now()-waterCheckedAt>600000)return [];
 return waterNotices.map(n=>({level:n.incident_status==='boil_advisory_reported'?2:4,priorityWater:!['boil_advisory_lifted_reported','supply_restored_reported'].includes(n.incident_status),category:'VANN OG AVLØP',message:typeof n.display_title==='string'&&n.display_title.trim()?n.display_title:n.title,detail:'Kristiansund kommune · sist meldte status · les originalmelding',url:n.url,mapSource:'water',mapId:n.id}));
}
refreshWaterNotices();
setInterval(refreshWaterNotices,300000);
// Highest priority is shared by current safety events and explicitly identified response services.
function headlinePriority(x){
 if(x.state==='ended')return 6;
 if(x.priorityResponse===true||x.priorityWater===true||x.priorityPower===true||x.category==='LYN OG TORDEN'||x.category==='FAREVARSEL'||(x.category==='POLITILOGGEN'&&x.state==='active'))return 0;
 return x.level;
}
function collect(){
 const live=typeof window.KsuHeadlineData==='function'?window.KsuHeadlineData():[];
 const police=window.KsuPoliceStatus?.headlines?.()||[];
 const alerts=window.KsuWeather?.localAlerts?.()?.items||[];
 const items=[...alerts,...waterHeadlines(),...roadHeadlines(),...police,...(Array.isArray(live)?live:[])];
 return items.length?items.sort((a,b)=>headlinePriority(a)-headlinePriority(b)):[fallback];
}
// Reuse existing snapshots: no extra requests for the overview.
const localList=document.getElementById('local-event-list');
const localMore=document.getElementById('local-events-more');
const localSourceStatus=document.getElementById('local-source-status');
let localListKey='',showAllLocal=false;
localMore?.addEventListener('click',()=>{showAllLocal=!showAllLocal;renderLocalEvents();});
let sourceRenderKey='';
function criticalSourceGaps(rows){
 const critical=new Set(['Politiloggen','Vannmeldinger','Røde/oransje farevarsler','Lynobservasjoner','Tordenvarsler']);
 return rows.filter(([name,state])=>critical.has(name)&&state==='unavailable').map(([name])=>name);
}
function renderSourceHealth(police,road,alerts,thunder){
 const root=document.getElementById('live-source-health');if(!root)return;
 const traffic=window.KsuTrafficHealth?.()||{},weather=window.KsuWeather?.weatherHealth?.()||{};
 const ais=window.KsuAisOverview?.();
 const rows=[
  ['Fly',traffic.aircraft||'pending'],
  ['Fartøy · AIS',ais?.state||traffic.vessels||'pending',ais?.count],
  ['Flytider · Avinor',window.KsuFlightSchedule?.health?.()||'pending'],
  ['Hurtigbåt · Entur',window.KsuSpeedboatSchedule?.health?.()||'pending'],
  ['Politiloggen',police?.available?police.partial?'limited':'available':'unavailable'],
  ['Veitrafikk · DATEX',road&&!road.stale?road.complete?'available':'limited':'unavailable'],
  ['Vannmeldinger',waterCheckedAt>0&&Date.now()-waterCheckedAt<=600000?'available':'unavailable'],
  ['Strøm · Mellom',window.KsuPowerHealth?.()||'not-connected'],
  ['Værprognose · MET',weather.forecast||'pending'],
  ['Målinger · Kvernberget',weather.observation||'pending'],
  ['Røde/oransje farevarsler',alerts?.available?'available':'unavailable'],
  ['Lynobservasjoner',thunder?.lightning?'available':'unavailable'],
  ['Tordenvarsler',thunder?.warnings?'available':'unavailable']
 ];
 const key=JSON.stringify(rows);if(key===sourceRenderKey)return;sourceRenderKey=key;
 const gaps=criticalSourceGaps(rows),warning=document.getElementById('source-warning');
 if(warning){
  warning.hidden=!gaps.length;
  warning.textContent='Kildeavvik ('+gaps.length+')';
  warning.title='Ikke bekreftet oppdatert: '+gaps.join(', ');
  warning.setAttribute?.('aria-label',warning.title+' – åpne datakilder');
 }
 root.replaceChildren();
 const labels={available:'Data mottatt',limited:'Begrenset',unavailable:'Ikke bekreftet',pending:'Kontrollerer',paused:'Pauset','not-connected':'Ikke tilkoblet'};
 for(const [name,state,count] of rows){
  const row=document.createElement('div');row.className='live-source-row';
  const label=document.createElement('span');label.textContent=name;
  const value=document.createElement('span');value.className='live-source-state';value.dataset.state=state;value.textContent=(labels[state]||labels.unavailable)+(Number.isInteger(count)?' · '+count+' fartøy':'');
  row.append(label,value);root.append(row);
 }
}
function visibleLocalEvents(items,expanded,limit){
 if(expanded)return items;
 // All high-priority events remain visible even if they exceed the normal limit.
 const urgent=items.filter(x=>headlinePriority(x)===0);
 return [...urgent,...items.filter(x=>headlinePriority(x)!==0).slice(0,Math.max(0,limit-urgent.length))];
}
function renderLocalEvents(){
 if(!localList)return;
 const police=window.KsuPoliceStatus?.localEvents?.();
 const road=window.KsuRoadStatus?.getCurrentSnapshot?.();
 const live=typeof window.KsuHeadlineData==='function'?window.KsuHeadlineData():[];
 const priorityTraffic=(Array.isArray(live)?live:[]).filter(x=>x.priorityResponse===true);
 const weather=(Array.isArray(live)?live:[]).filter(x=>x.category==='LYN OG TORDEN');
 const alerts=window.KsuWeather?.localAlerts?.();
 const thunder=window.KsuThunderStatus?.();
 renderSourceHealth(police,road,alerts,thunder);
 const items=[...(alerts?.items||[]),...(police?.items||[]),...waterHeadlines(),...roadHeadlines(),...weather,...priorityTraffic].sort((a,b)=>headlinePriority(a)-headlinePriority(b));
 const unavailable=[!police?.available?'Politiloggen':null,(!road||road.stale)?'Veitrafikk':null,Date.now()-waterCheckedAt>600000?'Vannmeldinger':null,!alerts?.available?'MET farevarsler':null,!thunder?.lightning?'Lynobservasjoner':null].filter(Boolean);
 const limited=[road&&!road.complete?'Veitrafikk':null,police?.available&&police.partial?'Politiloggen':null].filter(Boolean);
 const compact=window.matchMedia('(display-mode:browser), (display-mode:standalone)').matches&&!document.body.classList.contains('radar-immersive');
 const defaultRows=visibleLocalEvents(items,false,compact?2:4);
 const shown=visibleLocalEvents(items,showAllLocal,compact?2:4);
 if(localMore){localMore.hidden=items.length<=defaultRows.length;localMore.setAttribute('aria-expanded',String(showAllLocal));localMore.textContent=showAllLocal?'Vis færre':'Vis flere ('+(items.length-defaultRows.length)+')';}
 const mapAvailable=shown.map(x=>Boolean(x.mapSource&&window.KsuLocalEventMap?.has(x.mapSource,x.mapId)));
 const key=JSON.stringify([shown,unavailable,limited,mapAvailable,compact]);
 if(key===localListKey)return;
 localListKey=key;localList.replaceChildren();
 for(const [index,x] of shown.entries()){
  const row=document.createElement('div');row.className='live-event-row';row.dataset.kind=x.category;
  if(x.state)row.dataset.state=x.state;
  if(x.severity)row.dataset.severity=x.severity;
  const dot=document.createElement('span');dot.className='live-event-dot';dot.setAttribute('aria-hidden','true');
  const content=document.createElement('div');
  const label=document.createElement('div');label.className='live-event-tag';label.textContent=x.category;
  const heading=document.createElement('div');heading.className='live-event-title';
  const mobile=window.matchMedia('(max-width:899px)').matches;
  const water=mobile&&x.mapSource==='water'?waterNotices.find(n=>String(n.id)===String(x.mapId)):null;
  const street=water?.title.match(/\bi\s+([\p{Lu}][\p{L} .'-]{1,65}?(?:gate|gata|veien|vegen))(?=\s|$|[,.–-])/u)?.[1];
  const message=street?street+' – '+(water.incident_status==='boil_advisory_reported'?'kokeanbefaling, sist meldt':x.message):x.message;
  if(x.url&&/^https:\/\/(?:www\.politiet\.no|www\.kristiansund\.kommune\.no)\//.test(x.url)){
   const a=document.createElement('a');a.href=x.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=message;heading.append(a);
  }else heading.textContent=message;
  const detail=document.createElement('div');detail.className='live-event-detail';detail.textContent=x.detail||'';
  const titleLine=document.createElement('div');titleLine.className='live-event-title-line';titleLine.append(heading);
  content.append(label,titleLine);
  if(compact&&(headlinePriority(x)!==0||water)&&x.detail){
   const more=document.createElement('details');more.className='live-event-extra';
   const summary=document.createElement('summary');summary.textContent='Meldingsdetaljer';
   more.append(summary,detail);content.append(more);
  }else content.append(detail);
  if(mapAvailable[index]){
   const locate=document.createElement('button');locate.type='button';locate.className='live-event-locate';locate.textContent='Kart';
   const action=x.mapSource==='warning'?'Vis varselområde':x.mapSource==='lightning'?'Vis siste lyn':'Vis på kart';
   locate.title=action;
   locate.setAttribute('aria-label',action+': '+x.message);
   locate.addEventListener('click',()=>{
    if(!window.KsuLocalEventMap?.show(x.mapSource,x.mapId)){
     locate.textContent='Kart –';locate.title='Sted ikke tilgjengelig';locate.setAttribute('aria-label','Sted ikke tilgjengelig: '+x.message);locate.disabled=true;
    }
   });
   titleLine.append(locate);
  }
  row.append(dot,content);localList.append(row);
 }
 if(!shown.length){
  const info=document.createElement('div');info.className='live-event-empty';
  info.textContent='Ingen meldinger å vise fra mottatte kilder.';
  localList.append(info);
 }
 document.body.classList.add('live-compact-ready');
 const sourceSummary=document.getElementById('local-source-summary');
 if(sourceSummary)sourceSummary.textContent=unavailable.length||limited.length?'Datakilder · begrenset dekning':'Datakilder og tilgjengelighet';
 if(localSourceStatus)localSourceStatus.textContent=[unavailable.length?'Ikke bekreftet oppdatert: '+unavailable.join(', ')+'.':null,limited.length?'Delvis datasett: '+limited.join(', ')+'.':null].filter(Boolean).join(' ');
}
function show(x){
 const key=x.category+'|'+x.message+'|'+x.detail+'|'+(x.url||'');
 if(key===activeKey)return;
 activeKey=key;
 banner.dataset.kind=x.category;
 tag.textContent=short(x.category,22);
 title.replaceChildren();
 if(x.url){const a=document.createElement('a');a.href=x.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=short(x.message,92);a.style.color='inherit';a.style.textDecoration='underline';title.append(a);}else title.textContent=short(x.message,92);
 note.textContent=short(x.detail,115);
}
function publishRoadNews(){
 const snapshot=window.KsuRoadStatus?.getCurrentSnapshot?.();
 if(!snapshot)return;
 const now=Date.now();
 for(const e of [...Object.values(snapshot.roads||{}).flat(),...(snapshot.local||[])]){
 const message=short(e?.message,120),place=short(e?.place,95);
 if(!place||!/stengt|stengning|closed/i.test(message)||/ikke stengt|åpnet|gjenåpnet|planlagt/i.test(message))continue;
 const start=Date.parse(e.start||''),end=Date.parse(e.end||'');
 if(!Number.isFinite(start)||start>now||now-start>24*3600000||(Number.isFinite(end)&&end<now))continue;
 window.KsuNews?.publish({id:'road:'+place+'|'+start,priority:1,category:'trafikk',source:'VEGVESENET',title:'Meldt veistengning',area:place,updated_at:e.start});
 }
}
// Recur with current safety advice, while allowing other headlines their turn.
function chooseHeadline(items,now){
 const slot=Math.floor(now/12000);
 const urgent=items.filter(x=>headlinePriority(x)===0);
 if(!urgent.length)return items[slot%items.length];
 const other=items.filter(x=>!urgent.includes(x));
 if(!other.length)return urgent[slot%urgent.length];
 // Three of four slots for safety, each group rotates independently.
 const group=Math.floor(slot/4);
 return slot%4===3?other[group%other.length]:urgent[(slot-group)%urgent.length];
}
function cycle(){
 publishRoadNews();
 renderLocalEvents();
 const items=collect();
 const now=Date.now();
 // Display each message for 12 seconds, without shifting other elements.
 show(chooseHeadline(items,now));
 shownSince=now;
}
cycle();
setInterval(cycle,3000);
})();
