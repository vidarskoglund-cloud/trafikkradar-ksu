// Shared AIS vessel trails (observed positions only).
// Do not join gaps or create predicted coordinates. Retain at most 120 minutes; select a shorter visible trail by distance.
const KEEP_MS=120*60*1000;
const MAX_GAP_MS=3*60*1000;
const MAX_VESSELS=100,MAX_FIXES=300;
const RAD=Math.PI/180;
function distanceNm(a,b,c,d){
 const h=Math.sin((c-a)*RAD/2)**2+Math.cos(a*RAD)*Math.cos(c*RAD)*Math.sin((d-b)*RAD/2)**2;
 return 3440.065*2*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));
}
function timestamp(value){
 const s=String(value||'').trim().replace(' ','T');
 if(!s)return NaN;
 return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)?s:s+'Z');
}
function valid(point,now){
 return Number.isFinite(point?.lat)&&Math.abs(point.lat)<=90&&
 Number.isFinite(point?.lon)&&Math.abs(point.lon)<=180&&
 Number.isFinite(point?.at)&&point.at<=now+120000&&now-point.at<=KEEP_MS;
}
export function advanceVesselTrails(previous,vessels,now=Date.now()){
 const tracks={...previous};let changed=false;
 for(const [key,fixes] of Object.entries(tracks)){
  const good=Array.isArray(fixes)?fixes.filter(f=>valid(f,now)).slice(-MAX_FIXES):[];
  if(good.length)tracks[key]=good;
  else{delete tracks[key];changed=true;}
 }
 for(const vessel of vessels||[]){
  const id=String(vessel?.mmsi||'').trim();
  if(!/^\d{9}$/.test(id))continue;
  const point={lat:Number(vessel.lat),lon:Number(vessel.lon),at:timestamp(vessel.msgtime)};
  if(!valid(point,now))continue;
  const previousFixes=tracks[id]||[];
  const last=previousFixes[previousFixes.length-1];
  if(last&&point.at<=last.at)continue;
  const dist=last?distanceNm(last.lat,last.lon,point.lat,point.lon):0;
  if(last&&point.at-last.at<=MAX_GAP_MS&&dist<0.015)continue;
  const discontinuity=Boolean(last&&(point.at-last.at>MAX_GAP_MS||dist>1.5));
  const next=[...previousFixes,{...point,...(discontinuity?{breakBefore:true}:{})}];
  tracks[id]=next.slice(-MAX_FIXES);changed=true;
 }
 const keys=Object.keys(tracks);
 if(keys.length>MAX_VESSELS){
  keys.sort((a,b)=>(tracks[b].at(-1)?.at||0)-(tracks[a].at(-1)?.at||0));
  for(const id of keys.slice(MAX_VESSELS)){delete tracks[id];changed=true;}
 }
 return {tracks,changed};
}
export function publicVesselTrails(tracks,now=Date.now()){
 const result={};
 for(const [id,fixes] of Object.entries(tracks||{})){
  const clean=Array.isArray(fixes)?fixes.filter(f=>valid(f,now)).slice(-MAX_FIXES):[];
  if(clean.length)result[id]=clean;
 }
 return {ok:true,source:'shared AIS track history',generated_at:new Date(now).toISOString(),
  keep_minutes:120,tracks:result};
}
