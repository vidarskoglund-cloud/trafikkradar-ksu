// Manually curated, publicly announced community information only.
// Add a notice only after checking the official announcement. Do not add
// positions, unit identifiers, predicted routes, or live observations.
(function(){
 'use strict';
 const notices=Object.freeze([]);
 function visiblePublicNotices(rows,today){
  return rows.filter(row=>{
   if(!row||typeof row.title!=='string'||!row.title.trim()||typeof row.description!=='string')return false;
   if(!/^\d{4}-\d{2}-\d{2}$/.test(row.from)||!/^\d{4}-\d{2}-\d{2}$/.test(row.to)||row.from>row.to||today<row.from||today>row.to)return false;
   try{const u=new URL(row.url);return u.protocol==='https:'&&['www.forsvaret.no','forsvaret.no'].includes(u.hostname)&&!u.username&&!u.password&&u.pathname!=='/';}catch{return false;}
  });
 }
 function osloDate(now=new Date()){
  const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Oslo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const value=type=>p.find(x=>x.type===type)?.value;
  return value('year')+'-'+value('month')+'-'+value('day');
 }
 function render(){
  const status=document.getElementById('defence-public-status'),list=document.getElementById('defence-public-list');
  if(!status||!list)return;
  const rows=visiblePublicNotices(notices,osloDate());
  status.textContent='Forsvaret · offentlige meldinger'+(rows.length?' ('+rows.length+')':'');
  list.replaceChildren();
  if(!rows.length){const p=document.createElement('p');p.textContent='Ingen manuelt registrerte kunngjøringer. Se Forsvarets offisielle informasjon for oppdatert status.';list.append(p);return;}
  for(const row of rows){
   const item=document.createElement('div'),title=document.createElement('strong'),description=document.createElement('p'),link=document.createElement('a');
   title.textContent=row.title;description.textContent=row.description;
   link.href=row.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Les den offentlige kunngjøringen';
   item.append(title,description,link);list.append(item);
  }
 }
 if(typeof module!=='undefined'&&module.exports)module.exports={visiblePublicNotices,osloDate};
 if(typeof document!=='undefined')render();
})();
