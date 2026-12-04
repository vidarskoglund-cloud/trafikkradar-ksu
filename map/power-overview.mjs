import {formatPowerTime} from './power-pilot.mjs';
export function powerOverview(model){
 const prefix='Strøm · Mellom – ';
 if(!model||!['available','limited'].includes(model.state))return {summary:prefix+'data ikke tilgjengelig',rows:[]};
 const areas=model.groups.reduce((n,g)=>n+g.polygons.length,0);
 const active=model.activeCount===0?'0 aktive meldt':'aktive ikke bekreftet';
 const rows=[...model.groups].sort((a,b)=>Date.parse(a.from)-Date.parse(b.from)).map(g=>({description:g.description||'Planlagt strømstans',period:formatPowerTime(g.from)+'–'+formatPowerTime(g.to),count:g.polygons.length}));
 return {summary:prefix+active+' · '+areas+(areas===1?' planlagt område':' planlagte områder'),rows};
}
export function renderPowerOverview(model,status,list){
 if(!status||!list)return;
 const overview=powerOverview(model);status.textContent=overview.summary;
 list.replaceChildren();
 for(const row of overview.rows){
  const p=document.createElement('p');
  p.style.margin='6px 0';p.textContent=row.period+' · '+row.description+(row.count>1?' ('+row.count+' områder)':'');
  list.append(p);
 }
}
