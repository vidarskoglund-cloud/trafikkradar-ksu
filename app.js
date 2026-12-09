const $=x=>document.getElementById(x);
let planes=[], localPlanes=[], remoteKsuPlanes=[], vessels=[], display=false, selected=null, avinorFlights=[], lastGoodPlanes=[], sourceState={adsb:'ukjent',apl:'ukjent',fi:'ukjent'};
let idleFocusIndex=0;
// Route cache initialization occurs after routeText becomes available.
loadSavedRoutes();
const recentPlaneCache=new Map();
const remoteKsuIdentityCache=new Map();
const ksuLastKnownCache=new Map();
const liveDistanceState=new Map();
const LOST_SIGNAL_KEEP_MS=3*60*1000;
const KSU_LOST_SIGNAL_KEEP_MS=2*60*1000;

const WORKER_URL='https://flyradar-ksu.vidar-skoglund.workers.dev/aircraft';
const mapAreas={
  airport:{label:'Kvernberget',lat:63.1118,lon:7.8245},
  city:{label:'Kristiansund sentrum',lat:63.1103,lon:7.7279}
};
let map=L.map('map',{zoomControl:true}).setView([63.1118,7.8245],7);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18}).addTo(map);
let layer=L.layerGroup().addTo(map);
const motionMarkers=new Map();
map.createPane('rangePane');
map.getPane('rangePane').style.zIndex='560';
map.getPane('rangePane').style.pointerEvents='none';
let rangeLayer=L.layerGroup().addTo(map);
let offshoreLayer=L.layerGroup().addTo(map);
let routeLayer=L.layerGroup().addTo(map);
let trackLayer=L.layerGroup().addTo(map);
let airportLayer=L.layerGroup().addTo(map);
let vesselLayer=L.layerGroup().addTo(map);
let vesselGuideLayer=L.layerGroup().addTo(map); // AIS guide overlays

// Public official Streambird Pro live feeds embedded by Kristiansund og Nordmore Havn.
// Coordinates are neighbourhood reference points, NOT verified camera mounts.
// Keep embeds inactive until the viewer explicitly opens a marker.
const HARBOR_CAMERAS=Object.freeze([
 {id:'centrum',title:'Sentrum mot Nordlandet',lat:63.1103,lon:7.7279,video:'gAtrNiuI544',area:'Sentrum/Kirkelandet'},
 // Approximate land-side reference north of the original bay marker, near Hegerberget; not a surveyed camera location.
 {id:'vagen',title:'Vågen',lat:63.121800,lon:7.733055,video:'JJuaHGhd8g8',area:'Vågen',approximate:true},
 {id:'nordlandet',title:'Nordlandet mot sentrum',lat:63.10989,lon:7.7536,video:'OEHJwXVAAoY',area:'Nordlandet'}
]);
map.createPane('harborCameraPane');
map.getPane('harborCameraPane').style.zIndex='660';
const harborCameraLayer=L.layerGroup().addTo(map);
const localPhotoLayer=L.layerGroup();

localPhotoLayer.addTo(map);
let localPhotoRecords=[];
// Local photo map markers disabled; vessel and aircraft photos remain unchanged.

// MET warning polygons and observed lightning are separate data types.
const thunderLayer=L.layerGroup().addTo(map);
const weatherAlertLayer=L.layerGroup().addTo(map);
let thunderStrikes=[],thunderWarnings=[],thunderLoadedAt=0,thunderPending=false;
let thunderSourceHealth={lightning:false,warnings:false};
window.KsuThunderStatus=()=>({lightning:thunderSourceHealth.lightning&&Date.now()-thunderLoadedAt<180000,warnings:thunderSourceHealth.warnings&&Date.now()-thunderLoadedAt<180000});
let thunderFocusUntil=0,thunderLastFocus=0,thunderFocusPoints=[];
const thunderUrl='https://flyradar-ksu.vidar-skoglund.workers.dev/thunder';
function thunderAge(row,now=Date.now()){return (now-Date.parse(row.time))/60000;}
function thunderDistance(lat,lon){return map.distance(kristiansundPoint(),[lat,lon])/1000;}
// Automatic viewport policy only: data coverage and manual controls are unchanged.
const LOCAL_FOCUS_NM=25, MAX_AIRCRAFT_FOCUS_NM=50;
function cityFocusDistanceNm(lat,lon){return thunderDistance(lat,lon)/1.852;}
function localFocusRank(rank,d){return rank+(d<=LOCAL_FOCUS_NM?10:0);}
function thunderNotice(text){
 const el=document.getElementById('thunder-feed-status');if(el)el.textContent=text;
}
// Shared event pin: only fixed, trusted category values are used in icon HTML.
function localEventIcon(kind){
 const styles={road:['!','road'],closed:['×','closed'],info:['i','info'],police:['!','police'],fire:['!','fire'],rescue:['+','rescue'],ended:['!','ended'],water:['<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13Z" fill="currentColor"/></svg>','water']};
 const [symbol,style]=styles[kind]||styles.info;
 return L.divIcon({className:'local-event-pin-wrap',html:'<span class="local-event-pin local-event-pin-'+style+'" aria-hidden="true">'+symbol+'</span>',iconSize:[30,30],iconAnchor:[15,15],popupAnchor:[0,-16]});
}
// General MET warnings reuse the existing weather-alerts snapshot.
let weatherAlertRenderKey='';
function refreshWeatherAlertMap(){
 const now=Date.now();
 const alerts=window.KsuWeather?.mapAlerts?.()||[];
 const thunderIds=new Set(thunderLayer.getLayers().filter(m=>m.options?.localEventKind==='warning').map(m=>String(m.options.localEventId)));
 const rows=alerts.filter(a=>a.geometry&&['Polygon','MultiPolygon'].includes(a.geometry.type)&&
  ['orange','red'].includes(a.level)&&Date.parse(a.end)>now&&!thunderIds.has(String(a.id)));
 const key=JSON.stringify(rows.map(a=>[a,Date.parse(a.start)>now]));
 if(key===weatherAlertRenderKey)return;
 weatherAlertRenderKey=key;weatherAlertLayer.clearLayers();
 for(const a of rows){
  try{
   const color=a.level==='red'?'#d52937':'#e36b16';
   const planned=Date.parse(a.start)>now;
   const popup=document.createElement('div');
   const heading=document.createElement('strong');heading.textContent=(a.level==='red'?'Rødt':'Oransje')+' farevarsel: '+a.title;
   const area=document.createElement('div');area.textContent=a.area;
   const time=document.createElement('div');time.textContent=(planned?'Planlagt':'Gjeldende varselperiode')+' · '+new Date(a.start).toLocaleString('nb-NO',{timeZone:'Europe/Oslo'})+' – '+new Date(a.end).toLocaleString('nb-NO',{timeZone:'Europe/Oslo'});
   const note=document.createElement('small');note.textContent='Offisielt varselområde fra MET Norway. Ikke en observert hendelse eller nøyaktig skadeplassering.';
   popup.append(heading,area,time,note);
   const layer=L.geoJSON({type:'Feature',geometry:a.geometry,properties:{}},{localEventId:String(a.id),localEventKind:'warning',style:{color,weight:2,fillColor:color,fillOpacity:0.13,dashArray:'6 4'}});
   if(!layer.getBounds().isValid())continue;
   layer.bindPopup(popup,{className:'live-event-popup',maxWidth:285}).addTo(weatherAlertLayer);
  }catch(_){}
 }
}
window.KsuWeatherMap={
 refresh:refreshWeatherAlertMap,
 find(id){
  const alerts=window.KsuWeather?.mapAlerts?.()||[];
  if(!alerts.some(a=>String(a.id)===String(id)&&a.geometry&&Date.parse(a.end)>Date.now()))return null;
  return weatherAlertLayer.getLayers().find(m=>String(m.options?.localEventId)===String(id))||null;
 }
};
setInterval(refreshWeatherAlertMap,60000);
function drawThunder(){
 thunderLayer.clearLayers();
 const now=Date.now();
 if(now-thunderLoadedAt>15*60000){refreshWeatherAlertMap();return;}
 for(const f of thunderWarnings){
  const p=f.properties||{};if(!(Date.parse(p.end)>now))continue;
  const color=({yellow:'#c49000',orange:'#e36b16',red:'#d52937'})[p.level]||'#c49000';
  try{
   const note=document.createElement('div');
   note.textContent='MET farevarsel – '+p.title+' · '+p.area+' · '+new Date(p.start).toLocaleString('no-NO')+' – '+new Date(p.end).toLocaleString('no-NO')+' (ikke et observert lynnedslag)';
   L.geoJSON(f,{localEventId:String(p.id),localEventKind:'warning',style:{color,weight:2,fillColor:color,fillOpacity:0.13,dashArray:'6 4'}}).bindPopup(note,{className:'live-event-popup',maxWidth:285}).addTo(thunderLayer);
  }catch(_){}
 }
 for(const row of thunderStrikes){
  const age=thunderAge(row,now);if(!(age>=-1&&age<=60))continue;
  const color=age<=5?'#dc2626':age<=15?'#f97316':age<=30?'#eab308':'#9ca3af';
  const icon=L.divIcon({className:'thunder-strike-marker',html:'<span style="font-size:22px;line-height:24px;color:'+color+';text-shadow:0 0 2px #222">ϟ</span>',iconSize:[24,24],iconAnchor:[12,12]});
  const popup=document.createElement('div');
  popup.textContent='Observert lyn · MET Frost · '+new Date(row.time).toLocaleTimeString('no-NO')+' · '+thunderDistance(row.lat,row.lon).toFixed(1)+' km fra Kristiansund'+(Number.isFinite(row.ka)?' · '+row.ka+' kA':'');
  L.marker([row.lat,row.lon],{icon,localEventId:String(row.id),localEventKind:'lightning',title:'Observert lyn'}).bindPopup(popup,{className:'live-event-popup',maxWidth:285}).addTo(thunderLayer);
 }
 refreshWeatherAlertMap();
}
async function refreshThunder(){
 if(thunderPending)return;thunderPending=true;
 try{
  const response=await fetch(thunderUrl,{signal:AbortSignal.timeout(22000)});
  if(!response.ok)throw Error('HTTP '+response.status);
  const data=await response.json();if(!data.ok)throw Error('Invalid thunder feed');
  thunderLoadedAt=Date.now();
  thunderSourceHealth={lightning:data.lightning?.state==='ok',warnings:data.warnings?.state==='ok'};
  thunderWarnings=data.warnings?.state==='ok'&&Array.isArray(data.warnings.features)?data.warnings.features:[];
  thunderStrikes=data.lightning?.state==='ok'&&Array.isArray(data.lightning.strikes)?data.lightning.strikes.filter(r=>Number.isFinite(r.lat)&&Number.isFinite(r.lon)&&Number.isFinite(Date.parse(r.time))&&thunderDistance(r.lat,r.lon)<=150):[];
  const warningStatus=data.warnings?.state==='ok'?thunderWarnings.length+' farevarsler':'Farevarsler utilgjengelige';
  const strikeStatus=data.lightning?.state==='ok'?thunderStrikes.length+' lyn siste time':data.lightning?.state==='not_configured'?'Lynobservasjoner ikke aktivert':'Lynobservasjoner utilgjengelige';
  thunderNotice(warningStatus+' · '+strikeStatus);
  drawThunder();
 }catch(_){
  thunderSourceHealth={lightning:false,warnings:false};
  thunderNotice('Lyn og torden: datakilde utilgjengelig');
  thunderStrikes=[];thunderWarnings=[];thunderLayer.clearLayers();thunderFocusUntil=0;refreshWeatherAlertMap();
 }finally{thunderPending=false;}
}
function thunderCandidate(now){
 if(!mapTrafficLayerEnabled('thunder')||now-thunderLoadedAt>15*60000){thunderFocusUntil=0;return null;}
 const nearby=thunderStrikes.filter(r=>thunderAge(r,now)>=-1&&thunderAge(r,now)<=15&&cityFocusDistanceNm(r.lat,r.lon)<=LOCAL_FOCUS_NM);
 const points=nearby.map(r=>[r.lat,r.lon]);
 // An official active warning is an area, never represented as a strike.
 if(!points.length){
  for(const f of thunderWarnings){
   const p=f.properties||{};if(!(Date.parse(p.start)<=now&&Date.parse(p.end)>now))continue;
   try{
    const bounds=L.geoJSON(f).getBounds();
    if(!bounds.isValid())continue;
    const city=kristiansundPoint(),nearest=[Math.max(bounds.getSouth(),Math.min(city[0],bounds.getNorth())),Math.max(bounds.getWest(),Math.min(city[1],bounds.getEast()))];
    if(cityFocusDistanceNm(...nearest)>LOCAL_FOCUS_NM)continue;
     // Only the nearest bounding-box point affects framing; the warning polygon stays on its layer.
     points.push(nearest);
   }catch(_){}
  }
 }
 if(!points.length){thunderFocusUntil=0;return null;}
 const newFocus=now>=thunderFocusUntil;
 if(newFocus&&now-thunderLastFocus<120000)return null;
 const localPoints=(newFocus?points:thunderFocusPoints).filter(p=>cityFocusDistanceNm(...p)<=LOCAL_FOCUS_NM);
 if(!localPoints.length)return null;
 return {key:'thunder:local',rank:20,d:Math.min(...localPoints.map(p=>cityFocusDistanceNm(...p))),points:[...localPoints,kristiansundPoint()],maxZoom:12,
  onFocus(){if(newFocus){thunderLastFocus=now;thunderFocusUntil=now+30000;thunderFocusPoints=localPoints;}}};
}
setTimeout(refreshThunder,3000);
setInterval(refreshThunder,60000);

// Municipal notices: only exact street-name matches from the public address register.
const waterNoticeLayer=L.layerGroup().addTo(map);
// Power pilot remains disabled until the upstream reuse and schema are verified.
const POWER_PILOT_ENABLED=true; // Limited planned-outage pilot
let powerSourceHealth=POWER_PILOT_ENABLED?'pending':'not-connected';
window.KsuPowerHealth=()=>powerSourceHealth;
Promise.all([import('./map/power-main-pilot.mjs'),import('./map/power-polling.mjs')]).then(([{attachPowerLayer},{startPowerPolling}])=>{
 const input=document.getElementById('map-layer-power');
 if(input&&POWER_PILOT_ENABLED){try{input.checked=localStorage.getItem('ksu-map-layer-power')!=='off';}catch{input.checked=true;}input.addEventListener('change',()=>{try{localStorage.setItem('ksu-map-layer-power',input.checked?'on':'off');}catch{}});}
 const controller=attachPowerLayer({L,map,input,enabled:POWER_PILOT_ENABLED});
 window.KsuPowerFocusRows=()=>controller.getFocusRows();
 startPowerPolling({enabled:POWER_PILOT_ENABLED,controller:{setFeed(feed){const model=controller.setFeed(feed);powerSourceHealth=model.state;}},load:async()=>{
   const r=await fetch('https://flyradar-ksu.vidar-skoglund.workers.dev/power-outages',{signal:AbortSignal.timeout(20000),cache:'no-store'});
   if(!r.ok)throw Error('Power feed unavailable');
   return r.json();
 }});
}).catch(()=>{if(POWER_PILOT_ENABLED)powerSourceHealth='unavailable';/* Existing map stays available. */});
let waterMapRows=[],waterMapPending=false,waterMapCheckedAt=0,waterFocusUntil=0;
const waterFocused=new Set();let waterFocusId='';
async function refreshWaterMap(){
 if(waterMapPending)return;waterMapPending=true;
 try{
  const response=await fetch('https://flyradar-ksu.vidar-skoglund.workers.dev/water-notices',{signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('HTTP '+response.status);
  const data=await response.json();
  if(!data.ok||!Array.isArray(data.notices))throw Error('Invalid feed');
  const rows=await Promise.all(data.notices.filter(n=>['boil_advisory_reported','water_leak_reported'].includes(n.incident_status)).map(async n=>{
   // Start with explicitly named streets; do not infer a precise outage boundary.
   const match=String(n.title||'').match(/\bi\s+([\p{Lu}][\p{L} .'-]{1,65}?(?:gate|gata|veien|vegen))(?=\s|$|[,.–-])/u);
   if(!match)return null;
   const street=match[1].trim().replace(/^Fredriciaveien$/i,'Fredericiaveien');
   const area=await resolvePoliceStreet(street);
   return area?{n,area}:null;
  }));
  waterMapRows=rows.filter(Boolean);waterMapCheckedAt=Date.now();
  waterNoticeLayer.clearLayers();
  for(const {n,area} of waterMapRows){
   const popup=document.createElement('div');
   const label=n.incident_status==='water_leak_reported'?'Vannlekkasje sist meldt':'Kokeanbefaling';
   const heading=document.createElement('strong');heading.textContent=area.name+' – '+label;
   const note=document.createElement('div');note.textContent='Sist meldt av kommunen. Omtrentlig gateplassering, ikke avgrensning av berørt område.';
   const link=document.createElement('a');link.href=n.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Les kommunens originalmelding';
   popup.append(heading,note,link);
   const icon=localEventIcon('water');
   L.marker([area.lat,area.lon],{icon,title:area.name+' – '+label,localEventId:String(n.id)}).bindPopup(popup,{className:'live-event-popup',maxWidth:285}).addTo(waterNoticeLayer);
  }
 }catch(_){waterMapRows=[];waterNoticeLayer.clearLayers();waterFocusUntil=0;}
 finally{waterMapPending=false;}
}
function waterNoticeCandidate(now){
 if(!mapTrafficLayerEnabled('water')||now-waterMapCheckedAt>600000||!waterMapRows.length){waterFocusUntil=0;return null;}
 const localRows=waterMapRows.filter(({area})=>cityFocusDistanceNm(area.lat,area.lon)<=LOCAL_FOCUS_NM);
 const newFocus=now>=waterFocusUntil;
 const row=newFocus?localRows.find(({n})=>!waterFocused.has(String(n.id))):localRows.find(({n})=>String(n.id)===waterFocusId);
 if(!row)return null;
 return {key:'water:'+row.n.id,rank:20,d:cityFocusDistanceNm(row.area.lat,row.area.lon),points:[[row.area.lat,row.area.lon],kristiansundPoint()],maxZoom:14,
  onFocus(){if(newFocus){waterFocusId=String(row.n.id);waterFocused.add(waterFocusId);waterFocusUntil=now+30000;}}};
}
setTimeout(refreshWaterMap,5000);
setInterval(refreshWaterMap,300000);

const aquacultureLayer=L.layerGroup().addTo(map);
let aquacultureRows=[],aquacultureLoadedAt=0,aquaculturePending=false;
const aquacultureSource="https://gis.fiskeridir.no/server/rest/services/FiskeridirWFS/MapServer/0/query";
function drawAquaculture(){
 aquacultureLayer.clearLayers();
 if(map.getZoom()<10)return;
 for(const f of aquacultureRows){
  const p=f.attributes||{},lat=Number(p.lat??f.geometry?.y),lon=Number(p.lon??f.geometry?.x);
  if(!map.getBounds().pad(0.2).contains([lat,lon]))continue;
  const popup=document.createElement("div");
  for(const [label,value] of [["Registrert oppdrettslokalitet",p.navn],["Lokalitetsnummer",p.loknr],["Status",p.status_lokalitet],["Innehaver",p.til_innehavere],["Arter",p.til_arter],["Kapasitet",p.kapasitet_lok==null?null:p.kapasitet_lok+" "+(p.kapasitet_unittype||"")],["Kilde","Fiskeridirektoratet – Akvakulturregisteret"],["Merknad","Registrert lokalitet; aktiv produksjon ikke bekreftet"]]){
   if(value==null||value==="")continue;
   const line=document.createElement("div");line.textContent=label+": "+value;popup.appendChild(line);
  }
  L.circleMarker([lat,lon],{radius:6,color:"#176b65",weight:2,fillColor:"#52c7ac",fillOpacity:0.65}).bindPopup(popup).addTo(aquacultureLayer);
 }
}
async function refreshAquaculture(){
 if(map.getZoom()<10||aquaculturePending||Date.now()-aquacultureLoadedAt<86400000)return;
 aquaculturePending=true;
 try{
  const q=new URLSearchParams({f:"json",where:"lat >= 62.69 AND lat <= 63.54 AND lon >= 6.80 AND lon <= 8.68",returnGeometry:"false",outFields:"lat,lon,loknr,navn,status_lokalitet,til_innehavere,til_arter,kapasitet_lok,kapasitet_unittype,vannmiljo,plassering"});
  let data;
  for(const source of [aquacultureSource,"https://gis.fiskeridir.no/server/rest/services/eksterne_tjenester/FiskeridirAPI_akva_feature/FeatureServer/0/query","https://portal.fiskeridir.no/server/rest/services/FiskeridirWFS/MapServer/0/query"]){
   try{const response=await fetch(source+"?"+q,{signal:AbortSignal.timeout(10000)});
   if(!response.ok)continue;
   const candidate=await response.json();
   if(Array.isArray(candidate.features)&&!candidate.exceededTransferLimit){data=candidate;break;}}catch(e){console.warn("Aquaculture source failed",e);}
  }
  if(!data)throw Error("No valid register response");
  if(!Array.isArray(data.features)||data.exceededTransferLimit)throw Error("Incomplete register response");
  aquacultureRows=data.features.filter(f=>{
   const lat=Number(f.attributes?.lat??f.geometry?.y),lon=Number(f.attributes?.lon??f.geometry?.x);
   if(!Number.isFinite(lat)||!Number.isFinite(lon))return false;
   const dy=(lat-63.112)*60,dx=(lon-7.737)*60*Math.cos(63.112*Math.PI/180);
   return Math.hypot(dx,dy)<=25&&!/ferskvann|landbasert/i.test((f.attributes?.vannmiljo||"")+" "+(f.attributes?.plassering||""));
  });
  aquacultureLoadedAt=Date.now();drawAquaculture();
 }catch(e){console.warn("Akvakulturregister:",e);}
 finally{aquaculturePending=false;}
}
map.on("zoomend moveend",()=>{drawAquaculture();refreshAquaculture();});
setInterval(refreshAquaculture,3600000);

let cameraPopupOpen=false, harborCamerasRendered=false;
function holdCameraView(){
 cameraPopupOpen=true;
 // Cancel any automatic animated relocation already in progress.
 map.stop();autoMapTransition=false;
 holdManualMapControl(true);
 manualMapUntil=Number.POSITIVE_INFINITY;
 updateMapFocusStatus();
}
function releaseCameraView(){
 cameraPopupOpen=false;
 holdManualMapControl(true);
}
function harborCameraIcon(){
 return L.divIcon({
  className:'harbor-camera-wrap',
  html:'<span class="harbor-camera-icon" aria-hidden="true"><svg viewBox="0 0 36 36" width="21" height="21"><rect x="4" y="10" width="23" height="18" rx="4" fill="#19324d" stroke="#e0f2fe" stroke-width="2"/><circle cx="15.5" cy="19" r="6" fill="#06b6d4" stroke="white" stroke-width="1.5"/><path d="M27 15 L33 12 V26 L27 23 Z" fill="#b4e7f5"/></svg></span>',
  iconSize:[26,26],iconAnchor:[13,13]
 });
}
function renderHarborCameras(){
 // Preserve the selected popup and its player when the map is zoomed.
 if(cameraPopupOpen)return;
 if(map.getZoom()<11){
  if(harborCamerasRendered){
   harborCameraLayer.clearLayers();
   harborCamerasRendered=false;
   if(cameraPopupOpen)releaseCameraView();
  }
  return;
 }
 if(harborCamerasRendered)return;
 harborCamerasRendered=true;
 for(const cam of HARBOR_CAMERAS){
  // Temporarily hide hotel camera until a working live stream is confirmed.
  if(cam.id==='centrum')continue;
  // User test: Vagen YouTube works. Streambird's first listed feed did not
  // work, while the other two did. These are distinct playback sources.
  const validated=cam.id==='vagen'||cam.id==='nordlandet';
  // Exact correspondence between the two working Streambird players and the
  // three existing map labels is not verified.
  const streambirdWorking=!validated;
  const status=validated?'YouTube-video fungerer · Streambird kan ha en annen sending':
    streambirdWorking?'YouTube-lenken fungerer ikke · to andre kilder gir bilde hos Streambird':'Kamerastatus ukjent';
  const popup=validated?'<div class="harbor-camera-popup" style="max-width:none;width:100%;min-width:0"><b>'+cam.title+'</b>'+(cam.approximate?'<small>Omtrentlig plassering på land · kamerastativ ikke verifisert</small>':'')+'<div class="harbor-camera-player" data-camera-id="'+cam.id+'"><span>Laster direktesending…</span></div><small>Kilde: <a href="https://www.streambird.no/kristiansund-webcam" target="_blank" rel="noopener noreferrer">Streambird Pro</a> / <a href="https://www.youtube.com/watch?v='+cam.video+'" target="_blank" rel="noopener noreferrer">YouTube</a></small></div>':'<div class="harbor-camera-popup"><b>'+cam.title+'</b>'+
    '<small>'+cam.area+' · Omtrentlig område, kamerastativ ikke verifisert</small>'+
    '<small>'+status+'</small>'+
    '<div class="harbor-camera-player" data-camera-id="'+cam.id+'">'+
      (validated?'<span>Laster direktesending…</span>':
        '<span>Åpne fungerende videokilde hos Streambird via lenken nedenfor.</span>')+'</div>'+
    '<a href="https://www.youtube.com/watch?v='+cam.video+'" target="_blank" rel="noopener noreferrer">Kontroller på YouTube</a>'+
    '<a href="https://www.streambird.no/kristiansund-webcam" target="_blank" rel="noopener noreferrer">'+
     (streambirdWorking?'Se tilgjengelige videoer hos Streambird':'Se kameraene hos Streambird Pro')+'</a></div>';
  const marker=L.marker([cam.lat,cam.lon],{
   icon:harborCameraIcon(),pane:'harborCameraPane',zIndexOffset:700,
   title:'Kamera: '+cam.title+(cam.approximate?' (omtrentlig plassering)':'')
  });
  marker.on('click',event=>{
   if(event.originalEvent)L.DomEvent.stopPropagation(event.originalEvent);
   holdCameraView();
   document.getElementById('harbor-camera-dialog')?.remove();
   const overlay=document.createElement('div');
   overlay.id='harbor-camera-dialog';
   overlay.style.cssText='position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);padding:16px;';
   const panel=document.createElement('div');
   panel.style.cssText='background:white;color:#172033;border-radius:12px;padding:16px;width:min(100%,420px);max-height:90vh;overflow:auto;box-sizing:border-box;';
   panel.innerHTML='<button type="button" style="float:right;position:relative;z-index:1;color:#172033;background:white;border:1px solid #64748b;border-radius:6px;padding:6px 12px">Lukk</button>'+popup;
   overlay.appendChild(panel);
   document.body.appendChild(overlay);
   panel.querySelector('button').addEventListener('click',()=>{overlay.remove();releaseCameraView();});
   const target=panel.querySelector('.harbor-camera-player');
   if(validated&&target){
    const frame=document.createElement('iframe');
    frame.title='Kamera: '+cam.title;
    frame.src='https://www.youtube.com/embed/'+cam.video+'?autoplay=1&mute=1&playsinline=1&origin='+encodeURIComponent(location.origin);
    frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen=true;
    frame.referrerPolicy='strict-origin-when-cross-origin';
    target.replaceChildren(frame);
   }
  });
  marker.addTo(harborCameraLayer);
 }
}
map.on('zoomend',renderHarborCameras);
renderHarborCameras();


// DATEX traffic notices: separate Leaflet pane keeps existing aircraft/AIS
// markers and map movement untouched. Only geocoded road messages get pins.
map.createPane('trafficNoticePane');
map.getPane('trafficNoticePane').style.zIndex='625';
let trafficNoticeLayer=L.layerGroup().addTo(map);
let currentTrafficNotices=[];
function roadEventId(e){
 const lat=Number(e?.lat),lon=Number(e?.lon);
 if(e?.lat==null||e?.lon==null||e.lat===''||e.lon===''||!Number.isFinite(lat)||!Number.isFinite(lon)||lat<62.9||lat>63.35||lon<7.35||lon>8.6)return null;
 return JSON.stringify([lat,lon,String(e.place||''),String(e.message||''),String(e.start||''),String(e.end||'')]);
}
let selectedRoadEventId=null,trafficRenderKey='';
function renderTrafficNotices(){
  // Mobile views often remain at regional zoom. Keep local road notices
  // visible there without changing the user's automatic map focus.
  const mobile=window.matchMedia('(max-width:700px)').matches;
  const minZoom=mobile?9:12;
  if(map.getZoom()<minZoom){trafficNoticeLayer.clearLayers();trafficRenderKey='';return;}
  const bounds=map.getBounds(),now=Date.now();
  const visible=currentTrafficNotices.filter(e=>roadEventId(e)&&bounds.contains([Number(e.lat),Number(e.lon)])&&!(Date.parse(e.end||'')<=now));
  if(selectedRoadEventId)visible.sort((a,b)=>Number(roadEventId(b)===selectedRoadEventId)-Number(roadEventId(a)===selectedRoadEventId));
  const maxMobileNotices=8;
  const displayed=mobile?visible.slice(0,maxMobileNotices):visible;
  const key=JSON.stringify(displayed);
  if(key===trafficRenderKey)return;
  trafficRenderKey=key;trafficNoticeLayer.clearLayers();
  for(const event of displayed){
    const lat=Number(event.lat),lon=Number(event.lon);
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||
       lat<62.9||lat>63.35||lon<7.35||lon>8.6)continue;
    if(!bounds.contains([lat,lon]))continue;
    const kind=trafficKind(event);
    const symbolKind=kind==='closed'?'closed':kind==='work'?'road':'info';
    const label=kind==='closed'?'Stengning':kind==='work'?'Vegarbeid':'Trafikkmelding';
    const icon=localEventIcon(symbolKind);
    const details=[
      '<strong>'+safeTrafficText(label)+'</strong>',
      '<div>'+safeTrafficText(event.place||'Kristiansund')+'</div>',
      event.message?'<div>'+safeTrafficText(event.message)+'</div>':'',
      event.start?'<div>Fra: '+safeTrafficText(formatDatexDate(event.start))+'</div>':'',
      event.end?'<div>Til: '+safeTrafficText(formatDatexDate(event.end))+'</div>':'',
      '<small>Registrert i DATEX. Aktiv status ikke bekreftet.</small>',
      '<small>Kilde: Statens vegvesen DATEX II</small>'
    ].filter(Boolean).join('');
    L.marker([lat,lon],{icon,pane:'trafficNoticePane',zIndexOffset:450,
      title:label+' – '+String(event.place||''),localEventId:roadEventId(event)})
      .bindPopup('<div class="traffic-notice-popup">'+details+'</div>',{className:'live-event-popup',maxWidth:285})
      .addTo(trafficNoticeLayer);
  }
}
window.KsuTrafficMap={
  update(data){
    const dedupe=new Set();
    currentTrafficNotices=[];
    const events=[...Object.values(data?.roads||{}).flat(),...(data?.local||[])];
    for(const event of events){
      if(!Number.isFinite(Number(event?.lat))||!Number.isFinite(Number(event?.lon)))continue;
      const key=[Number(event.lat).toFixed(4),Number(event.lon).toFixed(4),
        String(event.place||'').trim().toLowerCase(),
        String(event.message||'').trim().toLowerCase()].join('|');
      if(dedupe.has(key))continue;
      dedupe.add(key);
      currentTrafficNotices.push(event);
    }
    renderTrafficNotices();
  }
};
map.on('zoomend moveend',renderTrafficNotices);

// Politiloggen is an approximate area overlay, not a live emergency location.
// Only vetted locality names are eligible; never geocode police message text.
map.createPane('policeNoticePane');
map.getPane('policeNoticePane').style.zIndex='595';
const policeNoticeLayer=L.layerGroup().addTo(map);
let policeAreaIncidents=[];
const KNOWN_POLICE_AREAS=[
 {name:'Nordlandet',lat:63.11388,lon:7.75585,radius:1500,pattern:/^nordlandet$/i},
 {name:'Kvernberget',lat:63.1118,lon:7.8245,radius:750,pattern:/^(?:kvernberget|flyplassen)$/i},
 {name:'Sørsundbrua',lat:63.106087,lon:7.7249317,radius:450,pattern:/^sørsundbrua$/i},
 {name:'Byskogen',lat:63.107143,lon:7.816355,radius:850,pattern:/^byskogen$/i},
 {name:'Vedkaia',lat:63.116005,lon:7.731658,radius:450,pattern:/^vedkaia$/i},
 {name:'Vågakaia',lat:63.112747,lon:7.7326984,radius:450,pattern:/^vågakaia$/i}
];
const policeStreetCache=new Map(),policeFocused=new Set();
let policeFocusUntil=0, policeFocusId='';
async function resolvePoliceStreet(street){
 if(policeStreetCache.has(street))return policeStreetCache.get(street);
 const task=(async()=>{try{
 const q=new URLSearchParams({sok:street,kommunenummer:'1505',treffPerSide:'100'});
 const response=await fetch('https://ws.geonorge.no/adresser/v1/sok?'+q,{signal:AbortSignal.timeout(8000)});
 if(!response.ok)return null;
 const data=await response.json();
 const matches=(data.adresser||[]).filter(x=>String(x.adressenavn||'').toLowerCase()===street.toLowerCase()&&String(x.kommunenummer)==='1505'&&Number.isFinite(x.representasjonspunkt?.lat)&&Number.isFinite(x.representasjonspunkt?.lon));
 if(!matches.length)return null;
 const points=matches.map(x=>x.representasjonspunkt);
 const mid={lat:(Math.min(...points.map(p=>p.lat))+Math.max(...points.map(p=>p.lat)))/2,lon:(Math.min(...points.map(p=>p.lon))+Math.max(...points.map(p=>p.lon)))/2};
 const p=points.reduce((best,p)=>Math.hypot(p.lat-mid.lat,(p.lon-mid.lon)*0.45)<Math.hypot(best.lat-mid.lat,(best.lon-mid.lon)*0.45)?p:best,points[0]);
 return {name:street,lat:p.lat,lon:p.lon};
 }catch(e){return null;}})();
 policeStreetCache.set(street,task);
 const result=await task;if(!result)policeStreetCache.delete(street);return result;
}
const policeLandmarkCache=new Map();
async function resolvePoliceLandmark(name){
 if(policeLandmarkCache.has(name))return policeLandmarkCache.get(name);
 const task=(async()=>{try{
  const q=new URLSearchParams({sok:name,fnr:'15',fuzzy:'false',utkoordsys:'4258',treffPerSide:'50'});
  const response=await fetch('https://api.kartverket.no/stedsnavn/v1/navn?'+q,{signal:AbortSignal.timeout(8000)});
  if(!response.ok)return null;
  const data=await response.json();
  const matches=(data.navn||[]).filter(x=>String(x.skrivemåte||'').toLowerCase()===name.toLowerCase()&&/tunnel|bru|bro/i.test(x.navneobjekttype||'')&&Number.isFinite(x.representasjonspunkt?.nord)&&Number.isFinite(x.representasjonspunkt?.øst)&&Number(x.representasjonspunkt?.koordsys||4258)===4258&&cityFocusDistanceNm(x.representasjonspunkt.nord,x.representasjonspunkt.øst)<=LOCAL_FOCUS_NM);
  const unique=new Map(matches.map(x=>[x.stedsnummer,x]));
  if(unique.size!==1)return null;
  const p=[...unique.values()][0].representasjonspunkt;
  return {name,lat:p.nord,lon:p.øst,landmark:true};
 }catch(_){return null;}})();
 policeLandmarkCache.set(name,task);
 const result=await task;if(!result)policeLandmarkCache.delete(name);return result;
}
// Reviewed public-venue reference points, not incident coordinates.
// Nordmøre stadion: former name verified by KBK; approximate venue centre:
// https://mapcarta.com/W706776689 (© OpenStreetMap contributors).
const POLICE_PUBLIC_VENUES=[{name:'Nordmøre stadion',aliases:['Nordmøre stadion','Kristiansund stadion','Gressbanen'],lat:63.12482,lon:7.71824,publicVenue:true,source:'OpenStreetMap'}];
const policePublicPlaceCache=new Map();
async function resolvePolicePublicPlace(name){
 const key=String(name||'').trim().toLowerCase();
 if(!/^[\p{L}][\p{L} -]{2,73}$/u.test(key))return null;
 const known=POLICE_PUBLIC_VENUES.find(v=>v.aliases.some(a=>a.toLowerCase()===key));
 if(known)return known;
 if(policePublicPlaceCache.has(key))return policePublicPlaceCache.get(key);
 const task=(async()=>{try{
  const q=new URLSearchParams({sok:name,knr:'1505',fuzzy:'false',utkoordsys:'4258',treffPerSide:'50'});
  const response=await fetch('https://ws.geonorge.no/stedsnavn/v1/navn?'+q,{signal:AbortSignal.timeout(8000)});
  if(!response.ok)return null;
  const data=await response.json();
  if(Number(data.metadata?.totaltAntallTreff)>50)return null;
  const publicType=/^(?:stadion|idrettsanlegg|idrettsplass|idrettsbane|idrettshall|sportshall|fotballbane|park|torg|plass|kulturhus|bibliotek|kjøpesenter|bussterminal)$/i;
  const matches=(data.navn||[]).filter(x=>String(x.skrivemåte||'').trim().toLowerCase()===key&&publicType.test(x.navneobjekttype||'')&&Array.isArray(x.kommuner)&&x.kommuner.some(k=>String(k.kommunenummer)==='1505')&&x.stedsnummer!=null&&Number.isFinite(x.representasjonspunkt?.nord)&&Number.isFinite(x.representasjonspunkt?.øst)&&Number(x.representasjonspunkt?.koordsys||4258)===4258&&cityFocusDistanceNm(x.representasjonspunkt.nord,x.representasjonspunkt.øst)<=LOCAL_FOCUS_NM);
  const unique=new Map(matches.map(x=>[x.stedsnummer,x]));
  if(unique.size!==1)return null;
  const p=[...unique.values()][0].representasjonspunkt;
  return {name,lat:p.nord,lon:p.øst,publicVenue:true,source:'Kartverket'};
 }catch(_){return null;}})();
 policePublicPlaceCache.set(key,task);
 const result=await task;if(!result)policePublicPlaceCache.delete(key);return result;
}
let policeResolved=[],policeGeneration=0;
let policeRenderKey='';
function policePublicContextMarkup(item){
 const context=typeof item.event_context==='string'&&item.event_context.length<=120?item.event_context:'';
 const latest=typeof item.latest_context==='string'&&item.latest_context.length<=120?item.latest_context:'';
 const firstAt=Date.parse(item.event_context_at||'');
 const firstTime=context&&Number.isFinite(firstAt)&&firstAt<=Date.now()+300000?new Date(firstAt).toLocaleTimeString('nb-NO',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Oslo'}):'';
 const at=Date.parse(item.latest_context_at||'');
 const validLatest=latest&&Number.isFinite(at)&&at<=Date.now()+300000;
 const time=validLatest?new Date(at).toLocaleTimeString('nb-NO',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Oslo'}):'';
 if(!context&&!validLatest)return '';
 return '<div class="police-public-context">'+
  (context?'<div>'+(firstTime?'<b>'+firstTime+':</b> ':'')+safeTrafficText(context)+'</div>':'')+
  (validLatest?'<div><b>Siste oppdatering '+time+':</b> '+safeTrafficText(latest)+'</div>':'')+
  '<small>Kortversjon basert på Politiloggen</small></div>';
}
function policeEventIcon(item){
 const color=!item.active?'#2563eb':['brann','redning'].includes(item.category)?'#dc2626':'#ea580c';
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" width="36" height="36" aria-hidden="true"><circle cx="18" cy="18" r="16" fill="'+color+'" stroke="white" stroke-width="2"/><path d="M18 7l9 4v7c0 5-4 9-9 12-5-3-9-7-9-12v-7z" fill="none" stroke="white" stroke-width="1.7"/><text x="18" y="22" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" font-weight="bold" fill="white">P</text></svg>';
 return L.divIcon({className:'local-event-pin-wrap',html:svg,iconSize:[36,36],iconAnchor:[18,18],popupAnchor:[0,-19]});
}
function renderPoliceAreaNotices(){
 const now=Date.now();
 const current=policeResolved.filter(({item})=>{
  const age=now-Date.parse(item.updated_at);
  return Number.isFinite(age)&&age>=0&&age<(item.active?6:24)*3600000;
 });
 // Do not close a user's open popup on unchanged minute refreshes.
 const key=JSON.stringify(current);
 if(key===policeRenderKey)return;
 policeRenderKey=key;
 policeNoticeLayer.clearLayers();
 for(const {item,area} of current){
 const kind=item.active?(({brann:'fire',trafikk:'police',redning:'rescue',orden:'info'})[item.category]||'info'):'ended';
 const label=safeTrafficText(item.label||'Politihendelse');
 const time=new Date(item.updated_at).toLocaleTimeString('nb-NO',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Oslo'});
 const id=String(item.id||'');
 const url=/^[a-zA-Z0-9_-]{4,70}$/.test(id)?'https://www.politiet.no/politiloggen/hendelse/'+encodeURIComponent(id):'https://www.politiet.no/politiloggen';
 const popup='<strong>'+label+'</strong><div>'+safeTrafficText(area.name)+' · '+time+'</div><div>'+(item.active?'Pågående ifølge Politiloggen':'Avsluttet ifølge Politiloggen')+'</div>'+policePublicContextMarkup(item)+'<small>'+(area.landmark?'Markering av navngitt tunnel/bru (Kartverket), ikke hendelsens eksakte posisjon.':area.publicVenue?'Offentlig sted ('+safeTrafficText(area.source)+'), ikke eksakt hendelsessted.':'Omtrentlig plassering, ikke eksakt hendelsessted.')+'</small><div><a href="'+url+'" target="_blank" rel="noopener noreferrer">Les originalmeldingen</a></div>';
 L.marker([area.lat,area.lon],{pane:'policeNoticePane',icon:policeEventIcon(item),title:label+' – '+area.name,localEventId:id}).bindPopup(popup,{className:'live-event-popup',maxWidth:285}).addTo(policeNoticeLayer);
 }
}
function focusPoliceNotice(){
 const now=Date.now();
 if(cameraPopupOpen||manualGestureActive||now<manualMapUntil||!mapTrafficLayerEnabled('police'))return false;
 if(now<policeFocusUntil)return true;
 const entry=policeResolved.find(({item,area})=>item.active&&item.category!=='orden'&&item.category!=='annen'&&now-Date.parse(item.updated_at)<30*60000&&!policeFocused.has(item.id)&&cityFocusDistanceNm(area.lat,area.lon)<=LOCAL_FOCUS_NM);
 if(!entry)return false;
 policeFocused.add(entry.item.id);policeFocusId=String(entry.item.id);policeFocusUntil=now+30000;
 autoMapTransition=true;map.once('moveend',()=>{autoMapTransition=false;});
 map.flyToBounds(L.latLngBounds([[entry.area.lat,entry.area.lon],kristiansundPoint()]),{padding:[45,45],maxZoom:14,duration:1.5});
 return true;
}
window.KsuPoliceMap={async update(items){
 const generation=++policeGeneration;
 const eligible=(Array.isArray(items)?items:[]).filter(i=>!/kontroll/i.test(i.label||'')&&i.map_eligible!==false&&['trafikk','brann','redning','orden'].includes(i.category)&&Date.now()-Date.parse(i.updated_at)<(i.active?6:24)*3600000).slice(0,8);
 const resolved=await Promise.all(eligible.map(async item=>{
 const area=(item.public_place?await resolvePolicePublicPlace(item.public_place):null)||(item.landmark?await resolvePoliceLandmark(item.landmark):null)||(item.street?await resolvePoliceStreet(item.street):null)||KNOWN_POLICE_AREAS.find(x=>x.pattern.test(String(item.area||'').trim()));
 return area?{item,area}:null;
 }));
 if(generation!==policeGeneration)return;
 policeResolved=resolved.filter(Boolean);renderPoliceAreaNotices();
 if(!policeResolved.length)policeFocusUntil=0;
 }};
// These fixed-size police pins do not require reconstruction on zoom.
setInterval(renderPoliceAreaNotices,60000);

// Only existing resolved markers are eligible; never fabricate coordinates
// or use a general area name as a precise event location.
function localEventMarker(source,id){
 if(id==null||String(id)==='')return null;
 if(source==='water'&&Date.now()-waterMapCheckedAt>600000)return null;
 if(source==='police'&&!policeResolved.some(({item})=>{
  const age=Date.now()-Date.parse(item.updated_at);
  return String(item.id)===String(id)&&Number.isFinite(age)&&age>=0&&age<(item.active?6:24)*3600000;
 }))return null;
 if(source==='lightning'&&(!window.KsuThunderStatus().lightning||!thunderStrikes.some(r=>String(r.id)===String(id)&&thunderAge(r)>=-1&&thunderAge(r)<=60)))return null;
 if(source==='warning'){
  const official=window.KsuWeatherMap?.find(id);
  if(official)return official;
 }
 if(source==='warning'&&(!window.KsuThunderStatus().warnings||!thunderWarnings.some(f=>String(f.properties?.id)===String(id)&&Date.parse(f.properties?.end)>Date.now())))return null;
 const group=source==='police'?policeNoticeLayer:source==='water'?waterNoticeLayer:source==='lightning'||source==='warning'?thunderLayer:null;
 if(!group)return null;
 return group.getLayers().find(marker=>String(marker.options?.localEventId)===String(id)&&(!['lightning','warning'].includes(source)||marker.options?.localEventKind===source))||null;
}
function localRoadEvent(id){
 if(!id||!window.KsuRoadStatus?.getCurrentSnapshot?.())return null;
 return currentTrafficNotices.find(e=>roadEventId(e)===id&&!(Date.parse(e.end||'')<=Date.now()))||null;
}
window.KsuLocalEventMap={
 roadId:roadEventId,
 has(source,id){return Boolean(source==='traffic'?localRoadEvent(id):localEventMarker(source,id));},
 show(source,id){
  let marker=source==='traffic'?null:localEventMarker(source,id);
  const road=source==='traffic'?localRoadEvent(id):null;
  if((!marker&&!road)||cameraPopupOpen)return false;
  const layerKey=source==='lightning'||source==='warning'?'thunder':source;
  const checkbox=document.getElementById('map-layer-'+layerKey);
  if(checkbox&&!checkbox.checked){
   checkbox.checked=true;
   checkbox.dispatchEvent(new Event('change',{bubbles:true}));
  }
  if(marker&&!map.hasLayer(marker))return false;
  if(autoMapTransition){map.stop();autoMapTransition=false;}
  holdManualMapControl();
  const container=map.getContainer();
  container.scrollIntoView?.({block:'nearest',behavior:'auto'});
  map.invalidateSize({pan:false});
  if(source==='warning'){
   const bounds=marker.getBounds();if(!bounds.isValid())return false;
   map.fitBounds(bounds,{padding:[25,25],maxZoom:13,animate:false});
   manualBannerTarget={source,id};renderProximityAlert(planes);
   return true;
  }
  if(road){
   selectedRoadEventId=id;
   map.setView([Number(road.lat),Number(road.lon)],Math.max(13,Math.min(15,map.getZoom())),{animate:false});
   renderTrafficNotices();
   marker=trafficNoticeLayer.getLayers().find(m=>m.options?.localEventId===id);
   if(!marker)return false;
  }else map.setView(marker.getLatLng(),Math.max(13,Math.min(15,map.getZoom())),{animate:false});
  marker.openPopup();
  manualBannerTarget={source,id};renderProximityAlert(planes);
  return true;
 }
};



const norwayAirports=[
  {code:'OSL',name:'Oslo Gardermoen',lat:60.1939,lon:11.1004,major:true},
  {code:'BGO',name:'Bergen Flesland',lat:60.2934,lon:5.2181,major:true},
  {code:'TRD',name:'Trondheim Værnes',lat:63.4578,lon:10.9240,major:true},
  {code:'SVG',name:'Stavanger Sola',lat:58.8768,lon:5.6379,major:true},
  {code:'TOS',name:'Tromsø Langnes',lat:69.6833,lon:18.9189,major:true},
  {code:'KRS',name:'Kristiansand Kjevik',lat:58.2042,lon:8.0854,major:true},
  {code:'BOO',name:'Bodø',lat:67.2692,lon:14.3653,major:true},
  {code:'AES',name:'Ålesund Vigra',lat:62.5625,lon:6.1197,major:true},
  {code:'TRF',name:'Sandefjord Torp',lat:59.1867,lon:10.2586,major:true},
  {code:'HAU',name:'Haugesund Karmøy',lat:59.3453,lon:5.2084},
  {code:'ALF',name:'Alta',lat:69.9761,lon:23.3717},
  {code:'ANX',name:'Andøya Andenes',lat:69.2925,lon:16.1442},
  {code:'BDU',name:'Bardufoss',lat:69.0558,lon:18.5404},
  {code:'BVG',name:'Berlevåg',lat:70.8714,lon:29.0342},
  {code:'BNN',name:'Brønnøysund',lat:65.4611,lon:12.2175},
  {code:'BJF',name:'Båtsfjord',lat:70.6003,lon:29.6925},
  {code:'FRO',name:'Florø',lat:61.5836,lon:5.0247},
  {code:'FDE',name:'Førde Bringeland',lat:61.3911,lon:5.7569},
  {code:'HFT',name:'Hammerfest',lat:70.6797,lon:23.6686},
  {code:'EVE',name:'Harstad/Narvik Evenes',lat:68.4913,lon:16.6781},
  {code:'HAA',name:'Hasvik',lat:70.4867,lon:22.1397},
  {code:'HVG',name:'Honningsvåg Valan',lat:71.0097,lon:25.9836},
  {code:'KKN',name:'Kirkenes Høybuktmoen',lat:69.7258,lon:29.8913},
  {code:'KSU',name:'Kristiansund Kvernberget',lat:63.1118,lon:7.8245,major:true},
  {code:'LKL',name:'Lakselv Banak',lat:70.0688,lon:24.9735},
  {code:'LKN',name:'Leknes',lat:68.1525,lon:13.6094},
  {code:'MEH',name:'Mehamn',lat:71.0297,lon:27.8267},
  {code:'MQN',name:'Mo i Rana Røssvoll',lat:66.3639,lon:14.3014},
  {code:'MOL',name:'Molde Årø',lat:62.7447,lon:7.2625},
  {code:'MJF',name:'Mosjøen Kjærstad',lat:65.7839,lon:13.2149},
  {code:'OSY',name:'Namsos',lat:64.4722,lon:11.5786},
  {code:'RRS',name:'Røros',lat:62.5784,lon:11.3423},
  {code:'RVK',name:'Rørvik Ryum',lat:64.8383,lon:11.1461},
  {code:'RET',name:'Røst',lat:67.5278,lon:12.1033},
  {code:'SDN',name:'Sandane Anda',lat:61.8300,lon:6.1058},
  {code:'SSJ',name:'Sandnessjøen Stokka',lat:65.9568,lon:12.4689},
  {code:'SOG',name:'Sogndal Haukåsen',lat:61.1561,lon:7.1378},
  {code:'SKN',name:'Stokmarknes Skagen',lat:68.5788,lon:15.0334},
  {code:'LYR',name:'Svalbard Longyearbyen',lat:78.2461,lon:15.4656},
  {code:'SVJ',name:'Svolvær Helle',lat:68.2433,lon:14.6692},
  {code:'SOJ',name:'Sørkjosen',lat:69.7868,lon:20.9594},
  {code:'VDS',name:'Vadsø',lat:70.0653,lon:29.8447},
  {code:'VAW',name:'Vardø Svartnes',lat:70.3554,lon:31.0449},
  {code:'HOV',name:'Ørsta/Volda Hovden',lat:62.1800,lon:6.0741},
  {code:'SRP',name:'Stord Sørstokken',lat:59.7919,lon:5.3409}
];

function renderNorwayAirports(){
  airportLayer.clearLayers();
  const zoom=map.getZoom();
  norwayAirports.forEach(a=>{
    if(a.code==='KSU')return;
    if(zoom<8 && !a.major)return;
    if(zoom<7)return;
    const marker=L.marker([a.lat,a.lon],{
      icon:airportIcon(a.code,a.name,'network'),
      zIndexOffset:300
    }).bindTooltip(`${a.code} · ${a.name}`,{direction:'top'});
    marker.addTo(airportLayer);
  });
}
function airportIcon(code,label,kind='route',compact=false){
  const safeCode=String(code||'APT').toUpperCase();
  const safeLabel=String(label||'Flyplass');
  const isHome=kind==='home';
  const showLabel=isHome&&!compact;
  return L.divIcon({
    className:'airport-wrap',
    html:`<div class="airport-marker ${kind} ${compact?'compact':''}">
      <span class="airport-symbol">✈</span>
      <div><b>${safeCode}</b>${showLabel?`<small>${safeLabel}</small>`:''}</div>
    </div>`,
    iconSize:isHome?[48,24]:[58,30],
    iconAnchor:isHome?[24,12]:[15,15]
  });
}
let home=L.marker([mapAreas.airport.lat,mapAreas.airport.lon],{
  icon:airportIcon('KSU','Kvernberget','home',true),
  zIndexOffset:900
}).bindTooltip('KSU / Kvernberget',{direction:'top'}).addTo(map);
function updateHomeAirportMarker(){
  const zoom=map.getZoom();
  if(zoom>=13){
    if(map.hasLayer(home))map.removeLayer(home);
    return;
  }
  if(!map.hasLayer(home))home.addTo(map);
  home.setIcon(airportIcon('KSU','Kvernberget','home',true));
}
function updateVesselLabelDensity(){
  document.getElementById('map').classList.toggle('compact-vessel-labels',map.getZoom()<14);
}
map.on('zoomend',()=>{document.getElementById('map').classList.toggle('wide-map',map.getZoom()<9);updateVesselLabelDensity();try{updateRangeRings(settings());renderNorwayAirports();updateHomeAirportMarker()}catch(e){}});
renderNorwayAirports();
updateHomeAirportMarker();
document.getElementById('map').classList.toggle('wide-map',map.getZoom()<9);
updateVesselLabelDensity();

const rad=x=>x*Math.PI/180;
const nm=km=>km/1.852;
function dist(a,b,c,d){let R=6371,x=rad(c-a),y=rad(d-b),q=Math.sin(x/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(y/2)**2;return 2*R*Math.atan2(Math.sqrt(q),Math.sqrt(1-q))}
function f(v,u=''){return(v===undefined||v===null||v==='ground')?'–':Math.round(+v)+u}
function fNm(km){return km==null?'–':nm(km).toFixed(1)+' NM'}
function localRelevant(p){
  const distanceNm=nm(p.d);
  const alt=Number(p.alt);
  return distanceNm<=30 && Number.isFinite(alt) && alt<=25000;
}
function local25Traffic(p){
  return Boolean(p && !p.signalLost && !p.ksuFlight && nm(p.d)<=25);
}
function queueLocal25RouteLookups(list){
  const candidates=list
    .filter(p=>local25Traffic(p)&&p.flight&&!specialService(p)&&!p.routeData&&canLookupRoute(p))
    .sort((a,b)=>a.d-b.d)
    .slice(0,2);
  candidates.forEach((p,i)=>setTimeout(()=>enrichRoute(p),i*700));
}
function observablePasserby(p){
  if(!p || p.ksuFlight)return false;
  const distanceNm=nm(p.d);
  const alt=Number(p.alt);
  if(!Number.isFinite(alt))return distanceNm<=10;
  if(distanceNm<=10 && alt<=18000)return true;
  if(distanceNm<=15 && alt<=12000)return true;
  if(distanceNm<=20 && alt<=8000)return true;
  return false;
}
function visibilityHint(p){
  if(!p||p.signalLost)return '';
  const distanceNm=nm(p.d);
  const alt=Number(p.alt);
  if(!Number.isFinite(alt))return distanceNm<=8?'Kan trolig ses/høres':'';
  if(distanceNm<=8&&alt<=12000)return 'Kan trolig ses/høres';
  if(distanceNm<=12&&alt<=7000)return 'Kan trolig ses/høres';
  if(distanceNm<=18&&alt<=5000)return 'Kan trolig høres';
  return '';
}
function passerbyScore(p){
  if(!observablePasserby(p))return 0;
  const distanceNm=nm(p.d);
  const alt=Number(p.alt);
  const distanceScore=Math.max(0,100-distanceNm*4);
  const altitudeScore=Number.isFinite(alt)?Math.max(0,40-alt/500):0;
  return distanceScore+altitudeScore;
}
function priorityPasserby(list){
  return list
    .filter(observablePasserby)
    .sort((a,b)=>passerbyScore(b)-passerbyScore(a)||a.d-b.d)[0]||null;
}

function mergeTrackedPlanes(local,remote){
  const byKey=new Map();
  [...local,...remote].forEach(p=>{
    const key=planeKey(p);
    if(!key)return;
    if(!byKey.has(key))byKey.set(key,p);
    else{
      const old=byKey.get(key);
      byKey.set(key,{...p,...old,remoteTracked:Boolean(old.remoteTracked||p.remoteTracked),ksuFlight:old.ksuFlight||p.ksuFlight||null});
    }
  });
  return [...byKey.values()].sort((a,b)=>a.d-b.d);
}
function retainRecentPlanes(current){
  const now=Date.now();
  const currentKeys=new Set();
  current.forEach(p=>{
    const key=planeKey(p);
    if(!key)return;
    currentKeys.add(key);
    recentPlaneCache.set(key,{plane:{...p,signalLost:false,lastSeenAt:now},lastSeenAt:now});
  });

  const retained=[...current];
  for(const [key,entry] of recentPlaneCache){
    if(currentKeys.has(key))continue;
    const age=now-entry.lastSeenAt;
    const nearKsuOnGround=ksuDistanceNm(entry.plane)<=3.5 && isGroundOrTaxi(entry.plane);
    const keepMs=(entry.plane.ksuFlight||nearKsuOnGround)?KSU_LOST_SIGNAL_KEEP_MS:LOST_SIGNAL_KEEP_MS;
    if(age>keepMs){
      recentPlaneCache.delete(key);
      continue;
    }
    retained.push({...entry.plane,signalLost:true,lastSeenAt:entry.lastSeenAt});
  }
  return retained.sort((a,b)=>a.d-b.d);
}
function ksuContinuityKey(f){
  if(!f)return '';
  return [compactFlightId(f.flight_id),f.arr_dep||'',f.airport||''].join('|');
}
function preserveKsuLastKnown(list){
  const now=Date.now();
  const out=[...list];
  const represented=new Set();

  for(const p of out){
    if(!p?.ksuFlight)continue;
    const key=ksuContinuityKey(p.ksuFlight);
    if(!key)continue;
    represented.add(key);
    if(!p.signalLost && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon))){
      ksuLastKnownCache.set(key,{
        plane:{...p,signalLost:false,lastSeenAt:now},
        lastSeenAt:now
      });
    }
  }

  for(const [key,entry] of ksuLastKnownCache){
    const age=now-entry.lastSeenAt;
    if(age>KSU_LOST_SIGNAL_KEEP_MS){
      ksuLastKnownCache.delete(key);
      continue;
    }
    if(represented.has(key))continue;
    out.push({
      ...entry.plane,
      signalLost:true,
      lastSeenAt:entry.lastSeenAt,
      _ksuLastKnown:true
    });
  }

  return out.sort((a,b)=>a.d-b.d);
}
function ksuParkedState(p){
  if(!p?.ksuFlight||!confirmedKsuArrival(p))return null;
  const ksu=airportByCode('KSU');
  const dNm=nm(dist(ksu.lat,ksu.lon,p.lat,p.lon));
  if(dNm>3.5)return null;

  const gs=Number(p.gs);
  const alt=Number(p.alt);
  const groundLike=
    String(p.alt||'').toLowerCase()==='ground' ||
    (Number.isFinite(gs)&&gs<=25&&(!Number.isFinite(alt)||alt<=1500));

  if(!groundLike)return null;

  const ageSec=p.signalLost
    ? Math.max(0,Math.round((Date.now()-(p.lastSeenAt||Date.now()))/1000))
    : 0;

  if(p.signalLost&&ageSec>=60)return {label:'Siste kjente posisjon ved KSU',ageSec};
  return {label:'På bakken ved KSU',ageSec};
}

function signalStateText(p){
  if(!p?.signalLost)return '';
  const ageSec=Math.max(0,Math.round((Date.now()-(p.lastSeenAt||Date.now()))/1000));
  const parked=ksuParkedState(p);
  if(parked)return parked.label;
  if(ksuDistanceNm(p)<=3.5 && isGroundOrTaxi(p))return `Siste kjente posisjon ved KSU · signal mistet for ${ageSec<60?ageSec+' sek':Math.round(ageSec/60)+' min'} siden`;
  if(p.ksuFlight)return `Signal midlertidig mistet · siste kjente posisjon · sist sett ${ageSec<60?ageSec+' sek':Math.round(ageSec/60)+' min'} siden`;
  return `Signal mistet · sist sett ${ageSec<60?ageSec+' sek':Math.round(ageSec/60)+' min'} siden`;
}
function trackingCallsign(flightId){
  const id=compactFlightId(flightId);
  const m=id.match(/^([A-Z]{2,3})(\d+[A-Z]?)$/);
  if(!m)return id;
  const map={SK:'SAS',WF:'WIF'};
  return (map[m[1]]||m[1])+m[2];
}
function remoteArrivalCandidates(){
  const now=Date.now();
  return avinorFlights
    .filter(f=>{
      if(f.arr_dep==='D')return false;
      const status=String(f.status_code||'').toUpperCase();
      if(status==='C')return false;
      const t=Date.parse(f.schedule_time||'');
      if(!Number.isFinite(t))return false;
      // Avinor kan markere "Landet" før ADS-B-sporingen er ferdig.
      // Behold ankomsten i fjernsporing en kort stund etter planlagt/ny tid.
      if(status==='A')return t>=now-45*60*1000&&t<=now+20*60*1000;
      return t>=now-25*60*1000&&t<=now+120*60*1000;
    })
    .sort((a,b)=>Date.parse(a.schedule_time)-Date.parse(b.schedule_time))
    .slice(0,4);
}
function remoteDepartureCandidates(){
  const now=Date.now();
  return avinorFlights
    .filter(f=>{
      if(f.arr_dep!=='D')return false;
      const status=String(f.status_code||'').toUpperCase();
      if(status==='C')return false;
      const t=Date.parse(f.schedule_time||'');
      if(!Number.isFinite(t))return false;
      return t>=now-40*60*1000&&t<=now+90*60*1000;
    })
    .sort((a,b)=>Date.parse(a.schedule_time)-Date.parse(b.schedule_time))
    .slice(0,4);
}

async function fetchRemoteCallsign(callsign){
  if(!callsign)return null;
  const urls=[
    'https://opendata.adsb.fi/api/v2/callsign/'+encodeURIComponent(callsign)
  ];
  for(const url of urls){
    try{
      const j=await fetchJson(url);
      const rows=Array.isArray(j?.ac)?j.ac:[];
      const found=rows.find(a=>compactFlightId(a.flight)===compactFlightId(callsign))||null;
      if(found)return found;
    }catch(e){}
  }
  return null;
}
async function routeForCallsign(callsign,lat,lon,alt=null,faScope=''){
  const key=String(callsign||'').trim();
  if(!key)return null;
  try{
    const u=new URL('https://flyradar-ksu.vidar-skoglund.workers.dev/route');
    u.searchParams.set('callsign',callsign);
    if(Number.isFinite(Number(lat)))u.searchParams.set('lat',lat);
    if(Number.isFinite(Number(lon)))u.searchParams.set('lon',lon);
    if(Number.isFinite(Number(alt)))u.searchParams.set('alt',Number(alt));
    if(faScope)u.searchParams.set('fa_scope',faScope);
    const r=await fetch(u,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000)});
    if(!r.ok)return null;
    const j=await r.json();
    return j?.route||null;
  }catch(e){
    return null;
  }
}
function routeContainsAirport(route,code){
  const c=String(code||'').toUpperCase();
  const raw=String(route?.airport_codes||'').toUpperCase();
  if(raw.includes(c))return true;
  const aps=Array.isArray(route?._airports)?route._airports:[];
  return aps.some(a=>[a.iata,a.icao,a.code].some(x=>String(x||'').toUpperCase()===c));
}
// Origin scanning can encounter several airline aircraft. Check at most two
// distinct callsigns per flight/date in each discovery pass. The Worker enforces
// the shared monthly FlightAware cap for all browsers.
const remoteKsuRouteChecked=new Set();
function remoteKsuOriginRouteKey(callsign,now=Date.now()){
  return new Date(now).toISOString().slice(0,10)+'|'+String(callsign||'').trim().toUpperCase();
}
async function remoteKsuCandidateRoute(a){
  const callsign=String(a?.flight||'').trim().toUpperCase();
  if(!callsign)return null;
  const key=remoteKsuOriginRouteKey(callsign);
  if(remoteKsuRouteChecked.has(key))return null;
  remoteKsuRouteChecked.add(key);
  return routeForCallsign(callsign,a.lat,a.lon,a.alt_baro??a.alt_geom,'ksu');
}
async function discoverKsuAircraftFromDeparture(f){
  const origin=airportByCode(f?.airport);
  if(!origin)return null;
  try{
    const url=`https://opendata.adsb.fi/api/v3/lat/${origin.lat}/lon/${origin.lon}/dist/25`;
    const j=await fetchJson(url);
    const rows=(Array.isArray(j?.ac)?j.ac:[]).filter(a=>{
      const cs=compactFlightId(a.flight);
      if(!cs)return false;
      const airline=compactFlightId(f.airline||'');
      if(/^WF/.test(compactFlightId(f.flight_id||'')))return cs.startsWith('WIF');
      if(/^SK/.test(compactFlightId(f.flight_id||'')))return cs.startsWith('SAS');
      return airline?cs.startsWith(airline):true;
    }).slice(0,8);

    let checked=0;
    for(const a of rows){
      if(checked>=2)break;
      const callsign=String(a.flight||'').trim();
      if(remoteKsuRouteChecked.has(remoteKsuOriginRouteKey(callsign)))continue;
      checked++;
      const route=await remoteKsuCandidateRoute(a);
      if(routeContainsAirport(route,'KSU')&&routeContainsAirport(route,origin.code)){
        a._matchedRoute=route;
        return a;
      }
    }
  }catch(e){}
  return null;
}
async function discoverKsuDepartureAircraft(f){
  const destination=airportByCode(f?.airport);
  const ksu=airportByCode('KSU');
  if(!destination||!ksu)return null;
  try{
    const url=`https://opendata.adsb.fi/api/v3/lat/${ksu.lat}/lon/${ksu.lon}/dist/25`;
    const j=await fetchJson(url);
    const rows=(Array.isArray(j?.ac)?j.ac:[]).filter(a=>{
      const cs=compactFlightId(a.flight);
      if(!cs)return false;
      if(/^WF/.test(compactFlightId(f.flight_id||'')))return cs.startsWith('WIF');
      if(/^SK/.test(compactFlightId(f.flight_id||'')))return cs.startsWith('SAS');
      return true;
    }).slice(0,8);

    for(const a of rows){
      const callsign=String(a.flight||'').trim();
      const route=await routeForCallsign(callsign,a.lat,a.lon);
      if(routeContainsAirport(route,'KSU')&&routeContainsAirport(route,destination.code)){
        a._matchedRoute=route;
        return a;
      }
    }
  }catch(e){}
  return null;
}
async function updateRemoteKsuTracking(){
  if(!avinorFlights.length)return;
  const s=settings();
  const found=[];
  const candidates=[
    ...remoteArrivalCandidates(),
    ...remoteDepartureCandidates()
  ].sort((a,b)=>Date.parse(a.schedule_time||'')-Date.parse(b.schedule_time||''))
   .slice(0,6);

  for(let i=0;i<candidates.length;i++){
    const f=candidates[i];
    const flightKey=avinorFlightKey(f);
    const scheduledCallsign=trackingCallsign(f.flight_id);
    const cachedIdentity=remoteKsuIdentityCache.get(flightKey)||null;

    let raw=null;

    // Når vi først har funnet det operative ADS-B-callsignet for en Avinor-
    // flyging, bruk samme identitet videre hele veien mot KSU.
    if(cachedIdentity?.callsign){
      raw=await fetchRemoteCallsign(cachedIdentity.callsign);
    }

    if(!raw){
      raw=await fetchRemoteCallsign(scheduledCallsign);
    }

    if(!raw){
      raw=f.arr_dep==='D'
        ? await discoverKsuDepartureAircraft(f)
        : await discoverKsuAircraftFromDeparture(f);
    }

    if(raw&&raw.lat!=null&&raw.lon!=null){
      const actualCallsign=String(raw.flight||'').trim();
      if(actualCallsign){
        remoteKsuIdentityCache.set(flightKey,{
          callsign:actualCallsign,
          hex:String(raw.hex||'').trim().toLowerCase(),
          updatedAt:Date.now()
        });
      }

      const p=normalize({...raw,_source:'adsb.fi · KSU fjernsporing'},s);
      p.remoteTracked=true;
      p.ksuFlight=f;
      if(raw._matchedRoute){
        p.routeData=raw._matchedRoute;
        p.route=routeText(raw._matchedRoute);
      }
      found.push(p);
    }

    if(i<candidates.length-1)await new Promise(resolve=>setTimeout(resolve,1100));
  }

  // Fjern gamle identitetskoblinger etter noen timer.
  const activeKeys=new Set(candidates.map(avinorFlightKey));
  for(const [key,entry] of remoteKsuIdentityCache){
    if(!activeKeys.has(key) && Date.now()-(entry.updatedAt||0)>3*60*60*1000){
      remoteKsuIdentityCache.delete(key);
    }
  }

  remoteKsuPlanes=found;
  planes=retainRecentPlanes(mergeTrackedPlanes(localPlanes,remoteKsuPlanes));
  attachAvinorMatches();
  planes=preserveKsuLastKnown(planes);
}

function airportByCode(code){
  const c=String(code||'').toUpperCase();
  if(c==='KSU')return {code:'KSU',name:'Kristiansund Kvernberget',lat:63.1118,lon:7.8245};
  return norwayAirports.find(a=>a.code===c)||null;
}
function confirmedGround(p){return String(p?.alt??'').toLowerCase()==='ground';}
function remoteGround(p){return confirmedGround(p)&&ksuDistanceNm(p)>3.5;}
function isGroundOrTaxi(p){
  const altRaw=p?.alt;
  const alt=Number(altRaw);
  const gs=Number(p?.gs);
  if(String(altRaw||'').toLowerCase()==='ground')return true;
  if(Number.isFinite(alt)&&alt<=1200&&Number.isFinite(gs)&&gs<=80)return true;
  return false;
}
function nearestKnownAirport(p,maxNm=6){
  if(!p||!Number.isFinite(Number(p.lat))||!Number.isFinite(Number(p.lon)))return null;
  let best=null;
  for(const a of norwayAirports){
    const dNm=nm(dist(p.lat,p.lon,a.lat,a.lon));
    if(dNm<=maxNm && (!best||dNm<best.dNm))best={airport:a,dNm};
  }
  return best;
}
function genericAirportFocus(p){
  if(!p)return null;
  const gs=Number(p.gs);
  const altRaw=p.alt;
  const alt=Number(altRaw);
  const vr=Number(p.vr);
  const ksu=airportByCode('KSU');
  const dNm=nm(dist(p.lat,p.lon,ksu.lat,ksu.lon));

  // Lokal-first: automatisk flyplasszoom er kun tillatt ved Kvernberget.
  // Andre flyplasser kan fortsatt vises i ruten, men skal aldri overta kartet.
  if(dNm<=6 && (
    String(altRaw||'').toLowerCase()==='ground' ||
    (Number.isFinite(gs)&&gs<=60&&dNm<=3.5) ||
    (Number.isFinite(alt)&&alt<=2500&&Number.isFinite(gs)&&gs<=80&&dNm<=2)
  )){
    return {airport:ksu,dNm,mode:'ground',label:'På bakken ved KSU'};
  }

  if(Number.isFinite(alt)&&alt<=3000 &&
     Number.isFinite(gs)&&gs<=200&&dNm<=5.5){
    return {airport:ksu,dNm,mode:'approach',label:'Nær KSU · lav høyde'};
  }

  const info=ksuFlightInfo(p);
  const headingToKsu=getTrackDeg(p);
  const toKsu=bearingBetween(p.lat,p.lon,ksu.lat,ksu.lon);
  const toward=headingToKsu!==null&&angleDiff(headingToKsu,toKsu)<=55;
  const descending=Number.isFinite(vr)&&vr<-100;
  const low=Number.isFinite(alt)&&alt<=7000;

  if(info?.direction==='Ankomst KSU' && dNm<=12 && (descending||low) && toward){
    return {airport:ksu,dNm,mode:'approach',label:'Innflyging mot KSU'};
  }
  return null;
}
function focusAirportArrival(p,ctx){
  if(!p||!ctx)return false;
  const airportPos=[ctx.airport.lat,ctx.airport.lon];
  const planePos=[p.lat,p.lon];

  if(ctx.mode==='ground'){
    // Omtrent samme utsnitt som manuelt nærzoom på HOV/TRD.
    if(map.getZoom()<15 || !map.getBounds().pad(-0.25).contains(planePos)){
      if(confirmedKsuArrival(p))map.setView(planePos,15); else fitWithKristiansund(p,[planePos,airportPos],{padding:[70,70],maxZoom:13});
    }
  }else{
    let zoom=11;
    if(ctx.dNm<=8)zoom=12;
    if(ctx.dNm<=5)zoom=13;
    if(ctx.dNm<=2.5)zoom=14;
    if(ctx.dNm<=1)zoom=15;
    fitWithKristiansund(p,[airportPos,planePos],{padding:[70,70],maxZoom:zoom});
    if(map.getZoom()<Math.min(zoom,12))map.setZoom(Math.min(zoom,12));
  }

  selected=p;
  select(p,false);
  if($('fs-status'))$('fs-status').textContent=ctx.label+' · '+(p.flight||p.reg||p.hex);
  return true;
}

function remoteKsuDepartureContext(p){
  const info=ksuFlightInfo(p);
  const f=p?.ksuFlight;
  if(!info||!f||info.direction!=='Ankomst KSU'||info.status==='Innstilt')return null;

  const origin=airportByCode(f.airport);
  if(!origin||origin.code==='KSU')return null;

  const dNm=nm(dist(origin.lat,origin.lon,p.lat,p.lon));
  if(dNm>6)return null;

  const altRaw=p.alt;
  const alt=Number(altRaw);
  const gs=Number(p.gs);
  const onGround=String(altRaw||'').toLowerCase()==='ground' ||
    (!Number.isFinite(alt) && (!Number.isFinite(gs)||gs<=90)) ||
    (Number.isFinite(alt)&&alt<=1500&&(!Number.isFinite(gs)||gs<=120));

  const takeoffRoll=Number.isFinite(gs)&&gs>90&&gs<=190&&
    (!Number.isFinite(alt)||alt<=1800)&&dNm<=3.5;

  if(!onGround&&!takeoffRoll)return null;

  return {
    airport:origin,
    dNm,
    mode:takeoffRoll?'takeoff':'ground',
    label:takeoffRoll?('Tar av fra '+origin.code):('Klar for avgang fra '+origin.code)
  };
}
function focusRemoteKsuDeparture(p,ctx){
  if(!p||!ctx)return false;
  const airportPos=[ctx.airport.lat,ctx.airport.lon];
  const planePos=[p.lat,p.lon];

  let zoom=14;
  if(ctx.dNm<=2.5)zoom=15;
  if(ctx.mode==='takeoff')zoom=14;

  const points=[airportPos,planePos];
  if(map.getZoom()<zoom || !points.every(pos=>map.getBounds().pad(-0.18).contains(pos))){
    map.fitBounds(L.latLngBounds(points),{padding:[70,70],maxZoom:zoom});
    if(map.getZoom()<13)map.setZoom(13);
  }

  selected=p;
  select(p,false);
  if($('fs-status'))$('fs-status').textContent=ctx.label+' · '+(p.flight||p.reg||p.hex);
  return true;
}

function ksuGroundContext(p){
  const info=ksuFlightInfo(p);
  const f=p?.ksuFlight;
  if(!info||!f||!isGroundOrTaxi(p))return null;

  const airport=airportByCode('KSU');
  const d=nm(dist(airport.lat,airport.lon,p.lat,p.lon));
  if(d>6)return null;

  return {
    airport,
    label:info.direction==='Ankomst KSU'
      ? 'På bakken ved KSU etter ankomst'
      : 'På bakken ved KSU før avgang'
  };
}

function ksuPriorityScore(p){
  const info=ksuFlightInfo(p);
  if(!info)return 0;
  if(ksuGroundContext(p))return 1100;
  const d=nm(p.d);
  const alt=Number(p.alt);
  if(info.direction==='Ankomst KSU'){
    if(info.status==='Landet'){
      const nearKsu=d<=5;
      const gs=Number(p.gs);
      const alt=Number(p.alt);
      const physicallyDown=nearKsu &&
        ((!Number.isFinite(gs)||gs<=80) &&
         (!Number.isFinite(alt)||alt<=2500));
      if(physicallyDown){
        const parked=ksuParkedState(p);
        if(parked?.label==='Parkert ved KSU')return 720;
        return 1080;
      }
      // Avinor-status alene skal ikke få oss til å slippe et fly som fortsatt
      // er i lufta eller fortsatt sender på innflygingen.
    }
    if(d<=20)return 1000;
    if(d<=50)return 950;
    if(d<=150)return 900;
    return p.remoteTracked?850:0;
  }
  if(info.direction==='Avgang KSU'){
    if(info.status==='Innstilt')return 0;
    if(d<=75&&(!Number.isFinite(alt)||alt<=20000))return 925;
  }
  return 0;
}
function priorityKsuAircraft(list){
  return list
    .map(p=>({p,score:ksuPriorityScore(p)}))
    .filter(x=>x.score>0)
    .sort((a,b)=>b.score-a.score||a.p.d-b.p.d)[0]?.p||null;
}

function settings(){return {lat:63.1118,lon:7.8245,r:75,area:'airport'}}
function normalize(a,s){
  let lat=a.lat,lon=a.lon;
  const flight=(a.flight||'').trim();
  const previous=recentPlaneCache.get(planeKey({hex:a.hex,reg:a.r,flight:a.flight}))?.plane;
  const sameFix=previous && previous.lat===lat && previous.lon===lon;

  // Behold kjent rute gjennom nye ADS-B-posisjonsobjekter.
  // Uten dette veksler kortet mellom "Henter rute…" og den bekreftede ruten.
  const routeDayKey=flightRouteKey({flight});
  const cachedRoute=cachedAircraftRoute({flight});
  const previousRoute=previous?.routeDayKey===routeDayKey?previous.routeData:null;
  const routeData=cachedRoute||previousRoute||null;
  const route=routeData?routeText(routeData):null;

  return{
    hex:a.hex||'',flight,reg:a.r||'',type:a.t||'',
    operator:a.ownOp||a.operator||'',desc:a.desc||'',lat,lon,
    alt:Number.isFinite(Number(a.alt_baro??a.alt_geom))?Number(a.alt_baro??a.alt_geom):a.alt_baro??a.alt_geom,gs:Number.isFinite(Number(a.gs))?Number(a.gs):a.gs,track:Number.isFinite(Number(a.track??a.true_heading??a.mag_heading))?Number(a.track??a.true_heading??a.mag_heading):a.track??a.true_heading??a.mag_heading,
    vr:a.baro_rate??a.geom_rate,d:dist(s.lat,s.lon,lat,lon),route,routeData,routeDayKey,source:a._source||'Kombinerte data (Worker)',
    positionAt:sameFix?previous.positionAt:Date.now(),
    reportedPositionAt:a.seen_pos!=null&&Number.isFinite(Number(a.seen_pos))&&Number(a.seen_pos)>=0?Date.now()-Number(a.seen_pos)*1000:null
  }
}
function getTrackDeg(p){
  const values=[p.track,p.true_track,p.true_heading,p.mag_heading];
  for(const v of values){
    const n=Number(v);
    if(Number.isFinite(n))return ((n%360)+360)%360;
  }
  return null;
}
function isHelicopter(p){
  const type=String(p?.type||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
  const desc=String(p?.desc||'').toLowerCase();
  const operator=String(p?.operator||'').toLowerCase();
  // Known ICAO helicopter types. Avoid classifying solely by operator,
  // since offshore and rescue operators can also operate fixed-wing aircraft.
  const types=new Set(['S92','S76','EC35','EC45','EC55','EC75','EC20','EC25','EC30','EC50','EC15','EC65','AS32','AS35','AS50','AS55','AS65','H145','H135','H125','H160','H175','AW09','AW10','AW11','AW13','AW16','AW18','A109','A119','A139','A169','A189','B06','B206','B212','B222','B407','B412','B429','B505','R22','R44','R66','MD52','MD60','MD90','NH90','MI8','MI17','MI24','MI26','UH60','H60','H47','CH47','H500','H369','H269','CABR','G2CA']);
  return types.has(type) || /helicopter|helikopter|rotorcraft/.test(desc) ||
    (/^HK[SM]/i.test(String(p?.flight||'')) && /helicopter|helikopter|offshore|chc/.test(operator+' '+desc));
}
// Visual airline hints use the ICAO callsign prefix, not paid route lookups.
// Never classify helicopters or assume a missing/unrecognized prefix identifies an operator.
const AIRLINE_ICON_STYLES=Object.freeze({
 WIF:Object.freeze({code:'WF',name:'Widerøe',css:'airline-wideroe'}),
 SAS:Object.freeze({code:'SK',name:'SAS',css:'airline-sas'}),
 NOZ:Object.freeze({code:'DY',name:'Norwegian',css:'airline-norwegian'}),
 NAX:Object.freeze({code:'DY',name:'Norwegian',css:'airline-norwegian'})
});
function aircraftAirlineIcon(p){
 if(isHelicopter(p))return null;
 const flight=String(p?.flight||'').trim().toUpperCase();
 const match=/^([A-Z]{3})(?=[0-9])/.exec(flight);
 return match?AIRLINE_ICON_STYLES[match[1]]||null:null;
}
function helicopterIconCategory(p){
 if(!isHelicopter(p))return null;
 const e=String(p?.emergency||'').toLowerCase(),sq=String(p?.squawk||'').trim();
 if((e&&!['none','no emergency','0'].includes(e))||['7700','7600','7500'].includes(sq))
   return {id:'emergency',label:sq==='7600'?'Helikopter · radiosvikt':sq==='7500'?'Helikopter · ulovlig innblanding':'Helikopter · nødstatus'};
 const role=specialFlightCategory(p);
 if(role?.id==='ambulance')return {id:'ambulance',label:'Luftambulansehelikopter'};
 if(role&&['rescue','coastguard'].includes(role.id))return {id:'rescue',label:role.label};
 if(role?.id==='military')return {id:'military',label:'Militærhelikopter'};
 const op=String(p?.operator||'').toLowerCase(),flight=String(p?.flight||'').trim().toUpperCase();
 if(/\b(?:offshore|chc helicopter|bristow norway|bristow helicopters)\b/.test(op)||/^HK[SM][0-9A-Z]*$/.test(flight))
   return {id:'offshore',label:'Offshorehelikopter'};
 return {id:'general',label:'Helikopter'};
}
function militaryIconCategory(p){
 if(specialFlightCategory(p)?.id!=='military')return null;
 if(isHelicopter(p))return {id:'military-heli',label:'Militærhelikopter'};
 const type=String(p?.type||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 return ['F35','F16','F15','F18','FA18','EUFI','GRIP','F22'].includes(type)
  ?{id:'military-fighter',label:'Militært kampfly'}
  :{id:'military-fixed',label:'Militært fly'};
}
function planeIcon(p){
  const tr=getTrackDeg(p)??0;
  const heli=isHelicopter(p);
  const category=heli?helicopterIconCategory(p):null;
  const ambulance=!heli&&specialFlightCategory(p)?.id==='ambulance';
  const military=['emergency','ambulance','rescue'].includes(category?.id)?null:militaryIconCategory(p);
  const airline=ambulance||military?null:aircraftAirlineIcon(p);
  // Broad rotor, distinct skids, tail and windshield at 34px map scale.
  const shape=heli
    ? '<path class="heli-skids" d="M10 15 V24 M22 15 V24 M8 24 H12 M20 24 H24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><path class="heli-body" d="M16 5.5 C20.3 5.5 22 9.5 21.4 15.3 L19 20 L18 27 H14 L13 20 L10.6 15.3 C10 9.5 11.7 5.5 16 5.5 Z"/><path class="heli-rotor" d="M2 13 C8 10.9 24 10.9 30 13 L30 15 C24 16.1 8 16.1 2 15 Z"/><path class="heli-tail-rotor" d="M12 28 H20 M16 24 V31" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="heli-windshield" d="M12.6 10 Q16 7.8 19.4 10 L18.7 13.1 Q16 12 13.3 13.1 Z"/>'
    : military?.id==='military-fighter'
      ? '<path class="fighter-body" d="M16 1.2 L19 11.5 L27 17 L29.5 23.8 L19.5 21.2 L18.2 27 L22 29.2 L22 31 L16 28.6 L10 31 L10 29.2 L13.8 27 L12.5 21.2 L2.5 23.8 L5 17 L13 11.5 Z"/>'
      : '<path d="M16 1.5 L18.8 11.2 L29 15.2 L29 18.1 L18.6 16.7 L18 25.2 L22.1 28.5 L22.1 30 L16 28.3 L9.9 30 L9.9 28.5 L14 25.2 L13.4 16.7 L3 18.1 L3 15.2 L13.2 11.2 Z"/>';
  // Integrated medical mark: a small, high-contrast emblem inside the aircraft,
  // rather than a separate cross floating below the map marker.
  const medical=(ambulance||category?.id==='ambulance')
    ? '<g class="medical-insignia"><circle cx="16" cy="15.5" r="5.4"/><path d="M15 12.2h2v2.3h2.3v2h-2.3v2.3h-2v-2.3h-2.3v-2H15z"/></g>'
    : '';
  // Two alternating blue beacons integrated into the same aircraft SVG.
  // They are visual accents, not additional Leaflet map markers.
  const beacons=(ambulance||category?.id==='ambulance')
    ? '<g class="medical-blue-beacons"><circle class="beacon-left" cx="7" cy="16" r="2.2"/><circle class="beacon-right" cx="25" cy="16" r="2.2"/></g>'
    : '';
  const militaryMark=military
    ? '<g class="military-insignia"><circle cx="16" cy="16" r="5"/><path d="M16 12.6 L17 14.8 L19.4 15.1 L17.6 16.8 L18 19.1 L16 18 L14 19.1 L14.4 16.8 L12.6 15.1 L15 14.8 Z"/></g>'
    : '';
  // Approved overhead helicopter badge: cyan rim, navy disc and white rotor silhouette.
  // SVG is resolution independent, keeps the current true-heading rotation.
  const helicopterBadge='<svg class="helicopter-badge" viewBox="0 0 40 40" aria-hidden="true" focusable="false">'+
    '<circle class="badge-glow" cx="20" cy="20" r="18.5" fill="#00eaf0" opacity=".24"/>'+
    '<circle cx="20" cy="20" r="17.5" fill="#00f1f4"/>'+
    '<circle cx="20" cy="20" r="15.4" fill="#052247"/>'+
    '<path d="M19 7.6 Q20 6.2 21 7.6 L22 10.8 L22 22 L21.2 29 L20.8 32.2 H19.2 L18.8 29 L18 22 L18 10.8 Z" fill="#fff"/>'+
    '<path d="M17.7 10.5 Q20 7.9 22.3 10.5 L22.5 13.5 L17.5 13.5 Z" fill="#fff"/>'+
    '<path d="M19.9 10.5 V13.1" stroke="#052247" stroke-width=".75"/>'+
    '<path d="M20 19 L10 9.2 Q8.9 8.3 8.2 9.3 Q7.7 10.2 8.7 11.1 L18.8 21.2 Z" fill="#fff"/>'+
    '<path d="M20 19 L30 9.2 Q31.1 8.3 31.8 9.3 Q32.3 10.2 31.3 11.1 L21.2 21.2 Z" fill="#fff"/>'+
    '<path d="M20 20 L10 30.8 Q8.9 31.7 8.2 30.7 Q7.7 29.8 8.7 28.9 L18.8 18.8 Z" fill="#fff"/>'+
    '<path d="M20 20 L30 30.8 Q31.1 31.7 31.8 30.7 Q32.3 29.8 31.3 28.9 L21.2 18.8 Z" fill="#fff"/>'+
    '<path d="M13.9 17.5 V23 M26.1 17.5 V23" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>'+
    '<circle cx="20" cy="20" r="2.9" fill="#052247" stroke="#fff" stroke-width="1.6"/>'+
    '<path d="M16.8 32 H23.2" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>'+
    '</svg>';
  return L.divIcon({
    className:'plane-wrap'+(airline?' airline-known '+airline.css:'')+(category?' heli-'+category.id:'')+(ambulance?' medical-aircraft':'')+(military?' '+military.id:''),
    html:`<div class="plane-marker ${heli?'helicopter':''} ${localRelevant(p)?'local':''} ${p.signalLost&&p.ksuFlight?'ksu-stale':''}" style="transform:rotate(${tr}deg)${remoteGround(p)?' scale(.65)':''};${remoteGround(p)?'opacity:.7':''}" title="${airline?airline.name:(category?category.label:(ambulance?'Luftambulansefly':(military?military.label:'Fly')))}">
      ${heli&&['offshore','general'].includes(category?.id)?helicopterBadge:`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">${shape}${medical}${beacons}${militaryMark}</svg>`}
    </div>${airline?'<span class="airline-marker-label" aria-hidden="true">'+airline.code+'</span>':''}`,
    iconSize:[34,34],iconAnchor:[17,17]
  });
}
function planeKey(p){return String(p.hex||p.reg||p.flight||'').trim().toLowerCase()}
function cachedAircraftRoute(p){
  const key=flightRouteKey(p);
  return key?(aircraftRouteCache.get(key)||routeCache.get(key)||null):null;
}
function rememberAircraftRoute(p,r){
  if(!r)return;
  saveConfirmedRoute(p,r);
}

// Shared trails are optional: current aircraft positions always remain direct.
let sharedTrackLastFetchAt=0,sharedTrackSnapshot=null;
async function readSharedTracks(){
  const now=Date.now();
  if(now-sharedTrackLastFetchAt<60000)return sharedTrackSnapshot;
  sharedTrackLastFetchAt=now;
  try{
    const result=await fetch('https://flyradar-ksu.vidar-skoglund.workers.dev/tracks',
      {cache:'no-store',signal:AbortSignal.timeout(5000)});
    if(!result.ok)return sharedTrackSnapshot;
    const data=await result.json();
    if(data?.ok===true&&data.tracks&&typeof data.tracks==='object')
      sharedTrackSnapshot=data.tracks;
  }catch(_){ /* Shared history is optional; do not interrupt direct ADS-B. */ }
  return sharedTrackSnapshot;
}
function ingestSharedTracks(shared){
  if(!shared||typeof shared!=='object')return false;
  const cutoff=Date.now()-TRACK_KEEP_MS;
  let used=false;
  for(const [key,points] of Object.entries(shared)){
    if(!Array.isArray(points))continue;
    const fresh=points
      .map(x=>({lat:Number(x.lat),lon:Number(x.lon),t:Number(x.t)}))
      .filter(x=>Number.isFinite(x.lat)&&Number.isFinite(x.lon)&&Number.isFinite(x.t)&&x.t>=cutoff);
    if(fresh.length){
      const k=String(key).toLowerCase();
      const existing=trackHistory.get(k)||[];
      const combined=[...existing,...fresh].sort((a,b)=>a.t-b.t);
      trackHistory.set(k,combined.filter((x,i)=>i===0||x.t!==combined[i-1].t).slice(-TRACK_MAX_POINTS));
      used=true;
    }
  }
  if(used)persistTrackHistory();
  return used;
}
function updateTrackHistory(list){
  const now=Date.now();
  const keepMs=TRACK_KEEP_MS;
  const active=new Set();
  list.forEach(p=>{
    const key=planeKey(p);
    if(!key||p.signalLost||!Number.isFinite(p.lat)||!Number.isFinite(p.lon))return;
    active.add(key);
    const arr=trackHistory.get(key)||[];
    const last=arr[arr.length-1];
    if(!last || dist(last.lat,last.lon,p.lat,p.lon)>0.05 || now-last.t>15000){
      arr.push({lat:p.lat,lon:p.lon,t:now,ground:confirmedGround(p),flight:String(p.flight||"").trim().toUpperCase()});
    }
    const fresh=arr.filter(x=>now-x.t<=keepMs);
    trackHistory.set(key,fresh.slice(-TRACK_MAX_POINTS));
  });
  for(const [key,arr] of trackHistory){
    const fresh=arr.filter(x=>now-x.t<=keepMs);
    if(fresh.length)trackHistory.set(key,fresh.slice(-TRACK_MAX_POINTS)); else trackHistory.delete(key);
  }
  persistTrackHistory();
}
function courseLabel(track){
  if(!Number.isFinite(Number(track)))return'ukjent retning';
  const dirs=['nord','nordøst','øst','sørøst','sør','sørvest','vest','nordvest'];
  const tr=((Number(track)%360)+360)%360;
  return dirs[Math.round(tr/45)%8];
}
function predictedPoints(p){
  const gs=Number(p.gs);
  const tr=getTrackDeg(p);
  if(!Number.isFinite(gs)||tr===null||gs<=0)return[];
  return [2,5,10].map(min=>{
    const nmAhead=gs*(min/60);
    const pos=destinationPoint(p.lat,p.lon,nmAhead,tr);
    return {min,nmAhead,pos};
  });
}
function drawTrackAndPrediction(p){
  trackLayer.clearLayers();
  if(!p)return;
  const key=planeKey(p);
  const now=Date.now();
  const hist=(trackHistory.get(key)||[]).filter(x=>now-x.t<=TRACK_KEEP_MS);
  if(hist.length>=2){
    L.polyline(hist.map(x=>[x.lat,x.lon]),{
      weight:4,
      opacity:.85
    }).bindTooltip('Faktisk flyspor · siste 30 min',{sticky:true}).addTo(trackLayer);
  }

  const info=ksuFlightInfo(p);
  if(info?.direction==='Ankomst KSU'){
    const ksu=[63.1118,7.8245];
    L.polyline([[p.lat,p.lon],ksu],{
      weight:3,
      opacity:.9,
      dashArray:'7 8'
    }).bindTooltip('Forventet videre mot Kvernberget',{sticky:true}).addTo(trackLayer);
    L.circleMarker(ksu,{radius:6,weight:2,fillOpacity:1})
      .bindTooltip('KSU · Kvernberget',{direction:'top'})
      .addTo(trackLayer);
    return;
  }

  const inferred=inferredRouteLabel(p);
  const hasConfirmedRoute=routeText(p.routeData)!=='Rute ikke tilgjengelig';
  if(inferred && !hasConfirmedRoute){
    const target=airportByCode(inferred.code);
    if(target){
      const targetPos=[target.lat,target.lon];
      L.polyline([[p.lat,p.lon],targetPos],{
        weight:3,
        opacity:.85,
        dashArray:'5 9'
      }).bindTooltip(`Antatt videre mot ${inferred.code} · ikke bekreftet`,{sticky:true}).addTo(trackLayer);
      L.circleMarker(targetPos,{radius:6,weight:2,fillOpacity:.75})
        .bindTooltip(`${inferred.label} · ${inferred.name} · ikke bekreftet`,{direction:'top'})
        .addTo(trackLayer);
      return;
    }
  }

  const preds=predictedPoints(p);
  if(preds.length){
    L.polyline([[p.lat,p.lon],...preds.map(x=>x.pos)],{
      weight:3,
      opacity:.8,
      dashArray:'7 8'
    }).bindTooltip('Estimert videre retning',{sticky:true}).addTo(trackLayer);
    preds.forEach(x=>{
      L.circleMarker(x.pos,{radius:4,weight:1,fillOpacity:1})
        .bindTooltip(`Estimert +${x.min} min`,{direction:'top'})
        .addTo(trackLayer);
    });
  }
}
function bearingBetween(lat1,lon1,lat2,lon2){
  const p1=rad(lat1),p2=rad(lat2),dl=rad(lon2-lon1);
  const y=Math.sin(dl)*Math.cos(p2);
  const x=Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(dl);
  return (Math.atan2(y,x)*180/Math.PI+360)%360;
}
function confirmedRouteDestination(p){
  const aps=Array.isArray(p?.routeData?._airports)?p.routeData._airports:[];
  if(aps.length<2 || routeText(p.routeData)==='Rute ikke tilgjengelig')return null;
  const last=aps[aps.length-1];
  const code=String(last.iata||last.code||last.icao||'').toUpperCase();
  const airport=airportByCode(code);
  return airport||null;
}
function movementDestination(p){
  if(!p)return null;

  // Bekreftet rutedata vinner alltid over retning/gjetting.
  const confirmed=confirmedRouteDestination(p);
  if(confirmed && confirmed.code!=='KSU')return {airport:confirmed,confirmed:true};

  // Avinor-bekreftet KSU-rute håndteres av KSU-logikken.
  if(p.ksuFlight)return null;

  const inferred=inferredRouteLabel(p);
  if(inferred){
    const airport=airportByCode(inferred.code);
    if(airport && airport.code!=='KSU')return {airport,confirmed:false};
  }
  return null;
}
function ksuMovementStatus(p){
  if(!p)return {label:'Retning usikker',detail:''};
  if(confirmedGround(p))return {label:'På bakken',detail:''};
  const distanceNm=nm(p.d);
  const alt=Number(p.alt);
  const vr=Number(p.vr);
  const tr=getTrackDeg(p);

  const destination=movementDestination(p);
  if(destination){
    const a=destination.airport;
    const dNm=nm(dist(p.lat,p.lon,a.lat,a.lon));
    const toAirport=bearingBetween(p.lat,p.lon,a.lat,a.lon);
    const diff=tr!==null?angleDiff(tr,toAirport):null;
    const descending=Number.isFinite(vr)&&vr<-250;
    const low=Number.isFinite(alt)&&alt<=9000;
    const toward=diff!==null&&diff<=55;

    if(dNm<=18 && low && descending && toward){
      return {
        label:`På innflyging mot ${a.code}`,
        detail:`${destination.confirmed?'bekreftet':'sannsynlig'} destinasjon · ${dNm.toFixed(0)} NM igjen`
      };
    }
    if(dNm<=55 && toward){
      return {
        label:`Nærmer seg ${a.code}`,
        detail:`${destination.confirmed?'bekreftet':'sannsynlig'} destinasjon · ${dNm.toFixed(0)} NM igjen`
      };
    }
    if(tr!==null){
      return {
        label:`Flyr ${courseLabel(tr)}over`,
        detail:`${destination.confirmed?'Rute mot':'Sannsynlig mot'} ${a.code} · kurs ${Math.round(tr)}°`
      };
    }
  }

  const toKsu=bearingBetween(p.lat,p.lon,63.1118,7.8245);
  const headingToKsu=tr!==null?angleDiff(tr,toKsu):null;

  const hist=trackHistory.get(planeKey(p))||[];
  let trendNm=null;
  if(hist.length>=2){
    const first=hist[0],last=hist[hist.length-1];
    const firstNm=nm(dist(63.1118,7.8245,first.lat,first.lon));
    const lastNm=nm(dist(63.1118,7.8245,last.lat,last.lon));
    trendNm=lastNm-firstNm;
  }

  const approachingByTrack=headingToKsu!==null&&headingToKsu<=55;
  const leavingByTrack=headingToKsu!==null&&headingToKsu>=125;
  const approachingByTrend=trendNm!==null&&trendNm<=-0.6;
  const leavingByTrend=trendNm!==null&&trendNm>=0.6;
  const descending=Number.isFinite(vr)&&vr<-250;

  if(distanceNm<=18 && Number.isFinite(alt) && alt<=9000 && descending && (approachingByTrack||approachingByTrend)){
    return {label:'Ser ut til å være på innflyging',detail:'mot Kvernberget'};
  }
  // Heading alone does not establish an approach to KSU.
  const confirmedArrival=confirmedKsuArrival(p);
  if(confirmedArrival&&distanceNm<=100&&headingToKsu!==null&&headingToKsu<=75){
    return {label:'På vei til KSU',detail:'Bekreftet KSU-destinasjon'};
  }
  if(!confirmedArrival && distanceNm<=25 && Number.isFinite(alt) && alt<=10000 &&
     descending && approachingByTrend && headingToKsu!==null && headingToKsu<=55){
    return {label:'Mulig innflyging mot KSU',detail:'Basert på bevegelse og nedstigning'};
  }
  if(leavingByTrend || (leavingByTrack && distanceNm<=50)){
    if(p.ksuFlight?.arr_dep==='D'){
      return {label:'Har forlatt KSU',detail:headingToKsu!==null?`${Math.round(headingToKsu)}° fra kurs mot KSU`:''};
    }
    if(tr!==null){
      const dir=courseLabel(tr);
      return {label:`Flyr ${dir}over`,detail:`kurs ${Math.round(tr)}° · bort fra KSU`};
    }
    return {label:'Flyr bort fra KSU',detail:''};
  }
  if(!confirmedArrival&&distanceNm>25){
    return {label:'Passerer regionen',detail:tr!==null?'kurs '+Math.round(tr)+'°':''};
  }
  if(tr!==null){
    return {label:`Flyr ${courseLabel(tr)}over`,detail:`kurs ${Math.round(tr)}°`};
  }
  return {label:'Retning usikker',detail:''};
}
function movementText(p){
  const status=ksuMovementStatus(p);
  const preds=predictedPoints(p);
  const dir=courseLabel(getTrackDeg(p));
  const destination=movementDestination(p);
  const bits=[status.label];

  if(status.detail)bits.push(status.detail);

  if(destination){
    const a=destination.airport;
    const dNm=nm(dist(p.lat,p.lon,a.lat,a.lon));
    bits.push(`${destination.confirmed?'destinasjon':'sannsynlig destinasjon'} ${a.code}`);
    bits.push(`${dNm.toFixed(0)} NM til ${a.code}`);
  }else{
    bits.push(`retning ${dir}`);
    const p5=preds.find(x=>x.min===5);
    if(p5)bits.push(`+5 min ca. ${p5.nmAhead.toFixed(0)} NM`);
  }
  return bits.join(' · ');
}
function destinationPoint(lat,lon,distanceNm,bearingDeg){
  const R=6371, d=distanceNm*1.852/R, br=rad(bearingDeg), p1=rad(lat), l1=rad(lon);
  const p2=Math.asin(Math.sin(p1)*Math.cos(d)+Math.cos(p1)*Math.sin(d)*Math.cos(br));
  const l2=l1+Math.atan2(Math.sin(br)*Math.sin(d)*Math.cos(p1),Math.cos(d)-Math.sin(p1)*Math.sin(p2));
  return [p2*180/Math.PI,((l2*180/Math.PI+540)%360)-180];
}
function updateRangeRings(s){
  rangeLayer.clearLayers();
  const zoom=map.getZoom();
  const rings=[25,50,100];
  rings.forEach(n=>{
    const isAlert=n===50;
    const isLookup=n===25;
    L.circle([s.lat,s.lon],{
      radius:n*1852,
      color:isAlert?'#8caebc':'#8298aa',
      weight:isAlert?1.5:1,
      opacity:isAlert?0.58:0.38,
      fill:false,
      dashArray:isAlert?'7 8':'4 7',
      interactive:false,
      pane:'rangePane'
    }).addTo(rangeLayer);

    const pos=destinationPoint(s.lat,s.lon,n,0);
    const label=n+' NM';
    L.marker(pos,{interactive:false,pane:'rangePane',icon:L.divIcon({
      className:'range-label-wrap',
      html:`<div class="range-label">${label}</div>`,
      iconSize:[54,17],iconAnchor:[27,8]
    })}).addTo(rangeLayer);
  });
}
function areaBounds(lat,lon,radiusNm){
  return L.latLngBounds([
    destinationPoint(lat,lon,radiusNm,0),
    destinationPoint(lat,lon,radiusNm,90),
    destinationPoint(lat,lon,radiusNm,180),
    destinationPoint(lat,lon,radiusNm,270)
  ]);
}
function applyMapLevel(s){
  const viewRadius=+s.r;
  document.body.classList.toggle('overview-map',viewRadius>=150);
  const a=mapAreas[s.area]||mapAreas.airport;
  const allowed=L.latLngBounds([[57.5,3.5],[72.0,32.5]]);
  map.setMaxBounds(allowed);
  map.options.maxBoundsViscosity=0.8;
  map.setMinZoom(4);
  const pad=viewRadius<=10?[18,18]:[28,28];
  map.fitBounds(areaBounds(a.lat,a.lon,viewRadius),{padding:pad});
}
function idleCandidates(list){
  return list.slice().sort((a,b)=>a.d-b.d).filter(p=>nm(p.d)>50).slice(0,3);
}
let idleViewStartedAt=null, idleViewPhase=-1, manualMapUntil=0;
let explicitMapMode='auto';
let profileFocusState={key:'normal',label:'',startedAt:0,lastMoveAt:0,size:'',seen:new Set()};
const CENTER_RADIUS_NM=1.2,CENTER_MOVE_MS=10000,CENTER_EVENT_MS=25000,CENTER_ROTATE_MS=45000,CENTER_OVERVIEW_MS=10000;
let centerFocusState={key:'normal',label:'',startedAt:0,lastMoveAt:0,seen:new Set(),size:''};
function idleViewPlan(elapsedMs){
  const seconds=(elapsedMs/1000)%60;
  if(seconds<32)return {phase:0,radius:25};
  if(seconds<54)return {phase:1,radius:35};
  return {phase:2,radius:45}; // Only six seconds of wider overview.
}
function hasMapTraffic(list){
  return list.some(p=>!p.signalLost && !remoteGround(p) && (ksuDistanceNm(p)<=50 || confirmedKsuArrival(p)));
}
function focusIdleCandidate(list,advance=false){
  if(cameraPopupOpen)return true;
  if(hasMapTraffic(list)){
    idleViewStartedAt=null;idleViewPhase=-1;
    return false;
  }
  const now=Date.now();
  if(now<manualMapUntil)return true;
  if(idleViewStartedAt===null)idleViewStartedAt=now;
  const view=idleViewPlan(now-idleViewStartedAt);
  if(view.phase!==idleViewPhase){
    idleViewPhase=view.phase;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const bounds=areaBounds(63.1118,7.8245,view.radius);
    const options={padding:[16,16],maxZoom:10,animate:!reduced,duration:2};
    if(reduced)map.fitBounds(bounds,options);else map.flyToBounds(bounds,options);
  }
  return true;
}
map.on('dragstart',()=>{if(explicitMapMode==='center'||explicitMapMode.startsWith('profile:'))explicitMapMode='manual';manualMapUntil=cameraPopupOpen||explicitMapMode!=='auto'?Number.POSITIVE_INFINITY:Date.now()+120000;idleViewStartedAt=null;idleViewPhase=-1;updateMapFocusStatus();});
function confirmedKsuArrival(p){
  const info=ksuFlightInfo(p);
  // An explicit departure or cancellation takes precedence over an older route.
  if(info)return info.direction==='Ankomst KSU'&&info.status!=='Innstilt'&&!p.ksuFlight?._inferredKsuMatch;
  const destination=confirmedRouteDestination(p);
  return Boolean(destination && destination.code==='KSU');
}
function kristiansundPoint(){
  return [mapAreas.city.lat,mapAreas.city.lon];
}
function fitWithKristiansund(p,points,options={}){
  const pts=[...points];
  if(!confirmedKsuArrival(p))pts.push(kristiansundPoint());
  map.fitBounds(L.latLngBounds(pts),options);
}
function focusLocalRoute(p){
  if(!p||!local25Traffic(p))return false;
  const aps=Array.isArray(p.routeData?._airports)?p.routeData._airports:[];
  if(aps.length<2)return false;

  const plane=[p.lat,p.lon];
  // Lokal-first: følg flyet, men Kristiansund sentrum skal alltid være synlig.
  // Selve rutelinjene tegnes fortsatt helt til avgang/destinasjon.
  fitWithKristiansund(p,[plane],{padding:[65,65],maxZoom:10});

  selected=p;
  select(p,false);
  if($('fs-status'))$('fs-status').textContent='lokal passerende rute · '+(p.flight||p.reg||p.hex);
  return true;
}
function ksuApproachContext(p){
  if(!p||!confirmedKsuArrival(p)||p.signalLost)return null;

  const dNm=ksuDistanceNm(p);
  const alt=Number(p.alt);
  const gs=Number(p.gs);
  const vr=Number(p.vr);
  const tr=getTrackDeg(p);
  const ksu=airportByCode('KSU');
  const toKsu=bearingBetween(p.lat,p.lon,ksu.lat,ksu.lon);
  const toward=tr!==null&&angleDiff(tr,toKsu)<=65;
  const descending=Number.isFinite(vr)&&vr<-150;

  let etaMin=null;
  if(Number.isFinite(gs)&&gs>120)etaMin=(dNm/gs)*60;

  const descentStarted=
    descending ||
    (Number.isFinite(alt)&&alt<=18000&&dNm<=85) ||
    (etaMin!==null&&etaMin<=18&&toward);

  if(!descentStarted)return null;

  let maxZoom=7;
  let padding=[70,70];
  let label='Starter innflyging mot KSU';

  if(dNm<=70 || (etaMin!==null&&etaMin<=15)){
    maxZoom=8;
    padding=[75,75];
    label='Nedstigning mot KSU';
  }
  if(dNm<=45 || (etaMin!==null&&etaMin<=10)){
    maxZoom=9;
    padding=[85,85];
    label='Nærmer seg KSU';
  }
  if(dNm<=28 || (etaMin!==null&&etaMin<=7)){
    maxZoom=10;
    padding=[95,95];
    label='Innflyging mot KSU';
  }
  if(dNm<=15 || (etaMin!==null&&etaMin<=4)){
    maxZoom=11;
    padding=[105,105];
    label='Siste del av innflygingen';
  }
  if(dNm<=8){
    maxZoom=12;
    padding=[115,115];
    label='Kort finale mot KSU';
  }

  return {dNm,etaMin,maxZoom,padding,label};
}
function focusKsuApproach(p,ctx){
  if(!p||!ctx)return false;
  const ksu=airportByCode('KSU');
  const points=[[ksu.lat,ksu.lon],[p.lat,p.lon]];
  const targetBounds=L.latLngBounds(points);

  // Unngå brå hopp: bare juster når flyet nærmer seg kanten eller zoomnivået er for grovt.
  const inset=map.getBounds().pad(-0.12);
  const needsMove=!points.every(pos=>inset.contains(pos)) || map.getZoom()<ctx.maxZoom-1 || map.getZoom()>ctx.maxZoom+1;
  if(needsMove){
    map.fitBounds(targetBounds,{
      padding:ctx.padding,
      maxZoom:ctx.maxZoom,
      animate:true,
      duration:0.8
    });
  }

  selected=p;
  select(p,false);
  if($('fs-status')){
    const eta=ctx.etaMin!==null&&ctx.etaMin<25?(' · ca. '+Math.max(1,Math.round(ctx.etaMin))+' min til KSU'):'';
    $('fs-status').textContent=ctx.label+eta+' · '+(p.flight||p.reg||p.hex);
  }
  return true;
}

function followNearest(list,s){
  if(focusIdleCandidate(list))return;
  const sorted=list.filter(p=>!remoteGround(p)&&((!p.signalLost&&ksuDistanceNm(p)<=50)||confirmedKsuArrival(p))).sort((a,b)=>a.d-b.d);
  const priority=priorityKsuAircraft(sorted);
  const local25=sorted.filter(local25Traffic).sort((a,b)=>a.d-b.d)[0]||null;
  const priorityNm=priority?nm(priority.d):Infinity;

  // Lokal-first: trafikk innen 25 NM får kartfokus foran et KSU-fly som
  // fortsatt er mer enn 50 NM unna. KSU-flyet spores fortsatt i bakgrunnen.
  const localWins=Boolean(local25 && (!priority || priorityNm>50));
  const passerby=!priority&&!local25?priorityPasserby(sorted):null;
  const nearest=localWins?local25:(priority||local25||passerby||sorted[0]);
  if(!nearest){ applyMapLevel(s); return; }

  const airport=[63.1118,7.8245];
  const nearestNm=nm(nearest.d);
  const ground=priority&&!localWins?ksuGroundContext(priority):null;
  const remoteDeparture=priority&&!localWins?remoteKsuDepartureContext(priority):null;
  const approach=priority&&!localWins?ksuApproachContext(priority):null;
  const airportFocus=genericAirportFocus(nearest);

  // Bekreftede KSU-ankomster ved avgangsflyplassen får tett flyplassfokus.
  // Når flyet er ordentlig i lufta, faller denne konteksten bort automatisk.
  if(priority && !localWins && remoteDeparture && focusRemoteKsuDeparture(priority,remoteDeparture)){
    idleFocusIndex=0;
    return;
  }

  // Når nedstigningen mot KSU begynner, trekk kartet gradvis inn.
  if(priority && !localWins && approach && focusKsuApproach(priority,approach)){
    idleFocusIndex=0;
    return;
  }

  // Når et passerende lokalfly har bekreftet rute, vis avgang → fly → mål.
  if(localWins && focusLocalRoute(nearest)){
    idleFocusIndex=0;
    return;
  }

  // KSU-prioritet beholdes. For andre fly får siste del av innflyging / bakken
  // tett flyplassutsnitt i stedet for vanlig oversiktszoom.
  if((!priority||localWins) && airportFocus && focusAirportArrival(nearest,airportFocus)){
    idleFocusIndex=0;
    return;
  }

  if(priority && !localWins && ground){
    idleFocusIndex=0;
    const points=[[ground.airport.lat,ground.airport.lon],[priority.lat,priority.lon]];
    if(map.getZoom()<12 || !points.every(pos=>map.getBounds().pad(-0.2).contains(pos))){
      fitWithKristiansund(priority,points,{padding:[55,55],maxZoom:14});
    }
    if(map.getZoom()<12)map.setZoom(12);
    selected=priority;
    select(priority,false);
    if($('fs-status'))$('fs-status').textContent=ground.label+' · '+(priority.flight||priority.reg||priority.hex);
    return;
  }

  if(priority && !localWins && nearestNm>50){
    idleFocusIndex=0;
    fitWithKristiansund(priority,[airport,[priority.lat,priority.lon]],{
      padding:[55,55],
      maxZoom:7
    });
    selected=priority;
    select(priority,false);
    if($('fs-status'))$('fs-status').textContent='følger KSU-rute · '+(priority.flight||priority.reg||priority.hex);
    return;
  }

  if(priority && !localWins && nearestNm<=50){
    idleFocusIndex=0;
    let maxZoom=8;
    let padding=[85,85];
    if(nearestNm<=30)maxZoom=9;
    if(nearestNm<=20){maxZoom=9;padding=[95,95];}
    if(nearestNm<=12){maxZoom=10;padding=[105,105];}
    if(nearestNm<=6){maxZoom=11;padding=[115,115];}
    if(nearestNm<=2){maxZoom=12;padding=[125,125];}

    const focusPoints=[airport,[priority.lat,priority.lon]];
    fitWithKristiansund(priority,focusPoints,{padding,maxZoom});

    // Sikkerhet: flyet skal alltid være synlig i kartbildet.
    if(!map.getBounds().pad(-0.08).contains([priority.lat,priority.lon])){
      fitWithKristiansund(priority,focusPoints,{padding:[135,135],maxZoom:Math.max(7,maxZoom-1)});
    }

    selected=priority;
    select(priority,false);
    return;
  }

  if(nearestNm<=10){
    idleFocusIndex=0;
    let maxZoom=11;
    if(nearestNm<=5)maxZoom=12;
    if(nearestNm<=2)maxZoom=13;
    fitWithKristiansund(nearest,[airport,[nearest.lat,nearest.lon]],{
      padding:[70,70],
      maxZoom
    });
    return;
  }

  if(nearestNm<=50){
    idleFocusIndex=0;
    const nearby=sorted.filter(p=>nm(p.d)<=50);
    const points=[airport,...nearby.map(p=>[p.lat,p.lon])];
    fitWithKristiansund(nearest,points,{
      padding:[60,60],
      maxZoom:9
    });
    return;
  }

  if(!focusIdleCandidate(sorted,false))applyMapLevel(s);
}
// Automatisk kartfokus: KSU-fly foran lokaltrafikk, deretter fartøy nær byen.
let smartMapTarget=null, smartMapChangedAt=0, autoMapTransition=false;
let manualBannerTarget=null;
let smartMapLastTrafficAt=0,smartMapLastMoveAt=0;
const SMART_MAP_RETURN_DELAY_MS=25000;
const SMART_MAP_MOVE_COOLDOWN_MS=12000;

/* Header status describes the actual automatic map target, not the aircraft
   remembered in the information panel. Counts are shown in the stats row. */
function mapFocusStatusText(now=Date.now()){
  if(explicitMapMode==='center'&&!cameraPopupOpen)return centerFocusState.label?'Sentrum · '+centerFocusState.label:'Sentrum · oversikt';
  if(explicitMapMode.startsWith('profile:')&&!cameraPopupOpen)return profileStatusText(explicitMapMode.slice(8));
  if(now<manualMapUntil)return 'Kartvisning valgt manuelt';
  const key=String(smartMapTarget?.key||'');
  if(key.startsWith('thunder:'))return 'Viser lyn og torden ved Kristiansund';
  if(key.startsWith('water:'))return 'Viser kommunal vannmelding';
  if(key.startsWith('bat:')){
    const id=key.slice(4);
    const vessel=vessels.find(v=>vesselKey(v)===id);
    if(vessel&&Number.isFinite(Number(vessel.lat))&&Number.isFinite(Number(vessel.lon)))
      return 'Følger fartøy '+(vessel.name||('MMSI '+(vessel.mmsi||'ukjent')));
  }
  const flightKey=key.startsWith('fly:')?key.slice(4):
    key.startsWith('glimt:fly:')?key.slice('glimt:fly:'.length):'';
  if(flightKey){
    const p=planes.find(p=>smartPlaneIdentity(p).slice(4)===flightKey&&!p.signalLost);
    if(p){
      const label=p.flight||p.reg||p.hex||'ukjent';
      if(key.startsWith('glimt:')&&p.ksuFlight?.arr_dep==='A'&&
         ['OSL','BGO'].includes(String(p.ksuFlight.airport||'').toUpperCase()))
        return 'Viser KSU-ankomst fra '+p.ksuFlight.airport+': '+label;
      if(key.startsWith('glimt:')){
        const nearby=IDLE_NEARBY_AIRPORTS.map(a=>({a,d:idleAirportDistanceNm(a.lat,a.lon,Number(p.lat),Number(p.lon))}))
          .find(x=>x.d<=12);
        return nearby?'Viser fly ved '+nearby.a.label+': '+label:'Viser fly '+label;
      }
      return 'Følger fly '+label;
    }
  }
  return 'Oversikt Kristiansund';
}
function updateMapFocusStatus(now=Date.now()){
  renderProximityAlert(planes);
  if(document.body.dataset.liveSource!=='direct')return;
  const value=mapFocusStatusText(now)+' · '+
    new Date(now).toLocaleTimeString('no-NO',{hour:'2-digit',minute:'2-digit'});
  const header=$('status'),fullscreen=$('fs-status');
  if(header){if(header.textContent!==value)header.textContent=value;if(header.className!=='ok')header.className='ok';}
  if(fullscreen&&fullscreen.textContent!==value)fullscreen.textContent=value;
}

// A brief, low-priority view of a distant aircraft when local traffic is quiet.
const IDLE_GLIMPSE_CYCLE_MS=90000;
const IDLE_GLIMPSE_FROM_MS=60000;
const IDLE_GLIMPSE_TO_MS=75000;
let idleGlimpseSince=null;
const smartGroundStillSince=new Map();
const SMART_MAP_HOLD_MS=30000;
const SMART_MAP_MANUAL_MS=120000;
function smartPlaneIdentity(p){
  return 'fly:'+(planeKey(p)||p.hex||p.flight||p.reg||'ukjent');
}
const passingFocusHistory=new Map();
function passingFocus(p,d,heading,bearing){
 const key=smartPlaneIdentity(p),now=Date.now();
 let row=passingFocusHistory.get(key);
 if(d>27){passingFocusHistory.delete(key);return false;}
 if(d>25)return false;
 if(!row||now-row.seen>600000){row={min:d,stage:0,until:0,seen:now};passingFocusHistory.set(key,row);}
 row.seen=now;row.min=Math.min(row.min,d);
 const outbound=heading!==null&&angleDiff(heading,bearing)>100;
 if(row.stage===0){row.stage=1;row.until=now+15000;}
 else if(now>=row.until&&row.stage===1&&outbound&&d>row.min+0.3){row.stage=2;row.until=now+15000;}
 else if(now>=row.until&&row.stage===2&&outbound&&d>=22){row.stage=3;row.until=now+15000;}
 return now<row.until;
}
function mapTrafficLayerEnabled(key){return document.getElementById('map-layer-'+key)?.checked!==false;}
function smartMapCandidate(list){
  const active=(mapTrafficLayerEnabled('aircraft')?list||[]:[]).filter(p=>p&&!p.signalLost &&
    Number.isFinite(Number(p.lat))&&Number.isFinite(Number(p.lon)));
  const choices=[];
  for(const p of active){
    const d=ksuDistanceNm(p);
    const cityD=cityFocusDistanceNm(Number(p.lat),Number(p.lon));
    if(!Number.isFinite(d)||!Number.isFinite(cityD)||d>MAX_AIRCRAFT_FOCUS_NM||cityD>MAX_AIRCRAFT_FOCUS_NM)continue;
    const info=ksuFlightInfo(p);
    const arrival=confirmedKsuArrival(p)&&info?.status!=='Innstilt';
    const departure=info?.direction==='Avgang KSU'&&info.status!=='Innstilt';
    const approach=arrival?ksuApproachContext(p):null;
    const heading=getTrackDeg(p);
    const bearing=bearingBetween(p.lat,p.lon,63.1118,7.8245);
    const towardKsu=heading!==null&&angleDiff(heading,bearing)<=75;
    // Helikoptre og fly uten Avinor-kobling kan likevel ha bekreftet
    // bevegelse mot KSU i ADS-B-sporet. Ikke krev registrert rutetreff.
    // ksuMovementStatus bruker kurs og historisk avstandsendring.
    const motion=ksuMovementStatus(p).label;
    const inboundByMotion=(motion==='Nærmer seg KSU' ||
      motion==='Ser ut til å være på innflyging') && towardKsu && d<=100;
    const low=Number(p.alt);
    const speed=Number(p.gs);
    const groundLike=d<=3.5&&isGroundOrTaxi(p);
    // Skille aktiv taksing fra et luftfartoy som har sluttet a bevege seg.
    // Manglende eller gammel ADS-B-posisjon er aldri dokumentert parkering.
    const key=smartPlaneIdentity(p);
    const stopped=groundLike&&Number.isFinite(speed)&&speed<=5;
    const still=smartGroundStillSince.get(key);
    if(stopped){
      if(!still || nm(dist(still.lat,still.lon,p.lat,p.lon))>0.1){
        smartGroundStillSince.set(key,{lat:p.lat,lon:p.lon,since:Date.now()});
      }
    }else smartGroundStillSince.delete(key);
    const stationary=stopped&&smartGroundStillSince.has(key)&&
      Date.now()-smartGroundStillSince.get(key).since>=2*60*1000;
    const finalApproach=d<=5&&Number.isFinite(low)&&low<=3500&&
      !groundLike&&(arrival||inboundByMotion);
    const role=specialFlightCategory(p),priorityResponse=isPriorityResponseRole(role)&&!stationary;
    let rank=rankAircraftMapFocus({groundLike,stationary,finalApproach,arrival,approach,departure,inboundByMotion,d,towardKsu,role});
    const passing=!priorityResponse&&!arrival&&!departure&&!groundLike&&!finalApproach&&Number(p.alt)>3500;
    if(passing){
      if(!passingFocus(p,d,heading,bearing))continue;
      rank=5.2;
    }
    if(!rank||d>50||(!priorityResponse&&!passing&&!arrival&&!departure&&!groundLike&&!inboundByMotion&&d>15))continue;
    if(stationary)continue;
    // Nar luftfartoyet er pa bakken skal kartet folge posisjonen,
    // ikke presse hele flyplassomradet inn i samme bilde.
    const closeGround=groundLike&&d<=2;
    choices.push({
      key,rank:trafficFocusRank(priorityResponse?role:null),d,cityD,passing,
      points:closeGround
        ?[[p.lat-0.0008,p.lon-0.0015],[p.lat+0.0008,p.lon+0.0015]]
        :[[63.1118,7.8245],[p.lat,p.lon]],
      maxZoom:groundLike?17:
        finalApproach?(d<=1?16:d<=2.5?15:14):
        arrival&&d<=15?(d<=2.5?16:d<=5?14:d<=8?13:12):
        rank>=5?(d<=8?12:d<=25?10:d<=50?9:7):
        rank>=3.5?(d<=8?12:d<=25?10:9):
        rank>=3?(d<=10?12:10):7
    });
  }
  // Fokus på AIS-bevegelse i havnen og inn-/utseiling, men aktive fly prioriteres.
  for(const v of (mapTrafficLayerEnabled('vessels')?vessels:[])){
    const m=movingHarborVessel(v);
    if(!m)continue;
    const cityD=cityFocusDistanceNm(m.lat,m.lon);if(cityD>LOCAL_FOCUS_NM)continue;
    choices.push({
      key:'bat:'+m.key,rank:trafficFocusRank(null),d:m.d,cityD,
      // Show Kristiansund harbour and the moving vessel, not the KSU runway.
      points:m.inHarbor?[[m.lat-0.0017,m.lon-0.0034],[m.lat+0.0017,m.lon+0.0034]]:[[VESSEL_HARBOR_CENTER[0],VESSEL_HARBOR_CENTER[1]],[m.lat,m.lon]],
      maxZoom:m.inHarbor?16:m.d<=3.5?13:12,closeHarbour:m.inHarbor
    });
  }
  choices.sort((a,b)=>b.rank-a.rank||(a.cityD??a.d)-(b.cityD??b.d));
  return choices;
}
// Limited secondary interest near the three closest regional airports.
const IDLE_NEARBY_AIRPORTS=[
 {code:'MOL',label:'Molde Årø',lat:62.7447,lon:7.2625},
 {code:'AES',label:'Ålesund Vigra',lat:62.5625,lon:6.1197},
 {code:'TRD',label:'Trondheim Værnes',lat:63.4578,lon:10.9240}
];
function idleInboundKsu(p){
 const f=p.ksuFlight;
 if(!f||f.arr_dep!=='A'||!['OSL','BGO'].includes(String(f.airport||'').toUpperCase()))return false;
 if(['C','A'].includes(String(f.status_code||'').toUpperCase()))return false;
 // Never infer that a nearby passing aircraft is an Oslo/Bergen service.
 // Require existing remote KSU tracking or an exact Avinor callsign alias.
 const exact=typeof flightAliases==='function'&&
   [...flightAliases(p.flight)].some(x=>flightAliases(f.flight_id).has(x));
 if(!p.remoteTracked&&!exact)return false;
 const dest=typeof confirmedRouteDestination==='function'?confirmedRouteDestination(p):null;
 if(dest&&dest.code&&dest.code!=='KSU')return false;
 if(!(Number(p.gs)>95)||String(p.alt||'').toLowerCase()==='ground')return false;
 const airport=String(f.airport).toUpperCase()==='OSL'
   ?[60.1939,11.1004]:[60.2934,5.2181];
 const fromOrigin=idleAirportDistanceNm(airport[0],airport[1],Number(p.lat),Number(p.lon));
 const ksu=ksuDistanceNm(p);
 return fromOrigin>3&&Number.isFinite(ksu)&&ksu>25&&ksu<=350;
}
function idleAircraftGlimpse(list,now){
 const active=(list||[]).filter(p=>!p.signalLost&&Number(p.gs)>30&&String(p.alt).toLowerCase()!=='ground'&&
   Number.isFinite(Number(p.lat))&&Number.isFinite(Number(p.lon))&&
   Number.isFinite(ksuDistanceNm(p))&&ksuDistanceNm(p)>25);
 const remote=active.filter(idleInboundKsu)
   .sort((a,b)=>ksuDistanceNm(a)-ksuDistanceNm(b));
 const neighboring=[];
 for(const airport of IDLE_NEARBY_AIRPORTS){
  const nearby=active.filter(p=>ksuDistanceNm(p)<=65)
    .map(p=>({p,d:idleAirportDistanceNm(airport.lat,airport.lon,Number(p.lat),Number(p.lon))}))
    .filter(row=>row.d<=12)
    .sort((a,b)=>a.d-b.d)[0];
  if(nearby)neighboring.push({...nearby,airport});
 }
 // With little local air traffic, briefly include a more distant aircraft
 // (up to 100 NM). This is only secondary context, never a KSU arrival.
 const general=active.filter(p=>ksuDistanceNm(p)<=100)
   .sort((a,b)=>ksuDistanceNm(a)-ksuDistanceNm(b));
 if(!remote.length&&!neighboring.length&&!general.length){
   idleGlimpseSince=null;return null;
 }
 if(idleGlimpseSince===null)idleGlimpseSince=now;
 const elapsed=now-idleGlimpseSince,phase=elapsed%IDLE_GLIMPSE_CYCLE_MS;
 if(phase<IDLE_GLIMPSE_FROM_MS||phase>=IDLE_GLIMPSE_TO_MS)return null;
 // Alternate between confirmed KSU arrivals from OSL/BGO and nearby
 // regional airport activity. Never let secondary views displace KSU/AIS.
 const cycle=Math.floor(elapsed/IDLE_GLIMPSE_CYCLE_MS);
 const remoteFirst=cycle%2===0;
 const near=neighboring[0]||null,flight=remote[0]||null;
 if(remoteFirst&&flight || !near&&flight){
  return {key:'glimt:'+smartPlaneIdentity(flight),rank:0.7,d:ksuDistanceNm(flight),
    points:[[63.1118,7.8245],[flight.lat,flight.lon]],
    maxZoom:8,secondary:'ksu-inbound'};
 }
 if(near){
  return {key:'glimt:'+smartPlaneIdentity(near.p),rank:0.6,d:ksuDistanceNm(near.p),
    points:[[near.airport.lat,near.airport.lon],[near.p.lat,near.p.lon]],
    maxZoom:11,secondary:'near-airport',airportLabel:near.airport.label};
 }
 const p=flight||general[0];
 return {key:'glimt:'+smartPlaneIdentity(p),rank:0.5,d:ksuDistanceNm(p),
   points:[[mapAreas.city.lat,mapAreas.city.lon],[p.lat,p.lon]],maxZoom:9};
}
// Keep the selected live target in the unobstructed portion of immersive map.
// Pan only when hidden/near the covered edge; leave ordinary map focus intact.
let immersiveVisibilityPending=false;
function ensureImmersiveTargetVisible(){
 if(cameraPopupOpen||explicitMapMode==='center'||explicitMapMode.startsWith('profile:'))return;
 if(!document.body.classList.contains('radar-immersive'))return;
 const panel=document.querySelector('.nearest-panel');
 const mapElement=map.getContainer();
 if(!panel||!mapElement)return;
 const vessel=selectedVesselTypeKey?vessels.find(v=>vesselKey(v)===selectedVesselTypeKey):null;
 const target=vessel?(mapTrafficLayerEnabled('vessels')?vessel:null):(mapTrafficLayerEnabled('aircraft')?selected:null);
 if(!target||target.signalLost||target.lat==null||target.lon==null)return;
  // The detail panel must not pull the automatic map toward a remote target.
  if(Date.now()>=manualMapUntil&&smartMapTarget?.key!==(vessel?'bat:'+vesselKey(vessel):smartPlaneIdentity(target)))return;
  if(!vessel&&ksuDistanceNm(target)>MAX_AIRCRAFT_FOCUS_NM)return;
 const lat=Number(target.lat),lon=Number(target.lon);
 if(!Number.isFinite(lat)||!Number.isFinite(lon))return;
 const rect=mapElement.getBoundingClientRect(),cover=panel.getBoundingClientRect();
 const vertical=window.matchMedia('(orientation: landscape)').matches;
 const margin=40;
 let left=margin,top=margin,right=rect.width-margin,bottom=rect.height-margin;
 if(cover.width<=0||cover.height<=0){/* No overlay to reserve. */}
 else if(vertical){
  // A narrow right-side strip is reserved for the collapsed/expanded panel.
  right=Math.min(right,cover.left-rect.left-margin);
 }else{
  bottom=Math.min(bottom,cover.top-rect.top-margin);
 }
 if(right-left<100||bottom-top<100)return;
 const point=map.latLngToContainerPoint([lat,lon]);
 // Do not recenter within the safe area: avoids jitter on every update.
 const destX=Math.max(left,Math.min(right,point.x));
 const destY=Math.max(top,Math.min(bottom,point.y));
 const dx=point.x-destX,dy=point.y-destY;
 if(Math.abs(dx)<3&&Math.abs(dy)<3)return;
 const city=map.latLngToContainerPoint(kristiansundPoint());
  if(city.x-dx<left||city.x-dx>right||city.y-dy<top||city.y-dy>bottom)return;
  map.panBy([dx,dy],{animate:false});
}
function queueImmersiveTargetVisibility(){
 if(explicitMapMode==='center'||explicitMapMode.startsWith('profile:'))return; if(immersiveVisibilityPending)return;
 immersiveVisibilityPending=true;
 requestAnimationFrame(()=>{
  immersiveVisibilityPending=false;
  ensureImmersiveTargetVisible();
 });
}
window.KsuEnsureSelectedVisible=queueImmersiveTargetVisibility;
// Standard thematic profiles share a candidate/rank/hold policy. They never change
// the existing Auto or Sentrum ranking or the user's visible map layers.
const MAP_FOCUS_PROFILES=Object.freeze({
 airport:{label:'Kvernberget',center:[63.1118,7.8245],radius:5,overviewMax:13,detailMax:17,steps:4,weights:{response:5,ksuFlight:4,helicopter:3,aircraft:2}},
 harbour:{label:'Havna',center:[63.1115,7.7600],radius:2.5,overviewMax:14,detailMax:16,steps:2,weights:{hurtigbat:4,coastal:4,sundbat:3,vessel:2}},
 bus:{label:'Buss',center:[63.1103,7.7279],radius:3,overviewMax:14,detailMax:16,steps:3,weights:{bus:3}},
 restaurants:{label:'Spisesteder',center:[63.1103,7.7279],radius:1.2,overviewMax:15,detailMax:16,steps:0,weights:{},static:true,layer:'smilefjes'},
 roads:{label:'Veitrafikk',center:[63.1103,7.7279],radius:5,overviewMax:13,detailMax:15,steps:3,weights:{roadClosed:4,roadWork:3,roadNotice:2}},
 events:{label:'Lokale hendelser',center:[63.1103,7.7279],radius:5,overviewMax:13,detailMax:15,steps:3,weights:{thunder:5,police:4,water:4,power:3}},
 overview:{label:'Oversikt',center:[63.1103,7.7279],radius:8,overviewMax:13,detailMax:13,steps:0,weights:{},static:true}
});
// Personal profiles store only validated data, never executable map logic.
const PERSONAL_AREA_KEY='ksu-personal-focus-areas-v1';
const PERSONAL_AREA_MAX=12;
function normalizePersonalArea(raw){
 if(!raw||typeof raw.id!=='string'||!/^area-[a-z0-9-]{1,64}$/.test(raw.id))return null;
 const label=typeof raw.label==='string'?raw.label.trim().slice(0,40):'';
 if(!label||!Array.isArray(raw.bounds)||raw.bounds.length!==4||!raw.bounds.every(Number.isFinite))return null;
 const [south,west,north,east]=raw.bounds.map(n=>Math.round(n*1e6)/1e6);
 if(south<57.5||north>72||west<3.5||east>32.5||north-south<0.0001||east-west<0.0001||north-south>2||east-west>4)return null;
 return {id:raw.id,label,bounds:[south,west,north,east]};
}
function normalizePersonalAreas(raw){
 if(!Array.isArray(raw))return [];
 const result=[],ids=new Set(),names=new Set();
 for(const item of raw){
  const a=normalizePersonalArea(item),name=a?.label.toLocaleLowerCase('nb');
  if(!a||ids.has(a.id)||names.has(name))continue;
  result.push(a);ids.add(a.id);names.add(name);
  if(result.length>=PERSONAL_AREA_MAX)break;
 }
 return result;
}
let personalFocusAreas=[];
try{personalFocusAreas=normalizePersonalAreas(JSON.parse(localStorage.getItem(PERSONAL_AREA_KEY)));}catch(_){}
function persistPersonalAreas(next){
 const normalized=normalizePersonalAreas(next);
 if(normalized.length!==next.length)return false;
 try{localStorage.setItem(PERSONAL_AREA_KEY,JSON.stringify(normalized));}catch(_){return false;}
 personalFocusAreas=normalized;return true;
}
function getPersonalArea(id){return personalFocusAreas.find(a=>a.id===id)||null;}
function canDeletePersonalArea(id){return !personalFocusProfiles.some(p=>p.area===id);}
function areaContains(bounds,lat,lon){
 return lat>=bounds[0]&&lat<=bounds[2]&&lon>=bounds[1]&&lon<=bounds[3];
}
const PERSONAL_PROFILE_KEY='ksu-personal-focus-profiles-v1';
const PERSONAL_CATEGORIES=[
 ['rescue','Redningshelikopter'],['ambulance','Luftambulanse'],['response','Andre beredskapsfly'],
 ['ksuFlight','Fly til/fra Kvernberget'],['helicopter','Andre helikoptre'],['aircraft','Øvrige fly'],
 ['coastal','Hurtigruten / Havila'],['hurtigbat','Hurtigbåter'],['sundbat','Sundbåten og lokalferger'],['vessel','Øvrige fartøy'],
 ['bus','Busser'],['roadClosed','Veistengning'],['roadWork','Veiarbeid'],['roadNotice','Øvrige veimeldinger'],
 ['police','Politimeldinger'],['water','Vann og avløp'],['power','Strøm · Mellom'],['thunder','Lyn og farevarsler'],['restaurant','Spisesteder']
];
function normalizePersonalProfile(raw){
 if(!raw||typeof raw!=='object'||typeof raw.id!=='string'||!/^mine-[a-z0-9-]{1,64}$/.test(raw.id))return null;
 const label=typeof raw.label==='string'?raw.label.trim().slice(0,40):'';
 if(!label)return null;
 const area=Object.hasOwn(MAP_FOCUS_PROFILES,raw.area)||getPersonalArea(raw.area)?raw.area:'overview';
 const weights={};
 for(const [key] of PERSONAL_CATEGORIES){const n=Number(raw.weights?.[key]);weights[key]=Number.isInteger(n)&&n>=0&&n<=5?n:0;}
 const levels={};
 for(let i=1;i<=5;i++){
  const value=raw.levels?.[i],hold=Number(value?.hold),zoom=Number(value?.zoom);
  levels[i]={hold:Number.isInteger(hold)&&hold>=10&&hold<=90?hold:45,zoom:Number.isInteger(zoom)&&zoom>=1&&zoom<=4?zoom:3};
 }
 return {id:raw.id,label,area,weights,levels};
}
function normalizePersonalProfiles(raw){
 if(!Array.isArray(raw))return [];
 const result=[],ids=new Set(),names=new Set();
 for(const item of raw){
  const p=normalizePersonalProfile(item),name=p?.label.toLocaleLowerCase('nb');
  if(!p||ids.has(p.id)||names.has(name))continue;
  result.push(p);ids.add(p.id);names.add(name);if(result.length>=8)break;
 }
 return result;
}
let personalFocusProfiles=[];
try{personalFocusProfiles=normalizePersonalProfiles(JSON.parse(localStorage.getItem(PERSONAL_PROFILE_KEY)));}catch(_){}
function profileTemplate(id){
 const p=MAP_FOCUS_PROFILES[id];
 if(!p)return {area:'overview',weights:{response:5,rescue:5,ambulance:5,ksuFlight:4,helicopter:3,aircraft:1,coastal:3,hurtigbat:3,sundbat:2,vessel:2,bus:2,roadClosed:4,roadWork:2,roadNotice:1,police:4,water:4,power:3,thunder:5,restaurant:0}};
 return {area:id,weights:{...p.weights,rescue:p.weights.response||0,ambulance:p.weights.response||0,restaurant:id==='restaurants'?3:0}};
}
function getFocusProfile(id){
 if(Object.hasOwn(MAP_FOCUS_PROFILES,id))return MAP_FOCUS_PROFILES[id];
 const personal=personalFocusProfiles.find(p=>p.id===id);
 if(!personal)return null;
 const custom=getPersonalArea(personal.area),base=MAP_FOCUS_PROFILES[personal.area]||MAP_FOCUS_PROFILES.overview;
 const center=custom?[(custom.bounds[0]+custom.bounds[2])/2,(custom.bounds[1]+custom.bounds[3])/2]:base.center;
 return {...base,center,...(custom?{bounds:custom.bounds,overviewMax:17}:{}),label:personal.label,weights:personal.weights,levels:personal.levels,static:false,layer:null,detailMax:17,personal:true};
}
function persistPersonalProfiles(next){
 const normalized=normalizePersonalProfiles(next);
 if(normalized.length!==next.length)return false;
 try{localStorage.setItem(PERSONAL_PROFILE_KEY,JSON.stringify(normalized));}catch(_){return false;}
 personalFocusProfiles=normalized;return true;
}
function profileHoldMs(profile,row){
 return profile?.personal?1000*(profile.levels[row.level]?.hold||45):(row.event?25000:45000);
}
function profileStatusText(id){
 const p=getFocusProfile(id);
 if(!p)return 'Kartoversikt';
 if(p.layer&&!mapTrafficLayerEnabled(p.layer))return p.label+' · kartlag av';
 return p.label+' · '+(profileFocusState.label||'oversikt');
}
function rankProfileCandidates(profile,rows,distance){
 const result=[];
 for(const row of rows){
  const level=profile.weights[row.category]||0;
  if(!level||row.lat==null||row.lon==null||row.lat===''||row.lon==='')continue;
  const lat=Number(row.lat),lon=Number(row.lon);
  if(!Number.isFinite(lat)||!Number.isFinite(lon))continue;
  const d=distance(lat,lon,profile.center[0],profile.center[1]);
  if(!Number.isFinite(d)||(profile.bounds?!areaContains(profile.bounds,lat,lon):d>profile.radius))continue;
  result.push({...row,lat,lon,d,level});
 }
 return result.sort((a,b)=>b.level-a.level||a.d-b.d||a.key.localeCompare(b.key));
}
function chooseProfileFocus(choices,state,now,profile=null){
 const current=choices.find(c=>c.key===state.key);
 const elapsed=now-state.startedAt;
 const available=choices.filter(c=>!c.event||!state.seen.has(c.key)||(c===current&&elapsed<profileHoldMs(profile,c)));
 const best=available[0]||null;
 if(!current||!available.includes(current)){
  if(state.key==='normal'&&state.startedAt>0&&elapsed<10000&&!(best?.level>=5))return null;
  return best;
 }
 if(best&&best.level>current.level&&best.level>=5)return best;
 if(elapsed<profileHoldMs(profile,current))return current;
 return available.find(c=>c.key!==current.key&&c.level>=current.level-1)||null;
}
function collectProfileCandidates(profile,list,now){
 if(profile.static)return [];
 const rows=[];
 function add(category,key,label,lat,lon,event=false){if(profile.weights[category])rows.push({category,key,label,lat,lon,event});}
 if(['aircraft','response','rescue','ambulance','ksuFlight','helicopter'].some(k=>profile.weights[k])&&mapTrafficLayerEnabled('aircraft')&&document.body.dataset.liveSource==='direct'){
  for(const p of list||[]){
   if(!p||p.signalLost||p.lat==null||p.lon==null||p.alt==null||p.alt===''||p.gs==null||p.gs==='')continue;
   const speed=Number(p.gs),alt=Number(p.alt),ground=String(p.alt).toLowerCase()==='ground';
   if(!Number.isFinite(speed)||speed<3||(!ground&&(!Number.isFinite(alt)||alt>10000)))continue;
   const role=specialFlightCategory(p),info=ksuFlightInfo(p);
   const category=isPriorityResponseRole(role)?(profile.personal&&['rescue','ambulance'].includes(role?.id)?role.id:'response'):(confirmedKsuArrival(p)||info?.direction==='Avgang KSU')&&info?.status!=='Innstilt'?'ksuFlight':isHelicopter(p)?'helicopter':'aircraft';
   add(category,smartPlaneIdentity(p),'Følger '+(p.flight||p.reg||'luftfartøy'),p.lat,p.lon);
  }
 }
 if(['vessel','sundbat','hurtigbat','coastal'].some(k=>profile.weights[k])&&mapTrafficLayerEnabled('vessels')&&lastSuccessfulAisAt>0&&now-lastSuccessfulAisAt<=90000&&!lastAisRefreshError){
  for(const v of vessels){
   const key=vesselKey(v),speed=v.speed==null||v.speed===''?NaN:Number(v.speed);
   const fresh=vesselPositionStatus(v.msgtime,now).state;
   if(!key||!((fresh==='fresh'&&speed>=1)||(fresh==='unknown'&&movingHarborVessel(v))))continue;
   const category=isSundbatenAngvik(v)||routineLocalFerry(v)?'sundbat':['hurtigbat','mulig_hurtigbat'].includes(v.category)?'hurtigbat':v.category==='hurtigrute'?'coastal':'vessel';
   add(category,'bat:'+key,'Følger '+(v.name||'fartøy'),v.lat,v.lon);
  }
 }
 if(profile.weights.bus&&mapTrafficLayerEnabled('buses')){
  for(const v of window.KsuCenterMovingBuses?.(now)||[])add('bus','bus:'+v.vehicle_id,'Følger buss '+(v.route||''),v.lat,v.lon);
 }
 if(['roadNotice','roadWork','roadClosed'].some(k=>profile.weights[k])&&mapTrafficLayerEnabled('traffic')){
  for(const e of currentTrafficNotices){
   const id=roadEventId(e),start=Date.parse(e.start||''),end=Date.parse(e.end||'');
   if(!id||end<=now||start>now)continue;
   const kind=trafficKind(e);
   add(kind==='closed'?'roadClosed':kind==='work'?'roadWork':'roadNotice','road:'+id,'Viser trafikkmelding',e.lat,e.lon,true);
  }
 }
 if(profile.weights.police&&mapTrafficLayerEnabled('police')){
  for(const {item,area} of policeResolved){
   const age=now-Date.parse(item.updated_at);
   if(item.active&&age>=0&&age<30*60000)add('police','police:'+item.id,'Viser politimelding',area.lat,area.lon,true);
  }
 }
 if(profile.weights.water&&mapTrafficLayerEnabled('water')&&now-waterMapCheckedAt<=600000){
  for(const {n,area} of waterMapRows)add('water','water:'+n.id,'Viser vannmelding',area.lat,area.lon,true);
 }
 if(profile.weights.thunder&&mapTrafficLayerEnabled('thunder')&&now-thunderLoadedAt<=15*60000){
  for(const r of thunderStrikes){
   const age=thunderAge(r,now);
   if(age>=-1&&age<=15)add('thunder','lightning:'+r.id,'Viser lynaktivitet',r.lat,r.lon,true);
  }
  for(const f of thunderWarnings){
   const p=f.properties||{};
   if(!(Date.parse(p.start)<=now&&Date.parse(p.end)>now))continue;
   try{
    const b=L.geoJSON(f).getBounds();if(!b.isValid())continue;
    const [lat,lon]=profile.center;
    add('thunder','warning:'+String(f.id||p.id||p.start),'Viser farevarsel',Math.max(b.getSouth(),Math.min(lat,b.getNorth())),Math.max(b.getWest(),Math.min(lon,b.getEast())),true);
   }catch(_){}
  }
 }
 if(profile.weights.power&&mapTrafficLayerEnabled('power')){
  for(const p of window.KsuPowerFocusRows?.()||[]){
   if(Date.parse(p.to)<=now)continue;
   add('power','power:'+p.key,'Viser planlagt strømstans',p.point[0],p.point[1],true);
  }
 }
 if(profile.weights.restaurant&&mapTrafficLayerEnabled('smilefjes')){
  for(const p of window.KsuRestaurantFocusRows?.()||[])add('restaurant','restaurant:'+p.id,'Viser '+p.name,p.lat,p.lon,true);
 }
 return rankProfileCandidates(profile,rows,(a,b,c,d)=>nm(dist(a,b,c,d)));
}
function fitProfileMap(list,now,force=false){
 const id=explicitMapMode.slice(8),profile=getFocusProfile(id);
 if(!profile||cameraPopupOpen||manualGestureActive||autoMapTransition)return;
 const state=profileFocusState,size=map.getSize(),sizeKey=size.x+'x'+size.y;
 const resized=state.size!==sizeKey;
 const target=chooseProfileFocus(collectProfileCandidates(profile,list,now),state,now,profile);
 const key=target?.key||'normal',changed=state.key!==key;
 const frame=centerFocusFrame(target,profile);
 if(!frame)return;
 if(!force&&!resized&&!changed&&now-state.lastMoveAt<10000)return;
 if(!force&&!resized&&!changed&&map.getZoom()===frame.zoom&&
    (target?map.getBounds().pad(-0.2).contains([target.lat,target.lon]):map.distance(map.getCenter(),frame.center)<5))return;
 if(changed){state.key=key;state.label=target?.label||'';state.startedAt=now;if(target?.event)state.seen.add(key);}
 state.lastMoveAt=now;state.size=sizeKey;
 const a=map.project(map.getCenter(),frame.zoom),b=map.project(frame.center,frame.zoom);
 if(map.getZoom()!==frame.zoom||Math.hypot(a.x-b.x,a.y-b.y)>=2){
  // Keep all transitions within the chosen profile footprint. Same-scale
  // pans can animate; zoom transitions never fly outside the profile area.
  const animate=!force&&!resized&&map.getZoom()===frame.zoom&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  autoMapTransition=true;
  map.once('moveend',()=>{autoMapTransition=false;});
  map.setView(frame.center,frame.zoom,{animate,pan:{animate,duration:1.2},zoom:{animate}});
  if(!animate)autoMapTransition=false;
 }
 updateMapFocusStatus(now);
}
// Sentrum has its own bounded camera policy. Its largest permitted viewport
// is the existing 1.2 NM overview at the current screen size, not the Auto area.
function centerFocusCandidates(list,now){
 const choices=[];
 function add(key,label,lat,lon,rank,event=false){
  if(lat==null||lon==null||lat===''||lon==='')return;
  lat=Number(lat);lon=Number(lon);
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||cityFocusDistanceNm(lat,lon)>CENTER_RADIUS_NM)return;
  choices.push({key,label,lat,lon,rank,event,d:cityFocusDistanceNm(lat,lon)});
 }
 if(mapTrafficLayerEnabled('vessels')&&lastSuccessfulAisAt>0&&now-lastSuccessfulAisAt<=90000&&!lastAisRefreshError){
  for(const v of vessels){
   const key=vesselKey(v),speed=v.speed==null||v.speed===''?NaN:Number(v.speed);
   const freshness=vesselPositionStatus(v.msgtime,now).state;
   // A fresh AIS speed is sufficient in Sentrum; don't wait for a second
   // position or require the Auto mode's harbour-approach classification.
   const observed=freshness==='unknown'?movingHarborVessel(v):null;
   if(key&&((freshness==='fresh'&&Number.isFinite(speed)&&speed>=1)||observed))
    add('bat:'+key,'Følger '+(v.name||'fartøy'),v.lat,v.lon,routineLocalFerry(v)?3:4);
  }
 }
 if(mapTrafficLayerEnabled('buses')){
  for(const v of window.KsuCenterMovingBuses?.(now)||[])
   add('bus:'+v.vehicle_id,'Følger buss '+(v.route||''),v.lat,v.lon,3);
 }
 if(mapTrafficLayerEnabled('aircraft')&&document.body.dataset.liveSource==='direct'){
  for(const p of list||[]){
   if(!p||p.signalLost||p.alt==null||p.alt===''||!Number.isFinite(Number(p.alt))||Number(p.alt)>5000||!(Number(p.gs)>5))continue;
   add(smartPlaneIdentity(p),'Følger '+(p.flight||p.reg||'fly'),p.lat,p.lon,4);
  }
 }
 if(mapTrafficLayerEnabled('police')){
  for(const {item,area} of policeResolved){
   const age=now-Date.parse(item.updated_at);
   if(item.active&&age>=0&&age<30*60000)add('police:'+item.id,'Viser politimelding',area.lat,area.lon,8,true);
  }
 }
 if(mapTrafficLayerEnabled('water')&&now-waterMapCheckedAt<=600000){
  for(const {n,area} of waterMapRows)add('water:'+n.id,'Viser vannmelding',area.lat,area.lon,7,true);
 }
 if(mapTrafficLayerEnabled('thunder')&&now-thunderLoadedAt<=15*60000){
  for(const r of thunderStrikes){
   const age=thunderAge(r,now);
   if(age>=-1&&age<=15)add('lightning:'+r.id,'Viser lynaktivitet',r.lat,r.lon,9,true);
  }
 }
 return choices.sort((a,b)=>b.rank-a.rank||a.d-b.d||a.key.localeCompare(b.key));
}
function chooseCenterFocus(choices,state,now){
 const current=choices.find(c=>c.key===state.key);
 const available=choices.filter(c=>!c.event||(!state.seen.has(c.key))||(c===current&&now-state.startedAt<CENTER_EVENT_MS));
 const best=available[0]||null;
 if(!current||!available.includes(current)){
  if(state.key==='normal'&&state.startedAt>0&&now-state.startedAt<CENTER_OVERVIEW_MS&&!best?.event)return null;
  return best;
 }
 if(best&&best.rank>current.rank&&best.event)return best;
 if(current.event||now-state.startedAt<CENTER_ROTATE_MS)return current;
 return available.find(c=>c.key!==current.key&&c.rank>=current.rank-1)||null;
}
function centerFocusFrame(target,profile=null){
 const size=map.getSize();
 if(size.x<=40||size.y<=40)return null;
 const bounds=profile?.bounds?L.latLngBounds([[profile.bounds[0],profile.bounds[1]],[profile.bounds[2],profile.bounds[3]]]):areaBounds(...(profile?.center||kristiansundPoint()),profile?.radius??CENTER_RADIUS_NM);
 const overviewZoom=Math.min(profile?.overviewMax??14,map.getBoundsZoom(bounds,false,L.point(40,40)));
 if(!Number.isFinite(overviewZoom))return null;
 // Leaflet fitBounds uses the midpoint of projected corners (not latitude midpoint).
 const nw=map.project(bounds.getNorthWest(),overviewZoom),se=map.project(bounds.getSouthEast(),overviewZoom);
 const origin={x:(nw.x+se.x)/2,y:(nw.y+se.y)/2};
 if(!target)return {center:map.unproject(L.point(origin.x,origin.y),overviewZoom),zoom:overviewZoom};
 const zoom=Math.min(profile?.detailMax??16,overviewZoom+(profile?.personal?(profile.levels[target.level]?.zoom||3):profile?Math.max(1,profile.steps-(target.event?1:0)):(target.event?1:2)));
 const scale=map.getZoomScale(zoom,overviewZoom);
 const projected=map.project([target.lat,target.lon],zoom);
 if(profile?.bounds){
  // Keep the detailed view inside the saved rectangle wherever its dimensions
  // permit. If the screen is wider/taller than the rectangle, center that axis.
  const a=map.project(bounds.getNorthWest(),zoom),b=map.project(bounds.getSouthEast(),zoom);
  const clamp=(v,lo,hi,half)=>hi-lo<2*half?(lo+hi)/2:Math.max(lo+half,Math.min(hi-half,v));
  return {center:map.unproject(L.point(clamp(projected.x,a.x,b.x,size.x/2),clamp(projected.y,a.y,b.y,size.y/2)),zoom),zoom};
 }
 // Clamp the entire viewport, including its edges, inside the original overview.
 const dx=Math.max(0,size.x*(scale-1)/2),dy=Math.max(0,size.y*(scale-1)/2);
 const x=Math.max(origin.x*scale-dx,Math.min(origin.x*scale+dx,projected.x));
 const y=Math.max(origin.y*scale-dy,Math.min(origin.y*scale+dy,projected.y));
 return {center:map.unproject(L.point(x,y),zoom),zoom};
}
function fitCenterMap(list,now,force=false){
 if(cameraPopupOpen||manualGestureActive||autoMapTransition)return;
 const state=centerFocusState;
 const size=map.getSize(),sizeKey=size.x+'x'+size.y;
 const resized=state.size!==sizeKey;
 const target=chooseCenterFocus(centerFocusCandidates(list,now),state,now);
 const key=target?.key||'normal',changed=key!==state.key;
 const frame=centerFocusFrame(target);
 if(!frame)return;
 // Never wait for cooldown if a target has left the area or the viewport resized.
 if(!force&&!resized&&!changed&&now-state.lastMoveAt<CENTER_MOVE_MS)return;
 if(!force&&!resized&&!changed&&map.getZoom()===frame.zoom&&
   (target?map.getBounds().pad(-0.2).contains([target.lat,target.lon]):map.distance(map.getCenter(),frame.center)<5))return;
 if(changed){
  state.key=key;state.label=target?.label||'';state.startedAt=now;
  if(target?.event)state.seen.add(key);
 }
 state.lastMoveAt=now;state.size=sizeKey;
 const a=map.project(map.getCenter(),frame.zoom),b=map.project(frame.center,frame.zoom);
 if(map.getZoom()===frame.zoom&&Math.hypot(a.x-b.x,a.y-b.y)<2){updateMapFocusStatus(now);return;}
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 // setView avoids flyTo's intermediate zoom-out beyond the permitted overview.
 const animate=!reduced&&!force&&!resized&&map.getZoom()===frame.zoom;
 // Zoom and pan together can temporarily expose a different region in Leaflet.
 // Only animate same-scale pans; zoom changes use the clamped final viewport.
 autoMapTransition=true;
 map.once('moveend',()=>{autoMapTransition=false;});
 map.setView(frame.center,frame.zoom,{animate,pan:{animate,duration:1.2},zoom:{animate}});
 if(!animate)autoMapTransition=false;
 updateMapFocusStatus(now);
}
function fitMap(list,s){
  if(cameraPopupOpen)return;
  const now=Date.now();
  if(explicitMapMode==='center'){fitCenterMap(list,now);return;}
  if(explicitMapMode.startsWith('profile:')){fitProfileMap(list,now);return;}
  if(manualGestureActive||now<manualMapUntil)return;
  if(focusPoliceNotice()){renderProximityAlert(list);return;}
  // Route-wide overviews no longer interrupt the local automatic view.
  overflightIntroUntil=0;
  const candidates=smartMapCandidate(list);
  // Short automatic close-up for confirmed harbour movement, below urgent aircraft.
  const event=harbourMovementEvent;
  if(mapTrafficLayerEnabled('vessels')&&event&&now<event.focusUntil&&
     !candidates.some(x=>x.rank>=20)){
   const v=vessels.find(v=>vesselKey(v)===event.key);
   if(v&&Number.isFinite(Number(v.lat))&&Number.isFinite(Number(v.lon))){
    const lat=Number(v.lat),lon=Number(v.lon);
    candidates.unshift({key:'bat:'+event.key,rank:trafficFocusRank(null),d:cityFocusDistanceNm(lat,lon),
      points:[[lat-0.002,lon-0.004],[lat+0.002,lon+0.004]],
      maxZoom:16,cityD:cityFocusDistanceNm(lat,lon),harbourDeparture:true,closeHarbour:true});
   }
  }
  // Local safety events compete at the highest tier, not below routine traffic.
  const thunder=thunderCandidate(now);
  if(thunder)candidates.unshift(thunder);
  const water=waterNoticeCandidate(now);
  if(water)candidates.unshift(water);
  // Within a priority tier local candidates get a geographic bonus; emergency services still outrank routine local traffic.
  for(const candidate of candidates)candidate.rank=localFocusRank(candidate.rank,candidate.cityD??candidate.d);
  candidates.sort((a,b)=>b.rank-a.rank||(a.cityD??a.d)-(b.cityD??b.d));
  const best=candidates[0]||null;
  // Preserve the existing disabled remote-glimpse policy.
  const routineBoatFocus=Boolean(best?.key?.startsWith('bat:')&&best.rank<20);
  const localAircraft=candidates.some(x=>x.key.startsWith('fly:')&&x.d<=25);
  const allowGlimpse=false;
  if(!allowGlimpse)idleGlimpseSince=null;
  const glimpse=allowGlimpse?idleAircraftGlimpse(list,now):null;
  const current=candidates.find(x=>x.key===smartMapTarget?.key)||null;
  // Ikke kast bort det lokale kartutsnittet ved kortvarig tap av fly/AIS.
  if(best)smartMapLastTrafficAt=now;
  const focusedOffscreen=mapTrafficLayerEnabled('aircraft')&&selected&&!selectedVesselTypeKey&&!selected.signalLost&&ksuDistanceNm(selected)<=MAX_AIRCRAFT_FOCUS_NM&&
    Number.isFinite(Number(selected.lat))&&Number.isFinite(Number(selected.lon))&&
    !map.getBounds().pad(-0.06).contains([Number(selected.lat),Number(selected.lon)]);
  if(!best&&!glimpse&&!focusedOffscreen&&smartMapTarget?.key!=='normal'&&
     !String(smartMapTarget?.key).startsWith('glimt:')&&
     now-smartMapLastTrafficAt<SMART_MAP_RETURN_DELAY_MS&&!passingFocusHistory.has(smartMapTarget?.key))return;
  const target=chooseMapFocusTarget({best,glimpse,current,routineBoatFocus,now,
    changedAt:smartMapChangedAt,holdMs:best?.passing||passingFocusHistory.has(smartMapTarget?.key)?0:SMART_MAP_HOLD_MS});
  // Start safety-event focus windows only after the event wins selection.
  target?.onFocus?.();
  const targetChanged=smartMapTarget?.key!==(target?.key||'normal');
  if(!target){
    if(smartMapTarget?.key!=='normal'){
      smartMapTarget={key:'normal',rank:0};
      smartMapChangedAt=now;
    }
  }else if(smartMapTarget?.key!==target.key){
    smartMapTarget={key:target.key,rank:target.rank};
    smartMapChangedAt=now;
  }
  renderProximityAlert(list);
  // Synchronize the right-hand information with automatic map focus.
  // Do not override explicit map / vessel selections.
  if(targetChanged&&now>=manualMapUntil&&now>=manualVesselSelectionUntil){
    render(false);
  }
  const bounds=target
    ?L.latLngBounds(target.points)
    :areaBounds(63.112,7.737,3);
  // Always retain Kristiansund in automatic framing, including harbour and final approach.
  if(target)bounds.extend(kristiansundPoint());
  const maxZoom=target?target.maxZoom:14;
  // Taxiing arrivals need a close-up of the aircraft rather than generous
  // framing around the entire airport; keep ordinary margins elsewhere.
  const groundKsuTarget=Boolean(target?.key?.startsWith('fly:')&&target.d<=2&&
    list.some(p=>smartPlaneIdentity(p)===target.key&&isGroundOrTaxi(p)));
  const padding=groundKsuTarget||target?.closeHarbour?[28,28]:target?[65,65]:[28,28];
  // Only the aircraft owning automatic focus can extend the bounds.
  const focused=!mapTrafficLayerEnabled('aircraft')||selectedVesselTypeKey||now<overflightLocalReturnUntil?'':selected&&ksuDistanceNm(selected)<=MAX_AIRCRAFT_FOCUS_NM&&list.find(p=>
    planeKey(p)===planeKey(selected)&&!p.signalLost&&
    Number.isFinite(Number(p.lat))&&Number.isFinite(Number(p.lon)));
  const glimpseTarget=Boolean(target?.key?.startsWith('glimt:'));
  const focusedPoint=focused&&target?.key===smartPlaneIdentity(focused)&&ksuDistanceNm(focused)<=50
    ?[Number(focused.lat),Number(focused.lon)]:null;
  // Keep KSU and the actual automatic target visible within the 50 NM limit.
  if(focusedPoint){
    if(!bounds.contains([63.1118,7.8245]))bounds.extend([63.1118,7.8245]);
    if(!bounds.contains(focusedPoint))bounds.extend(focusedPoint);
  }
  const wantedZoom=Math.min(maxZoom,map.getBoundsZoom(bounds,false,L.point(padding[0]*2,padding[1]*2)));
  const inside=map.getBounds().pad(-0.08);
  const focusedOutside=Boolean(focusedPoint&&!inside.contains(focusedPoint));
  const pointsVisible=inside.contains(bounds.getNorthEast())&&inside.contains(bounds.getSouthWest());
  // Keep the same close-enough and movement-cooldown rules in a pure helper.
  if(!shouldMoveMapFocus({
    pointsVisible,focusedOutside,currentZoom:map.getZoom(),wantedZoom,
    target,targetChanged,now,lastMoveAt:smartMapLastMoveAt,
    cooldownMs:groundKsuTarget?6500:SMART_MAP_MOVE_COOLDOWN_MS
  }))return;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  autoMapTransition=true;
  const opts={padding,maxZoom,animate:!reduced,duration:2.2};
  smartMapLastMoveAt=now;
  map.once('moveend',()=>{autoMapTransition=false;});
  if(reduced)map.fitBounds(bounds,opts);
  else map.flyToBounds(bounds,opts);
}
// User map gestures take precedence for two minutes after the LAST gesture.
// Touch events are needed because Leaflet may not emit zoomstart/dragstart
// while an automatic flyToBounds transition is already in progress.
// Explicit map controls use the same two-minute pause as a map gesture.
function localMapControlAction(action){
 const custom=typeof action==='string'&&action.startsWith('profile:')&&Boolean(getFocusProfile(action.slice(8)));
 if(cameraPopupOpen||manualGestureActive||(!custom&&!['center','resume','manual'].includes(action)))return false;
 if(autoMapTransition){map.stop();autoMapTransition=false;}
 map.closePopup();
 if(action==='center'){
  explicitMapMode='center';
  // Keep all other automatic and delayed camera paths paused in this mode.
  manualMapUntil=Number.POSITIVE_INFINITY;
  manualBannerTarget=null;overflightIntroUntil=0;
  idleViewStartedAt=null;idleViewPhase=-1;
  smartMapTarget={key:'normal',rank:0};
  const size=map.getSize();
  centerFocusState={key:'normal',label:'',startedAt:0,lastMoveAt:Date.now(),seen:new Set(),size:size.x+'x'+size.y};
  const [lat,lon]=kristiansundPoint();
  autoMapTransition=true;
  map.fitBounds(areaBounds(lat,lon,CENTER_RADIUS_NM),{padding:[20,20],maxZoom:14,animate:false});
  autoMapTransition=false;
 }else if(custom){
  explicitMapMode=action;manualMapUntil=Infinity;manualBannerTarget=null;overflightIntroUntil=0;
  idleViewStartedAt=null;idleViewPhase=-1;smartMapTarget={key:'normal',rank:0};
  profileFocusState={key:'normal',label:'',startedAt:0,lastMoveAt:0,size:'',seen:new Set()};
  fitProfileMap(planes,Date.now(),true);
 }else if(action==='manual'){
  explicitMapMode='manual';
  holdManualMapControl();
 }else{
  explicitMapMode='auto';
  manualMapUntil=0;
  idleViewStartedAt=null;idleViewPhase=-1;idleGlimpseSince=null;
  overflightIntroUntil=0;smartMapTarget={key:'normal',rank:0};
  smartMapChangedAt=0;smartMapLastTrafficAt=0;smartMapLastMoveAt=0;
  fitMap(planes,settings());
 }
 updateMapFocusStatus();
 return true;
}
function holdManualMapControl(keepCenter=false){
 if((explicitMapMode==='center'||explicitMapMode.startsWith('profile:'))&&keepCenter!==true)explicitMapMode='manual';
 manualBannerTarget=null;
 const until=Date.now()+SMART_MAP_MANUAL_MS;
 manualMapUntil=cameraPopupOpen||explicitMapMode!=='auto'?Number.POSITIVE_INFINITY:until;
 overflightIntroUntil=0;
 idleViewStartedAt=null;
 idleViewPhase=-1;
 updateMapFocusStatus();
}
map.on('zoomstart',()=>{
 if(!autoMapTransition)holdManualMapControl();
});
const gestureSurface=map.getContainer();
let touchOrigin=null,lastTouchHoldAt=0,manualGestureActive=false;
function beginManualGesture(){
 if(explicitMapMode==='center'||explicitMapMode.startsWith('profile:'))explicitMapMode='manual';
 manualGestureActive=true;
 holdManualMapControl();
 if(autoMapTransition){map.stop();autoMapTransition=false;}
}
function finishManualGesture(){
 if(manualGestureActive)holdManualMapControl();
 manualGestureActive=false;touchOrigin=null;
}
gestureSurface.addEventListener('touchstart',event=>{
 if(event.target.closest?.('.live-map-controls'))return;
 const t=event.touches;
 if(t.length>=2){beginManualGesture();lastTouchHoldAt=Date.now();}
 else if(t.length===1)touchOrigin={x:t[0].clientX,y:t[0].clientY};
},{passive:true,capture:true});
gestureSurface.addEventListener('touchmove',event=>{
 if(event.target.closest?.('.live-map-controls'))return;
 const t=event.touches;
 if(t.length<2&&!(t.length===1&&touchOrigin&&Math.hypot(t[0].clientX-touchOrigin.x,t[0].clientY-touchOrigin.y)>=7))return;
 if(!manualGestureActive)beginManualGesture();
 if(Date.now()-lastTouchHoldAt>=250){holdManualMapControl();lastTouchHoldAt=Date.now();}
},{passive:true,capture:true});
gestureSurface.addEventListener('touchend',event=>{if(!event.touches.length)finishManualGesture();},{passive:true,capture:true});
gestureSurface.addEventListener('touchcancel',finishManualGesture,{passive:true,capture:true});
gestureSurface.addEventListener('click',event=>{
 if(event.target.closest?.('.leaflet-control-zoom-in,.leaflet-control-zoom-out')){if(explicitMapMode==='center'||explicitMapMode.startsWith('profile:'))explicitMapMode='manual';holdManualMapControl();if(autoMapTransition){map.stop();autoMapTransition=false;}}
},true);
gestureSurface.addEventListener('wheel',event=>{if(event.target.closest?.('.live-map-controls'))return;if(explicitMapMode==='center'||explicitMapMode.startsWith('profile:'))explicitMapMode='manual';holdManualMapControl();if(autoMapTransition){map.stop();autoMapTransition=false;}},{passive:true,capture:true});
map.on('dragend',holdManualMapControl);
map.on('zoomend',()=>{if(manualGestureActive)holdManualMapControl();});
// Keep local activity responsive even if an aircraft or AIS fetch fails.
setInterval(()=>{if(explicitMapMode==='center')fitCenterMap(planes,Date.now());else if(explicitMapMode.startsWith('profile:'))fitProfileMap(planes,Date.now());},5000);
function airportLabel(a){
  if(!a)return'';
  const code=a.iata||a.icao||a.code||'';
  const place=a.city||a.name||'';
  if(place&&code)return `${place} (${code})`;
  return place||code;
}
function validAirportLabel(value){
  const v=String(value||'').trim();
  if(!v)return false;
  // Reject raw coordinate strings and fabricated "L 63.123" airport identifiers.
  if(/^L?\s*[-+]?\d{1,3}\.\d+/i.test(v))return false;
  if(/^-?\d{1,3}\.\d+\s*[, ]\s*-?\d{1,3}\.\d+/.test(v))return false;
  return true;
}
function validRouteAirport(a){
  if(!a)return false;
  const code=String(a.iata||a.icao||a.code||'').trim();
  const place=String(a.city||a.name||'').trim();
  return (/^[A-Z]{3,4}$/i.test(code)||validAirportLabel(place)) &&
    (!code||/^[A-Z]{3,4}$/i.test(code)) &&
    (!place||validAirportLabel(place));
}
function routeText(r){
  if(!r||r.plausible===false||r.airport_codes==='unknown')return'Rute ikke tilgjengelig';
  const aps=Array.isArray(r._airports)?r._airports:[];
  if(aps.length>=2 && validRouteAirport(aps[0]) && validRouteAirport(aps[aps.length-1])){
    const from=airportLabel(aps[0]),to=airportLabel(aps[aps.length-1]);
    if(from&&to)return `${from} → ${to}`;
  }
  if(r.airport_codes&&r.airport_codes!=='unknown' && /^[A-Z]{3,4}[-_][A-Z]{3,4}$/i.test(String(r.airport_codes))){
    return String(r.airport_codes).replace(/[-_]/g,' → ');
  }
  return'Rute ikke tilgjengelig';
}
function routeCardParts(p){
  const r=p?.routeData;
  const aps=Array.isArray(r?._airports)?r._airports:[];
  if(aps.length>=2 && validRouteAirport(aps[0]) && validRouteAirport(aps[aps.length-1])){
    const from=aps[0],to=aps[aps.length-1];
    return {
      fromCode:from.iata||from.icao||from.code||'–',
      fromPlace:from.city||from.name||'',
      toCode:to.iata||to.icao||to.code||'–',
      toPlace:to.city||to.name||''
    };
  }
  const txt=displayRoute(p);
  const parts=txt.split('→').map(x=>x.trim());
  if(parts.length===2 && parts.every(x=>/^[A-Z]{3,4}$/i.test(x))){
    return {fromCode:parts[0],fromPlace:'',toCode:parts[1],toPlace:''};
  }
  return null;
}
function militaryAircraftLabel(p){
  const f=(p?.flight||'').toUpperCase();
  const type=(p?.type||'').toUpperCase();
  const op=((p?.operator||'')+' '+(p?.desc||'')).toLowerCase();

  const militaryCall=/^(RANGR|RCH|RRR|GAF|IAM|BAF|NAF|NATO|CNV|DUKE|REACH)/.test(f);
  const militaryType=/^(C30J|C130|A400|C17|KC46|K35R|F16|F35|EUFI|HAWK|P3|P8|E3CF)$/.test(type);
  const militaryText=/military|air force|forsvaret|army|navy|marine corps/.test(op);
  if(!(militaryCall||militaryType||militaryText))return '';

  const names={
    C30J:'KC-130J Hercules',
    C130:'C-130 Hercules',
    A400:'Airbus A400M',
    C17:'C-17 Globemaster III',
    KC46:'KC-46 Pegasus',
    K35R:'KC-135 Stratotanker',
    F16:'F-16 Fighting Falcon',
    F35:'F-35 Lightning II',
    EUFI:'Eurofighter Typhoon',
    P3:'P-3 Orion',
    P8:'P-8 Poseidon',
    E3CF:'E-3 AWACS'
  };
  return names[type]?'Militærfly · '+names[type]:'Militærfly';
}
function specialFlightCategory(p){
 if(!p)return null;
 const f=String(p.flight||'').toUpperCase().trim();
 const op=(String(p.operator||'')+' '+String(p.desc||'')).toLowerCase();
 // Explicit operational evidence is needed. An aircraft model such as GLF5
 // is not automatically military: the same type is used by civilian operators.
 if(f==='BNOV'||/\b(?:luftambulanse|air ambulance|air medical|air ambulance service)\b/.test(op))
   return {id:'ambulance',label:'Luftambulanse',rank:4.4};
 if(/^SAR(?:\d|$)|^RESCUE\b/.test(f)||/\b(?:search and rescue|redningshelikopter|redningstjeneste|rescue helicopter|sar mission)\b/.test(op))
   return {id:'rescue',label:'Redning / SAR',rank:4.8};
 if(/^POL(?:\d|$)/.test(f)||/\b(?:police|politi|politiets helikoptertjeneste)\b/.test(op))
   return {id:'police',label:'Politi',rank:4.5};
 if(/\b(?:coast guard|kystvakt|kystvakten)\b/.test(op))
   return {id:'coastguard',label:'Kystvakt',rank:4.3};
 if(militaryAircraftLabel(p))
   return {id:'military',label:'Militærfly',rank:4.2};
 if(/\b(?:civil defence|sivilforsvar|beredskapsfly)\b/.test(op))
   return {id:'preparedness',label:'Beredskap',rank:4.1};
 return null;
}
function specialService(p){
 const role=specialFlightCategory(p);
 if(role)return role.label;
 const op=(String(p?.operator||'')+' '+String(p?.desc||'')).toLowerCase();
 const f=String(p?.flight||'').toUpperCase();
 const type=String(p?.type||'').toUpperCase();
 if(/\b(?:offshore|chc helicopter)\b/.test(op)||/^HK[SM]/.test(f)||type==='S92')
   return 'Offshorehelikopter';
 return '';
}
function inferredAirportCandidate(p){
  if(!p||p.ksuFlight||p.signalLost)return null;
  const tr=getTrackDeg(p);
  const alt=Number(p.alt);
  const vr=Number(p.vr);
  if(tr===null)return null;

  // Ikke gjett destinasjon fra én enkelt kursmåling. Krev et stabilt spor
  // over minst 30 sekunder som faktisk beveger seg mot samme flyplass.
  const hist=(trackHistory.get(planeKey(p))||[])
    .filter(x=>Date.now()-x.t<=2*60*1000)
    .sort((a,b)=>a.t-b.t);
  if(hist.length<3)return null;
  const first=hist[0], last=hist[hist.length-1];
  if(last.t-first.t<30000)return null;

  const candidates=norwayAirports.map(a=>{
    const dNm=nm(dist(p.lat,p.lon,a.lat,a.lon));
    if(dNm>45)return null;
    const bearing=bearingBetween(p.lat,p.lon,a.lat,a.lon);
    const diff=angleDiff(tr,bearing);
    if(diff>22)return null;

    const firstD=nm(dist(first.lat,first.lon,a.lat,a.lon));
    const lastD=nm(dist(last.lat,last.lon,a.lat,a.lon));
    const closing=firstD-lastD;
    if(closing<0.8)return null;

    // Høyt fly i marsjhøyde skal ikke få tidlig flyplassgjetning.
    const descending=Number.isFinite(vr)&&vr<-250;
    if(Number.isFinite(alt)&&alt>18000&&!descending)return null;

    let score=0;
    score += Math.max(0,55-dNm);
    score += Math.max(0,30-diff)*1.5;
    score += Math.min(20,closing*6);
    if(descending)score+=15;
    if(Number.isFinite(alt)){
      if(dNm<=25&&alt<=12000)score+=15;
      if(dNm<=12&&alt<=7000)score+=15;
    }
    if(a.major)score+=3;
    return {airport:a,dNm,diff,score,closing};
  }).filter(Boolean).sort((a,b)=>b.score-a.score);

  const best=candidates[0];
  if(!best||best.score<75)return null;
  const second=candidates[1];
  if(second && best.score-second.score<12)return null;
  return best;
}
function observedDepartureLabel(p){
  if(!p||p.signalLost||confirmedGround(p)||!p.flight||!Number.isFinite(Number(p.alt))||Number(p.alt)<1000)return '';
  const now=Date.now(), call=String(p.flight).trim().toUpperCase();
  const hist=trackHistory.get(planeKey(p))||[];
  const ground=[...hist].reverse().find(x=>x.ground===true&&x.flight===call&&now-x.t<=30*60*1000);
  if(!ground)return '';
  const near=nearestKnownAirport(ground,1.5);
  if(!near)return '';
  const current=nm(dist(p.lat,p.lon,near.airport.lat,near.airport.lon));
  if(current<2||current>100)return '';
  return 'Observert avgangsområde: '+near.airport.code+' · '+near.airport.name;
}
function inferredRouteLabel(p){
  const best=inferredAirportCandidate(p);
  if(!best)return null;
  return {
    code:best.airport.code,
    name:best.airport.name,
    distanceNm:best.dNm,
    label:`Sannsynlig ${best.airport.code}`
  };
}
// Public flight card: show useful route state, never API eligibility/cost policy.
// Detailed source diagnostics belong on the administration page.
function routeLookupLabel(p){
  if(!p)return '';
  if(p.routeData)return '';
  if(p.routeLookupState==='trying')return 'Søker etter flyrute…';
  if(p.routeLookupState==='not-found')return 'Ingen bekreftet rute funnet';
  if(p.routeLookupState==='error')return 'Ruteinformasjon midlertidig utilgjengelig';
  return '';
}
function displayRoute(p){
  const service=specialService(p);
  if(service)return service;
  if(p.route&&p.route!=='Rute ikke tilgjengelig'&&p.route!=='Henter rute…')return p.route;
  const stable=cachedAircraftRoute(p);
  if(stable){
    p.routeData=p.routeData||stable;
    p.route=routeText(stable);
    return p.route;
  }
  const inferred=inferredRouteLabel(p);
  if(inferred)return `${inferred.label} · ${inferred.name}`;
  return 'Rute ikke tilgjengelig';
}
function isHighOverflight(p){
  if(!p)return false;
  const d=ksuDistanceNm(p),alt=Number(p?.alt),speed=Number(p?.gs);
  return Boolean(p?.flight&&!p.ksuFlight&&!p.signalLost&&
    Number.isFinite(d)&&d<=50&&Number.isFinite(alt)&&alt>=25000&&
    Number.isFinite(speed)&&speed>=300&&
    !confirmedKsuArrival(p)&&!specialService(p));
}
function routeLookupScope(p){
  if(p.ksuFlight)return 'ksu';
  if(isHighOverflight(p))return 'overflight';
  const activeKey=selected?planeKey(selected):'';
  const isActive50=Boolean(activeKey&&activeKey===planeKey(p)&&nm(p.d)<=50&&!p.signalLost);
  if(isActive50)return 'active50';
  if(local25Traffic(p))return 'zone25';
  if(observablePasserby(p))return 'local';
  return '';
}
function canLookupRoute(p,now=Date.now()){
  const key=flightRouteKey(p);
  if(!key||!routeLookupScope(p)||routeRequests.has(key)||cachedAircraftRoute(p))return false;
  const last=routeAttempts.get(key);
  if(!last)return true;
  // Entering paid-lookup eligibility must bypass an earlier free-only miss.
  const rank={ '':0,pilot25:0,local:1,zone25:1,active50:2,overflight:3,ksu:4 };
  return rank[routeLookupScope(p)]>rank[last.scope] || now-last.at>=5*60*1000;
}
// Only the aircraft currently shown in the information panel qualifies.
// One automatic overflight attempt per callsign/day per page session.
const autoOverflightLookups=new Set();
let lastOverflightLookupAt=0;
function queueOverflightRouteLookup(now=Date.now()){
  const p=selected;
  if(!p||!isHighOverflight(p)||p.routeData||!canLookupRoute(p,now)||
     now-lastOverflightLookupAt<20000)return;
  const key=flightRouteKey(p);
  if(!key||autoOverflightLookups.has(key))return;
  autoOverflightLookups.add(key);
  lastOverflightLookupAt=now;
  void enrichRoute(p);
}
// At most one automatic paid-eligible attempt per callsign/day per page session.
// Shared paid budget is enforced server-side by the existing Worker.
const automaticKsuRouteAttempted=new Set();
let automaticKsuRouteLastAt=0;
const AUTOMATIC_KSU_ROUTE_GAP_MS=20000;
function queueAutomaticKsuRouteLookup(list,now=Date.now()){
  if(now-automaticKsuRouteLastAt<AUTOMATIC_KSU_ROUTE_GAP_MS)return;
  const candidate=(list||[])
    .filter(p=>{
      const key=flightRouteKey(p);
      if(!key||automaticKsuRouteAttempted.has(key)||routeRequests.has(key)||cachedAircraftRoute(p))return false;
      const d=ksuDistanceNm(p);
      if(!automaticKsuRouteEligible(p,d,p.ksuFlight?'':ksuMovementStatus(p).label))return false;
      return canLookupRoute(p,now);
    })
    .sort((a,b)=>Boolean(b.ksuFlight)-Boolean(a.ksuFlight)||ksuDistanceNm(a)-ksuDistanceNm(b))[0];
  if(!candidate)return;
  const key=flightRouteKey(candidate);
  automaticKsuRouteAttempted.add(key);
  automaticKsuRouteLastAt=now;
  // enrichRoute claims routeRequests before its first network await.
  void enrichRoute(candidate);
}
// Overview is shown once, only for a confirmed FlightAware route with both
// real airport coordinates. Return to local focus without moving a manually used map.
const overflightShown=new Set();
let overflightIntroUntil=0;
let overflightLocalReturnUntil=0;
const OVERFLIGHT_ROUTE_HOLD_MS=12000;
function higherPriorityOverflightTraffic(list){
  return smartMapCandidate(list).some(x=>x.rank>=3.5);
}
// City coordinates are visual approximations only; route identity still
// comes exclusively from FlightAware. The free geocoder never triggers paid API.
const overflightCityLookups=new Map();
const overflightIntroPending=new Set();
async function overflightRoutePoint(airport){
  const exact=airportCoords(airport);
  if(exact)return {point:exact,approximate:false,label:airportLabel(airport)};
  const city=String(airport?.city||'').trim();
  if(!city)return null;
  const country=String(airport.country_code||airport.country||'').trim().toUpperCase();
  const key=city.toLowerCase()+'|'+country;
  if(!overflightCityLookups.has(key)){
    const lookup=(async()=>{
      try{
        const url=new URL('https://geocoding-api.open-meteo.com/v1/search');
        url.searchParams.set('name',city);
        url.searchParams.set('count','10');
        url.searchParams.set('language','en');
        url.searchParams.set('format','json');
        const response=await fetch(url,{cache:'force-cache',signal:AbortSignal.timeout(4500)});
        if(!response.ok)return null;
        return routeCityCandidate(airport,await response.json());
      }catch(_){return null;}
    })();
    overflightCityLookups.set(key,lookup);
  }
  const point=await overflightCityLookups.get(key);
  return point?{point,approximate:true,label:city}:null;
}
async function showOverflightRouteIntro(p){
  if(!mapTrafficLayerEnabled('aircraft'))return;
  if(ksuDistanceNm(p)>25||!passingFocusHistory.get(smartPlaneIdentity(p))||Date.now()>=passingFocusHistory.get(smartPlaneIdentity(p)).until)return;
  const key=flightRouteKey(p);
  if(!key||overflightShown.has(key)||overflightIntroPending.has(key)||
     !isHighOverflight(p)||routeText(p.routeData)==='Rute ikke tilgjengelig'||
     cameraPopupOpen||Date.now()<manualMapUntil||Date.now()<overflightIntroUntil||
     higherPriorityOverflightTraffic(planes))return;
  const airports=p.routeData?._airports;
  if(!Array.isArray(airports)||airports.length<2)return;
  overflightIntroPending.add(key);
  try{
    const [fromResult,toResult]=await Promise.all([
      overflightRoutePoint(airports[0]),overflightRoutePoint(airports[airports.length-1])
    ]);
    if(!fromResult||!toResult||!mapTrafficLayerEnabled('aircraft'))return;
    if(cameraPopupOpen||Date.now()<manualMapUntil||!selected||planeKey(selected)!==planeKey(p)||
       !isHighOverflight(p)||higherPriorityOverflightTraffic(planes))return;
    overflightShown.add(key);
    const from=fromResult.point,to=toResult.point;
    const flightKey=planeKey(p);
    // Persistent route lines and airport markers are owned by drawRoute().
    // This brief overview only changes viewport; it must not duplicate lines.
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const introAt=Date.now();
    overflightIntroUntil=introAt+OVERFLIGHT_ROUTE_HOLD_MS;
    const options={padding:[55,55],maxZoom:6,animate:!reduced,duration:1.8};
    autoMapTransition=true;
    map.once('moveend',()=>{autoMapTransition=false;});
    map.fitBounds(L.latLngBounds([from,[p.lat,p.lon],to]),options);
    setTimeout(()=>{
      if(overflightIntroUntil!==introAt+OVERFLIGHT_ROUTE_HOLD_MS)return;
      overflightIntroUntil=0;
      if(cameraPopupOpen||Date.now()<manualMapUntil)return;
      // Return to Kristiansund rather than keeping the distant overflight
      // inside the automatic 100 NM selected-aircraft framing.
      overflightLocalReturnUntil=Date.now()+25000;
      autoMapTransition=true;
      map.once('moveend',()=>{autoMapTransition=false;});
      const localBounds=areaBounds(mapAreas.city.lat,mapAreas.city.lon,22);
      const back={padding:[28,28],maxZoom:10,animate:!reduced,duration:2.1};
      if(reduced)map.fitBounds(localBounds,back);
      else map.flyToBounds(localBounds,back);
      smartMapLastMoveAt=Date.now();
    },OVERFLIGHT_ROUTE_HOLD_MS-500);
  }finally{overflightIntroPending.delete(key);}
}

async function enrichRoute(p){
  if(!p||!p.flight)return;
  const callsign=p.flight.trim();
  const key=flightRouteKey(p);
  const cached=cachedAircraftRoute(p);
  if(cached){
    const r=cached;
    p.routeData=r;
    p.route=routeText(r);
    if(selected&&selected.hex===p.hex)select(p,false);
    return;
  }
  if(!canLookupRoute(p))return;
  const scope=routeLookupScope(p);
  const prior=routeAttempts.get(key);
  // After a paid-eligible attempt, retries must use only the free route source.
  const freeRetry=Boolean(prior && prior.scope!=='pilot25');
  routeRequests.add(key);
  routeAttempts.set(key,{scope,at:Date.now(),freeOnly:freeRetry});
  p.routeLookupState='trying';
  p.routeLookupSource='';
  try{
    const u=new URL('https://flyradar-ksu.vidar-skoglund.workers.dev/route');
    u.searchParams.set('callsign',callsign);
    u.searchParams.set('lat',p.lat);
    u.searchParams.set('lon',p.lon);
    if(Number.isFinite(Number(p.alt)))u.searchParams.set('alt',Number(p.alt));
    if(Number.isFinite(Number(p.gs)))u.searchParams.set('speed',Number(p.gs));
    if(scope)u.searchParams.set('fa_scope',scope);
    if(freeRetry)u.searchParams.set('free_only','1');
    const resp=await fetch(u,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000)});
    if(!resp.ok)throw new Error('HTTP '+resp.status);
    const j=await resp.json();
    const candidate=j?.route||null;
    const r=routeText(candidate)!=='Rute ikke tilgjengelig'?candidate:null;
    if(r)rememberAircraftRoute(p,r);
    p.routeData=r;
    p.routeLookupSource=j?.source||'';
    p.routeLookupDiagnostics=j?.diagnostics||null;
    p.routeLookupState=r?'found':'not-found';
    p.route=routeText(r);
    if(selected&&selected.hex===p.hex){
      select(p,false);
      // Route details remain available without route-wide automatic zoom.
    }
  }catch(e){
    p.routeData=null;
    p.routeLookupState='error';
    p.routeLookupSource='';
    p.route='Rute ikke tilgjengelig';
    if(selected&&selected.hex===p.hex)select(p,false);
  }finally{
    routeRequests.delete(key);
  }
}
// Retry missed routes every five minutes with free access only.
function queueMissedRouteRetry(now=Date.now()){
 const p=selected;
 if(!p?.flight||p.signalLost||p.routeData)return;
 const key=flightRouteKey(p),last=routeAttempts.get(key);
 if(!last||last.scope==='pilot25'||!routeLookupScope(p)||
    now-last.at<5*60*1000||!canLookupRoute(p,now))return;
 void enrichRoute(p);
}
// Pilot: one free-only route lookup per distinct flight/date within 25 NM.
// Scope "pilot25-free" is deliberately not whitelisted for FlightAware in Worker.
// These counters are local to the browser; paid API accounting lives server-side.
const ROUTE25_PILOT_KEY='trafikkradar-route25-free-pilot-v1';
const ROUTE25_PILOT_LIMIT_PER_DAY=120;
const ROUTE25_PILOT_GAP_MS=15000;
let route25PilotBusy=false,route25PilotLastAt=0;
function route25PilotStats(now=Date.now()){
 const day=routeDay(now);
 let saved=null;
 try{saved=JSON.parse(localStorage.getItem(ROUTE25_PILOT_KEY)||'null')}catch(e){}
 if(!saved||saved.day!==day||!Array.isArray(saved.keys)){
   return {day,keys:[],attempts:0,found:0,noRoute:0,errors:0,paidCalls:0,estimatedUsd:0};
 }
 return saved;
}
function pilot25LookupStatus(p){
 const key=flightRouteKey(p);
 if(!key)return '';
 const stats=route25PilotStats();
 const outcome=stats.results?.[key];
 if(outcome==='found')return 'Gratis rutekontroll: rute funnet';
 if(outcome==='not-found')return 'Gratis rutekontroll utført · ingen bekreftet rute';
 if(outcome==='error')return 'Gratis rutekontroll mislyktes';
 if(stats.keys.includes(key))return 'Gratis rutekontroll forsøkt';
 if(!Number.isFinite(ksuDistanceNm(p))||ksuDistanceNm(p)>25)return '';
 if(stats.attempts>=ROUTE25_PILOT_LIMIT_PER_DAY)return 'Gratis rutekontroll: dagsgrense nådd';
 if(p.flight&&!p.signalLost&&!cachedAircraftRoute(p))return 'Gratis rutekontroll: venter på oppslag';
 return '';
}
function persistRoute25Pilot(stats){
 try{localStorage.setItem(ROUTE25_PILOT_KEY,JSON.stringify(stats))}catch(e){}
}
function pilot25Candidate(p,stats){
 const key=flightRouteKey(p);
 return Boolean(key && !p.signalLost && Number.isFinite(ksuDistanceNm(p)) &&
   ksuDistanceNm(p)<=25 && !stats.keys.includes(key) &&
   !routeRequests.has(key) && !cachedAircraftRoute(p));
}
async function runFreeRoutePilot25(list,now=Date.now()){
 if(route25PilotBusy||now-route25PilotLastAt<ROUTE25_PILOT_GAP_MS)return;
 const stats=route25PilotStats(now);
 if(stats.attempts>=ROUTE25_PILOT_LIMIT_PER_DAY)return;
 const p=(list||[]).filter(p=>pilot25Candidate(p,stats))
   .sort((a,b)=>ksuDistanceNm(a)-ksuDistanceNm(b))[0];
 if(!p)return;
 const key=flightRouteKey(p);
 const callsign=String(p.flight||'').trim().toUpperCase();
 stats.keys.push(key);
 stats.attempts++;
 persistRoute25Pilot(stats); // reserve before request to avoid repeated tests on failure
 route25PilotBusy=true;
 route25PilotLastAt=now;
 routeRequests.add(key);
 routeAttempts.set(key,{scope:'pilot25',at:now});
 try{
   const u=new URL('https://flyradar-ksu.vidar-skoglund.workers.dev/route');
   u.searchParams.set('callsign',callsign); // no date prefix in callsign sent to provider
   u.searchParams.set('lat',String(p.lat));
   u.searchParams.set('lon',String(p.lon));
   if(Number.isFinite(Number(p.alt)))u.searchParams.set('alt',String(p.alt));
   u.searchParams.set('fa_scope','pilot25-free'); // Worker cannot charge FlightAware for this scope
   const resp=await fetch(u,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000)});
   if(!resp.ok)throw new Error('HTTP '+resp.status);
   const data=await resp.json();
   // Do not silently accept a future Worker deployment that permits paid pilot traffic.
   if(data?.diagnostics?.flightaware_attempted===true)throw new Error('Pilot paid fallback unexpectedly attempted');
   const candidate=data?.route||null;
   const route=routeText(candidate)!=='Rute ikke tilgjengelig'?candidate:null;
   p.routeLookupState=route?'found':'not-found';
   p.routeLookupSource=data?.source||'';
   p.routeLookupDiagnostics=data?.diagnostics||null;
   stats.results=stats.results||{};
   stats.results[key]=route?'found':'not-found';
   if(route){
     rememberAircraftRoute(p,route);
     p.routeData=route;
     p.route=routeText(route);
     stats.found++;
   }else{
     stats.noRoute++;
   }
   if(selected&&planeKey(selected)===planeKey(p)){
     // Keep the selection; update visible details without changing map focus.
     selected.routeData=p.routeData||null;
     selected.routeLookupState=p.routeLookupState;
     selected.routeLookupSource=p.routeLookupSource;
     selected.routeLookupDiagnostics=p.routeLookupDiagnostics;
     selected.route=p.route||'Rute ikke tilgjengelig';
     render(false);
   }
 }catch(e){
   stats.errors++;
   stats.results=stats.results||{};
   stats.results[key]='error';
   p.routeLookupState='error';
   console.warn('Gratis 25 NM rutetest feilet:',e);
 }finally{
   // Pilot never increments paidCalls or estimatedUsd; server owns real paid accounting.
   persistRoute25Pilot(stats);
   routeRequests.delete(key);
   route25PilotBusy=false;
 }
}
function mergeAircraft(primary,secondary,primaryName='adsb.fi',secondaryName='adsb.lol'){
  const byKey=new Map();
  const add=(a,source)=>{
    const key=(a.hex||a.r||a.flight||'').toString().trim().toLowerCase();
    if(!key)return;
    const copy={...a,_source:source};
    const old=byKey.get(key);
    if(!old){byKey.set(key,copy);return;}
    const age=x=>{const n=Number(x.seen_pos??x.seen);return Number.isFinite(n)&&n>=0?n:Infinity;};
    const best=age(copy)<age(old)?copy:old;
    const other=best===copy?old:copy;
    byKey.set(key,{...other,...best,_source:old._source+' + '+source});
  };
  primary.forEach(a=>add(a,primaryName));
  secondary.forEach(a=>add(a,secondaryName));
  return [...byKey.values()];
}
// Browser-side rescue for adsb.fi when the Cloudflare Worker is blocked.
let fiRescueLastAttempt=0,fiRescueLastSuccess=0,fiRescueAircraft=[];
let fiRescueRetryAfter=0,fiRescueError='',fiRescueDirectOk=false,fiRescueServer='';
const fiServers=[
  {name:'Flydataserver 1',url:'https://desktop-vtqabk8.tail5aa693.ts.net/aircraft',retry:0},
  {name:'Flydataserver 2',url:'https://desktop-h4q75hk.tail5aa693.ts.net/aircraft',retry:0}
];
async function rescueAdsbFi(s){
  const now=Date.now();
  if(now-fiRescueLastAttempt<5000)return now-fiRescueLastSuccess<5000?fiRescueAircraft:null;
  fiRescueLastAttempt=now;
  fiRescueDirectOk=false;
  const errors=[];
  for(const server of fiServers){
    if(Date.now()<server.retry){errors.push(server.name+': '+(server.lastError||'venter')+' (venter til '+new Date(server.retry).toLocaleTimeString('no-NO')+')');continue;}
    try{
      const response=await fetch(server.url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(8000)});
      if(!response.ok){server.retry=Date.now()+([400,401,403,404,429].includes(response.status)?(response.status===429?600000:300000):120000);throw new Error('HTTP '+response.status);}
      const data=await response.json();
      const aircraft=data.ac||data.aircraft;
      const age=Date.now()-Date.parse(data.updated);
      if(data.ok!==true||!Array.isArray(aircraft)||!Number.isFinite(age)||age>180000||age< -30000)throw new Error('Ugyldige eller gamle flydata');
      fiRescueAircraft=aircraft;
      fiRescueLastSuccess=Date.now();
      fiRescueServer=server.name;
      fiRescueError='';
      fiRescueRetryAfter=0;
      fiRescueDirectOk=true;
      server.retry=0;server.lastError='';
      return aircraft;
    }catch(error){
      if(server.retry<=Date.now())server.retry=Date.now()+120000;
      server.lastError=String(error?.message||error);
      errors.push(server.name+': '+server.lastError);
    }
  }
  fiRescueServer='';
  fiRescueError=errors.join(' / ');
  fiRescueRetryAfter=Math.min(...fiServers.map(x=>x.retry));
  return null;
}
async function fetchJson(url){
  try{
    const r=await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(!r.ok)throw new Error('HTTP '+r.status);
    return await r.json();
  }catch(e){
    const proxied='https://proxy.cors.dev/'+url;
    const r=await fetch(proxied,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(!r.ok)throw new Error('HTTP '+r.status);
    return await r.json();
  }
}
// EKSPRESSEN is the AIS-confirmed Trondheim fast ferry observed at KSU.
// Identify by unique MMSI first; the explicit name is a fallback for missing MMSI.
// Only observed 2026 route-800 vessels receive prominent map labels.
const FEATURED_FAST_FERRIES=Object.freeze({'258416000':'EKSPRESSEN','259604000':'FJORDPRINSESSEN'});
function featuredFastFerryName(v){
 const mmsi=String(v?.mmsi??'').trim();
 const name=String(v?.name??'').trim().toUpperCase();
 if(mmsi)return FEATURED_FAST_FERRIES[mmsi]||'';
 return Object.values(FEATURED_FAST_FERRIES).includes(name)?name:'';
}
function featuredFastFerry(v){return Boolean(featuredFastFerryName(v));}
// Sundbaten Angvik is identified by its verified AIS MMSI, not name alone.
function isSundbatenAngvik(v){return String(v?.mmsi??'').trim()==='257982900';}
// Scale a vessel's map symbol from its reported AIS length at close zoom.
// Estimated visual footprint only: AIS gives length, not an exact hull outline.
function vesselMapIconPixels(v,base,viewbox=32,shapeLength=26){
 if(map.getZoom()<10)return Math.max(10,Math.round(base*.45));
 if(map.getZoom()<12)return Math.max(16,Math.round(base*.75));
 const length=Number(v?.length),lat=Number(v?.lat);
 if(map.getZoom()<16||!Number.isFinite(length)||length<5||length>400||
    !Number.isFinite(lat)||Math.abs(lat)>85)return base;
 const metresPerPixel=156543.03392*Math.cos(lat*Math.PI/180)/Math.pow(2,map.getZoom());
 const visualPx=length/metresPerPixel;
 return Math.round(Math.max(base,Math.min(150,visualPx*viewbox/shapeLength)));
}
function vesselIcon(v){
  const localVessel=globalThis.KsuLocalVessels?.identify(v);
  const displayCategory=localVessel?.category||v?.category;
  const tr=vesselHeading(v);
  const selected=vesselKey(v)===selectedVesselTypeKey?' selected':'';
  const focused=selected?' is-focused':'';
  const fastFerryName=featuredFastFerryName(v);
  if(v?.ambulance?.name){
    const size=vesselMapIconPixels(v,35);
    const safe=String(v.ambulance.name).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const symbol='<svg viewBox="0 0 40 40" width="'+size+'" height="'+size+'" aria-hidden="true">'+
      '<path d="M20 3 L29 12 L29 29 L20 37 L11 29 L11 12 Z" fill="#facc15" stroke="#f8fafc" stroke-width="2.5"/>'+
      '<path d="M17 10 H23 V17 H30 V23 H23 V30 H17 V23 H10 V17 H17 Z" fill="#15803d"/>'+
      '</svg>';
    return L.divIcon({className:'vessel-wrap vessel-wrap-ambulance'+focused,
      html:'<div class="vessel-marker ambulance-vessel-marker'+selected+'" style="width:'+size+'px;height:'+size+'px;transform:rotate('+tr+'deg)">'+symbol+
        '</div><span class="vessel-focus-label">'+safe+'</span>',
      iconSize:[size,size],iconAnchor:[size/2,size/2]});
  }
  if(v?.rescue?.rs){
    const size=vesselMapIconPixels(v,36);
    const label=String(v.rescue.rs||'RS').replace(/[^A-Z0-9 ]/gi,'').slice(0,12);
    const symbol='<svg viewBox="0 0 40 40" width="'+size+'" height="'+size+'" aria-hidden="true">'+
      '<path d="M20 3 L28 13 L28 29 L20 37 L12 29 L12 13 Z" fill="#f8fafc" stroke="#df2935" stroke-width="3"/>'+
      '<path d="M17 11 H23 V17 H29 V23 H23 V29 H17 V23 H11 V17 H17 Z" fill="#dc2626"/>'+
      '</svg>';
    return L.divIcon({className:'vessel-wrap vessel-wrap-rescue'+focused,
      html:'<div class="vessel-marker rescue-vessel-marker'+selected+'" style="width:'+size+'px;height:'+size+'px;transform:rotate('+tr+'deg)">'+symbol+
        '</div><span class="vessel-focus-label">Redningsskøyte '+label+'</span>',
      iconSize:[size,size],iconAnchor:[size/2,size/2]});
  }
  if(displayCategory==='losbat'){
    const size=vesselMapIconPixels(v,36);
    const label=escapeVesselText(v.name||'Losbåt');
    const symbol='<svg viewBox="0 0 40 40" width="'+size+'" height="'+size+'" aria-hidden="true">'+
      '<path d="M20 3 L29 15 L28 29 L20 37 L12 29 L11 15 Z" fill="#f8fafc" stroke="#a78bfa" stroke-width="3"/>'+
      '<path d="M16 9 H24 V25 H16 Z" fill="#6d28d9"/>'+
      '<path d="M12 27 H28 L20 34 Z" fill="#6d28d9"/>'+
      '</svg>';
    return L.divIcon({className:'vessel-wrap vessel-wrap-pilot'+focused,
      html:'<div class="vessel-marker pilot-vessel-marker'+selected+'" style="width:'+size+'px;height:'+size+'px;transform:rotate('+tr+'deg)">'+symbol+
        '</div><span class="vessel-priority-label">Los · '+label+'</span>',
      iconSize:[size,size],iconAnchor:[size/2,size/2]});
  }
  // Keep fast ferries and coastal ships visibly distinct even at zero speed.
  if(displayCategory==='hurtigbat'||displayCategory==='mulig_hurtigbat'){
    const size=vesselMapIconPixels(v,36);
    const label=escapeVesselText(v.name||'Hurtigbåt');
    const symbol='<svg viewBox="0 0 40 40" width="'+size+'" height="'+size+'" aria-hidden="true">'+
      '<path d="M20 2 L31 16 L29 29 L20 37 L11 29 L9 16 Z" fill="#22d3ee" stroke="#f0fdff" stroke-width="2.5"/>'+
      '<path d="M20 11 L26 22 L24 29 H16 L14 22 Z" fill="#164e63"/>'+
      '</svg>';
    return L.divIcon({className:'vessel-wrap vessel-wrap-fast-priority'+focused,
      html:'<div class="vessel-marker fast-priority-marker'+selected+'" style="width:'+size+'px;height:'+size+'px;transform:rotate('+tr+'deg)">'+symbol+
        '</div><span class="vessel-priority-label">'+label+'</span>',
      iconSize:[size,size],iconAnchor:[size/2,size/2]});
  }
  if(displayCategory==='hurtigrute'){
    const size=vesselMapIconPixels(v,38);
    const label=escapeVesselText(v.name||'Hurtigruten/Havila');
    const symbol='<svg viewBox="0 0 40 40" width="'+size+'" height="'+size+'" aria-hidden="true">'+
      '<path d="M20 2 L28 12 L31 29 L20 37 L9 29 L12 12 Z" fill="#fbbf24" stroke="#fef3c7" stroke-width="2.5"/>'+
      '<path d="M14 16 H26 V29 H14 Z" fill="#334155"/><path d="M17 8 H23 V16 H17 Z" fill="#fde68a"/>'+
      '</svg>';
    return L.divIcon({className:'vessel-wrap vessel-wrap-coastal-priority'+focused,
      html:'<div class="vessel-marker coastal-priority-marker'+selected+'" style="width:'+size+'px;height:'+size+'px;transform:rotate('+tr+'deg)">'+symbol+
        '</div><span class="vessel-priority-label">'+label+'</span>',
      iconSize:[size,size],iconAnchor:[size/2,size/2]});
  }
  if(['slepebat','fiskefartoy','lokalferge','servicefartoy'].includes(displayCategory)){
    // Secondary classes stay compact to avoid cluttering dense harbour views.
    const style={
      slepebat:{fill:'#31547a',edge:'#93c5fd',text:'Slepebåt'},
      fiskefartoy:{fill:'#166534',edge:'#86efac',text:'Fiskefartøy'},
      lokalferge:{fill:'#2563eb',edge:'#bfdbfe',text:'Lokalferge'},
      servicefartoy:{fill:'#b45309',edge:'#fde68a',text:'Servicefartøy'}
    }[displayCategory];
    const size=vesselMapIconPixels(v,29);
    const name=escapeVesselText(v.name||localVessel?.name||style.text);
    const showName=map.getZoom()>=14;
    const symbol='<svg viewBox="0 0 40 40" width="'+size+'" height="'+size+'" aria-hidden="true">'+
      '<path d="M20 3 L28 14 L29 28 L20 36 L11 28 L12 14 Z" fill="'+style.fill+'" stroke="'+style.edge+'" stroke-width="3"/>'+
      '<path d="M15 15 H25 V26 H15 Z" fill="#eaf4ff" fill-opacity=".9"/>'+
      '</svg>';
    return L.divIcon({className:'vessel-wrap vessel-wrap-secondary vessel-wrap-'+displayCategory+focused,
      html:'<div class="vessel-marker vessel-secondary-marker'+selected+'" style="width:'+size+'px;height:'+size+'px;transform:rotate('+tr+'deg)">'+symbol+
        '</div><span class="vessel-secondary-label'+(showName?' is-visible':'')+'">'+name+'</span>',
      iconSize:[size,size],iconAnchor:[size/2,size/2]});
  }
  if(slowHarborVessel(v)){
    const size=vesselMapIconPixels(v,24);
    const ship=`<svg viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M16 3 L22 11 L22 24 L16 29 L10 24 L10 11 Z" fill="#b6c4cf" stroke="#344c5b" stroke-width="2"/><path d="M13 12 H19 V23 H13 Z" fill="#6c8694"/></svg>`;
    return L.divIcon({
      className:'vessel-wrap vessel-wrap-stationary',
      html:`<div class="vessel-marker slow-vessel-marker" style="width:${size}px;height:${size}px;transform:rotate(${tr}deg)">${ship}</div>`,
      iconSize:[size,size],iconAnchor:[size/2,size/2]
    });
  }
  if(isSundbatenAngvik(v)){
    const size=vesselMapIconPixels(v,34,40,26);
    const ship=`<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M7 15 H33 L29 28 Q20 33 11 28 Z" fill="#f5b942" stroke="#fff6d7" stroke-width="1.7"/><path d="M12 11 H28 V18 H12 Z" fill="#ffdf90" stroke="#fff6d7" stroke-width="1.2"/><path d="M15 13 H19 V17 H15 Z M21 13 H25 V17 H21 Z" fill="#704719"/><path d="M19 7 H21 V11 H19 Z" fill="#fff6d7"/></svg>`;
    return L.divIcon({
      className:'vessel-wrap vessel-wrap-sundbat',
      html:`<div class="vessel-marker sundbat-marker${selected}" style="width:${size}px;height:${size}px;transform:rotate(0deg)">${ship}</div><span class="sundbat-label">Sundbåten</span>`,
      iconSize:[size,size],iconAnchor:[size/2,size/2]
    });
  }
  if(fastFerryName){
    // The vessel rotates with its AIS heading; the name remains horizontal.
    const ship='<svg viewBox="0 0 52 52" width="30" height="30" aria-hidden="true" focusable="false"><path d="M26 3 L37 19 L35 37 L26 46 L17 37 L15 19 Z" fill="#00bcd4" stroke="#fff" stroke-width="2.7" stroke-linejoin="round"/><path d="M26 14 L31 24 L29 34 L23 34 L21 24 Z" fill="#083149" stroke="#e8fcff" stroke-width="1.3"/><path d="M26 4 V13" stroke="#e8fcff" stroke-width="2"/></svg>';
    return L.divIcon({
      className:'vessel-wrap vessel-wrap-featured'+focused,
      html:`<div class="vessel-marker fast-ferry${selected}" style="transform:rotate(${tr}deg)">${ship}</div><span class="fast-ferry-label">${fastFerryName}</span>`,
      iconSize:[40,40],iconAnchor:[20,20]
    });
  }
  if(displayCategory==='hurtigrute'){
    // The AIS feed groups Hurtigruten and Havila under this category.
    // Use the observed AIS name; escape it before putting it in the marker HTML.
    const name=String(v.name||('MMSI '+(v.mmsi||'ukjent'))).trim();
    const label=name.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const ship='<svg viewBox="0 0 52 52" width="33" height="33" aria-hidden="true" focusable="false"><path d="M26 2 L34 13 L38 35 L26 47 L14 35 L18 13 Z" fill="#f7b955" stroke="#fff2cf" stroke-width="2.4" stroke-linejoin="round"/><path d="M20 17 H32 L34 31 H18 Z" fill="#36465b" stroke="#fff2cf" stroke-width="1.4"/><path d="M23 8 H29 V15 H23 Z" fill="#ffe2aa"/></svg>';
    return L.divIcon({
      className:'vessel-wrap vessel-wrap-featured vessel-wrap-coastal'+focused,
      html:`<div class="vessel-marker coastal-ship${selected}" style="transform:rotate(${tr}deg)">${ship}</div><span class="coastal-ship-label">${label}</span>`,
      iconSize:[40,40],iconAnchor:[20,20]
    });
  }
  // AIS vessel type provides a genuine category; unknown types remain generic.
  const type=Number(v?.shipType);
  const kind=type>=40&&type<=49?'fast':
    type>=60&&type<=69?'passenger':'standard';
  // All shapes point north, as AIS heading rotates the complete marker.
  const hull=kind==='fast'
    ? '<path class="hull" d="M16 1 L22.5 12.2 L22.4 23.5 L16 30 L9.6 23.5 L9.5 12.2 Z"/><path class="cabin" d="M16 7 L20 15 L19.3 23 H12.7 L12 15 Z"/><path class="bow" d="M16 3 L18 8 L14 8 Z"/>'
    :kind==='passenger'
    ? '<path class="hull" d="M16 1.5 L23 9.5 L23.5 24.5 L20 30 H12 L8.5 24.5 L9 9.5 Z"/><rect class="cabin" x="11.8" y="12" width="8.4" height="12" rx="1.7"/><path class="bow" d="M13 9 L16 5.3 L19 9 Z"/>'
    : '<path class="hull" d="M16 1 L22 10 L22 23.5 L19.2 29 H12.8 L10 23.5 L10 10 Z"/><path class="cabin" d="M12.5 13 H19.5 V23 H12.5 Z"/><path class="bow" d="M13.4 10 L16 6 L18.6 10 Z"/>';
  const size=vesselMapIconPixels(v,32);
  const ship='<svg class="vessel-shape" viewBox="0 0 32 32" width="'+size+'" height="'+size+'" aria-hidden="true" focusable="false">'+hull+'</svg>';
  const rawName=String(v?.name||('MMSI '+(v?.mmsi||'ukjent'))).trim();
  const safeName=rawName.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  return L.divIcon({
    className:'vessel-wrap vessel-wrap-'+kind+focused,
    html:`<div class="vessel-marker${selected}" style="width:${size}px;height:${size}px;transform:rotate(${tr}deg)">${ship}</div><span class="vessel-focus-label" aria-hidden="true">${safeName}</span>`,
    iconSize:[size,size],iconAnchor:[size/2,size/2]
  });
}
function vesselKind(v){
  const localVessel=globalThis.KsuLocalVessels?.identify(v);
  if(localVessel)return localVessel.label;
  const t=Number(v.shipType);
  if(t>=40&&t<=49)return 'Hurtiggående passasjerfartøy';
  if(t>=60&&t<=69)return 'Passasjerskip';
  return 'Skip';
}
// Rotate through nearby AIS vessels and show a live information popup.
let vesselFocusMmsi='',vesselFocusChangedAt=0,vesselLastFocusAt=0;
const vesselMarkers=new Map();
const vesselAnimation=new Map();
// Interpolate only between received AIS fixes, without predicting future positions.
const VESSEL_TWEEN_MS=20000;
function vesselMotionFrame(now=Date.now()){
 for(const [key,entry] of vesselAnimation){
  const marker=vesselMarkers.get(key);
  if(!marker){vesselAnimation.delete(key);continue;}
  const fraction=Math.min(1,Math.max(0,(now-entry.started)/entry.duration));
  // Constant movement between received fixes avoids acceleration at every poll.
  const lat=entry.from.lat+(entry.to.lat-entry.from.lat)*fraction;
  const lon=entry.from.lon+(entry.to.lon-entry.from.lon)*fraction;
  marker.setLatLng([lat,lon]);
  const turn=((entry.to.heading-entry.from.heading+540)%360)-180;
  const t=fraction*fraction*(3-2*fraction);
  const angle=(entry.from.heading+turn*t+360)%360;
  paintVesselHeading(marker,key,angle);
  if(fraction>=1)vesselAnimation.delete(key);
 }
}
function paintVesselHeading(marker,key,angle){
 marker._ksuVesselHeading=angle;
 const icon=marker.getElement()?.querySelector('.vessel-marker');
 // Sundbaten symbol stays north-up; only its AIS position moves.
 if(icon)icon.style.transform='rotate('+(key==='257982900'?0:angle)+'deg)';
}
function vesselHeading(v){
 const heading=v.heading==null||v.heading===''?NaN:Number(v.heading);
 const course=v.course==null||v.course===''?NaN:Number(v.course);
 const h=Number.isFinite(heading)&&heading>=0&&heading<360?heading:course;
 return Number.isFinite(h)&&h>=0&&h<360?h:0;
}
function vesselMotionFixAge(v,now){
 const raw=String(v.msgtime??'').trim().replace(' ','T');
 if(!raw)return null;
 const time=Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw:raw+'Z');
 return Number.isFinite(time)?now-time:null;
}
function scheduleVesselMotion(marker,key,v,now=Date.now()){
 if(v.lat==null||v.lon==null||v.lat===''||v.lon==='')return;
 const position=marker.getLatLng();
 const target={lat:Number(v.lat),lon:Number(v.lon),heading:vesselHeading(v)};
 if(!Number.isFinite(target.lat)||!Number.isFinite(target.lon))return;
 const previous=vesselAnimation.get(key);
 const speed=v.speed==null||v.speed===''?NaN:Number(v.speed);
 const age=vesselMotionFixAge(v,now);
 const stale=age!==null&&(age>120000||age< -60000);
 const snap=()=>{
  marker.setLatLng([target.lat,target.lon]);vesselAnimation.delete(key);
  paintVesselHeading(marker,key,target.heading);
 };
 // A stop at the same coordinates must cancel an animation, even on a duplicate fix.
 if(stale||!Number.isFinite(speed)||speed<0.5){snap();return;}
 // Re-rendering the same received fix must not restart an ongoing transition.
 if(previous&&previous.to.lat===target.lat&&previous.to.lon===target.lon&&previous.to.heading===target.heading){
  if(Number.isFinite(marker._ksuVesselHeading))paintVesselHeading(marker,key,marker._ksuVesselHeading);
  return;
 }
 const oldHeading=Number.isFinite(marker._ksuVesselHeading)?marker._ksuVesselHeading:target.heading;
 const from={lat:position.lat,lon:position.lng,heading:oldHeading};
 const distance=nm(dist(from.lat,from.lon,target.lat,target.lon));
 // Small corrections and implausibly large jumps are not animated.
 if(distance<0.002||distance>1.5){snap();return;}
 vesselAnimation.set(key,{from,to:target,started:now,duration:VESSEL_TWEEN_MS});
}
function settleVesselMotion(){
 // On source failure, show the last confirmed AIS fix and do not restart the tween on zoom.
 for(const [key,entry] of vesselAnimation){
  const marker=vesselMarkers.get(key);
  if(!marker)continue;
  marker.setLatLng([entry.to.lat,entry.to.lon]);
  paintVesselHeading(marker,key,entry.to.heading);
 }
 vesselAnimation.clear();
}

const VESSEL_HARBOR_CENTER=[63.1115,7.7600];
const VESSEL_HARBOR_CORE_NM=2.2;
const VESSEL_HARBOR_APPROACH_NM=6.0;
const vesselMotionHistory=new Map();
let sharedVesselTrails={};
let sharedVesselTrailsAt=0;
const SHARED_VESSEL_TRAILS_URL='https://flyradar-ksu.vidar-skoglund.workers.dev/vessel-trails';
async function updateSharedVesselTrails(){
 try{
  const response=await fetch(SHARED_VESSEL_TRAILS_URL,{cache:'no-store',signal:AbortSignal.timeout(11000)});
  if(!response.ok)throw new Error('HTTP '+response.status);
  const json=await response.json();
  if(!json?.ok||!json.tracks||typeof json.tracks!=='object')throw new Error('Ugyldige spor');
  sharedVesselTrails=json.tracks;
  sharedVesselTrailsAt=Date.now();
  renderVesselGuides();
 }catch(error){
  if(Date.now()-sharedVesselTrailsAt>120000)sharedVesselTrails={};
 }
}
let sharedHarbourStays={};
let sharedHarbourHistory=[];
let sharedHarbourCheckedAt=0;
const HARBOUR_STAYS_URL='https://flyradar-ksu.vidar-skoglund.workers.dev/harbour-stays';
// Approximate quay locations from published harbour maps; display only, no stay reset.
const DISPLAY_QUAYS=[
 {name:'Storkaia',lat:63.108722,lon:7.731891,radiusM:180},
 {name:'Storkaia',lat:63.11035,lon:7.7325,radiusM:125},
 {name:'Storkaia',lat:63.1078,lon:7.7305,radiusM:100},
 {name:'Devoldholmen',lat:63.114088,lon:7.737326,radiusM:130},
 {name:'Nordlandskaia',lat:63.106667,lon:7.74,radiusM:100}
];
function estimatedQuay(v){
 const lat=Number(v?.lat),lon=Number(v?.lon);
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||v.speed==null||v.speed===''||Number(v.speed)>0.5)return null;
 return DISPLAY_QUAYS.map(q=>({...q,d:Math.hypot((lat-q.lat)*111195,(lon-q.lon)*111195*Math.cos(lat*Math.PI/180))})).filter(q=>q.d<=q.radiusM).sort((a,b)=>a.d-b.d)[0]?.name||null;
}
function sharedHarbourStay(v){
 const id=String(v?.mmsi||'').trim();
 const item=sharedHarbourStays[id];
 if(!item||Date.now()-sharedHarbourCheckedAt>5*60000)return null;
 const quay=item.kind==='harbor'?estimatedQuay(v):null;
 return quay?{...item,area:quay,kind:'quay'}:item;
}
function sharedHarbourStayLabel(item){
 if(!item)return '';
 const first=Date.parse(item.first_observed_at);
 if(!Number.isFinite(first))return '';
 const mins=Math.max(0,Math.floor((Date.now()-first)/60000));
 const duration=(mins>=1440?Math.floor(mins/1440)+' d ':'')+
   (mins>=60?Math.floor((mins%1440)/60)+' t ':'')+(mins%60)+' min';
 return 'Oppholdstid: '+duration+(item.kind==='quay'?' · Ved '+item.area:'');
}
async function updateSharedHarbourStays(){
 try{
  const response=await fetch(HARBOUR_STAYS_URL,{cache:'no-store',signal:AbortSignal.timeout(11000)});
  if(!response.ok)throw new Error('HTTP '+response.status);
  const json=await response.json();
  if(!json?.ok||!json.active||typeof json.active!=='object')throw new Error('Ugyldig status');
  sharedHarbourStays=json.active;
  sharedHarbourHistory=Array.isArray(json.history)?json.history:[];
  sharedHarbourCheckedAt=Date.now();
  if(selectedVesselTypeKey)updateTypeCard(selected);
 }catch(error){
  // Do not extend stale periods on the client when central AIS data is unavailable.
  if(Date.now()-sharedHarbourCheckedAt>5*60000)sharedHarbourStays={};
 }
}
const VESSEL_TRACK_KEEP_MS=30*60*1000;
const VESSEL_TRACK_MAX_FIXES=120;
const VESSEL_TRACK_STORAGE_KEY='trafikkradar-vessel-trails-v1';
const VESSEL_TRACK_MAX_VESSELS=100;
function validVesselTrackFix(p,now=Date.now(),keepMs=VESSEL_TRACK_KEEP_MS){
  return p && Number.isFinite(p.lat) && Math.abs(p.lat)<=90 &&
    Number.isFinite(p.lon) && Math.abs(p.lon)<=180 &&
    Number.isFinite(p.at) && p.at<=now+10000 && now-p.at<=keepMs;
}
function loadStoredVesselTracks(){
  try{
    const saved=JSON.parse(localStorage.getItem(VESSEL_TRACK_STORAGE_KEY)||'[]');
    if(!Array.isArray(saved))return;
    const now=Date.now();
    for(const row of saved.slice(0,VESSEL_TRACK_MAX_VESSELS)){
      if(!row||typeof row.key!=='string'||row.key.length>80||!Array.isArray(row.fixes))continue;
      const fixes=row.fixes.map(p=>({lat:Number(p.lat),lon:Number(p.lon),at:Number(p.at)}))
        .filter(p=>validVesselTrackFix(p,now)).sort((a,b)=>a.at-b.at).slice(-VESSEL_TRACK_MAX_FIXES);
      if(!fixes.length)continue;
      const last=fixes[fixes.length-1];
      vesselMotionHistory.set(row.key,{
        lat:last.lat,lon:last.lon,at:last.at,
        distance:nm(dist(last.lat,last.lon,VESSEL_HARBOR_CENTER[0],VESSEL_HARBOR_CENTER[1])),
        trend:'ukjent',observed:0,moving:false,fixes
      });
    }
  }catch(e){console.warn('Kunne ikke hente lagrede AIS-spor:',e);}
}
function persistVesselTracks(){
  try{
    const now=Date.now();
    const saved=[...vesselMotionHistory].map(([key,row])=>({
      key,fixes:(row.fixes||[]).filter(p=>validVesselTrackFix(p,now)).slice(-VESSEL_TRACK_MAX_FIXES)
    })).filter(row=>row.fixes.length).slice(-VESSEL_TRACK_MAX_VESSELS);
    localStorage.setItem(VESSEL_TRACK_STORAGE_KEY,JSON.stringify(saved));
  }catch(e){console.warn('Kunne ikke lagre AIS-spor:',e);}
}
loadStoredVesselTracks();
// Confirm departures with fresh AIS fixes after five minutes of recorded rest.
const HARBOUR_REST_MS=300000,HARBOUR_EVENT_MS=90000,HARBOUR_FOCUS_MS=45000;
const harbourRestStates=new Map(),harbourRecentAlerts=new Map();
let harbourMovementEvent=null;
function observeHarbourDepartures(items,now=Date.now()){
 for(const v of items||[]){
  const key=vesselKey(v),lat=Number(v.lat),lon=Number(v.lon);
  const speed=v.speed==null||v.speed===''?NaN:Number(v.speed);
  if(!key||!Number.isFinite(lat)||!Number.isFinite(lon)||!Number.isFinite(speed))continue;
  if(nm(dist(lat,lon,...VESSEL_HARBOR_CENTER))>VESSEL_HARBOR_CORE_NM){
   harbourRestStates.delete(key);continue;
  }
  const raw=String(v.msgtime||'').trim().replace(' ','T');
  const timestamp=Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw:raw+'Z');
  if(!Number.isFinite(timestamp)||now-timestamp>120000||timestamp>now+120000)continue;
  let state=harbourRestStates.get(key);
  if(!state){
   harbourRestStates.set(key,{restSince:speed<0.5?now:0,restPos:[lat,lon],
      lastFixAt:timestamp,departures:0,lastLat:lat,lastLon:lon});
   continue;
  }
  if(timestamp<=state.lastFixAt)continue;
  const moved=nm(dist(lat,lon,state.lastLat,state.lastLon));
  state.lastFixAt=timestamp;state.lastLat=lat;state.lastLon=lon;
  if(speed<0.5){
   if(!state.restSince||nm(dist(lat,lon,...state.restPos))>0.04){
    state.restSince=now;state.restPos=[lat,lon];
   }
   state.departures=0;
  }else if(speed>=1.5&&state.restSince&&now-state.restSince>=HARBOUR_REST_MS&&
    nm(dist(lat,lon,...state.restPos))>=0.035&&moved>=0.01){
   state.departures++;
   if(state.departures>=2&&now-(harbourRecentAlerts.get(key)||0)>900000){
    harbourRecentAlerts.set(key,now);
    harbourMovementEvent={key,name:String(v.name||'Fartøy').slice(0,65),
      at:now,expires:now+HARBOUR_EVENT_MS,focusUntil:now+HARBOUR_FOCUS_MS};
    state.restSince=0;state.departures=0;
   }
  }else if(speed>=1.5){state.departures=0;}
 }
 for(const [key,state] of harbourRestStates)if(now-state.lastFixAt>1800000)harbourRestStates.delete(key);
 for(const [key,at] of harbourRecentAlerts)if(now-at>900000)harbourRecentAlerts.delete(key);
}
function updateVesselMotionHistory(items){
  const now=Date.now(), seen=new Set();
  for(const v of items||[]){
    const key=vesselKey(v),lat=Number(v.lat),lon=Number(v.lon);
    if(!key||!Number.isFinite(lat)||!Number.isFinite(lon))continue;
    seen.add(key);
    const previous=vesselMotionHistory.get(key);
    const distance=nm(dist(lat,lon,VESSEL_HARBOR_CENTER[0],VESSEL_HARBOR_CENTER[1]));
    const movement=previous?nm(dist(lat,lon,previous.lat,previous.lon)):0;
    const elapsed=previous?(now-previous.at)/1000:0;
    // Require a new AIS position, not repeated polling of the same fix.
    const newFix=Boolean(previous&&elapsed>=10&&movement>=0.015);
    const change=previous?previous.distance-distance:0;
    const trend=newFix&&Math.abs(change)>=0.035?(change>0?'inn':'ut'):(previous?.trend||'ukjent');
    let fixes=Array.isArray(previous?.fixes)?previous.fixes.filter(p=>validVesselTrackFix(p,now)):[];
    const lastFix=fixes[fixes.length-1];
    const fixDistance=lastFix?nm(dist(lat,lon,lastFix.lat,lastFix.lon)):0;
    // Avoid drawing a line across missing AIS coverage or improbable jumps.
    if(lastFix && fixDistance>1.5)fixes=[];
    if(!fixes.length || (newFix && fixDistance>=0.015))fixes.push({lat,lon,at:now});
    vesselMotionHistory.set(key,{lat,lon,at:newFix||!previous?now:previous.at,
      distance,trend,observed:newFix?(previous?.observed||0)+1:(previous?.observed||0),
      moving:newFix,previousDistance:previous?.distance??distance,
      fixes:fixes.slice(-VESSEL_TRACK_MAX_FIXES)});
  }
  for(const [key,row] of vesselMotionHistory){
    if(!seen.has(key) && now-row.at>VESSEL_TRACK_KEEP_MS)vesselMotionHistory.delete(key);
  }
  persistVesselTracks();
}
// Frequent local ferry movements are useful on the map but not a reason
// to repeatedly take focus from less routine traffic.
function routineLocalFerry(v){
 if(v?.category==='lokalferge'||isSundbatenAngvik(v))return true;
 const mmsi=String(v?.mmsi||'').trim(),imo=String(v?.imo||'').trim();
 const name=String(v?.name||'').trim().toUpperCase();
 return mmsi==='257087420'||imo==='9855393'||name==='TUSTNA';
}
function movingHarborVessel(v){
  if(routineLocalFerry(v)&&Number(v.speed)<2)return null;
  const key=vesselKey(v),row=vesselMotionHistory.get(key);
  const lat=Number(v.lat),lon=Number(v.lon),speed=Number(v.speed);
  if(!key||!row||!Number.isFinite(lat)||!Number.isFinite(lon)||
    !Number.isFinite(speed)||speed<1.5)return null;
  const d=nm(dist(lat,lon,VESSEL_HARBOR_CENTER[0],VESSEL_HARBOR_CENTER[1]));
  if(d>VESSEL_HARBOR_APPROACH_NM)return null;
  // An observed position change in the recent AIS fixes is required:
  // nonmoving or stale AIS targets never claim automatic map focus.
  if(row.observed<1||Date.now()-row.at>100*1000)return null;
  // For a second repeated snapshot retain focus only briefly, while AIS can be delayed.
  const inHarbor=d<=VESSEL_HARBOR_CORE_NM;
  const entering=row.trend==='inn'&&d>VESSEL_HARBOR_CORE_NM;
  const exiting=row.trend==='ut'&&d>VESSEL_HARBOR_CORE_NM;
  return {key,d,lat,lon,speed,inHarbor,entering,exiting,
    rank:v.category==='hurtigbat'||v.category==='mulig_hurtigbat'?1.1:(inHarbor?2.8:(entering||exiting?2.65:2.25))};
}

const escapeVesselText=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function vesselKey(v){return String(v.mmsi||v.name||'').trim();}
function compactHarbourVessel(v){
 const speed=v?.speed==null||v.speed===''?NaN:Number(v.speed);
 return Number.isFinite(speed)&&speed>=0&&speed<=0.5&&slowHarborVessel(v);
}
function compactStayMarkup(v){
 const stay=sharedHarbourStay(v);
 const main=stay?sharedHarbourStayLabel(stay):'Ligger stille · oppholdstid beregnes';
 return '<div class="vessel-compact-stay" data-compact-stay>'+
  escapeVesselText(main)+'</div>';
}
function vesselDetail(v){
 const name=v.name||('MMSI '+(v.mmsi||'ukjent'));
 const category=globalThis.KsuLocalVessels?.identify(v)?.label||(v?.category==='slepebat'?'Slepebåt':v?.category==='fiskefartoy'?'Fiskefartøy':v?.category==='lokalferge'?'Lokalferge':v?.category==='losbat'?'Losbåt':v?.ambulance?.name?'Ambulansebåt':v?.rescue?.rs?'Redningsskøyte '+v.rescue.rs:v.category==='hurtigrute'?'Hurtigruten/Havila':v.category==='hurtigbat'?'Hurtigbåt':v.category==='mulig_hurtigbat'?'Mulig hurtigbåt':vesselKind(v));
 const stationary=compactHarbourVessel(v);
 const technical=[
  ['MMSI',v.mmsi],['Fart',Number.isFinite(Number(v.speed))?Number(v.speed).toFixed(1)+' knop':''],
  ['Kurs',Number.isFinite(Number(v.course))?Math.round(Number(v.course))+'°':''],
  ['Avstand KSU',Number.isFinite(Number(v.distanceNm))?Number(v.distanceNm).toFixed(1)+' NM':'']
 ];
 const regular=[
  ...(sharedHarbourStay(v)?[['Observert opphold',sharedHarbourStayLabel(sharedHarbourStay(v))]]:[]),
  ['Type',category],...technical,['Destinasjon',v.destination],['Siste AIS-posisjon',formatAisTime(v.msgtime)]
 ];
 const lines=fields=>fields.filter(([,value])=>value!==''&&value!=null)
  .map(([key,value])=>'<div><strong>'+escapeVesselText(key)+':</strong> '+escapeVesselText(value)+'</div>').join('');
 return '<div style="min-width:190px"><b>'+escapeVesselText(name)+'</b>'+
  (stationary?
   '<div><strong>Ligger stille · '+escapeVesselText(category)+'</strong></div>'+
   compactStayMarkup(v)+
   lines([['Siste AIS-posisjon',formatAisTime(v.msgtime)]])+
   '<details class="vessel-compact-details"><summary>Flere detaljer</summary>'+
   lines(technical.concat([['Destinasjon',v.destination]]))+'</details>'
  :lines(regular))+
  '<small>AIS · Kystverket</small>'+
  '<div class="vessel-popup-photo-slot" data-vessel-photo-key="'+escapeVesselText(vesselKey(v))+'">'+
  '<small>Søker etter fartøyfoto…</small></div></div>';
}

const AIRCRAFT_TYPE_INFO={
 A319:['Airbus A319','Tomotors passasjerfly','jet'],
 A20N:['Airbus A320neo','Tomotors passasjerfly','jet'],
 A320:['Airbus A320','Tomotors passasjerfly','jet'],
 B738:['Boeing 737-800','Tomotors passasjerfly','jet'],
 B38M:['Boeing 737 MAX 8','Tomotors passasjerfly','jet'],
 DH8D:['De Havilland Dash 8 Q400','Turboprop regionalfly','prop'],
 DH8C:['De Havilland Dash 8-300','Turboprop regionalfly','prop'],
 DH8A:['De Havilland Dash 8-100','Turboprop regionalfly','prop'],
 S92:['Sikorsky S-92','Transport- og offshorehelikopter','heli'],
 GLF5:['Gulfstream V','Forretningsfly / langdistansejet','jet'],
 GLF6:['Gulfstream G650','Forretningsfly / langdistansejet','jet'],
 C130:['Lockheed C-130 Hercules','Transportfly','prop'],
 C30J:['Lockheed KC-130J Hercules','Militært transport- og tankfly','prop'],
 P8:['Boeing P-8 Poseidon','Maritimt patruljefly','jet'],
 AW10:['AgustaWestland AW101','Helikopter for redning og transport','heli'],
 E190:['Embraer E190','Regionalt jetfly','jet'],
 E195:['Embraer ERJ-190-200 (E195)','Regionalt jetfly','jet'],
 E290:['Embraer E190-E2 / ERJ-190-300','Regionalt jetfly','jet']
};

const AIRCRAFT_REG_PHOTOS={
 'SE-RSI':{file:'SE-RSI Embraer 195 SAS ARN 01.jpg',credit:'Bene Riobó',license:'Lisens på bildesiden',exact:true}
};
const AIRCRAFT_TYPE_PHOTOS={
 E195:{file:'SE-RSK Embraer E195LR SAS.jpg',credit:'Marius Vassnes',license:'CC BY-SA 4.0',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/'},
 DH8D:{file:'Widerøe LN-WDE Q400.jpg',credit:'Alasdair McLellan',license:'CC BY-SA 3.0',licenseUrl:'https://creativecommons.org/licenses/by-sa/3.0/'},
 DH8A:{file:'Widerøe - LN-WIM - De Havilland Canada DHC-8-100 Dash 8 8Q - Oslo Gardermoen Airport.jpg',credit:'Mitchul Hope',license:'Se Commons'},
 A20N:{file:'G-UJEC A320neo, easyJet, Palma de Mallorca 09-05-26.jpg',credit:'Duncan Kirk',license:'CC BY 4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/'},
 A320:{file:'EasyJet Airbus A320.jpg',credit:'RubenVanKuik',license:'CC BY 4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/'},
 E290:{file:'Embraer E190-E2 (ERJ190-300) ‘LN-WEA’ Widerøe (49502451571).jpg',credit:'Alan Wilson',license:'CC BY-SA 2.0',licenseUrl:'https://creativecommons.org/licenses/by-sa/2.0/'}
};
function aircraftPhotoMarkup(p,illustration){
 const code=String(p?.type||'').trim().toUpperCase();
 const reg=String(p?.reg||'').trim().toUpperCase();
 const photo=AIRCRAFT_REG_PHOTOS[reg]||AIRCRAFT_TYPE_PHOTOS[code];
 if(!photo)return illustration;
 const filename=encodeURIComponent(photo.file.replace(/ /g,'_'));
 const source='https://commons.wikimedia.org/wiki/File:'+filename;
 const src='https://commons.wikimedia.org/wiki/Special:FilePath/'+filename+'?width=640';
 return '<div class="type-photo-wrap" style="height:92px;max-height:92px;min-height:0;overflow:hidden;contain:layout paint;">'+
  '<img class="type-photo" style="display:block;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;" src="'+src+'" alt="'+(photo.exact?'Fotografi av fly '+escapeVesselText(reg):'Fotografi av flytypen '+escapeVesselText(code))+'" loading="lazy" decoding="async" '+
  'onerror="this.hidden=true;this.nextElementSibling.hidden=false">'+
  '<div class="type-photo-fallback" hidden>'+illustration+'</div></div>'+
  '<small class="type-credit">Foto: <a href="'+source+'" target="_blank" rel="noopener noreferrer">'+escapeVesselText(photo.credit)+'</a> · '+(photo.licenseUrl?'<a href="'+photo.licenseUrl+'" target="_blank" rel="noopener noreferrer">'+escapeVesselText(photo.license)+'</a>':escapeVesselText(photo.license))+' · Wikimedia Commons</small>';
}
let selectedVesselTypeKey='',manualVesselSelectionUntil=0,manualAircraftKey='';
const VESSEL_DETAIL_HOLD_MS=30000;
function typeIllustration(kind){
 const paths={
 jet:'M160 22 L171 31 192 107 285 144 285 154 190 146 176 203 213 221 213 230 160 217 107 230 107 221 144 203 130 146 35 154 35 144 128 107 149 31 Z',
 prop:'M160 27 L171 35 190 117 285 142 285 151 192 151 174 203 211 219 211 230 160 216 109 230 109 219 146 203 128 151 35 151 35 142 130 117 149 35 Z',
 heli:'M46 56 H276 V62 H46 Z M157 64 H164 V100 H157 Z M114 120 Q115 95 160 92 Q206 95 207 120 Q208 143 177 147 H143 Q112 147 114 120 Z M208 120 L270 129 V136 L207 139 Z M132 149 L126 178 H193 L188 149 Z M117 178 H204 V184 H117 Z',
 vessel:'M36 146 H284 L247 195 H73 Z M102 112 H223 V146 H102 Z M131 82 H193 V112 H131 Z'
 };
 const waves=kind==='vessel'?'<path d="M34 214 Q55 202 77 214 T120 214 T163 214 T206 214 T249 214 T292 214" stroke="#4a99b2" stroke-width="5" fill="none"/>':'';
 const props=kind==='prop'?'<circle cx="90" cy="145" r="11" fill="#245769"/><circle cx="230" cy="145" r="11" fill="#245769"/>':'';
 return '<svg viewBox="0 0 320 240" class="type-illustration" role="img" aria-label="Forenklet fartøyillustrasjon" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="240" fill="#0d2839"/><circle cx="270" cy="47" r="30" fill="#184454"/><path d="'+(paths[kind]||paths.jet)+'" fill="#79d2e6" stroke="#8cdeee" stroke-width="2"/>'+props+waves+'</svg>';
}
const AIRCRAFT_DIMENSIONS={A319:[33.84,34.1,2,'Jet'],A320:[37.57,34.1,2,'Jet'],A20N:[37.57,35.8,2,'Jet'],B738:[39.47,35.8,2,'Jet'],B38M:[39.52,35.9,2,'Jet'],DH8D:[32.84,28.42,2,'Turboprop'],DH8C:[25.68,27.43,2,'Turboprop'],DH8A:[22.25,25.89,2,'Turboprop'],E190:[36.24,28.72,2,'Jet'],E195:[38.65,28.72,2,'Jet'],E290:[36.24,33.7,2,'Jet']};
function aircraftSpecs(code){
 const d=AIRCRAFT_DIMENSIONS[code];if(!d)return '';
 const fmt=n=>n.toLocaleString('nb-NO',{maximumFractionDigits:1});
 const w=150*d[1]/d[0];
 return '<details class="aircraft-specs"><summary>Tekniske data og dimensjoner</summary><div class="vessel-detail-fields"><span>Lengde: '+fmt(d[0])+' m</span><span>Vingespenn: '+fmt(d[1])+' m</span><span>Motorer: '+d[2]+' · '+d[3]+'</span></div><svg viewBox="0 0 320 220" role="img" aria-label="Skjematisk fly med omtrentlige dimensjoner" style="width:100%;max-height:150px"><path d="M160 25 Q168 25 168 42 L168 85 L'+(160+w/2)+' 112 L'+(160+w/2)+' 120 L168 108 L166 150 L188 165 L188 175 L160 168 L132 175 L132 165 L154 150 L152 108 L'+(160-w/2)+' 120 L'+(160-w/2)+' 112 L152 85 L152 42 Q152 25 160 25Z" fill="#79d2e6"/><path d="M'+(160-w/2)+' 15 H'+(160+w/2)+' M270 25 V175" stroke="#8ba8bb" fill="none"/><text x="160" y="12" text-anchor="middle" fill="#d9edf5" font-size="12">'+fmt(d[1])+' m</text><text x="282" y="100" fill="#d9edf5" font-size="12" transform="rotate(90 282 100)">'+fmt(d[0])+' m</text></svg><small>Typiske modellmål · variant kan avvike · skjematisk form</small></details>';
}
function aircraftTypeCard(p){
 const code=String(p.type||'').trim().toUpperCase();
 const info=AIRCRAFT_TYPE_INFO[code];
 const heli=isHelicopter(p);
 const name=info?.[0]||p.desc||(heli?'Helikopter':'Flytype ukjent');
 const label=info?.[1]||(heli?'Helikopter':'Fly');
 return '<details class="type-info aircraft-type-disclosure live-technical-details"><summary>Flytype og bilde</summary><div class="type-info-inner">'+
 '<div id="aircraft-photo-slot">'+aircraftPhotoMarkup(p,'<div class="aircraft-no-photo">'+escapeVesselText(name)+' · Foto ikke tilgjengelig</div>')+'</div><strong>'+escapeVesselText(name)+'</strong>'+
 '<span>'+escapeVesselText(label)+(code?' · '+escapeVesselText(code):'')+'</span>'+
 '<small id="aircraft-photo-note">'+(AIRCRAFT_REG_PHOTOS[String(p.reg||'').trim().toUpperCase()]?'Foto av registreringen '+escapeVesselText(p.reg):'Typebilde eller illustrasjon – ikke nødvendigvis samme fly')+'</small>'+aircraftSpecs(code)+'</div></details>';
}
function vesselMovementContext(v){
 const lat=Number(v?.lat),lon=Number(v?.lon);
 if(!Number.isFinite(lat)||!Number.isFinite(lon))
   return {title:'Fartøy i området ved Kristiansund',detail:'Bevegelse mot havnen er ikke bekreftet'};
 const distance=nm(dist(lat,lon,VESSEL_HARBOR_CENTER[0],VESSEL_HARBOR_CENTER[1]));
 const record=vesselMotionHistory.get(vesselKey(v));
 const speed=Number(v.speed);
 if(distance<=VESSEL_HARBOR_CORE_NM)
   return {title:'Fartøy i havneområdet',detail:Number.isFinite(speed)&&v.speed!=null&&v.speed!==''&&speed<=0.5?(sharedHarbourStay(v)?.kind==='quay'?'Ligger stille ved '+sharedHarbourStay(v).area:'Ligger stille i Kristiansund havneområde'):'I Kristiansund havneområde'};
 if(record?.observed>=1 && Date.now()-record.at<=100000 &&
    Number.isFinite(speed)&&speed>=1.5){
   if(record.trend==='inn')
     return {title:'Fartøy nærmer seg havneområdet',detail:'Nærmer seg havneområdet · anløp ikke bekreftet'};
   if(record.trend==='ut')
     return {title:'Fartøy beveger seg bort fra havneområdet',detail:'Beveger seg bort fra havneområdet'};
 }
 return {title:'Fartøy i farvannet ved Kristiansund',detail:'Passasje eller havneanløp er ikke bekreftet'};
}
function updateVesselContext(v){
 const context=vesselMovementContext(v);
 const heading=$('aircraft-panel-title');
 if(heading)heading.textContent=context.title;
 const detail=$('vessel-motion-note');
 if(detail)detail.textContent=context.detail;
}
// Kystverket AIS timestamps are UTC; many values omit the timezone suffix.
function formatAisTime(value){
 const raw=String(value??'').trim();
 if(!raw)return '';
 const iso=raw.replace(' ','T');
 const hasZone=/(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso);
 const date=new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso)&&!hasZone?iso+'Z':iso);
 if(!Number.isFinite(date.getTime()))return raw;
 const datePart=new Intl.DateTimeFormat('nb-NO',{
  day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Europe/Oslo'
 }).format(date);
 const timePart=new Intl.DateTimeFormat('nb-NO',{
  hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Europe/Oslo'
 }).format(date);
 return datePart+' kl. '+timePart;
}
/* Generic overhead dimension sketch when no verified vessel photo exists.
   Scaled length-to-beam proportions come from AIS; actual hull shape is unknown. */
function vesselDimensionIllustration(v){
 const length=Number(v?.length),width=Number(v?.width);
 if(!Number.isFinite(length)||!Number.isFinite(width)||
    length<5||length>500||width<2||width>120||width>length)return typeIllustration('vessel');
 const fmt=x=>Number.isInteger(x)?String(x):x.toFixed(1);
 const hullLength=400,hullWidth=hullLength*width/length;
 const half=hullWidth/2,y=Math.max(100,half+65),x1=90,x2=x1+hullLength,viewHeight=Math.ceil(y+half+25);
 const points=[
  [x1,y],[x1+16,y-half*.88],[x1+55,y-half],
  [x2-65,y-half],[x2-14,y-half*.67],[x2,y],
  [x2-14,y+half*.67],[x2-65,y+half],
  [x1+55,y+half],[x1+16,y+half*.88]
 ].map(pair=>pair.map(n=>n.toFixed(2)).join(',')).join(' ');
 return '<div class="vessel-dimension-illustration" aria-label="Skjematisk skipsillustrasjon sett ovenfra, lengde '+fmt(length)+' meter, bredde '+fmt(width)+' meter">'+
 '<svg viewBox="0 0 580 '+viewHeight+'" role="img" aria-label="Omtrentlig grunnform, proporsjonert etter lengde og bredde">'+
 '<path d="M90 43 V36 H490 V43 M90 36 V43 M490 36 V43" stroke="#8ba8bb" fill="none" stroke-width="1.6"/>'+
 '<text x="290" y="25" font-size="16" fill="#d9edf5" text-anchor="middle">'+fmt(length)+' m lengde</text>'+
 '<polygon points="'+points+'" fill="#5ba2c4" fill-opacity=".8" stroke="#a4d8ec" stroke-width="2"/>'+
 '<path d="M90 '+y+' H490" stroke="#d3e9f3" stroke-dasharray="5 7" stroke-opacity=".5"/>'+
 '<path d="M524 '+(y-half).toFixed(2)+' H538 V'+(y+half).toFixed(2)+' H524" fill="none" stroke="#8ba8bb" stroke-width="1.6"/>'+
 '<text x="545" y="'+y+'" font-size="12" fill="#d9edf5" text-anchor="middle" transform="rotate(90 545 '+y+')">'+fmt(width)+' m</text>'+
 '</svg><small>Skjematisk ovenfra · lengde/bredde i riktig forhold · form ikke bekreftet</small></div>';
}
function vesselTypeCard(v){
 const title=v.name||('MMSI '+(v.mmsi||'ukjent'));
 const category=globalThis.KsuLocalVessels?.identify(v)?.label||(v?.category==='slepebat'?'Slepebåt':v?.category==='fiskefartoy'?'Fiskefartøy':v?.category==='lokalferge'?'Lokalferge':v?.category==='losbat'?'Losbåt':v?.ambulance?.name?'Ambulansebåt':v?.rescue?.rs?'Redningsskøyte '+v.rescue.rs:v.category==='hurtigrute'?'Hurtigruten/Havila':v.category==='hurtigbat'?'Hurtigbåt':v.category==='mulig_hurtigbat'?'Mulig hurtigbåt':vesselKind(v));
 const berth=sharedHarbourStay(v),stationary=compactHarbourVessel(v);
 const fields=[...(berth?[['Observert opphold',sharedHarbourStayLabel(berth)+(berth.kind==='quay'?' (AIS-estimat)':'')]]:[]),['MMSI',v.mmsi],['IMO',/^[1-9]\d{6}$/.test(String(v.imo))?v.imo:null],['Oppgitt AIS-destinasjon',v.destination],['Lengde',v.length&&v.length+' m'],['Bredde',v.width&&v.width+' m'],['Siste AIS-posisjon',formatAisTime(v.msgtime)]];
 const speed=v.speed!=null&&v.speed!==''&&Number.isFinite(Number(v.speed))?Number(v.speed).toFixed(1)+' knop':'–';
 const course=v.course!=null&&v.course!==''&&Number.isFinite(Number(v.course))?Math.round(Number(v.course))+'°':'–';
 const mapAttrs=typeof window!=='undefined'?window.KsuTrafficObjectMap?.attrs('vessel',vesselKey(v))||'':'';
 const fieldHtml=fields.map(([name,value])=>'<span data-vessel-field="'+escapeVesselText(name)+'"'+(value==null||value===''?' hidden':'')+'>'+escapeVesselText(name)+': '+escapeVesselText(value??'–')+'</span>').join('');
 return '<section class="vessel-detail'+(stationary?' vessel-detail-stationary':'')+'" aria-label="Valgt skip">'+
 '<div class="vessel-detail-head"'+mapAttrs+'><strong id="vessel-detail-name">'+escapeVesselText(title)+'</strong><span>'+escapeVesselText(category)+'</span><span class="traffic-map-hint"'+(mapAttrs?'':' hidden')+'>⌖ Vis på kart</span></div>'+
 (stationary?
   '<small id="vessel-motion-note">Ligger stille i havneområdet</small>'+
   compactStayMarkup(v)+
   '<small data-stationary-ais data-ais-freshness="'+vesselPositionStatus(v.msgtime).state+'">'+escapeVesselText(vesselPositionStatus(v.msgtime).text)+'</small>'
  :'<small id="vessel-motion-note">'+escapeVesselText(vesselMovementContext(v).detail)+'</small>'+
   '<div class="vessel-detail-metrics"><div><small>FART</small><b data-vessel-speed>'+escapeVesselText(speed)+'</b></div><div><small>KURS</small><b data-vessel-course>'+escapeVesselText(course)+'</b></div></div>')+
 (!stationary?'<small data-moving-ais data-ais-freshness="'+vesselPositionStatus(v.msgtime).state+'">'+escapeVesselText(vesselPositionStatus(v.msgtime).text)+'</small>':'')+
 '<details class="vessel-compact-details live-technical-details"><summary>Flere detaljer og bilde</summary><div id="vessel-photo-slot"></div><div id="vessel-photo-fallback">'+vesselDimensionIllustration(v)+'</div>'+
 '<small id="vessel-photo-note" role="status">Søker etter skipsfoto · AIS fra Kystverket</small><div class="vessel-detail-fields">'+fieldHtml+'</div></details>'+
 '</section>';
}

// Keep an explicit warning when the received position itself is old or undated.
function vesselPositionStatus(value,now=Date.now()){
 const raw=String(value??'').trim().replace(' ','T');
 const dated=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw);
 const time=dated?Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw:raw+'Z'):NaN;
 if(!Number.isFinite(time)||time>now+60000)return {state:'unknown',text:'AIS-posisjonsalder ukjent'};
 const age=now-time;
 if(age>120000)return {state:'old',text:'AIS-posisjon · '+Math.ceil(age/60000)+' min gammel'};
 return {state:'fresh',text:'Siste AIS-posisjon: '+(formatAisTime(value)||'Ukjent')};
}
let lastTypeCardIdentity='',lastTypeCardSignature='';
function updateTypeCard(p){
 const el=$('type-info');
 if(!el)return;
 const vessel=selectedVesselTypeKey?vessels.find(v=>vesselKey(v)===selectedVesselTypeKey):null;
 window.KsuPlaceTrafficCard?.(vessel?'vessel':p?'aircraft':'none');
 const identity=vessel?'vessel:'+vesselKey(vessel):p?'aircraft:'+String(p.type||'').toUpperCase()+':'+String(p.reg||'').toUpperCase():'';
 const signature=vessel?JSON.stringify([identity,vessel.name,vessel.mmsi,vessel.imo,vessel.destination,vessel.length,vessel.width,vessel.speed,vessel.course,vessel.msgtime]):identity;
 const compact=vessel&&compactHarbourVessel(vessel);
 if(vessel&&identity===lastTypeCardIdentity&&el.dataset.vesselCompact===String(Boolean(compact))){
   // Keep the same photo element while fresh AIS values arrive.
   const speed=el.querySelector('[data-vessel-speed]'),course=el.querySelector('[data-vessel-course]');
   if(speed)speed.textContent=vessel.speed!=null&&vessel.speed!==''&&Number.isFinite(Number(vessel.speed))?Number(vessel.speed).toFixed(1)+' knop':'–';
   if(course)course.textContent=vessel.course!=null&&vessel.course!==''&&Number.isFinite(Number(vessel.course))?Math.round(Number(vessel.course))+'°':'–';
   const name=el.querySelector('#vessel-detail-name');if(name)name.textContent=vessel.name||('MMSI '+(vessel.mmsi||'ukjent'));
   window.KsuTrafficObjectMap?.syncHeader(el.querySelector('.vessel-detail-head'),'vessel',vesselKey(vessel));
   const stayNode=el.querySelector('[data-compact-stay]');
   if(stayNode)stayNode.textContent=sharedHarbourStay(vessel)?
     sharedHarbourStayLabel(sharedHarbourStay(vessel)):'Ligger stille · oppholdstid beregnes';
   const aisNode=el.querySelector('[data-stationary-ais], [data-moving-ais]');
   if(aisNode){const status=vesselPositionStatus(vessel.msgtime);aisNode.dataset.aisFreshness=status.state;aisNode.textContent=status.text;}
   const berth=sharedHarbourStay(vessel);
  const fields={'Observert opphold':berth?sharedHarbourStayLabel(berth)+(berth.kind==='quay'?' (AIS-estimat)':''):null,MMSI:vessel.mmsi,IMO:/^[1-9]\d{6}$/.test(String(vessel.imo))?vessel.imo:null,'Oppgitt AIS-destinasjon':vessel.destination,Lengde:vessel.length&&vessel.length+' m',Bredde:vessel.width&&vessel.width+' m','Siste AIS-posisjon':formatAisTime(vessel.msgtime)};
   let berthField=el.querySelector('[data-vessel-field="Observert opphold"]');
   if(berth&&!berthField){
     berthField=document.createElement('span');
     berthField.dataset.vesselField='Observert opphold';
     el.querySelector('.vessel-detail-fields')?.prepend(berthField);
   }
   if(!berth&&berthField)berthField.remove();
   for(const field of el.querySelectorAll('[data-vessel-field]')){
     const key=field.dataset.vesselField,value=fields[key];
     field.hidden=value==null||value==='';
     field.textContent=key+': '+(value??'–');
   }
   updateVesselContext(vessel);
   lastTypeCardSignature=signature;
   return;
 }
 if(signature===lastTypeCardSignature)return;
 lastTypeCardIdentity=identity;
 lastTypeCardSignature=signature;
 const keepDetails=Boolean(vessel&&el.dataset.photoIdentity===identity&&el.querySelector('.live-technical-details')?.open);
 el.innerHTML=vessel?vesselTypeCard(vessel):p?aircraftTypeCard(p):'';
 if(keepDetails){const details=el.querySelector('.live-technical-details');if(details)details.open=true;}
 el.dataset.photoIdentity=identity;
 el.dataset.vesselCompact=String(Boolean(compact));
 if(vessel){
   updateVesselContext(vessel);
   if(window.loadSelectedVesselPhoto)void window.loadSelectedVesselPhoto(vessel,identity);
 }
 if(!vessel&&p&&window.loadSelectedAircraftPhoto)void window.loadSelectedAircraftPhoto(p,identity);
}

// Only promote a vessel when it is moving and no more important KSU aircraft needs focus.
function autoSelectHarborVessel(now=Date.now()){
 if(now<manualVesselSelectionUntil)return;
 // A brief automatically selected aircraft view must also show its details.
 if(/^(?:glimt:fly:|fly:)/.test(String(smartMapTarget?.key||''))){
  if(selectedVesselTypeKey){
   selectedVesselTypeKey='';
   syncVesselSelectionMarkers();
  }
  if($('cards'))$('cards').hidden=false;
  return;
 }
 const first=smartMapCandidate(planes)[0];
 const key=first?.key?.startsWith('bat:')?first.key.slice(4):'';
 const vessel=key?vessels.find(v=>vesselKey(v)===key):null;
 if(!vessel){
   // Keep an existing ship card until a flight takes priority or the target disappears.
   if(selectedVesselTypeKey&&((first&&!first.key.startsWith('bat:'))||!vessels.some(v=>vesselKey(v)===selectedVesselTypeKey))){
     selectedVesselTypeKey='';
     syncVesselSelectionMarkers();
     updateTypeCard(selected);
     if($('aircraft-panel-title'))$('aircraft-panel-title').textContent='Fly i området';
     if($('cards'))$('cards').hidden=false;
   }
   return;
 }
 if(selectedVesselTypeKey!==key && now-vesselFocusChangedAt<VESSEL_DETAIL_HOLD_MS)return;
 if(selectedVesselTypeKey!==key){
   selectedVesselTypeKey=key;
   vesselFocusChangedAt=now;
   syncVesselSelectionMarkers();
 }
 updateVesselContext(vessel);
 if($('cards'))$('cards').hidden=true;
 updateTypeCard(selected);
}
function syncVesselSelectionMarkers(){
 for(const [key,marker] of vesselMarkers){
   const focused=key===selectedVesselTypeKey;
   const root=marker.getElement();
   const el=root?.querySelector('.vessel-marker');
   if(el)el.classList.toggle('selected',focused);
   if(root)root.classList.toggle('is-focused',focused);
   // Raise the selected AIS vessel above neighboring markers and ship tracks.
   marker.setZIndexOffset?.(focused?1200:500);
 }
}
function renderVesselGuides(){
  vesselGuideLayer.clearLayers();
  const now=Date.now();
  for(const v of vessels){
    const key=vesselKey(v),row=vesselMotionHistory.get(key);
    if(!key||!row)continue;
    const lat=Number(v.lat),lon=Number(v.lon),speed=Number(v.speed);
    if(!Number.isFinite(lat)||!Number.isFinite(lon))continue;
    // Previous route: observed AIS positions only, also after a vessel stops.
    const fromServer=sharedVesselTrails[String(v?.mmsi||'')];
    const sharedFresh=Date.now()-sharedVesselTrailsAt<=120000;
    const dHarbour=nm(dist(lat,lon,VESSEL_HARBOR_CENTER[0],VESSEL_HARBOR_CENTER[1]));
    const dKsu=nm(dist(lat,lon,63.1118,7.8245));
    const visibleMinutes=dHarbour<=VESSEL_HARBOR_CORE_NM?15:dKsu<=10?30:dKsu<=30?60:120;
    const cutoff=now-visibleMinutes*60000;
    const serverFixes=sharedFresh&&Array.isArray(fromServer)?
      fromServer.filter(p=>validVesselTrackFix(p,now,120*60000)&&p.at>=cutoff):[];
    const localFixes=(row.fixes||[]).filter(p=>validVesselTrackFix(p,now)&&p.at>=cutoff);
    // A newly deployed shared store may have only a single AIS point.
    // Never hide an already drawable local track until the shared track can
    // form at least one valid two-point observed segment.
    const hasDrawableSegment=fixes=>fixes.some((p,i)=>{
      if(!i||p.breakBefore)return false;
      const previous=fixes[i-1];
      return p.at>previous.at&&p.at-previous.at<=3*60000&&
        nm(dist(previous.lat,previous.lon,p.lat,p.lon))<=1.5;
    });
    const fixes=(hasDrawableSegment(serverFixes)?serverFixes:localFixes)
      .sort((a,b)=>a.at-b.at);
    // Draw distinct observed segments. Never connect over a signal gap,
    // an implausible position jump, or missing historical fixes.
    let segment=[];
    const drawSegment=()=>{
      if(segment.length>=2)L.polyline(segment.map(p=>[p.lat,p.lon]),{
        color:'#13d3e6',weight:3,opacity:.8,interactive:false
      }).addTo(vesselGuideLayer);
    };
    for(const p of fixes){
      const prev=segment[segment.length-1];
      const separated=p.breakBefore||(prev&&(
        p.at-prev.at>3*60000||nm(dist(prev.lat,prev.lon,p.lat,p.lon))>1.5));
      if(separated){drawSegment();segment=[];}
      segment.push(p);
    }
    drawSegment();
    // Short course-over-ground guide, NOT a predicted destination.
    if(!Number.isFinite(speed)||speed<1.5)continue;
    if(v.course===null||v.course===undefined||v.course==='')continue;
    const course=Number(v.course);
    if(!Number.isFinite(course)||course<0||course>=360)continue;
    const end=destinationPoint(lat,lon,Math.min(1,speed*2/60),course);
    if(!end)continue;
    L.polyline([[lat,lon],end],{
      color:'#fbbf24',weight:3,opacity:.95,dashArray:'5 6',interactive:false
    }).addTo(vesselGuideLayer);
  }
}
// Slow vessels are secondary context, visible only when zoomed into the inner harbour.
// Keep stationary ships visible in ordinary city/harbour views.
const STATIONARY_HARBOR_MIN_ZOOM=11;
function slowHarborVessel(v){
 if(isSundbatenAngvik(v))return false;
 const speed=v?.speed===null||v?.speed===undefined||v?.speed===''?NaN:Number(v.speed);
 const lat=Number(v?.lat),lon=Number(v?.lon);
 return Number.isFinite(speed)&&speed>=0&&speed<1.5&&
  Number.isFinite(lat)&&Number.isFinite(lon)&&
  nm(dist(lat,lon,VESSEL_HARBOR_CENTER[0],VESSEL_HARBOR_CENTER[1]))<=VESSEL_HARBOR_CORE_NM;
}
function shouldShowVesselOnMap(v){
 if(['slepebat','fiskefartoy','lokalferge'].includes(v?.category))return Number(v.distanceNm)<=25 || map.getZoom()>=13;
 if(['losbat','hurtigrute','hurtigbat','mulig_hurtigbat'].includes(v?.category))return true;
 if(v?.ambulance?.name)return true;
 if(v?.rescue?.rs)return true;
 if(isSundbatenAngvik(v))return true;
 if(slowHarborVessel(v))return map.getZoom()>=STATIONARY_HARBOR_MIN_ZOOM;
 const rawSpeed=v?.speed;
 if(rawSpeed===null||rawSpeed===undefined||rawSpeed==='')return true;
 const speed=Number(rawSpeed);
 return !Number.isFinite(speed)||speed>=1.5;
}
function renderVessels(){
 const seen=new Set();
 for(const v of vessels){
  if(!Number.isFinite(Number(v.lat))||!Number.isFinite(Number(v.lon))||!shouldShowVesselOnMap(v))continue;
  const key=vesselKey(v);
  if(!key)continue;
  seen.add(key);
  let marker=vesselMarkers.get(key);
  const name=v.name||('MMSI '+(v.mmsi||'ukjent'));
  if(marker){
   // Rebuild the symbol only if the zoom-scaled size actually changes.
   // Do not recreate markers or request more AIS positions.
   const nextIcon=vesselIcon(v);
   const previousSize=marker.options.icon?.options?.iconSize?.[0];
   const nextSize=nextIcon.options.iconSize?.[0];
   if(previousSize!==nextSize)marker.setIcon(nextIcon);
   scheduleVesselMotion(marker,key,v);
   marker.setTooltipContent('Fartøy: '+escapeVesselText(name));
   const focusLabel=marker.getElement()?.querySelector('.vessel-focus-label');
   if(focusLabel)focusLabel.textContent=name;
   // Preserve an open popup (and its loaded photo) during 30-second AIS refreshes.
   if(!marker.isPopupOpen())marker.setPopupContent(vesselDetail(v));
   continue;
  }
  marker=L.marker([v.lat,v.lon],{icon:vesselIcon(v),zIndexOffset:500})
   .bindTooltip('Fartøy: '+escapeVesselText(name),{direction:'top',offset:[0,-12]})
   .bindPopup(vesselDetail(v),{autoPan:false})
   .addTo(vesselLayer);
  marker.on('popupopen',event=>{
   const current=vessels.find(item=>vesselKey(item)===key)||v;
   marker.setPopupContent(vesselDetail(current));
   if(window.loadVesselPopupPhoto)void window.loadVesselPopupPhoto(current,event.popup.getElement());
  });
  marker.on('click',()=>{
   const current=vessels.find(item=>vesselKey(item)===key)||v;
   selectedVesselTypeKey=key;
   manualAircraftKey='';
   syncVesselSelectionMarkers();
   manualVesselSelectionUntil=Date.now()+SMART_MAP_MANUAL_MS;
   updateVesselContext(current);
   if($('cards'))$('cards').hidden=true;
   updateTypeCard(selected);
   holdManualMapControl();manualBannerTarget={source:'vessel',id:key};
   updateMapFocusStatus();
  });
  vesselMarkers.set(key,marker);
  paintVesselHeading(marker,key,vesselHeading(v));
 }
 for(const [key,marker] of vesselMarkers){
  if(seen.has(key))continue;
  vesselLayer.removeLayer(marker);
  vesselMarkers.delete(key);
  vesselAnimation.delete(key);
 }
 syncVesselSelectionMarkers();
 renderVesselGuides();
}
// Repaint from the existing AIS snapshot on zoom, without any new network request.
map.on('zoomend',renderVessels);
let lastSuccessfulAisAt=0;
let lastAisRefreshError='';
function aisOverview(now=Date.now()){
 const age=lastSuccessfulAisAt>0?now-lastSuccessfulAisAt:Infinity;
 const available=age<90000&&!lastAisRefreshError;
 if(available)return {state:'available',count:vessels.length,message:'AIS fra Kystverket · data mottatt'};
 if(age<=600000&&vessels.length)return {state:'limited',count:vessels.length,message:'AIS forsinket · siste posisjoner ('+Math.max(1,Math.ceil(age/60000))+' min gamle)'};
 if(!lastSuccessfulAisAt&&!lastAisRefreshError)return {state:'pending',count:null,message:'Kontrollerer AIS fra Kystverket…'};
 return {state:'unavailable',count:null,message:'AIS-data er ikke tilgjengelige akkurat nå'};
}
function syncAisOverview(){
 const info=aisOverview(),el=document.getElementById('vessel-live-status');
 if(el){
  const changed=el.dataset.state!==info.state;
  el.dataset.state=info.state;
  if(el.textContent!==info.message)el.textContent=info.message;
  if(changed)requestAnimationFrame(()=>{map.invalidateSize({pan:false});});
 }
 return info;
}
window.KsuAisOverview=syncAisOverview;
async function loadVessels(){
  try{
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),22000);
    let r;
    try{
      r=await fetch('https://flyradar-ksu.vidar-skoglund.workers.dev/vessels',
        {cache:'no-store',credentials:'omit',signal:controller.signal});
    }finally{clearTimeout(timer);}
    if(!r.ok)throw new Error('HTTP '+r.status);
    const j=await r.json();
    if(!j?.ok||!Array.isArray(j.vessels))throw new Error('AIS returnerte ugyldig datasett');
    vessels=j.vessels;
    lastSuccessfulAisAt=Date.now();
    lastAisRefreshError='';
    updateVesselMotionHistory(vessels);
    void updateSharedHarbourStays(); // Do not delay AIS rendering on a separate status lookup.
    void updateSharedVesselTrails(); // Shared central history, local tracks remain fallback.
    observeHarbourDepartures(vessels);
    renderVessels();
    autoSelectHarborVessel();
    if(selectedVesselTypeKey)updateTypeCard(selected);
    fitMap(planes,settings());
    queueImmersiveTargetVisibility();
    syncAisOverview();
  }catch(e){
    console.warn('AIS fra Kystverket mislyktes:',e);
    lastAisRefreshError=String(e?.message||e);
    const age=Date.now()-lastSuccessfulAisAt;
    const recent=lastSuccessfulAisAt>0&&age<=10*60*1000&&vessels.length>0;
    // An interrupted fetch is not evidence that vessels have disappeared.
    // Keep the last confirmed map snapshot briefly, without ongoing animation.
    settleVesselMotion();
    if(recent){
      syncAisOverview();
      return;
    }
    // Too old: clear positions instead of silently presenting stale tracking.
    vessels=[];
    vesselLayer.clearLayers();
    vesselGuideLayer.clearLayers();
    vesselMarkers.clear();
    if(Date.now()>=manualVesselSelectionUntil){
      selectedVesselTypeKey='';
      syncVesselSelectionMarkers();
      if($('cards'))$('cards').hidden=false;
      updateTypeCard(selected);
    }
    syncAisOverview();
  }
}

async function loadOffshore(){
  try{
    const url='https://factmaps.sodir.no/api/rest/services/Factmaps/FactMapsWGS84/FeatureServer/304/query?where=1%3D1&outFields=fclName,fclKind,fclSurface,fclStatus&returnGeometry=true&f=geojson';
    const r=await fetch(url);
    if(!r.ok)throw new Error('HTTP '+r.status);
    const gj=await r.json();
    offshoreLayer.clearLayers();
    (gj.features||[]).forEach(f=>{
      const c=f.geometry&&f.geometry.coordinates;
      if(!c||c.length<2)return;
      const p=f.properties||{};
      const dNm=nm(dist(63.1118,7.8245,c[1],c[0]));
      if(dNm>150)return;
      const name=p.fclName||'Offshore-installasjon';
      const kind=p.fclKind||p.fclSurface||'';
      const icon=L.divIcon({
        className:'offshore-wrap',
        html:'<div class="offshore-marker '+(settings().r>=150?'overview':'')+'">◆</div>',
        iconSize:[12,12],iconAnchor:[6,6]
      });
      L.marker([c[1],c[0]],{icon})
        .bindTooltip(name,{direction:'top'})
        .bindPopup('<b>'+name+'</b><br>'+[kind,p.fclStatus].filter(Boolean).join(' · ')+'<br>'+dNm.toFixed(0)+' NM fra KSU')
        .addTo(offshoreLayer);
    });
    updateOffshoreLabels();
    window.KsuOffshoreMap?.render(selected);
  }catch(e){}
}
function updateOffshoreLabels(){
 offshoreLayer.eachLayer(marker=>{
  if(!marker.getTooltip?.())return;
  if(map.getZoom()>=10)marker.openTooltip();else marker.closeTooltip();
 });
}
map.on('zoomend',updateOffshoreLabels);
let avinorGeneratedAt=0,avinorFetchFailed=false,avinorAttempted=false;
function avinorBoardHealth(now=Date.now()){
 if(!avinorAttempted)return 'pending';
 if(!avinorGeneratedAt||now-avinorGeneratedAt>2*3600000||avinorGeneratedAt>now+5*60000)return 'unavailable';
 return avinorFetchFailed||now-avinorGeneratedAt>25*60000?'limited':'available';
}
window.KsuFlightSchedule={health:avinorBoardHealth};
async function loadAvinor(){
  try{
    const bucket=Math.floor(Date.now()/600000);
    const r=await fetch('data/avinor-ksu.json?v='+bucket,{cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const j=await r.json();
    if(!Array.isArray(j.flights)||j.status==='unavailable'||!Number.isFinite(Date.parse(j.generated_at)))throw Error('Ugyldig Avinor-rutetabell');
    avinorFlights=j.flights;
    avinorGeneratedAt=Date.parse(j.generated_at);avinorFetchFailed=false;avinorAttempted=true;
    renderAvinor();
    await updateRemoteKsuTracking();
    attachAvinorMatches();
    renderAvinor();
    render(true);
  }catch(e){
    avinorFetchFailed=true;avinorAttempted=true;
    // Behold siste gode Avinor-data ved midlertidige nett-/filfeil.
    // Ikke nullstill KSU-match eller "Neste på KSU" mens live ADS-B fortsatt går.
    attachAvinorMatches();
    renderAvinor();
  }
}
function avinorFlightKey(f){
  if(!f)return '';
  if(f.uniqueId)return String(f.uniqueId);
  return [f.flight_id||'',f.schedule_time||'',f.arr_dep||'',f.airport||''].join('|');
}
function scheduleDisplayTime(f){
  const revised=String(f.status_code||'').toUpperCase()==='E'?Date.parse(f.status_time||''):NaN;
  return Number.isFinite(revised)?revised:Date.parse(f.schedule_time||'');
}
function upcomingSchedule(f,now){
  const status=String(f.status_code||'').toUpperCase();
  if(status==='A'||status==='D')return false;
  const time=scheduleDisplayTime(f);
  // A flight with confirmed cancellation is still shown until the planned time
  // has passed; remove flights when they are more than 30 minutes out of date.
  return Number.isFinite(time)&&time>=now-30*60*1000;
}
function avinorTimeInfo(f){
  const scheduled=Date.parse(f.schedule_time||'');
  const revised=String(f.status_code||'').toUpperCase()==='E'
    ?Date.parse(f.status_time||''):NaN;
  const changed=Number.isFinite(scheduled)&&Number.isFinite(revised)
    &&Math.abs(revised-scheduled)>=60000;
  const display=changed?revised:scheduled;
  const format=t=>Number.isFinite(t)
    ?new Date(t).toLocaleTimeString('nb-NO',{timeZone:'Europe/Oslo',hour:'2-digit',minute:'2-digit'}):'–';
  return {changed,delayed:changed&&revised>scheduled,
    time:format(display),scheduled:format(scheduled)};
}
function avinorLivePlane(f){
  const key=avinorFlightKey(f);
  return planes.find(p=>p.ksuFlight&&avinorFlightKey(p.ksuFlight)===key&&!p.signalLost)||null;
}
// Keep next arrival and departure in the compact board, without discarding other rows.
function nextAvinorPair(rows){
 const sorted=[...rows].sort((a,b)=>scheduleDisplayTime(a.f)-scheduleDisplayTime(b.f));
 const arrival=sorted.find(x=>x.f.arr_dep==='A'),departure=sorted.find(x=>x.f.arr_dep==='D');
 const chosen=[arrival,departure].filter(Boolean);
 for(const row of sorted){if(chosen.length>=2)break;if(!chosen.includes(row))chosen.push(row);}
 return chosen.sort((a,b)=>scheduleDisplayTime(a.f)-scheduleDisplayTime(b.f));
}
function renderAvinor(){
  const el=$('avinor-list'),side=$('avinor-list-side');
  if(!el&&!side)return;
  const health=avinorBoardHealth();
  if(health==='pending'||health==='unavailable'){
    const message=health==='pending'?'Henter Avinor-data…':'Oppdaterte flytider fra Avinor er ikke tilgjengelige.';
    for(const node of [el,side])if(node)node.innerHTML='<div class="schedule-empty">'+message+'</div>';
    return;
  }
  const now=Date.now();
  // When a flight is matched to a live ADS-B position, keep it prominent.
  // The remaining flights retain chronological order.
  const rows=avinorFlights
    .filter(f=>upcomingSchedule(f,now))
    .map(f=>({f,livePlane:avinorLivePlane(f)}))
    .sort((a,b)=>Number(Boolean(b.livePlane))-Number(Boolean(a.livePlane))
      ||scheduleDisplayTime(a.f)-scheduleDisplayTime(b.f));

  const rowHtml=({f,livePlane},index,compact=false)=>{
    const info=avinorTimeInfo(f);
    const dep=f.arr_dep==='D';
    const heli=/^(HKS|HMB)/i.test(f.flight_id||'') ||
      /helicopter/i.test((f.airline_name||'')+' '+(f.airline||''));
    const route=f.airport==='KSU'?'':`${dep?'Til':'Fra'} ${f.airport||'–'}`;
    const key=avinorFlightKey(f);
    const stalePlane=planes.find(p=>p.ksuFlight&&avinorFlightKey(p.ksuFlight)===key&&p.signalLost)||null;
    const matched=Boolean(livePlane),staleMatched=Boolean(stalePlane);
    const status=String(f.status_code||'').toUpperCase();
    let opStatus='',statusClass='neutral';
    if(status==='C'){
      opStatus='Innstilt';statusClass='cancelled';
    }else if(matched){
      opStatus='Følges nå';statusClass='live';
    }else if(info.delayed){
      opStatus='Forsinket';statusClass='changed';
    }else if(info.changed){
      opStatus='Tid endret';statusClass='changed';
    }else if(staleMatched){
      opStatus='Signal mistet';statusClass='stale';
    }
    const distanceText=matched&&Number.isFinite(Number(livePlane.d))
      ?`${nm(livePlane.d).toFixed(0)} NM fra KSU`:'';
    const extra=[info.changed?`Planlagt ${info.scheduled}`:'',
      matched?distanceText:''].filter(Boolean).join(' · ');
    const nextClass=index===0&&!matched?' next':'';
    const mapAttrs=matched&&status!=='C'&&!livePlane.ksuFlight?._inferredKsuMatch?window.KsuTrafficObjectMap?.attrs('flight',key)||'':'';
    return `<div class="schedule-row ${heli?'heli':''} ${matched?'matched':''} ${staleMatched?'stale':''}${nextClass}"${mapAttrs}>
      <div class="schedule-direction ${dep?'dep':'arr'}">${dep?'AVG':'ANK'}</div>
      <div class="schedule-main">
        <div class="schedule-flightline">
          <b>${heli?'🚁 ':''}${safeTrafficText(f.flight_id||'Ukjent')}</b>
          <span class="schedule-route">${safeTrafficText(route)}</span>
          ${opStatus?`<span class="schedule-status ${statusClass}">${opStatus}</span>`:''}
          ${mapAttrs?'<span class="traffic-map-hint">⌖ Vis på kart</span>':''}
        </div>
        ${extra?`<div class="schedule-live-detail">${extra}</div>`:''}
      </div>
      <div class="schedule-clock"><strong class="schedule-time">${info.time}</strong>
        <small class="schedule-time-label"${compact&&!info.changed?' data-unchanged="true"':''}>${info.changed?'Ny tid':'Planlagt'}</small>
      </div>
    </div>`;
  };
  const sourceNote=health==='limited'?'<small class="live-schedule-source" data-state="limited">Siste rutetider kan være utdaterte.</small>':'';
  if(el)el.innerHTML=(rows.slice(0,4).map((row,index)=>rowHtml(row,index,false)).join('')||
    '<div class="schedule-empty">Ingen kommende flyvninger i mottatt rutetabell.</div>')+sourceNote;
  // Two relevant flights in the PC sidebar, also in ordinary browser mode.
  // The separate mobile schedule retains its full list.
  const desktopSidebar=window.matchMedia('(min-width:900px), (max-width:899px) and (display-mode:browser), (max-width:899px) and (display-mode:standalone)').matches&&!window.document?.body?.classList.contains('radar-immersive');
  const sideRows=desktopSidebar?nextAvinorPair(rows):rows.slice(0,4);
  if(side){
    const expanded=Boolean(side.querySelector?.('.schedule-more')?.open);
    const extra=desktopSidebar?rows.filter(row=>!sideRows.includes(row)).slice(0,2):[];
    side.innerHTML=(sideRows.map((row,index)=>rowHtml(row,index,true)).join('')||
      '<div class="schedule-empty">Ingen kommende flyvninger i mottatt rutetabell.</div>')+sourceNote+
      (extra.length?'<details class="schedule-more"'+(expanded?' open':'')+'><summary>Flere flytider ('+extra.length+')</summary>'+extra.map((row,index)=>rowHtml(row,index+sideRows.length,true)).join('')+'</details>':'');
  }
}

function compactFlightId(value){
  return String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
}
function flightAliases(value){
  const id=compactFlightId(value);
  const out=new Set();
  if(!id)return out;
  out.add(id);
  const m=id.match(/^([A-Z]{2,3})(\d+[A-Z]?)$/);
  if(!m)return out;
  const carrier=m[1],number=m[2];
  const pairs={SK:'SAS',SAS:'SK',WF:'WIF',WIF:'WF'};
  if(pairs[carrier])out.add(pairs[carrier]+number);
  return out;
}
function avinorStatusText(f){
  const code=String(f?.status_code||'').trim().toUpperCase();
  if(code==='E'){
    const scheduled=Date.parse(f.schedule_time||'');
    const estimated=Date.parse(f.status_time||'');
    return Number.isFinite(scheduled)&&Number.isFinite(estimated)&&estimated>scheduled?'Forsinket':'';
  }
  const known={A:'Landet',D:'Avreist',C:'Innstilt'};
  return known[code]||'';
}

function pointToSegmentNm(pLat,pLon,aLat,aLon,bLat,bLon){
  const lat0=rad((aLat+bLat+pLat)/3);
  const x=(lon)=>rad(lon)*Math.cos(lat0)*3440.065;
  const y=(lat)=>rad(lat)*3440.065;
  const px=x(pLon),py=y(pLat),ax=x(aLon),ay=y(aLat),bx=x(bLon),by=y(bLat);
  const abx=bx-ax,aby=by-ay;
  const apx=px-ax,apy=py-ay;
  const len2=abx*abx+aby*aby;
  const t=len2?Math.max(0,Math.min(1,(apx*abx+apy*aby)/len2)):0;
  const cx=ax+t*abx,cy=ay+t*aby;
  return Math.hypot(px-cx,py-cy);
}
function plausibleKsuRouteCorridor(p,f){
  if(!p||!f)return false;
  const other=airportByCode(f.airport);
  if(!other)return true;
  const ksu={lat:63.1118,lon:7.8245};
  const corridorNm=pointToSegmentNm(p.lat,p.lon,other.lat,other.lon,ksu.lat,ksu.lon);
  const endDist=Math.min(
    nm(dist(p.lat,p.lon,other.lat,other.lon)),
    nm(dist(p.lat,p.lon,ksu.lat,ksu.lon))
  );
  // Tillat litt slingringsmonn nær endepunktene, men ikke fly langt utenfor ruten.
  return corridorNm<=45 || endDist<=30;
}

function avinorMatchPlausible(p,f,exact=false){
  if(!p||!f)return false;
  const status=String(f.status_code||'').toUpperCase();
  const dNm=nm(p.d);
  const alt=Number(p.alt);
  const gs=Number(p.gs);

  if(status==='C')return false;

  // En Avinor-rad som allerede er landet skal bare kunne kobles til et fly
  // helt ved KSU og med bakke-/lavfartskarakter. Den skal aldri kapre et
  // nytt fly i lufta.
  if(status==='A'){
    const nearKsu=dNm<=5;
    const low=!Number.isFinite(alt)||alt<=2500;
    const slow=!Number.isFinite(gs)||gs<=100;
    return nearKsu&&low&&slow;
  }

  // For ikke-eksakte matcher må flyet være i et realistisk KSU-vindu.
  if(!exact && f.arr_dep!=='D'){
    if(dNm>35)return false;
    if(Number.isFinite(alt)&&alt>18000)return false;
  }
  return true;
}

// Verified operational callsign association. Only use against today's
// matching Avinor KSU flight, never as an unconditional flight route.
// Observed operational callsigns, scoped to the matching Avinor movement.
// Only retain confirmed operational callsign associations that are independent
// of the earlier mistaken LN-WDI identification for the Bergen photo aircraft.
const VERIFIED_KSU_CALLSIGNS=Object.freeze({
 WIF9VK:{flight:'WF568',direction:'A',airport:'BGO'}
});
function verifiedKsuCallsignMatch(p,f){
 const call=compactFlightId(p?.flight);
 const verified=VERIFIED_KSU_CALLSIGNS[call];
 if(!verified||verified.flight!==compactFlightId(f?.flight_id))return false;
 if(f.arr_dep!==verified.direction||String(f.airport||'').toUpperCase()!==verified.airport)return false;
 const scheduled=Date.parse(f.schedule_time||'');
 if(!Number.isFinite(scheduled)||Math.abs(scheduled-Date.now())>150*60000)return false;
 if(verified.registration&&p?.reg&&
    String(p.reg).trim().toUpperCase()!==verified.registration)return false;
 if(ksuDistanceNm(p)>55||!plausibleKsuRouteCorridor(p,f))return false;
 if(!avinorMatchPlausible(p,f,true))return false;
 // Reject any contradictory confirmed route; no airport or flight is inferred.
 if(verified.direction==='D'){
   if(p?.routeData){
     const aps=Array.isArray(p.routeData._airports)?p.routeData._airports:[];
     const codes=String(p.routeData.airport_codes||'').toUpperCase();
     const routeCodes=codes.split(/[-_]/);
     if(routeCodes.length===2&&
        (routeCodes[0]!=='KSU'||routeCodes[1]!==verified.airport))return false;
     if(aps.length>=2){
       const apCode=a=>String(a?.iata||a?.icao||a?.code||'').toUpperCase();
       const from=apCode(aps[0]),to=apCode(aps[aps.length-1]);
       if((from&&from!=='KSU'&&from!=='ENKB')||
          (to&&to!==verified.airport&&to!=='ENBR'))return false;
     }
   }
   return true;
 }
 const dest=confirmedRouteDestination(p);
 return !dest||dest.code==='KSU';
}

function findKsuFlight(p){
  if(!p?.flight||!avinorFlights.length)return null;
  const aliases=flightAliases(p.flight);
  if(!aliases.size)return null;
  const now=Date.now();

  const exact=avinorFlights.filter(f=>{
    const avAliases=flightAliases(f.flight_id);
    const same=[...aliases].some(x=>avAliases.has(x));
    if(!same)return false;
    if(!avinorMatchPlausible(p,f,true))return false;
    const t=Date.parse(f.schedule_time||'');
    return !Number.isFinite(t)||Math.abs(t-now)<=8*60*60*1000;
  });
  const verified=avinorFlights.find(f=>verifiedKsuCallsignMatch(p,f));
  if(verified)exact.push(verified);
  if(exact.length){
    exact.sort((a,b)=>{
      const ta=Date.parse(a.schedule_time||''),tb=Date.parse(b.schedule_time||'');
      const da=Number.isFinite(ta)?Math.abs(ta-now):Number.MAX_SAFE_INTEGER;
      const db=Number.isFinite(tb)?Math.abs(tb-now):Number.MAX_SAFE_INTEGER;
      return da-db;
    });
    return exact[0];
  }

  // Ikke tildel KSU-avgang ut fra selskap, tidspunkt, kurs og posisjon.
  // WIF9AL og WIF7D er callsigns, ikke entydige WF-rutenumre.
  // Bare identitetsbekreftede Avinor-treff ovenfor kan sette ksuFlight.
  return null;
}
function attachAvinorMatches(){
  planes.forEach(p=>{
    // Fjern svake KSU-koblinger fra forrige kodeversjon, også i cache.
    // En bekreftet flyrute som ikke omfatter KSU skal aldri vises som KSU-avgang.
    const f=p.ksuFlight;
    if(f){
      const exact=[...flightAliases(p.flight)].some(x=>flightAliases(f.flight_id).has(x)) || verifiedKsuCallsignMatch(p,f);
      const linkedRoute=p.routeData &&
        routeContainsAirport(p.routeData,'KSU') &&
        routeContainsAirport(p.routeData,f.airport);
      // A known operational departure callsign must not retain the earlier
      // arrival solely because the same physical aircraft/HEX was reused.
      const knownOperational=VERIFIED_KSU_CALLSIGNS[compactFlightId(p.flight)];
      if((knownOperational&&!verifiedKsuCallsignMatch(p,f))||
         f._inferredKsuMatch||(!exact&&!linkedRoute))p.ksuFlight=null;
    }
    if(!p.ksuFlight){
      const call=compactFlightId(p.flight);
      if(call){
        for(const f of avinorFlights){
          const identity=remoteKsuIdentityCache.get(avinorFlightKey(f));
          if(identity?.callsign && compactFlightId(identity.callsign)===call &&
             p.routeData && routeContainsAirport(p.routeData,'KSU') &&
             routeContainsAirport(p.routeData,f.airport)){
            p.ksuFlight=f;
            break;
          }
        }
      }
    }

    const routeDest=confirmedRouteDestination(p);
    const existing=p.ksuFlight||null;
    const exactExisting=existing
      ? ([...flightAliases(p.flight)].some(x=>flightAliases(existing.flight_id).has(x)) || verifiedKsuCallsignMatch(p,existing))
      : false;

    // Hvis bekreftet rutedata sier en annen destinasjon enn KSU, skal en
    // svak Avinor-fallback ikke få merke flyet som KSU-fly.
    if(routeDest && routeDest.code!=='KSU' && existing && !exactExisting){
      p.ksuFlight=null;
    }

    p.ksuFlight=p.ksuFlight||findKsuFlight(p);

    const matched=p.ksuFlight;
    if(matched && routeDest && routeDest.code!=='KSU'){
      const exact=[...flightAliases(p.flight)].some(x=>flightAliases(matched.flight_id).has(x)) || verifiedKsuCallsignMatch(p,matched);
      if(!exact)p.ksuFlight=null;
    }

    if(p.ksuFlight){
      const key=planeKey(p);
      const cached=recentPlaneCache.get(key);
      if(cached)cached.plane.ksuFlight=p.ksuFlight;
    }
  });
}
function ksuFlightInfo(p){
  const f=p?.ksuFlight;
  if(!f)return null;
  const dep=f.arr_dep==='D';
  const time=f.schedule_time
    ? new Date(f.schedule_time).toLocaleTimeString('no-NO',{hour:'2-digit',minute:'2-digit'})
    : '–';
  return {
    direction:dep?'Avgang KSU':'Ankomst KSU',
    route:dep?`KSU → ${f.airport||'–'}`:`${f.airport||'–'} → KSU`,
    time,
    status:avinorStatusText(f),
    flightId:f.flight_id||p.flight
  };
}
function ksuOperationalStatus(p){
  const info=ksuFlightInfo(p);
  if(!info)return ksuMovementStatus(p).label;
  const movement=ksuMovementStatus(p).label;
  const parked=ksuParkedState(p);
  if(parked)return parked.label;
  const ground=ksuGroundContext(p);
  if(ground)return ground.label;
  if(info.direction==='Ankomst KSU'){
    if(info.status==='Landet'){
      const d=nm(p.d),gs=Number(p.gs),alt=Number(p.alt);
      const physicallyDown=d<=5 &&
        ((!Number.isFinite(gs)||gs<=80) &&
         (!Number.isFinite(alt)||alt<=2500));
      if(physicallyDown)return 'Landet på Kvernberget';
    }
    if(movement==='Ser ut til å være på innflyging')return 'På innflyging til Kvernberget';
    if(movement==='På vei til KSU')return 'På vei til KSU';
    if(movement==='Mulig innflyging mot KSU')return 'Mulig innflyging mot KSU';
    return info.status==='Landet'?'Avinor: landet · følger fortsatt signal':'Planlagt ankomst KSU';
  }
  if(info.status==='Avreist')return 'Avreist fra Kvernberget';
  if(movement==='Har forlatt KSU')return 'Har forlatt Kvernberget';
  return 'Planlagt avgang KSU';
}

function base64UrlToUint8Array(base64Url){
  const padding='='.repeat((4-base64Url.length%4)%4);
  const base64=(base64Url+padding).replace(/-/g,'+').replace(/_/g,'/');
  const raw=atob(base64);
  return Uint8Array.from([...raw].map(ch=>ch.charCodeAt(0)));
}
const PUSH_CATEGORIES_KEY='ksu-push-categories-v1';
const PUSH_CATEGORY_KEYS=['aircraft50','aircraft25','police','water','roads','weather','lightning','rescue','ambulance'];
function chosenPushCategories(){
 try{const data=JSON.parse(localStorage.getItem(PUSH_CATEGORIES_KEY)||'[]');return PUSH_CATEGORY_KEYS.filter(x=>Array.isArray(data)&&data.includes(x));}catch{return [];}
}
async function subscribeBackgroundPush(){
  if(!('serviceWorker' in navigator) || !('PushManager' in window)||!notificationsEnabled())return false;
  try{
    const keyResp=await fetch('https://flyradar-ksu.vidar-skoglund.workers.dev/push/public-key',{cache:'no-store'});
    if(!keyResp.ok)return false;
    const keyJson=await keyResp.json();
    if(!keyJson?.publicKey)return false;

    const reg=await navigator.serviceWorker.ready;
    let sub=await reg.pushManager.getSubscription();
    if(!sub){
      sub=await reg.pushManager.subscribe({
        userVisibleOnly:true,
        applicationServerKey:base64UrlToUint8Array(keyJson.publicKey)
      });
    }

    if(!notificationsEnabled())return false;
    const save=await fetch('https://flyradar-ksu.vidar-skoglund.workers.dev/push/subscribe',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({subscription:sub.toJSON(),categories:chosenPushCategories()})
    });
    const result=await save.json().catch(()=>null);
    const ok=save.ok&&result?.ok===true&&Array.isArray(result.categories);
    return ok;
  }catch(e){
    return false;
  }
}
const NOTIFICATION_PREF_KEY='flyradar-ksu-notifications-v1';
let notificationPreference=null,notificationBusy=false,notificationStopFailed=false;
try{notificationPreference=localStorage.getItem(NOTIFICATION_PREF_KEY);}catch(e){}
function notificationsEnabled(){
 let pref=notificationPreference;
 try{pref=localStorage.getItem(NOTIFICATION_PREF_KEY)??pref;}catch(e){}
 return 'Notification' in window&&Notification.permission==='granted'&&pref!=='off';
}
function setNotificationPreference(enabled){
 notificationPreference=enabled?'on':'off';
 try{localStorage.setItem(NOTIFICATION_PREF_KEY,notificationPreference);}catch(e){}
}
function notificationNeedsInstallation(){
 const ua=navigator.userAgent||'';
 const ios=/iPhone|iPad|iPod/i.test(ua)||(/Macintosh/i.test(ua)&&navigator.maxTouchPoints>1);
 const standalone=window.matchMedia?.('(display-mode: standalone)')?.matches||navigator.standalone===true;
 return ios&&!standalone;
}
function renderNotificationButton(){
 const b=$('notify');if(!b)return;
 const enabled=notificationsEnabled();
 b.disabled=notificationBusy;
 b.setAttribute('aria-pressed',String(enabled));
 b.textContent=notificationBusy?'Endrer varsling…':notificationStopFailed?'Varsling av · prøv stopp igjen':enabled?'Varsling: på':'Varsling: av';
 const note=$('notification-note');
 if(note){
  const needsInstall=notificationNeedsInstallation()&&!enabled;
  note.setAttribute('data-warning',String(notificationStopFailed));
  note.setAttribute('data-help',String(needsInstall));
  note.textContent=notificationStopFailed?'Varsler på siden er av. Bakgrunnsvarsling kunne ikke stoppes. Trykk igjen for å forsøke på nytt.':
   needsInstall?'For å motta varsler på iPhone eller iPad: Installer Kristiansund Live på hjemskjermen. Åpne deretter appen fra ikonet og slå på Varsling. Nærhetslyd kan fortsatt brukes i nettleseren.':
   enabled?'Nettleservarsler er på. Trykk for å slå av.':'Nettleservarsler er av. Trykk for å aktivere.';
 }
}
async function stopBackgroundNotifications(){
 if(!('serviceWorker' in navigator))return true;
 try{
  const reg=await navigator.serviceWorker.getRegistration();
  if(!reg)return true;
  const sub=await reg.pushManager?.getSubscription();
  if(sub&&!(await sub.unsubscribe())&&await reg.pushManager.getSubscription())return false;
  if(reg.getNotifications)for(const n of await reg.getNotifications())n.close();
  return true;
 }catch(e){return false;}
}
async function toggleNotifications(){
 if(notificationBusy)return;
 notificationBusy=true;renderNotificationButton();
 try{
  if(notificationsEnabled()||notificationStopFailed){
   setNotificationPreference(false);
   notificationStopFailed=!(await stopBackgroundNotifications());
  }else{
   await requestNotifications();
  }
 }finally{notificationBusy=false;renderNotificationButton();}
}
async function requestNotifications(){
  if(notificationNeedsInstallation()){
    $('pwa-install-button')?.click();
    return;
  }

  if(!('Notification' in window)){
    alert('Varsling støttes ikke i denne nettleseren.');
    return;
  }

  const permission=await Notification.requestPermission();
  if(permission==='granted'){
    setNotificationPreference(true);
    notificationStopFailed=false;
    const backgroundOk=await subscribeBackgroundPush();
    if(!notificationsEnabled()){notificationStopFailed=!(await stopBackgroundNotifications());return;}
    try{
      const reg=await navigator.serviceWorker.ready;
      await reg.showNotification('Kristiansund Live',{
        body:backgroundOk
          ?'Varsling er aktivert. Bakgrunnsvarsling er koblet til.'
          :'Varsling er tillatt på enheten, men serveren er ikke tilkoblet. Prøv Lagre varsler.',
        tag:'ksu-notify-ready'
      });
    }catch(e){}
  }else{
    setNotificationPreference(false);
  }
}
// Flight alerts are sent by the server only. The separate proximity tone is unchanged.
// Proximity is always measured from KSU, independent of map centre and filters.
const proximityState=new Map();
const PROXIMITY_SOUND_PREF_KEY='flyradar-ksu-proximity-sound-v1';
let proximityReady=false, proximityAudio=null, proximitySound=true;
try{proximitySound=localStorage.getItem(PROXIMITY_SOUND_PREF_KEY)!=='off';}catch(e){}
function saveProximitySoundPreference(){
  try{localStorage.setItem(PROXIMITY_SOUND_PREF_KEY,proximitySound?'on':'off');}catch(e){}
}
function renderProximitySoundButton(){
  const button=$('proximity-sound');
  if(!button)return;
  button.textContent=proximitySound?'Nærhetslyd: på':'Nærhetslyd: av';
  button.setAttribute('aria-pressed',String(proximitySound));
  const note=$('sound-note');
  if(note)note.textContent=proximitySound&&(!proximityAudio||proximityAudio.state!=='running')
    ?'Lyd er på som standard. Nettleseren kan kreve ett trykk på siden før lyd spilles.'
    :'Lydinnstillingen lagres på denne enheten.';
}
async function unlockProximityAudio(){
  if(!proximitySound)return;
  try{
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    proximityAudio=proximityAudio||new Audio();
    if(proximityAudio.state!=='running')await proximityAudio.resume();
  }catch(e){}
  renderProximitySoundButton();
}
function ksuDistanceNm(p){
  if(!p||p.lat==null||p.lon==null||p.lat===''||p.lon===''||!Number.isFinite(Number(p.lat))||!Number.isFinite(Number(p.lon)))return NaN;
  return nm(dist(63.1118,7.8245,Number(p.lat),Number(p.lon)));
}
function proximityCrossings(list){
  const events=[];
  for(const p of list){
    const key=planeKey(p), d=ksuDistanceNm(p);
    if(!key||p.signalLost||!Number.isFinite(d))continue;
    const old=proximityState.get(key)||{inside50:false,inside25:false};
    const inside50=d<=50 || (old.inside50&&d<=52);
    const inside25=d<=25 || (old.inside25&&d<=27);
    if(proximityReady && ((inside50&&!old.inside50)||(inside25&&!old.inside25)))events.push(p);
    proximityState.set(key,{inside50,inside25});
  }
  proximityReady=true;
  return events;
}
function playProximityTone(){
  if(!proximitySound||!proximityAudio||proximityAudio.state!=='running')return;
  const t=proximityAudio.currentTime, oscillator=proximityAudio.createOscillator(), gain=proximityAudio.createGain();
  oscillator.frequency.setValueAtTime(740,t);
  oscillator.frequency.setValueAtTime(880,t+.12);
  gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.12,t+.02);
  gain.gain.exponentialRampToValueAtTime(.001,t+.35);
  oscillator.connect(gain);gain.connect(proximityAudio.destination);
  oscillator.start(t);oscillator.stop(t+.36);
}
async function toggleProximitySound(){
  proximitySound=!proximitySound;
  saveProximitySoundPreference();
  if(proximitySound)await unlockProximityAudio();
  renderProximitySoundButton();
}
// The prominent page banner is local to KSU; the separate 50 NM tracking/push rules are unchanged.
function withinKsuAlertArea(p){return !p.signalLost&&ksuDistanceNm(p)<=25}
function renderProximityAlert(list){
  const banner=$('proximity-alert');if(!banner)return;
  const now=Date.now();
  let source='',id='',text='',tone='',details=[],route='';
  const metric=(v,unit)=>v!=null&&v!==''&&Number.isFinite(Number(v))?Math.round(Number(v)).toLocaleString('nb-NO')+' '+unit:'';
  if(now<manualMapUntil){
    source=manualBannerTarget?.source||'';id=manualBannerTarget?.id||'';
  }else if(now<policeFocusUntil&&mapTrafficLayerEnabled('police')){
    source='police';id=policeFocusId;
  }else{
    const key=String(smartMapTarget?.key||'').replace(/^glimt:/,'');
    if(key.startsWith('fly:')){source='aircraft';id=key.slice(4);}
    else if(key.startsWith('bat:')){source='vessel';id=key.slice(4);}
    else if(key.startsWith('water:')){source='water';id=key.slice(6);}
    else if(key.startsWith('thunder:'))source='thunder';
  }
  if(source==='aircraft'){
    const p=(list||[]).find(p=>!p.signalLost&&(planeKey(p)===id||smartPlaneIdentity(p).slice(4)===id));
    if(p&&mapTrafficLayerEnabled('aircraft')){
      const d=ksuDistanceNm(p),name=p.flight||p.reg||p.hex||'Fly';
      text=(isHelicopter(p)?'🚁 ':'✈ ')+name+' · '+ksuOperationalStatus(p)+(Number.isFinite(d)?' · '+d.toFixed(1).replace('.',',')+' NM':'');
      tone=d<=10?'urgent':'aircraft';
      details=[p.type,metric(p.alt,'ft'),metric(p.gs,'knop')].filter(Boolean);
      const info=ksuFlightInfo(p),pair=routeAirportPair(p);
      route=info?.route&&!info.route.includes('–')?info.route:pair?pair.map(a=>a.iata||a.icao||a.code||a.name).filter(Boolean).join(' → '):'';
      if(info?.time&&info.time!=='–')route+=(route?' · ':'')+'Planlagt '+info.time;
    }
  }else if(source==='vessel'){
    const v=vessels.find(v=>vesselKey(v)===id);
    if(v&&mapTrafficLayerEnabled('vessels')){
      text='⚓ '+(v.name||'MMSI '+v.mmsi)+(v.speed!=null&&v.speed!==''&&Number.isFinite(Number(v.speed))?' · '+Number(v.speed).toFixed(1).replace('.',',')+' knop':'');tone='vessel';
      const stay=sharedHarbourStay(v);
      details=[globalThis.KsuLocalVessels?.identify(v)?.label||vesselKind(v),compactHarbourVessel(v)?(stay?'Opphold '+sharedHarbourStayLabel(stay):'Ligger stille'):metric(v.course,'°')].filter(Boolean);
      if(v.lat!=null&&v.lon!=null&&Number.isFinite(Number(v.lat))&&Number.isFinite(Number(v.lon)))details.push((dist(mapAreas.city.lat,mapAreas.city.lon,Number(v.lat),Number(v.lon))/1.852).toFixed(1).replace('.',',')+' NM fra sentrum');
      route=v.destination?'AIS: '+String(v.destination).slice(0,65):'';
    }
  }else if(source==='water'){
    const row=waterMapRows.find(({n})=>String(n.id)===String(id));
    if(row&&now-waterMapCheckedAt<=600000&&mapTrafficLayerEnabled('water')){text='💧 '+row.area.name+' · '+(row.n.incident_status==='water_leak_reported'?'Vannlekkasje sist meldt':'Kokeanbefaling sist meldt');tone='water';}
  }else if(source==='police'){
    const row=policeResolved.find(({item})=>String(item.id)===String(id));
    if(row&&mapTrafficLayerEnabled('police')&&localEventMarker('police',id)){text='Politi · '+row.area.name+' · '+row.item.label+(row.item.active?'':' · Avsluttet');tone='police';}
  }else if(source==='traffic'){
    const road=localRoadEvent(id);
    if(road){text='⚠ '+String(road.place||'Veitrafikk')+' · '+String(road.message||'Trafikkmelding');tone='urgent';}
  }else if(source==='thunder'||source==='lightning'||source==='warning'){
    text=source==='warning'?'⚠ Farevarsel · se kartet':'⚡ Lyn og torden · se kartet';tone='urgent';
  }
  banner.hidden=!text;
  const lines=[text,details.join(' · '),route].filter(Boolean);
  const key=JSON.stringify(lines);
  if(banner.dataset.contentKey!==key){
    banner.dataset.contentKey=key;
    banner.replaceChildren(...lines.map((line,i)=>{
      const el=document.createElement('div');el.textContent=line;
      if(i)el.style.cssText='font-weight:500;font-size:0.88em;opacity:.88;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      return el;
    }));
  }
  banner.classList.remove('close');
  banner.dataset.tone=tone;
}
// Lightweight local diagnostics; no extra ADS-B API requests.
function recordAdsbDiagnostics(rawAircraft, sourceName){
  try{
    const key='flyradar-ksu-source-diagnostics-v1';
    const rows=JSON.parse(localStorage.getItem(key)||'[]');
    const now=Date.now();
    const valid=(rawAircraft||[]).filter(a=>a&&a.lat!=null&&a.lon!=null&&Number.isFinite(Number(a.lat))&&Number.isFinite(Number(a.lon)));
    const ksu=mapAreas.airport;
    const near=valid.filter(a=>dist(ksu.lat,ksu.lon,Number(a.lat),Number(a.lon))<=50*1.852);
    const ages=near.map(a=>Number(a.seen_pos??a.seen)).filter(v=>Number.isFinite(v)&&v>=0);
    rows.push({time:new Date(now).toISOString(),source:sourceName,adsb:sourceState.adsb,airplanes:sourceState.apl,fi:sourceState.fi,near:near.length,fresh:ages.filter(v=>v<=30).length,oldestSeconds:ages.length?Math.round(Math.max(...ages)):null});
    localStorage.setItem(key,JSON.stringify(rows.slice(-500)));
  }catch(e){console.warn('ADS-B diagnostics unavailable',e);}
}
// Shared browser-local diagnostics for the administrator status page.
const ADMIN_LOG_KEY='flyradar-ksu-admin-log-v1';
function recordAdminStatus(event,details={}){
  try{
    const now=new Date().toISOString();
    const history=JSON.parse(localStorage.getItem(ADMIN_LOG_KEY)||'[]');
    history.push({at:now,event,...details});
    localStorage.setItem(ADMIN_LOG_KEY,JSON.stringify(history.slice(-1000)));
  }catch(e){console.warn('Admin history unavailable',e);}
}
function updateAdsbSourceLabel(mode){
  const el=$('adsb-source-label');
  if(!el)return;
  const names=[['fi','adsb.fi']];
  const active=names.filter(([key])=>sourceState[key]==='OK').map(([,name])=>name);
  const unavailable=names.filter(([key])=>sourceState[key]==='feil').map(([,name])=>name);
  const diagnostic=fiRescueError?(' · '+fiRescueError+(fiRescueRetryAfter>Date.now()?' · nytt forsøk '+new Date(fiRescueRetryAfter).toLocaleTimeString('no-NO',{hour:'2-digit',minute:'2-digit'}):'')):'';
  el.textContent='Flydata: '+(active.join(' + ')||'ingen kilde bekreftet')+(mode==='worker'?' (via Worker)':mode==='combined'?' (Worker + direkte)':' ('+(fiRescueServer||'direkte')+')')+(unavailable.length?' · Feil: '+unavailable.join(', '):'')+diagnostic;
  el.title='Aktive datakilder. Dette viser ikke hvilken mottaker som observerte hvert fly.'+(fiRescueError?' Direkte adsb.fi: '+fiRescueError+'. Neste forsøk tidligst '+new Date(fiRescueRetryAfter).toLocaleTimeString('no-NO'):'');
}
const ADSB_PAUSE_UNTIL_MS = 0; // Tracking enabled
async function refresh(){
  if (Date.now() < ADSB_PAUSE_UNTIL_MS) {
    planes = [];
    localPlanes = [];
    remoteKsuPlanes = [];
    $('status').textContent = 'Flydata midlertidig deaktivert til ' + new Date(ADSB_PAUSE_UNTIL_MS).toLocaleString('no-NO');
    $('status').className = 'muted';
    document.body.dataset.liveSource = 'paused';
    render(false);
    return;
  }
  let s=settings();
  // Only show loading before the first result. During background refresh,
  // keep the actual map focus or last source warning until a new result exists.
  if(!document.body.dataset.liveSource){
    $('status').textContent='Henter…';$('status').className='muted';
  }
  home.setLatLng([mapAreas.airport.lat,mapAreas.airport.lon]);
  updateRangeRings(s);
  let phase='datakilde';
  try{
    // Browser-only diagnostic: do not request aircraft from Cloudflare or other providers.
    const direct=await rescueAdsbFi(s);
    if(!Array.isArray(direct))throw new Error('Direkte adsb.fi v3 feilet: '+(fiRescueError||'venter på nytt forsøk'));
    phase='behandling';
    const merged=direct.map(a=>({...a,_source:'adsb.fi v3 ('+fiRescueServer+')'}));
    const sharedTracks=await readSharedTracks();
    sourceState.adsb='ikke brukt';
    sourceState.apl='ikke brukt';
    sourceState.fi='OK';
    updateAdsbSourceLabel('direct');
    recordAdminStatus('flydata', {
      worker:'deaktivert',adsbLol:'ikke brukt',adsbFi:'OK',
      airplanesLive:'ikke brukt',fiDirectError:null,fiRetryAt:null,
      aircraft:merged.length,source:'adsb.fi v3 '+fiRescueServer
    });
    recordAdsbDiagnostics(merged,'direct');
    localPlanes=merged
      .filter(a=>a&&a.lat!=null&&a.lon!=null&&a.lat!==''&&a.lon!==''&&Number.isFinite(Number(a.lat))&&Number.isFinite(Number(a.lon)))
      .map(a=>normalize(a,s))
      .filter(p=>nm(p.d)<=150)
      .sort((a,b)=>a.d-b.d);

    planes=retainRecentPlanes(mergeTrackedPlanes(localPlanes,remoteKsuPlanes));
    attachAvinorMatches();
    planes=preserveKsuLastKnown(planes);
    lastGoodPlanes=planes.map(p=>({...p}));
    updateTrackHistory(planes);
    ingestSharedTracks(sharedTracks);
    window.KsuOffshoreCoverage?.observe(planes);
    // Only verified KSU flights and strong observed approaches receive automatic route lookup.
    if(proximityCrossings(planes).length)playProximityTone();
    renderProximityAlert(planes);
    document.body.dataset.liveSource='direct';
    phase='kartvisning';
    render(true);
    phase='ruteoppfølging';
    // The explicit 25 NM pilot runs one FREE lookup per flight/day, no paid fallback.
    queueAutomaticKsuRouteLookup(planes);
    queueOverflightRouteLookup();
    queueMissedRouteRetry();
    void runFreeRoutePilot25(planes);
  }catch(e){
    const detail=String(e?.message||e);
    console.error('Flyradar refresh: '+phase,e);
    recordAdminStatus('flydata-feil',{phase,error:detail,source:fiRescueServer||null});
    if(phase!=='datakilde'){
      // A rendering or route error must not invalidate a successful data fetch.
      sourceState.fi='OK';updateAdsbSourceLabel('direct');
      document.body.dataset.liveSource='render-error';
      $('status').textContent='Flydata mottatt – feil i '+phase+': '+detail;
      $('status').className='err';
      return;
    }
    if($('proximity-alert'))$('proximity-alert').hidden=true;
    sourceState.fi='feil';
    updateAdsbSourceLabel('direct');
    if(lastGoodPlanes.length){
      planes=lastGoodPlanes.map(p=>({...p}));
      const localCount=aircraftSnapshotStats(planes).nearCount;
      $('status').textContent=`${localCount} fly innen 50 NM · viser sist kjente data`;
      $('status').className='muted';
      document.body.dataset.liveSource='stale';
      try{render(false);}catch(renderError){console.error('Visning av sist kjente flydata feilet',renderError);}
      return;
    }
    document.body.dataset.liveSource='unavailable';
    $('status').textContent='Flydata feilet: '+(fiRescueError||e.message);$('status').className='err';
    $('cards').innerHTML='<div class="card">Kunne ikke hente live-data. Kontroller nettverk eller prøv Oppdater igjen.</div>';
  }
}
function airportCoords(a){
  if(!a)return null;
  // KSU must always resolve to Kvernberget, never a provider's city centroid.
  if([a.iata,a.icao,a.code].some(code=>['KSU','ENKB'].includes(String(code||'').trim().toUpperCase())))
    return [mapAreas.airport.lat,mapAreas.airport.lon];
  const lat=+(a.lat??a.latitude??a.position?.lat);
  const lon=+(a.lon??a.lng??a.longitude??a.position?.lon??a.position?.lng);
  return Number.isFinite(lat)&&Number.isFinite(lon)?[lat,lon]:null;
}
// Missing airport coordinates are resolved asynchronously for the selected
// flight; a confirmed airport location always takes precedence over city context.
let selectedRouteRevision=0;
const KNOWN_ROUTE_AIRPORTS=Object.freeze({
  // Airport points, not flight track fixes. Enable code-only HEL-DFW routes.
  HEL:[60.3172,24.9633],
  EFHK:[60.3172,24.9633],
  DFW:[32.8998,-97.0403],
  KDFW:[32.8998,-97.0403]
});
function routeAirportEndpoint(a){
  const code=String(a?.iata||a?.icao||a?.code||'').trim().toUpperCase();
  const known=KNOWN_ROUTE_AIRPORTS[code];
  if(!airportCoords(a)&&known)return {point:known,approximate:false,label:airportLabel(a)};
  return null;
}
function routeAirportPair(p){
  const r=p?.routeData;
  if(!r||r.plausible===false)return null;
  const listed=Array.isArray(r._airports)?r._airports:[];
  if(listed.length>=2&&validRouteAirport(listed[0])&&validRouteAirport(listed[listed.length-1]))
    return [listed[0],listed[listed.length-1]];
  // The detail card already accepts confirmed airport codes without _airports.
  // Never synthesize a route from an inferred or unconfirmed destination.
  const codes=String(r.airport_codes||'').toUpperCase().match(/^([A-Z]{3,4})[-_]([A-Z]{3,4})$/);
  return codes?[{iata:codes[1]},{iata:codes[2]}]:null;
}
function drawRoute(p){
  const revision=++selectedRouteRevision;
  routeLayer.clearLayers();
  if(!p||!Number.isFinite(Number(p.lat))||!Number.isFinite(Number(p.lon)))return;
  const airports=routeAirportPair(p);
  if(!airports)return;
  const flightIdentity=planeKey(p);
  const initialLat=Number(p.lat),initialLon=Number(p.lon);
  const endpoint=a=>routeAirportEndpoint(a)||overflightRoutePoint(a);
  void Promise.all(airports.map(endpoint)).then(results=>{
    if(revision!==selectedRouteRevision||!selected||planeKey(selected)!==flightIdentity)return;
    const plane=[initialLat,initialLon];
    const [departure,arrival]=results;
    // Do not represent approximate geography as an exact airport or flown path.
    for(const [result,airport,kind] of [
      [departure,airports[0],'departure'],[arrival,airports[1],'arrival']
    ]){
      if(!result)continue;
      const code=airport.iata||airport.icao||airport.code||'BY';
      const name=result.approximate?'Omtrentlig byområde: '+result.label:airportLabel(airport);
      const color=kind==='departure'?'#43d6e8':'#ffc465';
      const points=kind==='departure'?[result.point,plane]:[plane,result.point];
      L.polyline(points,{color,weight:3,opacity:.92,dashArray:'7 8',
        interactive:false}).addTo(routeLayer);
      L.marker(result.point,{icon:airportIcon(code,result.approximate?name:(airport.city||airport.name||'Flyplass'),kind),
        zIndexOffset:kind==='departure'?700:750})
        .bindTooltip((kind==='departure'?'Fra: ':'Til: ')+name,{direction:'top'})
        .addTo(routeLayer);
    }
  }).catch(e=>console.warn('Kartlinje for flyrute kunne ikke tegnes',e));
}
function highlightSelectedAircraft(){
  const activeKey=selected?planeKey(selected):null;
  for(const [key,entry] of motionMarkers){
    const active=key===activeKey;
    entry.marker.getElement()?.classList.toggle('is-selected',active);
    entry.marker.setZIndexOffset(active?1200:100);
    entry.marker.getElement()?.classList.toggle('proximity-close',!entry.plane?.signalLost&&ksuDistanceNm(entry.plane||{})<=25);
  }
}
function select(p,lookupRoute=true){
  if(!p)return;
  if(lookupRoute){
    // An explicit aircraft click should replace, not coexist with, vessel details.
    manualAircraftKey=planeKey(p);
    holdManualMapControl();manualBannerTarget={source:'aircraft',id:manualAircraftKey};
    selectedVesselTypeKey='';
    manualVesselSelectionUntil=Date.now()+SMART_MAP_MANUAL_MS;
    syncVesselSelectionMarkers();
    if($('cards'))$('cards').hidden=false;
    if($('aircraft-panel-title'))$('aircraft-panel-title').textContent='Valgt fly';
    updateTypeCard(p);
  }
  selected=p;
  highlightSelectedAircraft();
  if(lookupRoute && p.flight && !p.routeData && canLookupRoute(p) && (!specialService(p)||p.ksuFlight)) setTimeout(()=>enrichRoute(p),0);
  drawRoute(p);
  drawTrackAndPrediction(p);
  window.KsuOffshoreMap?.render(p);
  $('hcall').textContent=p.flight||p.reg||p.hex||'Ukjent';
  $('hmeta').textContent=([p.operator,p.reg,p.type,p.desc].filter(Boolean).join(' · ')||p.hex)+(p.source?' · Kilde: '+p.source:'');
  $('hroute').textContent=displayRoute(p);
  $('hdist').textContent=fNm(p.d);
  $('halt').textContent=f(p.alt,' ft');
  $('hspd').textContent=f(p.gs,' kt');
  $('htrk').textContent=f(p.track,'°');
  $('hvr').textContent=f(p.vr,' ft/min');
}
// Detail eligibility is independent of marker visibility and route lookup.
function automaticAircraftDetailEligible(p){
 const d=ksuDistanceNm(p);
 return !p.signalLost&&Number.isFinite(d)&&d<=MAX_AIRCRAFT_FOCUS_NM;
}
function chooseAircraftDetail(list,current,focusKey,manualKey,now,manualUntil){
 const manual=manualKey&&now<manualUntil?list.find(p=>!p.signalLost&&planeKey(p)===manualKey):null;
 if(manual)return manual;
 const eligible=list.filter(automaticAircraftDetailEligible);
 const nearest=eligible.slice().sort((a,b)=>ksuDistanceNm(a)-ksuDistanceNm(b))[0]||null;
 const focused=eligible.find(p=>smartPlaneIdentity(p)===focusKey);
 const retained=current&&eligible.find(p=>planeKey(p)===planeKey(current));
 if(focused)return focused;
 if(nearest&&ksuDistanceNm(nearest)<=25&&(!retained||ksuDistanceNm(retained)>25))return nearest;
 return retained||nearest;
}
function aircraftSnapshotStats(list){
  let nearCount=0,closest=Infinity;
  for(const p of list){
    if(!p||p.signalLost)continue;
    const d=ksuDistanceNm(p);
    if(!Number.isFinite(d))continue;
    if(d<=50)nearCount++;
    closest=Math.min(closest,d);
  }
  return {nearCount,closestText:Number.isFinite(closest)?closest.toFixed(1)+' NM':'–'};
}
function render(autoFit=false){
  const s=settings();
  let list=planes.slice();
  const {nearCount,closestText}=aircraftSnapshotStats(list);
  const updatedText=new Date().toLocaleTimeString('no-NO');
  $('count').textContent=nearCount;
  $('closest').textContent=closestText;
  $('updated').textContent=updatedText;
  if($('fs-count'))$('fs-count').textContent=nearCount;
  if($('fs-closest'))$('fs-closest').textContent=closestText;
  if($('fs-updated'))$('fs-updated').textContent=updatedText;
  if($('fs-status'))$('fs-status').textContent=$('status')?.textContent||'';
  if($('fs-aircraft')){
    const p=list.find(p=>!p.signalLost)||null;
    $('fs-aircraft').innerHTML=p
      ? `<b>${p.flight||p.reg||p.hex||'Ukjent'} · ${fNm(p.d)}</b><span>${[p.reg,p.type,ksuFlightInfo(p)?.route||displayRoute(p),ksuOperationalStatus(p),f(p.alt,' ft'),f(p.gs,' kt')].filter(Boolean).join(' · ')}</span>`
      : '<b>Ingen fly</b><span>–</span>';
  }
  const detailCandidates=list.filter(automaticAircraftDetailEligible);
  const priority=priorityKsuAircraft(detailCandidates);
  const local25=detailCandidates.filter(local25Traffic).sort((a,b)=>a.d-b.d)[0]||null;
  const priorityNm=priority?nm(priority.d):Infinity;
  const localWins=Boolean(local25 && (!priority || priorityNm>50));
  const passerby=!priority&&!local25?priorityPasserby(detailCandidates):null;

  // Lokal-first gjelder også aktivt fly, ikke bare kartzoom.
  // Et fly innen 25 NM skal erstatte et gammelt/fjernt valgt fly.
  if(localWins)selected=local25;
  else if(priority && (!selected || ksuPriorityScore(priority)>ksuPriorityScore(selected)))selected=priority;
  else if(passerby && (!selected || !selected.ksuFlight))selected=passerby;
  const visibleKeys=new Set();
  const motionNow=Date.now();
  list.forEach(p=>{
    const key=planeKey(p);
    if(!key)return;
    visibleKeys.add(key);
    let entry=motionMarkers.get(key);
    if(!entry){
      entry={marker:L.marker(interpolatedPlanePosition(p,motionNow),{icon:planeIcon(p)}).addTo(layer),plane:p,heading:getTrackDeg(p)??0};
      entry.marker.on('click',()=>{select(entry.plane);render(false)});
      motionMarkers.set(key,entry);
    }else if(entry.plane!==p){
      const current=motionPosition(entry,motionNow);
      const target=interpolatedPlanePosition(p,motionNow);
      // Preserve the displayed position when a new fix arrives, then blend out
      // the correction instead of snapping back to the raw ADS-B coordinates.
      entry.offset=[current[0]-target[0],current[1]-target[1]];
      entry.correctedAt=motionNow;
      entry.plane=p;
      entry.marker.setIcon(planeIcon({...p,track:entry.heading}));
    }
    const marker=entry.marker;
    const tooltip=`${p.ksuFlight?'KSU · ':observablePasserby(p)?'SE/HØR · ':localRelevant(p)?'NÆR · ':''}${p.flight||p.reg||p.hex} · ${fNm(p.d)}${p.remoteTracked?' · fjernsporing':''}${p.signalLost?' · SIGNAL MISTET':''}`;
    if(marker.getTooltip())marker.setTooltipContent(tooltip);
    else marker.bindTooltip(tooltip,{direction:'top',offset:[0,-15]});
  });
  for(const [key,entry] of motionMarkers){
    if(!visibleKeys.has(key)){
      layer.removeLayer(entry.marker);
      motionMarkers.delete(key);
      liveDistanceState.delete(key);
    }
  }
  const now=Date.now();
  const focusKey=now>=manualVesselSelectionUntil?String(smartMapTarget?.key||'').replace(/^glimt:/,''):'';
  if(now>=manualVesselSelectionUntil)manualAircraftKey='';
  const shown=chooseAircraftDetail(list,selected,focusKey,manualAircraftKey,now,manualVesselSelectionUntil);
  if(shown){
    selected=shown;

    const selectedNm=ksuDistanceNm(shown);
    const selectedKsuFlight=ksuFlightInfo(shown);
    if(!selectedVesselTypeKey){
      if($('cards'))$('cards').hidden=false;
      if($('aircraft-panel-title'))$('aircraft-panel-title').textContent=
        selectedKsuFlight?'KSU-trafikk':selectedNm<=10?'Aktivt fly nær KSU':
        selectedNm<=25?'Fly nær KSU':'Fly i området';
    }
    const rp=routeCardParts(shown);
    const service=specialService(shown);
    const ksuInfo=ksuFlightInfo(shown);
    const hasConfirmedRoute=Boolean(ksuInfo||rp);
    const inferred=hasConfirmedRoute?null:inferredRouteLabel(shown);
    const observedDeparture=hasConfirmedRoute?'':observedDepartureLabel(shown);
    const ksuAirport=String(shown.ksuFlight?.airport||'').trim().toUpperCase();
    const uncertainKsuRoute=Boolean(ksuInfo && (!ksuAirport || ksuAirport==='KSU' || ksuAirport==='ENKB'));
    const routeBlock=uncertainKsuRoute
      ? `<div class="flight-route fallback"><div class="route-loading">Offshorehelikopter · destinasjon ikke bekreftet</div></div>`
      : ksuInfo
      ? `<div class="flight-route">
          <div class="route-end"><b>${ksuInfo.direction==='Ankomst KSU'?(shown.ksuFlight?.airport||'–'):'KSU'}</b><span>${ksuInfo.direction==='Ankomst KSU'?'Avgang':'Kristiansund'}</span></div>
          <div class="route-arrow"><span>✈</span><i></i></div>
          <div class="route-end"><b>${ksuInfo.direction==='Ankomst KSU'?'KSU':(shown.ksuFlight?.airport||'–')}</b><span>${ksuInfo.direction==='Ankomst KSU'?'Kristiansund':'Destinasjon'}</span></div>
        </div>`
      : rp
        ? `<div class="flight-route">
            <div class="route-end"><b>${rp.fromCode}</b><span>${rp.fromPlace}</span></div>
            <div class="route-arrow"><span>✈</span><i></i></div>
            <div class="route-end"><b>${rp.toCode}</b><span>${rp.toPlace}</span></div>
          </div>`
        : inferred
          ? `<div class="flight-route fallback inferred"><div class="route-loading">${observedDeparture?observedDeparture+' · ':''}Sannsynlig destinasjon: ${inferred.code} · ${inferred.name}</div></div>`
          : `<div class="flight-route fallback"><div class="route-loading">${observedDeparture?observedDeparture+' · Destinasjon ikke bekreftet':(routeLookupLabel(shown)||'Avgang og destinasjon ikke bekreftet')}</div></div>`;
    const aircraftDetailsKey=planeKey(shown);
    const previousDetails=$('cards').querySelector('.aircraft-technical-details');
    const keepAircraftDetails=Boolean($('cards').dataset.detailsKey===aircraftDetailsKey&&previousDetails?.open);
    const restoreSummaryFocus=Boolean($('cards').dataset.detailsKey===aircraftDetailsKey&&previousDetails?.querySelector('summary')===document.activeElement);
    const mapAttrs=window.KsuTrafficObjectMap?.attrs('aircraft',aircraftDetailsKey)||'';
    $('cards').innerHTML=`<div class="card aircraft-card ${localRelevant(shown)?'local-card':''}">
      <div class="aircraft-head"${mapAttrs}>
        <div>
          <div class="aircraft-title">
            <span class="call">${shown.flight||shown.reg||shown.hex||'Ukjent'}</span>
             ${shown.ksuFlight?.flight_id && compactFlightId(shown.ksuFlight.flight_id)!==compactFlightId(shown.flight)?`<span class="type-pill">${shown.ksuFlight.flight_id}</span>`:''}
            ${shown.type?`<span class="type-pill">${shown.type}</span>`:''}
          </div>
          <div class="operator">${escapeVesselText(shown.operator||aircraftAirlineIcon(shown)?.name||service||shown.desc||'')}</div>
          ${specialFlightCategory(shown)?`<div class="special-flight-tag" data-special-role="${specialFlightCategory(shown).id}">${specialFlightCategory(shown).label}</div>`:''}
        </div>
        <div><div class="dist">${shown.signalLost?'Siste kjente avstand · ':''}${liveDistanceText(shown)}</div>${mapAttrs?'<span class="traffic-map-hint">⌖ Vis på kart</span>':''}</div>
      </div>
      ${ksuInfo?`<div class="ksu-flight"><b>${shown.ksuFlight?._inferredKsuMatch?'Mulig KSU-avgang':ksuInfo.direction}</b><span>${uncertainKsuRoute?'Rute ikke bekreftet':ksuInfo.route} · planlagt ${ksuInfo.time}${ksuInfo.status?' · '+ksuInfo.status:''}${shown.ksuFlight?._inferredKsuMatch?' · sannsynlig kobling, ikke bekreftet':''}</span></div>`:''}
      ${routeBlock}
      <div class="movement-status ${shown.ksuFlight?'ksu':inferred?'inferred':''}">${shown.signalLost?signalStateText(shown):(shown.ksuFlight?ksuOperationalStatus(shown):(inferred?`Sannsynlig mot ${inferred.code}`:ksuOperationalStatus(shown)))}</div>
      ${visibilityHint(shown)?`<div class="movement-status">${visibilityHint(shown)}</div>`:''}
      <div class="aircraft-metrics">
        <div><span>HØYDE</span><b>${f(shown.alt,' ft')}</b>${shown.alt!=null&&shown.alt!==''&&Number.isFinite(Number(shown.alt))?`<small>${Math.round(Number(shown.alt)*0.3048).toLocaleString('nb-NO')} m</small>`:''}</div>
        <div><span>FART</span><b>${f(shown.gs,' kt')}</b>${shown.gs!=null&&shown.gs!==''&&Number.isFinite(Number(shown.gs))?`<small>${Math.round(Number(shown.gs)*1.852)} km/t</small>`:''}</div>
        <div><span>KURS</span><b>${f(shown.track,'°')}</b></div>
        <div><span>VERT.</span><b>${f(shown.vr,' ft/min')}</b></div>
      </div>
      <details class="aircraft-technical-details live-technical-details"${keepAircraftDetails?' open':''}><summary>Flere flydetaljer</summary>
      ${pilot25LookupStatus(shown)?`<div class="route-pilot-note">${pilot25LookupStatus(shown)}</div>`:''}
      <div class="aircraft-foot">
        <span>${shown.reg?('REG. '+escapeVesselText(shown.reg)):''}</span>
        <span>${shown.hex?'ICAO HEX: '+escapeVesselText(shown.hex.toUpperCase()):''}</span>
      </div>
      <div class="movement hidden">${shown.signalLost?(signalStateText(shown).startsWith('Parkert')?'Siste kjente posisjon ved flyplass':signalStateText(shown).startsWith('Landet')?'Siste kjente posisjon etter landing':'Viser siste kjente posisjon'):movementText(shown)}</div>
      <div class="vessel-detail-fields">${!shown.signalLost&&!confirmedGround(shown)&&shown.vr!=null&&shown.vr!==''&&Number.isFinite(Number(shown.vr))?`<span>Høydeendring: ${Number(shown.vr)>300?'Stiger':Number(shown.vr)<-300?'Synker':'Omtrent stabil'}</span>`:''}${Number.isFinite(shown.reportedPositionAt)?`<span>Posisjonsalder: ${Math.max(0,Math.round((Date.now()-shown.reportedPositionAt)/1000))} sek</span>`:''}</div>
      <div class="source">${escapeVesselText(shown.source||'')}</div></details>
    </div>`;
    $('cards').dataset.detailsKey=aircraftDetailsKey;
    if(restoreSummaryFocus)$('cards').querySelector('.aircraft-technical-details summary')?.focus({preventScroll:true});
    select(shown,false);
    updateTypeCard(shown);
    // Confirmed routes are already available in the detail card; do not
    // require another paid lookup merely to show their map overview.
    // Keep local automatic framing; routes remain on the route layer.
  }else{
    selected=null;
    if($('aircraft-panel-title'))$('aircraft-panel-title').textContent='Fly i området';
    $('cards').innerHTML='';
    updateTypeCard(null);
    highlightSelectedAircraft();
    routeLayer.clearLayers();
    window.KsuOffshoreMap?.render(null);
  }
  // Keep detail selection synchronized with the latest aircraft priority, not only the 30s AIS poll.
  autoSelectHarborVessel();
  if(autoFit) fitMap(list,s);
  updateMapFocusStatus();
  queueImmersiveTargetVisibility();
}
function toggleDisplay(){
  display=!display;
  document.body.classList.toggle('display-on',display);
  $('hero').classList.toggle('on',display);
  $('map').classList.toggle('hidden',display);
  $('cards').classList.toggle('hidden',display);
  $('stats').classList.toggle('hidden',display);
  $('mode').textContent=display?'Tilbake':'Displaymodus';
  if(display && selected)select(selected);
  if(!display)setTimeout(()=>map.invalidateSize(),50);
}
if($('mode'))$('mode').onclick=toggleDisplay;
if($('notify'))$('notify').onclick=toggleNotifications;
(function(){
 const panel=$('push-category-panel'),status=$('push-category-status'),test=$('push-test'),save=$('push-category-save');
 if(!panel||!status||!test||!save)return;
 const boxes=PUSH_CATEGORY_KEYS.map(key=>({key,input:$('push-'+key)})).filter(x=>x.input);
 for(const {key,input} of boxes)input.checked=chosenPushCategories().includes(key);
 let busy=false;
 function show(message){status.textContent=message;}
 function render(){
  const enabled=notificationsEnabled();
  test.disabled=busy||notificationBusy||!enabled;
  save.disabled=busy||notificationBusy||!enabled;
  const toggle=$('notify');const disabled=busy||notificationBusy;if(toggle.disabled!==disabled)toggle.disabled=disabled;
  for(const {input} of boxes)input.disabled=busy;
 }
 for(const {input} of boxes)input.addEventListener('change',()=>{
  try{localStorage.setItem(PUSH_CATEGORIES_KEY,JSON.stringify(boxes.filter(x=>x.input.checked).map(x=>x.key)));}catch{}
  show('Valgene er lagret på enheten. Trykk Lagre varsler for å oppdatere serveren.');
 });
 save.addEventListener('click',async()=>{
  if(busy||!notificationsEnabled())return;
  busy=true;render();show('Lagrer varslingsvalg…');
  try{const ok=await subscribeBackgroundPush();show(ok?'Varslingsvalg lagret på serveren.':'Kunne ikke lagre på serveren. Prøv igjen.');}catch{show('Kunne ikke lagre på serveren. Prøv igjen.');}
  finally{busy=false;render();}
 });
 test.addEventListener('click',async()=>{
  if(busy||!notificationsEnabled())return;
  busy=true;render();show('Sender test fra serveren…');
  try{
   if(!(await subscribeBackgroundPush())||!notificationsEnabled())throw Error('registration');
   const reg=await navigator.serviceWorker.ready;
   const sub=await reg.pushManager.getSubscription();
   if(!sub)throw Error('subscription');
   const response=await fetch('https://flyradar-ksu.vidar-skoglund.workers.dev/push/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(sub.toJSON())});
   show(response.ok?'Testmelding akseptert av push-tjenesten. Kontroller at mobilen mottar den.':response.status===429?'Vent ett minutt før ny test.':'Testen feilet. Kontroller varslingsinnstillingene.');
  }catch{show('Kunne ikke sende test. Kontroller varslingsinnstillingene.');}
  finally{busy=false;render();}
 });
 $('notify').addEventListener('click',()=>setTimeout(render,0));
 new MutationObserver(render).observe($('notify'),{attributes:true,attributeFilter:['aria-pressed','disabled']});
 render();
})();
renderNotificationButton();
window.addEventListener('storage',event=>{if(event.key===NOTIFICATION_PREF_KEY){notificationPreference=event.newValue;renderNotificationButton();}});
if($('proximity-sound'))$('proximity-sound').onclick=toggleProximitySound;
renderProximitySoundButton();
document.addEventListener('pointerdown',()=>{if(proximitySound)void unlockProximityAudio();},{once:true});
document.addEventListener('keydown',()=>{if(proximitySound)void unlockProximityAudio();},{once:true});
let refreshTimer=null;
function interpolatedPlanePosition(p,now=Date.now()){
  if(!p||!Number.isFinite(Number(p.lat))||!Number.isFinite(Number(p.lon)))return null;
  const gs=Number(p.gs);
  const tr=getTrackDeg(p);
  if(!Number.isFinite(gs)||gs<=0||tr===null)return [p.lat,p.lon];

  // Lost signals stay at the last fix. Ground tracks get only a short
  // prediction horizon: taxiing aircraft may stop or turn at any moment.
  if(p.signalLost)return [p.lat,p.lon];
  const ageSec=Math.max(0,(now-Number(p.positionAt||now))/1000);
  const ground=isGroundOrTaxi(p);
  const horizon=ground?2:10;
  const tail=ground?1:4;
  // Smoothly approach a bounded prediction distance, without an abrupt stop.
  const effectiveSec=ageSec<=horizon?ageSec:
    horizon+tail*(1-Math.exp(-(ageSec-horizon)/tail));
  return destinationPoint(p.lat,p.lon,gs*effectiveSec/3600,tr);
}
function rawLiveDistanceNm(p,now=Date.now()){
  if(!p)return null;
  const key=planeKey(p);
  const entry=key?motionMarkers.get(key):null;
  const pos=entry?motionPosition(entry,now):interpolatedPlanePosition(p,now);
  if(!pos)return Number.isFinite(Number(p.d))?nm(p.d):null;
  return nm(dist(63.1118,7.8245,pos[0],pos[1]));
}
function smoothedLiveDistanceNm(p,now=Date.now()){
  const target=rawLiveDistanceNm(p,now);
  if(target===null||!Number.isFinite(target))return null;

  const key=planeKey(p)||'selected';
  const old=liveDistanceState.get(key);
  if(!old){
    liveDistanceState.set(key,{value:target,at:now});
    return target;
  }

  const dt=Math.max(0.05,Math.min(2,(now-old.at)/1000));
  const gs=Number(p.gs);
  const physicalRate=Number.isFinite(gs)&&gs>0 ? gs/3600 : 0.03;
  // Tillat litt ekstra korreksjon mot ny ADS-B-posisjon, men unngå synlige hopp.
  const maxRate=Math.max(0.03,physicalRate*1.18);
  const maxStep=maxRate*dt;
  const diff=target-old.value;
  const step=Math.max(-maxStep,Math.min(maxStep,diff));
  const value=old.value+step;

  liveDistanceState.set(key,{value,at:now});
  return value;
}
function liveDistanceText(p,now=Date.now()){
  // Show the measured KSU distance, not the animation-smoothed value.
  const d=ksuDistanceNm(p);
  return Number.isFinite(d)?d.toFixed(1)+' NM':'–';
}
function motionPosition(entry,now){
  const target=interpolatedPlanePosition(entry.plane,now);
  if(!target||!entry.offset)return target;
  const t=Math.max(0,Math.min(1,(now-entry.correctedAt)/3000));
  const remaining=1-t*t*(3-2*t);
  return [target[0]+entry.offset[0]*remaining,target[1]+entry.offset[1]*remaining];
}
let lastMotionFrame=null;
let lastLiveDistancePaint=0;
function animateAircraftMotion(frameAt){
  requestAnimationFrame(animateAircraftMotion);
  if(document.hidden){lastMotionFrame=null;return;}
  const dt=lastMotionFrame===null?0:Math.min(0.1,(frameAt-lastMotionFrame)/1000);
  lastMotionFrame=frameAt;
  const now=Date.now();
  vesselMotionFrame(now);
  for(const entry of motionMarkers.values()){
    const pos=motionPosition(entry,now);
    if(pos)entry.marker.setLatLng(pos);
    const heading=getTrackDeg(entry.plane)??entry.heading;
    const turn=((heading-entry.heading+540)%360)-180;
    entry.heading=(entry.heading+turn*(1-Math.exp(-dt/0.5))+360)%360;
    const icon=entry.marker.getElement()?.querySelector('.plane-marker');
    if(icon)icon.style.transform=`rotate(${entry.heading}deg)`;
  }

  // Oppdater NM-visningen jevnt mellom nye ADS-B-fikser, uten ekstra API-kall.
  if(now-lastLiveDistancePaint>=200){
    lastLiveDistancePaint=now;

    if(selected){
      const liveText=liveDistanceText(selected,now);
      const cardDist=document.querySelector('.aircraft-card .dist');
      if(cardDist)cardDist.textContent=liveText;
      if($('hdist'))$('hdist').textContent=liveText;
    }

    // The header count and closest distance are both rendered from the same
    // received snapshot. Do not overwrite just the distance with animation.
  }
}
// Explicit navigation only: reuse a current map marker, never infer a position.
function trafficObjectTarget(kind,key){
 if(!key)return null;
 if(kind==='vessel'){
  const object=vessels.find(v=>vesselKey(v)===key);
  const marker=vesselMarkers.get(key);
  return object&&marker?{object,marker,layerKey:'vessels'}:null;
 }
 if(kind==='flight'){
  const flight=avinorFlights.find(f=>avinorFlightKey(f)===key);
  if(!flight||String(flight.status_code||'').toUpperCase()==='C'||!upcomingSchedule(flight,Date.now()))return null;
  const matches=planes.filter(p=>!p.signalLost&&p.ksuFlight&&!p.ksuFlight._inferredKsuMatch&&avinorFlightKey(p.ksuFlight)===key);
  if(matches.length!==1)return null;
  key=planeKey(matches[0]);
 }else if(kind!=='aircraft')return null;
 const object=planes.find(p=>!p.signalLost&&planeKey(p)===key);
 const marker=motionMarkers.get(key)?.marker;
 return object&&marker?{object,marker,layerKey:'aircraft'}:null;
}
function showTrafficObject(kind,key){
 const target=trafficObjectTarget(kind,key);
 if(!target||cameraPopupOpen||manualGestureActive)return false;
 const {object,marker,layerKey}=target;
 const checkbox=document.getElementById('map-layer-'+layerKey);
 if(checkbox&&!checkbox.checked){
  checkbox.checked=true;
  checkbox.dispatchEvent(new Event('change',{bubbles:true}));
 }
 if(!map.hasLayer(marker))return false;
 if(autoMapTransition){map.stop();autoMapTransition=false;}
 holdManualMapControl();
 map.closePopup();
 map.getContainer().scrollIntoView?.({block:'start',behavior:'auto'});
 map.invalidateSize({pan:false});

 if(layerKey==='vessels'){
  marker.fire('click');
  marker.openPopup();
 }else{
  manualAircraftKey=planeKey(object);
  manualBannerTarget={source:'aircraft',id:manualAircraftKey};
  selectedVesselTypeKey='';
  manualVesselSelectionUntil=Date.now()+SMART_MAP_MANUAL_MS;
  syncVesselSelectionMarkers();
  selected=object;
  render(false);
 }
 updateMapFocusStatus();
 frameTrafficWithCity(marker,layerKey);
 return true;
}
function frameTrafficWithCity(marker,layerKey){
 const point=marker.getLatLng(),city=kristiansundPoint();
 const rect=map.getContainer().getBoundingClientRect();
 let right=40,bottom=40;
 if(document.body.classList.contains('radar-immersive')){
  const panel=document.querySelector('.nearest-panel');
  const cover=panel?.getBoundingClientRect();
  if(cover&&cover.width>0&&cover.height>0){
   if(window.matchMedia('(orientation: landscape)').matches)right+=Math.max(0,rect.right-cover.left);
   else bottom+=Math.max(0,rect.bottom-cover.top);
  }
 }
 const options={paddingTopLeft:[40,50],paddingBottomRight:[Math.min(right,Math.max(40,rect.width-140)),Math.min(bottom,Math.max(40,rect.height-140))],maxZoom:layerKey==='aircraft'?11:14,animate:true,duration:0.65};
 map.flyToBounds(L.latLngBounds([city,point]),options);
}
function trafficObjectAttrs(kind,key){
 return trafficObjectTarget(kind,key)?' role="button" tabindex="0" data-live-map-kind="'+kind+'" data-live-map-key="'+encodeURIComponent(key)+'" aria-label="Vis objekt på kartet"':'';
}
window.KsuTrafficObjectMap={
 has:(kind,key)=>Boolean(trafficObjectTarget(kind,key)),
 show:showTrafficObject,attrs:trafficObjectAttrs,
 syncHeader(node,kind,key){
  if(!node)return;
  const available=Boolean(trafficObjectTarget(kind,key));
  for(const [name,value] of [['role','button'],['tabindex','0'],['data-live-map-kind',kind],['data-live-map-key',encodeURIComponent(key)],['aria-label','Vis objekt på kartet']]){
   if(available)node.setAttribute(name,value);else node.removeAttribute(name);
  }
  const hint=node.querySelector('.traffic-map-hint');if(hint)hint.hidden=!available;
 }
};
function activateTrafficMapRow(event){
 const node=event.target?.closest?.('[data-live-map-kind][data-live-map-key]');
 if(!node)return;
 if(event.type==='keydown'&&!['Enter',' '].includes(event.key))return;
 event.preventDefault();
 const kind=node.getAttribute('data-live-map-kind');
 let key;try{key=decodeURIComponent(node.getAttribute('data-live-map-key'));}catch(_){return;}
 if(!showTrafficObject(kind,key)){
  node.removeAttribute('role');node.removeAttribute('tabindex');node.removeAttribute('data-live-map-kind');node.removeAttribute('data-live-map-key');node.removeAttribute('aria-label');
  const hint=node.querySelector('.traffic-map-hint');if(hint)hint.hidden=true;
 }
}
document.addEventListener('click',activateTrafficMapRow);
document.addEventListener('keydown',activateTrafficMapRow);
function nextRefreshMs(){ return 5000; } // Aircraft snapshot every 5 seconds; vessel polling unchanged.
async function adaptiveRefresh(){
  if(refreshTimer)clearTimeout(refreshTimer);
  try{await refresh();}catch(error){
    console.error('Flyradar oppdateringsfeil',error);
    recordAdminStatus('oppdateringsfeil',{error:String(error?.message||error)});
    if($('status')){$('status').textContent='Oppdateringsfeil: '+String(error?.message||error);$('status').className='err';}
  }finally{refreshTimer=setTimeout(adaptiveRefresh,nextRefreshMs());}
}
setInterval(renderAvinor,30000);
loadAvinor();loadOffshore();loadVessels();adaptiveRefresh();setInterval(loadAvinor,600000);setInterval(loadVessels,30000);requestAnimationFrame(animateAircraftMotion);

// Potential pilot transfers are hypotheses inferred from several fresh AIS fixes,
// never confirmation of an assignment or boarding. No external API calls.
const pilotEncounters=new Map();
function pilotVessel(v){
 const name=String(v?.name||'').trim().toUpperCase();
 return /^(?:LOS[ -]?\d{1,4}|LOSB[AÅ]T[ -]?\d+|PILOT[ -]?(?:BOAT|\d))/i.test(name);
}
function pilotEncounterHeadlines(){
 const now=Date.now(),out=[],activeKeys=new Set();
 const pilots=vessels.filter(v=>pilotVessel(v)&&Number(v.speed)>=3.5).slice(0,8);
 const targets=vessels.filter(v=>!pilotVessel(v)&&Number(v.speed)>=1.5 &&
   Number.isFinite(Number(v.lat))&&Number.isFinite(Number(v.lon))).slice(0,120);
 for(const pilot of pilots){
  const pKey=vesselKey(pilot),pRow=vesselMotionHistory.get(pKey);
  if(!pKey||!pRow||!Number.isFinite(Number(pilot.lat))||!Number.isFinite(Number(pilot.lon))||
     now-pRow.at>90000)continue;
  for(const target of targets){
   const tKey=vesselKey(target),tRow=vesselMotionHistory.get(tKey);
   if(!tKey||tKey===pKey||!tRow||now-tRow.at>90000)continue;
   const gap=nm(dist(Number(pilot.lat),Number(pilot.lon),Number(target.lat),Number(target.lon)));
   if(!Number.isFinite(gap)||gap>2.5)continue;
   const pair=pKey+'|'+tKey;
   activeKeys.add(pair);
   const prev=pilotEncounters.get(pair);
   // Ignore repeated polling of an unchanged AIS fix.
   const newFix=Boolean(prev&&(pRow.at>prev.pilotAt||tRow.at>prev.targetAt));
   if(!prev){
    pilotEncounters.set(pair,{gap,pilotAt:pRow.at,targetAt:tRow.at,started:now,at:now,closing:0});
    continue;
   }
   if(newFix){
    const closing=prev.gap-gap;
    const reliable=closing>=0.05&&closing<=0.9;
    pilotEncounters.set(pair,{gap,pilotAt:pRow.at,targetAt:tRow.at,
      started:prev.started,at:now,closing:reliable?prev.closing+1:0});
   }
   const state=pilotEncounters.get(pair);
   if(state.closing<2||now-state.started<45000||gap>1.5)continue;
   const bearing=bearingBetween(Number(pilot.lat),Number(pilot.lon),Number(target.lat),Number(target.lon));
   const course=Number(pilot.course);
   if(!Number.isFinite(course)||angleDiff(course,bearing)>75)continue;
   const pilotName=String(pilot.name||'Losbåt').trim().slice(0,28);
   const vesselName=String(target.name||'fartøy').trim().slice(0,32);
   out.push({level:3,category:'MULIG LOSOPERASJON',
      message:pilotName+' nærmer seg '+vesselName,
      detail:'AIS-spor viser redusert avstand · '+gap.toFixed(1)+' NM · losoppdrag ikke bekreftet'});
  }
 }
 for(const [key,state] of pilotEncounters){
  if(!activeKeys.has(key)||now-state.at>5*60*1000)pilotEncounters.delete(key);
 }
 return out.sort((a,b)=>a.detail.localeCompare(b.detail)).slice(0,1);
}
// Read-only summary for the fixed-height information bar.
// Do not infer a confirmed arrival, destination or harbour call from tracking alone.
window.KsuHeadlineData=()=>{
 const aircraft=planes.filter(p=>!p.signalLost&&Number.isFinite(ksuDistanceNm(p))&&
    (isPriorityResponseRole(specialFlightCategory(p))?ksuDistanceNm(p)<=50&&cityFocusDistanceNm(Number(p.lat),Number(p.lon))<=50:ksuDistanceNm(p)<=18))
  .sort((a,b)=>Number(isPriorityResponseRole(specialFlightCategory(b)))-Number(isPriorityResponseRole(specialFlightCategory(a)))||ksuDistanceNm(a)-ksuDistanceNm(b)).slice(0,3)
  .map(p=>{
   const flight=ksuFlightInfo(p);
   const label=String(p.flight||p.reg||p.hex||'Fly').trim().slice(0,24);
   const movement=ksuMovementStatus(p).label;
   const role=specialFlightCategory(p);
   if(isPriorityResponseRole(role))return {level:0,priorityResponse:true,category:'FLYTRAFIKK',message:role.label+' · '+label,detail:'Registrert flyposisjon · '+ksuDistanceNm(p).toFixed(1)+' NM fra KSU · '+movement};
   if(flight?.direction==='Ankomst KSU' && /innflyging|mot KSU|til KSU/i.test(movement))
    return {level:3,category:'FLYTRAFIKK',message:label+' nærmer seg Kvernberget',
      detail:'AIS/ADS-B flyposisjon · '+ksuDistanceNm(p).toFixed(1)+' NM fra flyplassen'};
   if(/innflyging/i.test(movement))
    return {level:3,category:'FLYTRAFIKK',message:label+' · mulig innflyging ved Kvernberget',
      detail:'Basert på observert posisjon og bevegelse · '+ksuDistanceNm(p).toFixed(1)+' NM'};
   return null;
  }).filter(Boolean);
 const ship=vessels.filter(v=>!routineLocalFerry(v)&&Number.isFinite(Number(v.speed))&&Number(v.speed)>=1.5)
  .slice(0,30).map(v=>{
   const context=vesselMovementContext(v);
   if(context.title!=='Fartøy nærmer seg havneområdet')return null;
   return {level:3,category:'BÅTTRAFIKK',message:(v.name||'Fartøy')+' nærmer seg havneområdet',
     detail:'Bevegelse registrert i AIS · havneanløp ikke bekreftet'};
  }).filter(Boolean).slice(0,2);
 const event=harbourMovementEvent;
 const harbourNews=event&&Date.now()<event.expires
  ?[{level:3,category:'BÅTTRAFIKK',
      message:event.name+' har begynt å bevege seg i havnen',
      detail:'AIS: bekreftet bevegelse etter minst 5 minutter i ro'}]:[];
 const now=Date.now();
 const nearbyThunder=thunderSourceHealth.lightning&&now-thunderLoadedAt<180000
   ?thunderStrikes.filter(r=>thunderAge(r,now)>=-1&&thunderAge(r,now)<=60&&cityFocusDistanceNm(r.lat,r.lon)<=LOCAL_FOCUS_NM)
     .sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)):[];
 const recentThunder=nearbyThunder.filter(r=>thunderAge(r,now)<=15);
 const nearestThunder=nearbyThunder.reduce((best,r)=>Math.min(best,thunderDistance(r.lat,r.lon)),Infinity);
 const thunderNews=nearbyThunder.length?[{
   level:recentThunder.length&&nearestThunder<=LOCAL_FOCUS_NM*1.852?1:3,
   category:'LYN OG TORDEN',mapSource:'lightning',mapId:nearbyThunder[0].id,
   message:recentThunder.length?'Lyn registrert '+Math.round(thunderDistance(nearbyThunder[0].lat,nearbyThunder[0].lon))+' km fra Kristiansund':
     'Lynaktivitet siste time: '+nearbyThunder.length+' registreringer',
   detail:'MET Frost · siste kl. '+new Date(nearbyThunder[0].time).toLocaleTimeString('no-NO',{hour:'2-digit',minute:'2-digit'})+
     ' · nærmeste '+Math.round(nearestThunder)+' km · '+recentThunder.length+' siste 15 min'
 }]:[];
 return [...thunderNews,...aircraft,...harbourNews,...pilotEncounterHeadlines(),...ship];
};
document.addEventListener('fullscreenchange',()=>{
  setTimeout(()=>{
    try{
      map.invalidateSize(true);
      // Preserve manual map position when entering or leaving fullscreen.
    }catch(e){}
  },120);
});
if('serviceWorker' in navigator){navigator.serviceWorker.register('./sw.js').then(async()=>{if(notificationPreference==='off'&&!notificationBusy){notificationStopFailed=!(await stopBackgroundNotifications());renderNotificationButton();}}).catch(()=>{});}


// Explicit read-only snapshot for opt-in local photo identification.
// Only current, publicly observed positions are exposed; never store photo GPS.
window.KsuPhotoCandidates=function(){
 const finite=x=>Number.isFinite(Number(x));
 const items=[];
 const fresh=(t)=>Number.isFinite(t)&&Math.abs(Date.now()-t)<=5*60*1000;
 const aisTime=(v)=>{
  const raw=String(v||'').trim().replace(' ','T');
  if(!raw)return NaN;
  const iso=/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw:raw+'Z';
  return Date.parse(iso);
 };
 for(const p of planes){
  if(p.signalLost||p.lat==null||p.lon==null||!finite(p.lat)||!finite(p.lon)||
     !fresh(Number(p.positionAt)))continue;
  items.push({kind:'plane',name:String(p.reg||p.flight||p.hex||'Ukjent fly').slice(0,70),
   lat:Number(p.lat),lon:Number(p.lon),stale:false});
 }
 for(const v of vessels){
  if(v.lat==null||v.lon==null||!finite(v.lat)||!finite(v.lon)||
     !fresh(aisTime(v.msgtime)))continue;
  items.push({kind:'ship',name:String(v.name||v.mmsi||'Ukjent fartøy').slice(0,70),
   lat:Number(v.lat),lon:Number(v.lon),stale:false});
 }
 return {at:Date.now(),items};
};

;(()=>{const layers={aircraft:[layer,routeLayer,trackLayer],vessels:[vesselLayer,vesselGuideLayer],thunder:[thunderLayer,weatherAlertLayer],water:[waterNoticeLayer],cameras:[harborCameraLayer],aquaculture:[aquacultureLayer],traffic:[trafficNoticeLayer],police:[policeNoticeLayer]};for(const [key,groups] of Object.entries(layers)){const input=document.getElementById('map-layer-'+key);if(!input)continue;try{input.checked=localStorage.getItem('ksu-map-layer-'+key)!=='off';}catch(e){}function apply(){for(const group of groups){if(input.checked){if(!map.hasLayer(group))group.addTo(map);}else if(map.hasLayer(group))map.removeLayer(group);}}input.addEventListener('change',()=>{apply();try{localStorage.setItem('ksu-map-layer-'+key,input.checked?'on':'off');}catch(e){}if(key==='aircraft'||key==='vessels'){if(autoMapTransition){map.stop();autoMapTransition=false;}overflightIntroUntil=0;smartMapTarget={key:'normal',rank:0};smartMapLastTrafficAt=0;smartMapLastMoveAt=0;fitMap(planes,settings());}});apply();}})();


// Status of received snapshots, not a guarantee of complete traffic coverage.
window.KsuTrafficHealth=()=>{
 const now=Date.now(),mode=document.body.dataset.liveSource;
 return {
  aircraft:mode==='direct'&&fiRescueLastSuccess>0&&now-fiRescueLastSuccess<180000?'available':
    mode==='render-error'?'limited':mode==='stale'?'limited':mode==='paused'?'paused':
    !fiRescueLastAttempt?'pending':'unavailable',
  vessels:lastSuccessfulAisAt>0&&now-lastSuccessfulAisAt<90000&&!lastAisRefreshError?'available':
    lastSuccessfulAisAt>0&&now-lastSuccessfulAisAt<=600000?'limited':
    !lastSuccessfulAisAt&&!lastAisRefreshError?'pending':'unavailable'
 };
};

// Compact, expandable map controls. The settings checkboxes remain the single
// source of truth for layer visibility, persistence and existing focus behavior.
// The editor works on a draft; the map and storage change only when saved.
function openPersonalAreaEditor(onChange){
 const dialog=document.getElementById('personal-area-dialog');
 if(!dialog||dialog.open||!localMapControlAction('manual'))return;
 const el=id=>document.getElementById('personal-area-'+id);
 const choice=el('choice'),name=el('name'),description=el('bounds'),status=el('status');
 const bounds=map.getBounds();
 const captured=[bounds.getSouth(),bounds.getWest(),bounds.getNorth(),bounds.getEast()];
 let editingId='';
 const option=(value,label)=>{const e=document.createElement('option');e.value=value;e.textContent=label;return e;};
 const note=message=>{status.textContent=message;};
 function load(id){
  const a=getPersonalArea(id);editingId=a?.id||'';
  choice.replaceChildren(option('','Nytt område fra kartutsnitt'),...personalFocusAreas.map(p=>option(p.id,p.label)));
  choice.value=editingId;name.value=a?.label||'';
  const b=a?.bounds||captured;
  const valid=normalizePersonalArea({id:'area-draft',label:'Utkast',bounds:b});
  description.textContent=valid?b[0].toFixed(4)+'° N, '+b[1].toFixed(4)+'° Ø – '+b[2].toFixed(4)+'° N, '+b[3].toFixed(4)+'° Ø':'Kartutsnittet er for stort, for lite eller utenfor tillatt kartområde. Lukk vinduet og juster kartet.';
  el('save').disabled=!valid;
  el('delete').disabled=!editingId||!canDeletePersonalArea(editingId);
  el('show').disabled=!a;
  note(a&&!canDeletePersonalArea(a.id)?'Området er i bruk av en profil. Bytt profilens område før sletting.':'');
 }
 choice.onchange=()=>load(choice.value);
 el('save').onclick=()=>{
  if(!editingId&&personalFocusAreas.length>=PERSONAL_AREA_MAX){note('Du kan lagre opptil '+PERSONAL_AREA_MAX+' egne områder.');return;}
  let id=editingId;
  if(!id){let i=1;while(getPersonalArea('area-'+i))i++;id='area-'+i;}
  const draft=normalizePersonalArea({id,label:name.value,bounds:getPersonalArea(editingId)?.bounds||captured});
  if(!draft){note('Skriv et navn og velg et gyldig kartutsnitt.');return;}
  if(personalFocusAreas.some(a=>a.id!==id&&a.label.toLocaleLowerCase('nb')===draft.label.toLocaleLowerCase('nb'))){note('Velg et unikt områdenavn.');return;}
  const next=editingId?personalFocusAreas.map(a=>a.id===id?draft:a):[...personalFocusAreas,draft];
  if(!persistPersonalAreas(next)){note('Kunne ikke lagre lokalt. Ingen endringer er gjort.');return;}
  onChange();load(id);note('Området er lagret og kan velges under Mine profiler.');
 };
 el('show').onclick=()=>{
  const a=getPersonalArea(editingId);
  if(!a||!localMapControlAction('manual'))return;
  dialog.close();
  map.fitBounds([[a.bounds[0],a.bounds[1]],[a.bounds[2],a.bounds[3]]],{animate:false,maxZoom:17});
  onChange();
 };
 el('delete').onclick=()=>{
  const a=getPersonalArea(editingId);
  if(!a||!canDeletePersonalArea(a.id)||!window.confirm('Slette området «'+a.label+'»?'))return;
  if(!persistPersonalAreas(personalFocusAreas.filter(p=>p.id!==a.id))){note('Kunne ikke lagre endringen.');return;}
  onChange();load('');note('Området er slettet.');
 };
 load('');dialog.showModal();
}
function openPersonalProfileEditor(onChange){
 const dialog=document.getElementById('personal-profile-dialog');
 if(!dialog||dialog.open)return;
 const el=id=>document.getElementById('personal-profile-'+id);
 const choice=el('choice'),name=el('name'),area=el('area'),template=el('template'),weights=el('weights'),levels=el('levels'),status=el('status');
 const controls={},levelControls={};
 let editingId='';
 const option=(value,label)=>{const e=document.createElement('option');e.value=value;e.textContent=label;return e;};
 const note=message=>{status.textContent=message;};
 function refreshChoices(){
  choice.replaceChildren(option('','Ny profil'),...personalFocusProfiles.map(p=>option(p.id,p.label)));
  choice.value=editingId;
 }
 function loadDraft(profile){
  editingId=profile?.id||'';
  const draft=profile||normalizePersonalProfile({id:'mine-draft',label:'Min profil',...profileTemplate('balanced')});
  name.value=draft.label;area.value=draft.area;
  for(const [key] of PERSONAL_CATEGORIES)controls[key].value=String(draft.weights[key]||0);
  for(let i=1;i<=5;i++){levelControls[i].hold.value=String(draft.levels[i].hold);levelControls[i].zoom.value=String(draft.levels[i].zoom);}
  el('delete').disabled=!editingId;el('copy').disabled=!editingId||personalFocusProfiles.length>=8;
  refreshChoices();note('');
 }
 function readDraft(){
  let id=editingId;
  if(!id){let i=1;while(personalFocusProfiles.some(p=>p.id==='mine-'+i))i++;id='mine-'+i;}
  return normalizePersonalProfile({id,label:name.value,area:area.value,
   weights:Object.fromEntries(PERSONAL_CATEGORIES.map(([key])=>[key,Number(controls[key].value)])),
   levels:Object.fromEntries(Object.entries(levelControls).map(([key,v])=>[key,{hold:Number(v.hold.value),zoom:Number(v.zoom.value)}]))});
 }
 function save(use){
  if(!editingId&&personalFocusProfiles.length>=8){note('Du kan lagre opptil åtte egne profiler.');return;}
  const draft=readDraft();
  if(!draft){note('Skriv et navn på profilen.');return;}
  if(personalFocusProfiles.some(p=>p.id!==draft.id&&p.label.toLocaleLowerCase('nb')===draft.label.toLocaleLowerCase('nb'))){note('Velg et unikt profilnavn.');return;}
  if((use||explicitMapMode==='profile:'+draft.id)&&(cameraPopupOpen||manualGestureActive)){note('Lukk kameraet eller avslutt kartbevegelsen før du lagrer og bruker profilen.');return;}
  const next=editingId?personalFocusProfiles.map(p=>p.id===editingId?draft:p):[...personalFocusProfiles,draft];
  if(!persistPersonalProfiles(next)){note('Kunne ikke lagre lokalt. Ingen endringer er gjort.');return;}
  if(use||explicitMapMode==='profile:'+draft.id)localMapControlAction('profile:'+draft.id);
  onChange();loadDraft(draft);note('Profil lagret på denne enheten.');
  if(use)dialog.close();
 }
 area.replaceChildren(...Object.entries(MAP_FOCUS_PROFILES).map(([id,p])=>option(id,p.label+' · '+p.radius+' NM')),...personalFocusAreas.map(a=>option(a.id,'Eget område · '+a.label)));
 template.replaceChildren(option('balanced','Balansert standard'),...Object.entries(MAP_FOCUS_PROFILES).map(([id,p])=>option(id,p.label)));
 weights.replaceChildren();
 const names=['Kun kartlag','Lav','Normal','Middels','Høy','Høyest'];
 for(const [key,label] of PERSONAL_CATEGORIES){
  const row=document.createElement('label'),caption=document.createElement('span'),select=document.createElement('select');
  caption.textContent=label;select.setAttribute('aria-label',label+' – prioritet');
  select.replaceChildren(...names.map((n,i)=>option(String(i),i+' – '+n)));
  row.append(caption,select);weights.append(row);controls[key]=select;
 }
 levels.replaceChildren();
 for(let i=1;i<=5;i++){
  const row=document.createElement('div'),caption=document.createElement('strong'),hold=document.createElement('select'),zoom=document.createElement('select');
  caption.textContent='Nivå '+i;
  hold.setAttribute('aria-label','Nivå '+i+' – varighet');
  zoom.setAttribute('aria-label','Nivå '+i+' – zoomtrinn');
  hold.replaceChildren(...Array.from({length:17},(_,j)=>10+j*5).map(n=>option(String(n),n+' sek')));
  zoom.replaceChildren(...[1,2,3,4].map(n=>option(String(n),'+'+n+' zoom')));
  row.append(caption,hold,zoom);levels.append(row);levelControls[i]={hold,zoom};
 }
 choice.onchange=()=>loadDraft(personalFocusProfiles.find(p=>p.id===choice.value));
 el('apply-template').onclick=()=>{
  const p=profileTemplate(template.value);area.value=p.area;
  for(const [key] of PERSONAL_CATEGORIES)controls[key].value=String(p.weights[key]||0);
  for(let i=1;i<=5;i++){levelControls[i].hold.value='45';levelControls[i].zoom.value='3';}
  note('Mal lagt inn i utkastet. Lagre for å beholde endringene.');
 };
 el('save').onclick=()=>save(false);el('use').onclick=()=>save(true);
 el('copy').onclick=()=>{
  if(!editingId||personalFocusProfiles.length>=8)return;
  editingId='';name.value=name.value.slice(0,31)+' – kopi';refreshChoices();el('delete').disabled=true;el('copy').disabled=true;note('Kopi opprettet som utkast. Velg navn og lagre.');
 };
 el('delete').onclick=()=>{
  if(!editingId)return;
  const current=personalFocusProfiles.find(p=>p.id===editingId);
  if(!current||!window.confirm('Slette profilen «'+current.label+'» fra denne enheten?'))return;
  if(explicitMapMode==='profile:'+editingId&&(cameraPopupOpen||manualGestureActive)){note('Avslutt kartbevegelsen før du sletter den aktive profilen.');return;}
  if(!persistPersonalProfiles(personalFocusProfiles.filter(p=>p.id!==editingId))){note('Kunne ikke lagre endringen.');return;}
  if(explicitMapMode==='profile:'+editingId)localMapControlAction('manual');
  onChange();loadDraft(null);note('Profil slettet.');
 };
 loadDraft(personalFocusProfiles.find(p=>'profile:'+p.id===explicitMapMode)||null);
 dialog.showModal();
}
const MAP_PANEL_KEY='ksu-map-control-panel-v1';
const MAP_PANEL_LAYERS=[
 ['aircraft','Fly og helikopter'],['vessels','Fartøy'],['buses','Busser'],
 ['cameras','Webkameraer'],['traffic','Trafikkmeldinger'],['police','Politi'],
 ['thunder','Lyn og vær'],['water','Vann og avløp'],['power','Strøm · Mellom'],
 ['aquaculture','Oppdrett'],['smilefjes','Spisesteder']
];
function normalizeMapPanelState(value){
 const v=value&&typeof value==='object'?value:{};
 return {open:v.open!==false,modes:v.modes!==false,layers:v.layers===true,profiles:v.profiles===true,favorites:v.favorites===true};
}
const MAP_FAVORITES_KEY='ksu-map-favorites-v1';
const MAP_FAVORITES_MAX=6;
function mapFavoriteOptions(){
 return [
  {key:'auto',label:'Auto',group:'Kartmodus'},{key:'center',label:'Sentrum',group:'Kartmodus'},{key:'manual',label:'Manuell',group:'Kartmodus'},
  ...Object.entries(MAP_FOCUS_PROFILES).map(([id,p])=>({key:'profile:'+id,label:p.label,group:'Standardprofil'})),
  ...personalFocusProfiles.map(p=>({key:'profile:'+p.id,label:p.label,group:'Egen profil'})),
  ...MAP_PANEL_LAYERS.map(([id,label])=>({key:'layer:'+id,label,group:'Kartlag'}))
 ];
}
function normalizeMapFavorites(raw,options=mapFavoriteOptions()){
 const allowed=new Set(options.map(p=>p.key));
 return Array.isArray(raw)?[...new Set(raw.filter(k=>typeof k==='string'&&allowed.has(k)))].slice(0,MAP_FAVORITES_MAX):[];
}
function moveMapFavorite(items,key,step){
 const result=items.slice(),i=result.indexOf(key),j=i+step;
 if(i>=0&&Number.isInteger(step)&&Math.abs(step)===1&&j>=0&&j<result.length)[result[i],result[j]]=[result[j],result[i]];
 return result;
}
function mapFavoriteAction(key){
 if(key.startsWith('layer:')){
  const input=document.getElementById('map-layer-'+key.slice(6));
  return mapPanelSetLayer(input,!input?.checked);
 }
 return localMapControlAction(key==='auto'?'resume':key);
}
function openMapFavoritesEditor(items,onSave){
 const dialog=document.getElementById('map-favorites-dialog');
 if(!dialog||dialog.open)return;
 const el=id=>document.getElementById('map-favorites-'+id);
 const list=el('list'),choice=el('choice'),add=el('add'),status=el('status');
 const options=mapFavoriteOptions(),labels=new Map(options.map(o=>[o.key,o]));
 let draft=normalizeMapFavorites(items,options);
 function button(label,title,disabled,action){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.setAttribute('aria-label',title);b.disabled=disabled;b.addEventListener('click',action);return b;
 }
 function paint(focusKey='',focusRole=''){
  list.replaceChildren();
  for(const [i,key] of draft.entries()){
   const o=labels.get(key),row=document.createElement('div'),title=document.createElement('span');
   row.className='favorite-editor-row';title.textContent=o.label+' · '+o.group;row.append(title);
   const up=button('↑','Flytt '+o.label+' opp',i===0,()=>{draft=moveMapFavorite(draft,key,-1);paint(key,'up');});
   const down=button('↓','Flytt '+o.label+' ned',i===draft.length-1,()=>{draft=moveMapFavorite(draft,key,1);paint(key,'down');});
   const remove=button('×','Fjern '+o.label,false,()=>{draft=draft.filter(k=>k!==key);paint();choice.focus();});
   row.append(up,down,remove);list.append(row);
   if(key===focusKey)(focusRole==='up'&&!up.disabled?up:focusRole==='down'&&!down.disabled?down:remove).focus();
  }
  if(!draft.length){const empty=document.createElement('p');empty.textContent='Ingen favoritter valgt.';list.append(empty);}
  const previous=choice.value;
  choice.replaceChildren(...options.filter(o=>!draft.includes(o.key)).map(o=>{const e=document.createElement('option');e.value=o.key;e.textContent=o.group+' · '+o.label;return e;}));
  if(options.some(o=>o.key===previous&&!draft.includes(o.key)))choice.value=previous;
  choice.disabled=add.disabled=draft.length>=MAP_FAVORITES_MAX||!choice.options.length;
  el('count').textContent=draft.length+' av '+MAP_FAVORITES_MAX+' hurtigknapper';
 }
 add.onclick=()=>{if(!add.disabled&&choice.value){draft=normalizeMapFavorites([...draft,choice.value],options);paint();}};
 el('clear').onclick=()=>{draft=[];paint();};
 el('save').onclick=()=>{if(onSave(draft))dialog.close();else status.textContent='Kunne ikke lagre lokalt. Ingen endringer er gjort.';};
 status.textContent='';paint();dialog.showModal();
}
function mapPanelSetLayer(input,checked){
 if(!input||input.disabled||input.checked===checked)return false;
 input.checked=checked;
 input.dispatchEvent(new Event('change',{bubbles:true}));
 return true;
}
(function(){
 const control=L.control({position:'topleft'});
 const buttons={},mirrors={},favoriteButtons={};
 let prefs=normalizeMapPanelState(null),root,body,modeToggle,layerToggle,modeList,layerList,master,profileToggle,profileList,personalList,personalEdit,personalSignature=null,areaEdit;
 let favorites=[],favoriteSignature=null,favoriteToggle,favoriteList,favoriteEdit,favoriteBody;
 try{favorites=normalizeMapFavorites(JSON.parse(localStorage.getItem(MAP_FAVORITES_KEY)));}catch(_){}
 try{prefs=normalizeMapPanelState(JSON.parse(localStorage.getItem(MAP_PANEL_KEY)));}catch(_){}
 function save(){try{localStorage.setItem(MAP_PANEL_KEY,JSON.stringify(prefs));}catch(_){}}
 function toggle(key){prefs={...prefs,[key]:!prefs[key]};save();paint();}
 function syncPersonalButtons(){
  const signature=JSON.stringify(personalFocusProfiles.map(p=>[p.id,p.label]));
  if(signature===personalSignature)return;
  personalSignature=signature;
  for(const key of Object.keys(buttons))if(key.startsWith('profile:mine-'))delete buttons[key];
  personalList.replaceChildren();
  for(const p of personalFocusProfiles){
   const key='profile:'+p.id,button=L.DomUtil.create('button','live-map-profile live-map-personal',personalList);
   button.type='button';buttons[key]=button;
   button.addEventListener('click',()=>{localMapControlAction(key);paint();});
  }
 }
 function saveFavorites(items){
  const next=normalizeMapFavorites(items);
  try{localStorage.setItem(MAP_FAVORITES_KEY,JSON.stringify(next));}catch(_){return false;}
  favorites=next;
  if(next.length&&!prefs.favorites){prefs={...prefs,favorites:true};save();}
  paint();return true;
 }
 function syncFavoriteButtons(){
  const next=normalizeMapFavorites(favorites);
  if(JSON.stringify(next)!==JSON.stringify(favorites)){
   favorites=next;try{localStorage.setItem(MAP_FAVORITES_KEY,JSON.stringify(next));}catch(_){}
  }
  const options=new Map(mapFavoriteOptions().map(o=>[o.key,o]));
  const signature=JSON.stringify(favorites.map(k=>[k,options.get(k)?.label]));
  if(signature===favoriteSignature)return;
  favoriteSignature=signature;
  favoriteList.replaceChildren();for(const k of Object.keys(favoriteButtons))delete favoriteButtons[k];
  for(const key of favorites){
   const o=options.get(key),b=L.DomUtil.create('button','map-favorite-button',favoriteList);
   b.type='button';b.title=o.group+' · '+o.label;favoriteButtons[key]=b;
   b.addEventListener('click',()=>{mapFavoriteAction(key);paint();});
  }
 }
 function paint(){
  if(!root)return;
  syncPersonalButtons();syncFavoriteButtons();
  const blocked=cameraPopupOpen||manualGestureActive;
  personalEdit.disabled=blocked;areaEdit.disabled=blocked;
  const mode=explicitMapMode==='auto'&&Date.now()<manualMapUntil?'paused':explicitMapMode;
  const profile=mode.startsWith('profile:')?getFocusProfile(mode.slice(8)):null;
  const modeLabel=profile?.label||(mode==='center'?'Sentrum':mode==='manual'?'Manuell':mode==='paused'?'Auto (pause)':'Auto');
  master.textContent=prefs.open?'Kart −':'Kart · '+modeLabel+' +';
  master.setAttribute('aria-expanded',String(prefs.open));
  body.hidden=!prefs.open;
  modeToggle.textContent='Kartmodus '+(prefs.modes?'−':'+');
  modeToggle.setAttribute('aria-expanded',String(prefs.modes));
  modeList.hidden=!prefs.modes;
  profileToggle.textContent=(profile?profile.label:'Fokusprofiler')+' '+(prefs.profiles?'−':'+');
  profileToggle.setAttribute('aria-expanded',String(prefs.profiles));
  profileList.hidden=!prefs.profiles;
  favoriteToggle.textContent='Favoritter '+favorites.length+' '+(prefs.favorites?'−':'+');
  favoriteToggle.setAttribute('aria-expanded',String(prefs.favorites));favoriteBody.hidden=!prefs.favorites;
  favoriteEdit.disabled=blocked;
  const favoriteOptions=new Map(mapFavoriteOptions().map(o=>[o.key,o]));
  for(const [key,b] of Object.entries(favoriteButtons)){
   const isLayer=key.startsWith('layer:'),input=isLayer?document.getElementById('map-layer-'+key.slice(6)):null;
   const active=isLayer?Boolean(input?.checked):mode===key;
   b.disabled=isLayer?(!input||input.disabled):blocked;
   b.setAttribute('aria-pressed',String(active));
   b.textContent=(isLayer?(active?'☑ ':'☐ '):'★ ')+favoriteOptions.get(key).label;
   b.dataset.state=!isLayer&&key==='auto'&&mode==='paused'?'paused':active?'active':'inactive';
  }
  let count=0,total=0;
  for(const [key,mirror] of Object.entries(mirrors)){
   const input=document.getElementById('map-layer-'+key);
   mirror.disabled=!input||input.disabled;
   mirror.checked=Boolean(input?.checked);
   if(input&&!input.disabled){total++;if(input.checked)count++;}
  }
  layerToggle.textContent='Kartlag '+count+'/'+total+' '+(prefs.layers?'−':'+');
  layerToggle.setAttribute('aria-expanded',String(prefs.layers));
  layerList.hidden=!prefs.layers;
  for(const [key,button] of Object.entries(buttons)){
   const active=mode===key;
   button.disabled=blocked;
   button.setAttribute('aria-pressed',String(active));
   button.dataset.state=active?key:mode==='paused'&&key==='auto'?'paused':'inactive';
   if(key==='center')button.title=explicitMapMode==='center'?(centerFocusState.label||'Oversikt – ingen fersk lokal bevegelse valgt'):'Automatisk zoom innenfor Kristiansund sentrum';
   if(key.startsWith('profile:')){
    const p=getFocusProfile(key.slice(8));
    button.textContent=p.label;
    button.title=active?profileStatusText(key.slice(8)):p.label;
   }else button.textContent=key==='center'?'⌖ Sentrum':key==='auto'?(mode==='paused'?'▷ Auto (pause)':'▷ Auto'):'✋︎ Manuell';
  }
  root.style.maxHeight=Math.max(90,map.getSize().y-105)+'px';
 }
 function disclosure(parent,label,key,id){
  const button=L.DomUtil.create('button','map-panel-disclosure',parent);
  button.type='button';button.textContent=label;button.setAttribute('aria-controls',id);
  button.addEventListener('click',()=>toggle(key));
  return button;
 }
 control.onAdd=()=>{
  root=L.DomUtil.create('div','leaflet-bar live-map-controls');
  root.setAttribute('role','group');root.setAttribute('aria-label','Kartkontroller');
  master=disclosure(root,'Kart','open','ksu-map-panel-body');
  master.classList.add('map-panel-master');
  body=L.DomUtil.create('div','map-panel-body',root);body.id='ksu-map-panel-body';
  modeToggle=disclosure(body,'Kartmodus','modes','ksu-map-panel-modes');
  modeList=L.DomUtil.create('div','map-panel-modes',body);modeList.id='ksu-map-panel-modes';
  for(const [key,action,title] of [['center','center','Automatisk zoom innenfor Kristiansund sentrum'],['auto','resume','Automatisk kartstyring'],['manual','manual','Styr kartet selv']]){
   const button=L.DomUtil.create('button','live-map-'+key,modeList);
   buttons[key]=button;button.type='button';button.title=title;
   button.addEventListener('click',()=>{localMapControlAction(action);paint();});
  }
  profileToggle=disclosure(modeList,'Fokusprofiler','profiles','ksu-map-panel-profiles');
  profileList=L.DomUtil.create('div','map-panel-profiles',modeList);profileList.id='ksu-map-panel-profiles';
  for(const [id,p] of Object.entries(MAP_FOCUS_PROFILES)){
   const key='profile:'+id,button=L.DomUtil.create('button','live-map-profile',profileList);
   button.type='button';button.title=p.label;buttons[key]=button;
   button.addEventListener('click',()=>{localMapControlAction(key);paint();});
  }
  personalList=L.DomUtil.create('div','map-panel-personal-list',profileList);
  personalEdit=L.DomUtil.create('button','map-panel-edit-profiles',profileList);personalEdit.type='button';personalEdit.textContent='Mine profiler …';
  personalEdit.setAttribute('aria-haspopup','dialog');personalEdit.setAttribute('aria-controls','personal-profile-dialog');
  personalEdit.addEventListener('click',()=>openPersonalProfileEditor(paint));
  areaEdit=L.DomUtil.create('button','map-panel-edit-profiles',profileList);areaEdit.type='button';areaEdit.textContent='Egne områder …';
  areaEdit.setAttribute('aria-haspopup','dialog');areaEdit.setAttribute('aria-controls','personal-area-dialog');
  areaEdit.addEventListener('click',()=>openPersonalAreaEditor(paint));
  layerToggle=disclosure(body,'Kartlag','layers','ksu-map-panel-layers');
  layerList=L.DomUtil.create('div','map-panel-layers',body);layerList.id='ksu-map-panel-layers';
  for(const [key,label] of MAP_PANEL_LAYERS){
   const line=L.DomUtil.create('label','map-panel-layer',layerList);
   const mirror=L.DomUtil.create('input','map-panel-layer-input',line);mirror.type='checkbox';mirrors[key]=mirror;
   line.append(document.createTextNode(label));
   mirror.addEventListener('change',()=>{mapPanelSetLayer(document.getElementById('map-layer-'+key),mirror.checked);paint();});
   document.getElementById('map-layer-'+key)?.addEventListener('change',paint);
  }
  const favoriteGroup=L.DomUtil.create('div','map-panel-favorites',body);
  favoriteToggle=disclosure(favoriteGroup,'Favoritter','favorites','ksu-map-panel-favorites');
  favoriteBody=L.DomUtil.create('div','map-panel-favorite-body',favoriteGroup);favoriteBody.id='ksu-map-panel-favorites';
  favoriteList=L.DomUtil.create('div','map-panel-favorite-list',favoriteBody);favoriteList.id='ksu-map-favorite-buttons';
  favoriteEdit=L.DomUtil.create('button','map-panel-edit-profiles',favoriteBody);favoriteEdit.type='button';favoriteEdit.textContent='Tilpass favoritter …';
  favoriteEdit.setAttribute('aria-haspopup','dialog');favoriteEdit.setAttribute('aria-controls','map-favorites-dialog');
  favoriteEdit.addEventListener('click',()=>openMapFavoritesEditor(favorites,saveFavorites));
  L.DomEvent.disableClickPropagation(root);L.DomEvent.disableScrollPropagation(root);
  root.addEventListener('keydown',event=>event.stopPropagation());
  paint();return root;
 };
 control.addTo(map);
 map.on('resize',paint);
 setInterval(paint,1000);
})();

