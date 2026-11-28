/* Conservative, browser-local AIS berth observation for Kristiansund.
   A stopped AIS vessel is NOT automatically a confirmed quay call. */
(function(root){
'use strict';
const KEY='trafikkradar-berth-observations-v1';
// Known quay proximity areas. Coordinates are indicative, not exact berth polygons.
const QUAYS=[
 {name:'Vedkaia-området',lat:63.116005,lon:7.731658,radiusM:140},
 {name:'Vågakaia-området',lat:63.112747,lon:7.7326984,radiusM:140}
];
// The existing harbour-core radius encompasses the broader Kristiansund harbour.
// For positions outside named quay proximity, describe harbour presence only,
// because AIS cannot establish whether a vessel is alongside or at anchor.
const HARBOR={name:'Kristiansund havneområde',lat:63.1115,lon:7.7600,radiusM:2.2*1852};
const MAX_AGE=10*60*1000,MAX_GAP=10*60*1000,MIN_OBSERVE=3*60*1000;
const MAX_STAY=30*24*60*60*1000,MAX_ROWS=120;
const records=new Map();
const rad=Math.PI/180;
function metres(a,b,c,d){
 const x=Math.sin((c-a)*rad/2)**2+Math.cos(a*rad)*Math.cos(c*rad)*Math.sin((d-b)*rad/2)**2;
 return 6371000*2*Math.atan2(Math.sqrt(x),Math.sqrt(Math.max(0,1-x)));
}
function time(raw){
 const v=String(raw||'').trim().replace(' ','T');
 if(!v)return NaN;
 return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(v)?v:v+'Z');
}
function candidate(v){
 const lat=Number(v?.lat),lon=Number(v?.lon);
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;
 return QUAYS.find(q=>metres(lat,lon,q.lat,q.lon)<=q.radiusM)||
  (metres(lat,lon,HARBOR.lat,HARBOR.lon)<=HARBOR.radiusM?HARBOR:null);
}
function save(){
 try{
  const data=[...records].slice(-MAX_ROWS);
  localStorage.setItem(KEY,JSON.stringify(data));
 }catch(e){}
}
function restore(){
 try{
  const data=JSON.parse(localStorage.getItem(KEY)||'[]');
  if(!Array.isArray(data))return;
  for(const entry of data.slice(-MAX_ROWS)){
   if(!Array.isArray(entry)||entry.length!==2)continue;
   const [id,r]=entry;
   if(!/^\d{9}$/.test(id)||!r||!Number.isFinite(r.first)||!Number.isFinite(r.last))continue;
   if(Date.now()-r.last>MAX_GAP||r.last-r.first>MAX_STAY)continue;
   if(![...QUAYS,HARBOR].some(q=>q.name===r.quay))continue;
   records.set(id,r);
  }
 }catch(e){}
}
function observe(items,now=Date.now()){
 for(const v of items||[]){
  const id=String(v?.mmsi||'').trim();
  if(!/^\d{9}$/.test(id))continue;
  const ts=time(v.msgtime),speed=v.speed==null||v.speed===''?NaN:Number(v.speed);
  if(!Number.isFinite(ts)||ts>now+120000||now-ts>MAX_AGE||!Number.isFinite(speed))continue;
  const quay=candidate(v),old=records.get(id);
  if(!quay||speed>0.5){
   if(old&&ts>old.last)records.delete(id);
   continue;
  }
  if(old && ts<=old.last)continue; // never stretch a stay on a repeated AIS fix
  if(old && old.quay===quay.name && ts-old.last<=MAX_GAP &&
      ts-old.first<=MAX_STAY && metres(Number(v.lat),Number(v.lon),old.lat,old.lon)<=100){
   records.set(id,{...old,last:ts,lat:Number(v.lat),lon:Number(v.lon),count:old.count+1});
  }else{
   records.set(id,{quay:quay.name,first:ts,last:ts,count:1,lat:Number(v.lat),lon:Number(v.lon)});
  }
 }
 for(const [id,r] of records)if(now-r.last>MAX_GAP)records.delete(id);
 save();
}
function status(v,now=Date.now()){
 const id=String(v?.mmsi||'').trim(),r=records.get(id);
 if(!r||r.count<2||r.last-r.first<MIN_OBSERVE||now-r.last>MAX_AGE)return null;
 const quay=candidate(v);
 if(!quay||quay.name!==r.quay)return null;
 const speed=v?.speed==null||v?.speed===''?NaN:Number(v.speed),ts=time(v?.msgtime);
 if(!Number.isFinite(speed)||speed>0.5||!Number.isFinite(ts)||ts<r.last-MAX_GAP)return null;
 return {quay:r.quay,kind:r.quay===HARBOR.name?'harbor':'quay',first:r.first,last:r.last,minutes:Math.max(0,Math.floor((now-r.first)/60000))};
}
function label(info){
 if(!info)return '';
 const mins=info.minutes;
 return (info.kind==='harbor'?'Mulig opphold i havneområdet':'Mulig kaiopphold')+' · '+info.quay+' · minst '+(mins>=1440?Math.floor(mins/1440)+' d ':'')+(mins>=60?Math.floor(mins%1440/60)+' t ':'')+(mins%60)+' min observert';
}
restore();
root.KsuBerthStay={observe,status,label};
})(window);
