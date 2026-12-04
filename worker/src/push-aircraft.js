// Phase 1: explicit subscriptions and fresh aircraft entry events.
export function pushCategories(values){
 return ['aircraft50','aircraft25','police','water','roads','weather','lightning','rescue','ambulance'].filter(x=>Array.isArray(values)&&values.includes(x));
}
export function validPushSubscription(s){
 try{
  if(typeof s?.endpoint!=='string'||s.endpoint.length>2048)return false;
  const u=new URL(s.endpoint);
  const host=u.hostname.toLowerCase();
  const allowed=host==='web.push.apple.com'||host.endsWith('.push.apple.com')||host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host.endsWith('.notify.windows.com');
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&allowed&&u.pathname.length>1&&
   /^[A-Za-z0-9_-]{86,90}$/.test(s.keys?.p256dh||'')&&/^[A-Za-z0-9_-]{22,24}$/.test(s.keys?.auth||'');
 }catch{return false;}
}
export function advanceAircraftPush(previous,observations,now){
 // A restart or data gap establishes a baseline, never a burst of old alerts.
 const baseline=!previous||!Number.isFinite(previous.at)||now-previous.at>5*60000;
 const old=baseline?{}:previous.items||{};
 const items={},events=[];
 for(const a of observations){
  const key=String(a.key||'');
  if(!/^[a-z0-9_-]{1,32}$/i.test(key)||!Number.isFinite(a.distance)||a.distance<0)continue;
  const prior=Object.hasOwn(old,key)?old[key]:null;
  const inside50=a.distance<=50||Boolean(prior?.inside50&&a.distance<=52);
  const inside25=a.distance<=25||Boolean(prior?.inside25&&a.distance<=27);
  const role=['rescue','ambulance'].includes(a.role)?a.role:null;
  items[key]={inside50,inside25,last:now,role};
  // New role subscriptions do not replay aircraft already present at upgrade.
  if(!baseline&&previous?.roleVersion===1&&inside25&&role&&(!prior?.inside25||prior.role!==role))
   events.push({key,category:role});
  if(!baseline){
   if(inside25&&!prior?.inside25)events.push({...a,category:'aircraft25'});
   if(inside50&&!prior?.inside50)events.push({...a,category:'aircraft50'});
  }
 }
 // Retain recent missing objects so intermittent reception does not retrigger.
 for(const [key,p] of Object.entries(old))if(!Object.hasOwn(items,key)&&now-p.last<15*60000)items[key]=p;
 return {state:{at:now,items,roleVersion:1},events};
}
export function selectAircraftPush(events,categories){
 const selected=events.filter(e=>categories.includes(e.category));
 // If both thresholds are crossed in one sample, prefer the closest threshold.
 const seen=new Set();
 return selected.filter(e=>{if(seen.has(e.key))return false;seen.add(e.key);return true;});
}

// Phase 2a: one alert per new public police thread; never publish narrative,
// personal information, exact locations, or operational police details.
export function advancePolicePush(previous,incidents,now){
 const baseline=!previous||!Number.isFinite(previous.at)||now-previous.at>15*60000;
 const seen=Object.create(null);
 for(const [id,at] of Object.entries(previous?.seen||{})){
  if(/^[a-zA-Z0-9_-]{4,70}$/.test(id)&&Number.isFinite(at)&&now-at<48*3600000)seen[id]=at;
 }
 const events=[];
 for(const row of incidents){
  const id=String(row?.id||''),updated=Date.parse(row?.updated_at||'');
  if(!/^[a-zA-Z0-9_-]{4,70}$/.test(id)||!Number.isFinite(updated)||updated>now+60000||now-updated>24*3600000)continue;
  const known=Object.hasOwn(seen,id);
  seen[id]=now;
  if(!baseline&&!known&&row.active===true&&now-updated<=10*60000){
   const labels={trafikk:'Trafikkmelding',brann:'Brannmelding',redning:'Redningsmelding',orden:'Ro og orden'};
   const title=Object.hasOwn(labels,row.category)?labels[row.category]:'Politihendelse';
   events.push({key:id,category:'police',title});
  }
 }
 return {state:{at:now,seen},events:events.slice(0,10)};
}

