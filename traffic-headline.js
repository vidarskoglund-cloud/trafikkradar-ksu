/* Fixed-height, non-scrolling live headlines. Only observed/qualified events. */
(function(){
'use strict';
const banner=document.getElementById('traffic-headline');
const tag=document.getElementById('traffic-headline-tag');
const title=document.getElementById('traffic-headline-title');
const note=document.getElementById('traffic-headline-note');
if(!banner||!tag||!title||!note)return;
const fallback={category:'OVERSIKT',message:'Trafikkbildet oppdateres automatisk',detail:'Fly, fartøy og registrerte veihendelser fra tilgjengelige kilder'};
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
   detail:planned?'Vegvesenet · starter innen 24 timer · tid fra DATEX':
     'Vegvesenet DATEX · registrert hendelse, aktuell status ikke bekreftet'});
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
  waterNotices=data.notices.filter(n=>typeof n.title==='string'&&typeof n.url==='string'&&n.url.startsWith('https://www.kristiansund.kommune.no/aktuelt/')).slice(0,2);
  waterCheckedAt=Date.now();
 }catch(_){waterNotices=[];waterCheckedAt=0;}
}
function waterHeadlines(){
 if(Date.now()-waterCheckedAt>600000)return [];
 return waterNotices.map(n=>({level:n.incident_status==='boil_advisory_reported'?2:4,category:'VANN OG AVLØP',message:typeof n.display_title==='string'&&n.display_title.trim()?n.display_title:n.title,detail:'Kristiansund kommune · sist meldte status · les originalmelding',url:n.url}));
}
refreshWaterNotices();
setInterval(refreshWaterNotices,300000);
function collect(){
 const live=typeof window.KsuHeadlineData==='function'?window.KsuHeadlineData():[];
 const police=window.KsuPoliceStatus?.headlines?.()||[];
 const items=[...waterHeadlines(),...roadHeadlines(),...police,...(Array.isArray(live)?live:[])];
 return items.length?items.sort((a,b)=>a.level-b.level):[fallback];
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
function cycle(){
 publishRoadNews();
 const items=collect();
 const now=Date.now();
 // Display each message for 12 seconds, without shifting other elements.
 const index=Math.floor(now/12000)%items.length;
 show(items[index]);
 shownSince=now;
}
cycle();
setInterval(cycle,3000);
})();
