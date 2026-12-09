// Pure presentation model for offline power pilot; no network or map side effects.
export function powerMapModel(feed) {
  if (feed?.available !== true) return { state:'unavailable', groups:[], activeCount:null };
  const groups = new Map();
  for (const item of feed.planned ?? []) {
    const key=JSON.stringify([item.from,item.to,item.description,item.status]);
    if (!groups.has(key)) groups.set(key,{from:item.from,to:item.to,description:item.description,
      status:item.status, color:'#f59e0b', autoFocus:false, polygons:[]});
    groups.get(key).polygons.push(item.polygon);
  }
  return {state:feed.partial||!feed.activeKnown?'limited':'available',
    activeCount:feed.activeKnown?feed.activeCount:null, groups:[...groups.values()]};
}
export function formatPowerTime(iso) {
  return new Intl.DateTimeFormat('nb-NO',{timeZone:'Europe/Oslo',day:'2-digit',
    month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(iso));
}
// Pick an interior point, not a bounding-box center (which can be outside a
// concave street polygon). Prefer the widest interior cross-section.
export function powerIconPoint(polygons) {
  let best=null,score=0,fallback=null;
  for(const ring of polygons){
    if(!Array.isArray(ring)||ring.length<3||!ring.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))continue;
    fallback??=ring[0];
    let min=Infinity,max=-Infinity;
    for(const [lat] of ring){min=Math.min(min,lat);max=Math.max(max,lat);}
    for(const fraction of [0.25,0.5,0.75]){
      const lat=min+(max-min)*fraction, crossings=[];
      for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const [a,x]=ring[j],[b,y]=ring[i];
        if((a>lat)!==(b>lat))crossings.push(x+(lat-a)*(y-x)/(b-a));
      }
      crossings.sort((a,b)=>a-b);
      for(let i=0;i+1<crossings.length;i+=2){
        const width=crossings[i+1]-crossings[i];
        if(width>score){score=width;best=[lat,(crossings[i]+crossings[i+1])/2];}
      }
    }
  }
  return best||fallback;
}
function powerPopup(group){
  const content=document.createElement('div');
  content.textContent=(group.status==='scheduled-window'?'Planlagt tidsrom pågår':'Planlagt strømstans')+
    ' | '+formatPowerTime(group.from)+' - '+formatPowerTime(group.to)+' | '+group.description+' | Kilde: Mellom';
  return content;
}
// Static markup only; the provider's description is inserted as text.
const POWER_ICON='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true"><circle cx="16" cy="16" r="14" fill="#f59e0b" stroke="#fff" stroke-width="2"/><path d="M18 5 L8 18 H15 L13 27 L24 13 H17 Z" fill="#fff"/></svg>';
// Render only into an explicitly supplied Leaflet layer; no auto focus.
export function renderPowerPilot(L, layer, model) {
  layer.clearLayers();
  for (const group of model.groups) {
    for (const polygon of group.polygons) {
      const shape=L.polygon(polygon,{color:group.color,weight:2,fillOpacity:0.2});
      shape.bindPopup(powerPopup(group)); shape.addTo(layer);
    }
    const point=powerIconPoint(group.polygons);
    if(point){
      const icon=L.divIcon({className:'power-outage-icon',html:POWER_ICON,iconSize:[32,32],iconAnchor:[16,16],popupAnchor:[0,-16]});
      const marker=L.marker(point,{icon,title:'Mellom – planlagt strømstans',alt:'Mellom – planlagt strømstans',zIndexOffset:450});
      marker.bindPopup(powerPopup(group));marker.addTo(layer);
    }
  }
}
