(function(){
'use strict';
// The airport section is a measured METAR report, never a city forecast.
// No measured airport value is displayed if the observation is older than 2h.
const URL='https://flyradar-ksu.vidar-skoglund.workers.dev/weather';
const POLL_MS=10*60*1000;
function format(value,unit,digits=0){
 const n=Number(value);
 return value===null||value===undefined||!Number.isFinite(n)?'–':n.toFixed(digits)+unit;
}
function forecastFresh(forecast,now=Date.now()){
 const t=Date.parse(forecast?.valid_at||'');
 return Number.isFinite(t)&&Math.abs(now-t)<=3*60*60*1000;
}
function timeLabel(time){
 const timestamp=Date.parse(time||'');
 return Number.isFinite(timestamp)?new Date(timestamp).toLocaleTimeString('nb-NO',{timeZone:'Europe/Oslo',hour:'2-digit',minute:'2-digit'}):'ukjent';
}
function observedFresh(obs,now=Date.now()){
 const t=Date.parse(obs?.observed_at||'');
 return Number.isFinite(t)&&t<=now+5*60*1000&&now-t<=2*60*60*1000;
}
function item(name,value){
 const div=document.createElement('div');
 const label=document.createElement('span');label.textContent=name+' ';
 const strong=document.createElement('b');strong.textContent=value;
 div.append(label,strong);return div;
}
function block(title,rows,note,link,kind,compact=false,open=false){
 const section=document.createElement('div');section.className='weather-block';section.dataset.kind=kind||'other';
 const heading=document.createElement('strong');heading.textContent=title;section.append(heading);
 const metrics=document.createElement('div');metrics.className='weather-metrics';
 const extra=document.createElement('details');extra.className='weather-extra';extra.open=open;
 const summary=document.createElement('summary');summary.textContent='Flere værdata';extra.append(summary);
 rows.forEach((row,index)=>{const cell=item(row[0],row[1]);if(index<2)cell.className='weather-primary';
  if(compact&&index>=2&&row[0]!=='Vindkast')extra.append(cell);else metrics.append(cell);});
 section.append(metrics);
 const small=document.createElement('div');small.className='weather-note';small.textContent=note;
 if(link){
  const a=document.createElement('a');a.href=link.url;a.rel='noopener noreferrer';a.target='_blank';
  a.textContent=link.label;small.append(' · ',a);
 }
 if(compact&&rows.length){extra.append(small);section.append(extra);}else section.append(small);return section;
}
let weatherSnapshot=null,weatherCheckedAt=0,weatherAttempted=false,weatherRenderKey='';
function weatherHealth(now=Date.now()){
 const pending=!weatherAttempted;
 const fresh=weatherCheckedAt>0&&now-weatherCheckedAt<25*60*1000;
 return {observation:pending?'pending':fresh&&observedFresh(weatherSnapshot?.observation,now)?'available':'unavailable',forecast:pending?'pending':fresh&&forecastFresh(weatherSnapshot?.forecast,now)?'available':'unavailable'};
}
function compactWeatherRows(data,now=Date.now()){
 const row=(title,value,fresh,time)=>({title,fresh,
  temperature:fresh?format(value.temperature_c,' °C',1):'–',
  wind:fresh?format(value.wind_mps,' m/s',1):'–',
  gust:fresh&&value.gust_mps!=null&&Number.isFinite(Number(value.gust_mps))?format(value.gust_mps,' m/s',1):'',
  time:fresh?timeLabel(time):''});
 return [
  row('Sentrum · prognose',data?.forecast,forecastFresh(data?.forecast,now),data?.forecast?.valid_at),
  row('Kvernberget · målt',data?.observation,observedFresh(data?.observation,now),data?.observation?.observed_at)
 ];
}
function compactWeatherOverview(root,data,expanded){
 // Preserve full measured/model cards and their links behind one native disclosure.
 const cards=[...root.children];
 const list=document.createElement('div');list.className='weather-compact-list';
 for(const row of compactWeatherRows(data)){
  const line=document.createElement('div');line.className='weather-compact-line';
  const name=document.createElement('span');name.className='weather-compact-name';name.textContent=row.title;
  const value=document.createElement('span');value.className='weather-compact-values';
  value.textContent=row.fresh?row.temperature+' · '+row.wind:'Ikke tilgjengelig';
  line.append(name,value);
  if(row.gust){
   const gust=document.createElement('small');gust.className='weather-compact-gust';gust.textContent='Kast '+row.gust;line.append(gust);
  }
  list.append(line);
 }
 const details=document.createElement('details');details.className='weather-overview-details';details.open=expanded;
 const summary=document.createElement('summary');summary.textContent='Flere værdata';details.append(summary,...cards);
 root.replaceChildren(list,details);
}
function paint(data){
 for(const id of ['weather-side','weather-regular']){
  const root=document.getElementById(id);if(!root)continue;
  const compact=id==='weather-side';
  const expanded=Boolean(root.querySelector('.weather-overview-details')?.open);
  const opened=new Set([...root.querySelectorAll('.weather-block:has(.weather-extra[open])')].map(x=>x.dataset.kind));
  root.replaceChildren();
  const observation=data?.observation;
  if(observedFresh(observation)){
   root.append(block('Målt på Kvernberget · ENKB',[
    ['Temperatur',format(observation.temperature_c,' °C',1)],
    ['Vind',format(observation.wind_mps,' m/s',1)],
    ['Vindkast',format(observation.gust_mps,' m/s',1)],
    ['Vindretning',format(observation.wind_direction_deg,'°')],
    ['Sikt',format(observation.visibility_m,' m')],
    ['Lufttrykk',format(observation.pressure_hpa,' hPa')]
   ],'METAR kl. '+timeLabel(observation.observed_at)+' · Aviation Weather Center',
   {url:'https://aviationweather.gov/',label:'Kilde'},'observation',false,opened.has('observation')));
  }else{
   root.append(block('Målinger · Kvernberget',[], 'Ingen fersk METAR (maks 2 timer) · målinger ikke tilgjengelige',null,'observation'));
  }
  const forecast=data?.forecast;
  if(forecastFresh(forecast)){
   root.append(block('Prognose · Kristiansund sentrum',[
    ['Temperatur',format(forecast.temperature_c,' °C',1)],
    ['Vind',format(forecast.wind_mps,' m/s',1)],
    ['Vindkast',format(forecast.gust_mps,' m/s',1)],
    ['Nedbør neste time',format(forecast.precipitation_next_hour_mm,' mm',1)]
   ],'Modellberegnet for kl. '+timeLabel(forecast.valid_at)+' · MET Norway',
   {url:'https://www.yr.no/',label:'Yr'},'forecast',false,opened.has('forecast')));
  }else{
   root.append(block('Prognose · Kristiansund sentrum',[], 'Værprognose er ikke tilgjengelig akkurat nå',null,'forecast'));
  }
  if(compact)compactWeatherOverview(root,data,expanded);
 }
}
function renderWeatherSnapshot(){
 const health=weatherHealth();
 const key=JSON.stringify([health,weatherSnapshot]);
 if(key===weatherRenderKey)return;
 weatherRenderKey=key;
 paint({observation:health.observation==='available'?weatherSnapshot.observation:null,forecast:health.forecast==='available'?weatherSnapshot.forecast:null});
}
async function update(){
 try{
  const response=await fetch(URL,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error('HTTP '+response.status);
  const data=await response.json();
  if(!data||typeof data!=='object')throw new Error('Invalid weather');
  weatherSnapshot=data;weatherCheckedAt=Date.now();weatherAttempted=true;renderWeatherSnapshot();
 }catch(error){
  // The Worker route may not yet be deployed. Never invent current readings.
  weatherSnapshot=null;weatherCheckedAt=0;weatherAttempted=true;renderWeatherSnapshot();
 }
}
let alertSnapshot=[],alertCheckedAt=0;
function mapAlerts(){
 const now=Date.now();
 return alertCheckedAt>0&&now-alertCheckedAt<25*60*1000?alertSnapshot.filter(a=>Date.parse(a.end)>now):[];
}
function localAlerts(){
 const now=Date.now();
 const available=alertCheckedAt>0&&now-alertCheckedAt<25*60*1000;
 return {available,items:available?alertSnapshot.filter(a=>Date.parse(a.end)>now).map(a=>({
  level:a.level==='red'?0:1,category:'FAREVARSEL',severity:a.level,
  message:(a.level==='red'?'Rødt':'Oransje')+' farevarsel: '+a.title,
  detail:'MET · '+a.area+' · '+(Date.parse(a.start)>now?'Fra ':'Gjelder til ')+new Date(Date.parse(a.start)>now?a.start:a.end).toLocaleString('nb-NO',{timeZone:'Europe/Oslo',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}),
  state:Date.parse(a.start)>now?'planned':'active',mapSource:'warning',mapId:a.id
 })):[]};
}
async function updateAlerts(){
 try{
 const response=await fetch('https://flyradar-ksu.vidar-skoglund.workers.dev/weather-alerts',{signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 const data=await response.json();
 if(!data.ok||!Array.isArray(data.alerts))throw Error('Ugyldig farevarselrespons');
 alertSnapshot=data.alerts.filter(a=>a&&['red','orange'].includes(a.level)&&a.id&&typeof a.title==='string'&&typeof a.area==='string'&&Number.isFinite(Date.parse(a.start))&&Date.parse(a.end)>Date.now());
 alertCheckedAt=Date.now();
 window.KsuWeatherMap?.refresh();
 for(const a of alertSnapshot){
 if(!['red','orange'].includes(a.level)||!a.id||!(Date.parse(a.end)>Date.now()))continue;
 window.KsuNews?.publish({id:'met:'+a.id,priority:a.level==='red'?0:1,category:a.level==='red'?'trafikk':'brann',source:'MET NORWAY',title:(a.level==='red'?'Rødt':'Oransje')+' farevarsel: '+a.title,area:a.area+' · fra '+timeLabel(a.start),updated_at:new Date().toISOString()});
 }
 }catch(e){alertSnapshot=[];alertCheckedAt=0;window.KsuWeatherMap?.refresh();console.warn('Farevarsler utilgjengelige',e);}
}
setTimeout(updateAlerts,1500);
setInterval(updateAlerts,POLL_MS);
window.KsuWeather={paint,observedFresh,forecastFresh,update,localAlerts,mapAlerts,weatherHealth};
setInterval(renderWeatherSnapshot,60000);
update();
setInterval(update,POLL_MS);
})();
