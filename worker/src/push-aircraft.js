// Phase 1: explicit subscriptions and fresh aircraft entry events.
export function pushCategories(values){
 return ['aircraft50','aircraft25','police'].filter(x=>Array.isArray(values)&&values.includes(x));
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
  items[key]={inside50,inside25,last:now};
  if(!baseline){
   if(inside25&&!prior?.inside25)events.push({...a,category:'aircraft25'});
   if(inside50&&!prior?.inside50)events.push({...a,category:'aircraft50'});
  }
 }
 // Retain recent missing objects so intermittent reception does not retrigger.
 for(const [key,p] of Object.entries(old))if(!Object.hasOwn(items,key)&&now-p.last<15*60000)items[key]=p;
 return {state:{at:now,items},events};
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