// Explicit operational description only; never infer a role from aircraft type.
export function publicAircraftRole(a){
 const f=String(a?.flight||'').trim().toUpperCase();
 const op=(String(a?.ownOp||a?.operator||'')+' '+String(a?.desc||'')).toLowerCase();
 if(f==='BNOV'||/\b(?:luftambulanse|air ambulance|air medical|air ambulance service)\b/.test(op))return 'ambulance';
 if(/^SAR(?:\d|$)|^RESCUE\b/.test(f)||/\b(?:search and rescue|redningshelikopter|redningstjeneste|rescue helicopter|sar mission)\b/.test(op))return 'rescue';
 return null;
}
export const LOCAL_PUSH_SOURCES=[
 {category:'water',path:'/water-notices',every:5,offset:1},
 {category:'weather',path:'/weather-alerts',every:10,offset:2},
 {category:'lightning',path:'/thunder',every:5,offset:3},
 {category:'roads',path:'/datex/roads',every:5,offset:4}
];
const localTitles={water:'Ny vannmelding',roads:'Meldt veistengning',weather:'MET-farevarsel',lightning:'Lyn registrert nær Kristiansund'};
function eventKey(parts){
 // Stable local dedupe key, not a source text stored in state.
 const text=parts.map(x=>String(x??'').slice(0,250)).join('|');
 let a=2166136261,b=5381;
 for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b,33)^c;}
 return (a>>>0).toString(16)+'-'+(b>>>0).toString(16);
}
export function localPushSnapshot(category,data,now,distance){
 if(data?.ok!==true||data.stale===true)return null;
 const checked=Date.parse(data.checked_at||data.generated_at||'');
 if(!Number.isFinite(checked)||checked>now+60000||now-checked>15*60000)return null;
 const events=[];
 const add=(key,title=localTitles[category])=>events.push({key,category,title});
 if(category==='water'){
  if(!Array.isArray(data.notices))return null;
  for(const n of data.notices){
   if(/^\d{1,16}$/.test(String(n?.id||'')))add(eventKey([n.id]));
  }
 }else if(category==='roads'){
  if(!data.roads||!Array.isArray(data.local))return null;
  for(const n of [...Object.values(data.roads).flat(),...data.local]){
   if(!n||typeof n.place!=='string'||!n.place.trim())continue;
   const start=Date.parse(n.start||''),end=Date.parse(n.end||'');
   if(!Number.isFinite(start)||start>now||Number.isFinite(end)&&end<=now||String(n.validity||'').toLowerCase()!=='active')continue;
   const msg=String(n.message||'');
   if(!/\b(?:stengt|stenges|closed|roadclosed)\b/i.test(msg+' '+String(n.type||''))||/\b(?:ikke stengt|delvis stengt|ett felt stengt|stenges ikke|åpen|gjenåpnet|reopened)\b/i.test(msg))continue;
   add(eventKey([n.place,n.start]));
  }
 }else if(category==='weather'){
  if(!Array.isArray(data.alerts))return null;
  for(const n of data.alerts){
   const end=Date.parse(n?.end||''),start=Date.parse(n?.start||'');
   if(!['orange','red'].includes(n?.level)||!n.id||!Number.isFinite(start)||!(end>now))continue;
   add(eventKey([n.title,n.area,n.start,n.level]),n.level==='red'?'Rødt MET-farevarsel':'Oransje MET-farevarsel');
  }
 }else if(category==='lightning'){
  if(data.lightning?.state!=='ok'||!Array.isArray(data.lightning.strikes))return null;
  let last=0;
  for(const n of data.lightning.strikes){
   const t=Date.parse(n?.time||'');
   if(!Number.isFinite(t)||t>now+60000||now-t>30*60000||!Number.isFinite(n?.lat)||!Number.isFinite(n?.lon)||Math.abs(n.lat)>90||Math.abs(n.lon)>180||distance(n.lat,n.lon)>25)continue;
   last=Math.max(last,t);
  }
  return {at:checked,events:[],lastStrike:last};
 }else return null;
 return {at:checked,events:[...new Map(events.map(e=>[e.key,e])).values()].slice(0,100)};
}
export function advanceLocalPush(previous,snapshot,category){
 const now=snapshot.at,baseline=!previous||!Number.isFinite(previous.at)||now-previous.at>30*60000;
 if(category==='lightning'){
  const last=Number(snapshot.lastStrike)||0,old=Number(previous?.lastStrike)||0;
  const event=!baseline&&last>old&&last-old>30*60000&&now-last<=10*60000;
  return {state:{at:now,lastStrike:Math.max(last,old)},events:event?[{key:eventKey([last]),category,title:localTitles.lightning}]:[]};
 }
 const seen=Object.create(null),events=[];
 for(const [key,at] of Object.entries(previous?.seen||{}))if(/^[0-9a-f]+-[0-9a-f]+$/.test(key)&&Number.isFinite(at)&&now-at<14*86400000)seen[key]=at;
 for(const e of snapshot.events){
  if(!/^[0-9a-f]+-[0-9a-f]+$/.test(e.key))continue;
  const known=Object.hasOwn(seen,e.key);
  seen[e.key]=now;
  if(!baseline&&!known)events.push(e);
 }
 return {state:{at:now,seen},events:events.slice(0,10)};
}
