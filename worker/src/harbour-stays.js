// Shared AIS harbour stay state. These are observations, not certified berth events.
const RAD=Math.PI/180;
const HARBOUR={lat:63.1115,lon:7.7600,radiusNm:2.2};
const QUAYS=[
 {name:'Vedkaia-området',lat:63.116005,lon:7.731658,radiusM:140},
 {name:'Vågakaia-området',lat:63.112747,lon:7.7326984,radiusM:140}
];
const MAX_GAP=12*60000,VALID_AGE=10*60000,CONFIRM_MS=3*60000;
function distance(a,b,c,d){
 const h=Math.sin((c-a)*RAD/2)**2+Math.cos(a*RAD)*Math.cos(c*RAD)*Math.sin((d-b)*RAD/2)**2;
 return 6371000*2*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));
}
function observationTime(t){
 const s=String(t||'').trim().replace(' ','T');
 if(!s)return NaN;
 return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)?s:s+'Z');
}
function area(v){
 const lat=Number(v.lat),lon=Number(v.lon);
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;
 const quay=QUAYS.find(q=>distance(lat,lon,q.lat,q.lon)<=q.radiusM);
 if(quay)return {name:quay.name,kind:'quay'};
 if(distance(lat,lon,HARBOUR.lat,HARBOUR.lon)<=HARBOUR.radiusNm*1852)
  return {name:'Kristiansund havneområde',kind:'harbor'};
 return null;
}
export function advanceHarbourStays(previous,vessels,now=Date.now()){
 const active={...(previous?.active||{})},history=[...(previous?.history||[])];
 let changed=false;
 for(const v of vessels||[]){
  const id=String(v?.mmsi||'').trim(),t=observationTime(v?.msgtime);
  if(!/^\d{9}$/.test(id)||!Number.isFinite(t)||t>now+120000||now-t>VALID_AGE)continue;
  const speed=v?.speed==null||v.speed===''?NaN:Number(v.speed);
  if(!Number.isFinite(speed))continue;
  const zone=area(v),old=active[id];
  if(old&&t<=old.last)continue;
  const staying=zone&&speed>=0&&speed<=0.5;
  if(!staying){
   if(old&&(speed>=1.5||!zone)){
    if(old.count>=2&&old.last-old.first>=CONFIRM_MS)
      history.unshift({...old,mmsi:id,departure_observed_at:t,departure_type:'AIS movement',name:String(v.name||old.name||'').slice(0,90)});
    delete active[id];changed=true;
   }
   continue;
  }
  if(old&&old.area===zone.name&&t-old.last<=MAX_GAP&&
     distance(Number(v.lat),Number(v.lon),old.lat,old.lon)<=100){
   active[id]={...old,last:t,count:old.count+1,lat:Number(v.lat),lon:Number(v.lon),
    name:String(v.name||old.name||'').slice(0,90)};
  }else{
   // Do not join missing AIS intervals or create an artificial arrival time.
   active[id]={area:zone.name,kind:zone.kind,first:t,last:t,count:1,
    lat:Number(v.lat),lon:Number(v.lon),name:String(v.name||'').slice(0,90)};
  }
  changed=true;
 }
 // Lack of AIS data is not proof of departure. Mark older observations stale on read.
 for(const [id,s] of Object.entries(active)){
  if(now-s.last>24*3600000){delete active[id];changed=true;}
 }
 if(history.length>500)history.length=500;
 return {state:{active,history},changed};
}
export function publicHarbourStays(state,now=Date.now()){
 const active={};
 for(const [mmsi,s] of Object.entries(state?.active||{})){
  if(s.count<2||s.last-s.first<CONFIRM_MS||now-s.last>VALID_AGE)continue;
  active[mmsi]={area:s.area,kind:s.kind,first_observed_at:new Date(s.first).toISOString(),
   last_observed_at:new Date(s.last).toISOString(),observations:s.count,
   duration_minutes:Math.max(0,Math.floor((now-s.first)/60000)),name:s.name};
 }
 return {ok:true,source:'shared AIS observations',active,history:(state?.history||[]).slice(0,100),
  note:'Estimated observation periods, not confirmed mooring or departure times'};
}
