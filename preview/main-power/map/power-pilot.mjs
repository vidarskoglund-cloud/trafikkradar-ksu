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
// Render only into an explicitly supplied Leaflet layer; no auto focus.
export function renderPowerPilot(L, layer, model) {
  layer.clearLayers();
  for (const group of model.groups) {
    for (const polygon of group.polygons) {
      const shape=L.polygon(polygon,{color:group.color,weight:2,fillOpacity:0.2});
      const content=document.createElement('div');
      content.textContent=(group.status==='scheduled-window'?'Planlagt tidsrom pågår':'Planlagt strømstans')+
        ' | '+formatPowerTime(group.from)+' - '+formatPowerTime(group.to)+' | '+group.description+' | Fiktive testdata – ikke fra Mellom';
      shape.bindPopup(content); shape.addTo(layer);
    }
  }
}
