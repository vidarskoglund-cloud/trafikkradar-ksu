/* Site version polling for Safari, iOS home-screen apps and desktop browsers. */
(function(){
'use strict';
const current=document.querySelector('meta[name="trafikkradar-build"]')?.content||'';
if(!current||current.startsWith('__'))return;
const intervalMs=5*60*1000;
let checking=false,lastChecked=0,available=false,postponed=false;
const banner=document.createElement('aside');
banner.id='site-update-notice';
banner.setAttribute('role','status');
banner.setAttribute('aria-live','polite');
banner.hidden=true;
banner.innerHTML='<span>Kristiansund Live har fått en ny versjon. Oppdater siden for å ta den i bruk.</span><button type="button" id="site-update-now">Oppdater siden</button><button type="button" id="site-update-later" aria-label="Lukk oppdateringsmelding">Senere</button>';
function show(){
 if(available&&!postponed){banner.hidden=false;}
}
banner.querySelector('#site-update-now').addEventListener('click',()=>{
 const url=new URL(window.location.href);
 url.searchParams.set('_updated',Date.now().toString());
 window.location.replace(url.href);
});
banner.querySelector('#site-update-later').addEventListener('click',()=>{
 postponed=true;
 banner.hidden=true;
});
function check(){
 if(checking||available||document.visibilityState==='hidden'||Date.now()-lastChecked<20000)return;
 checking=true;
 lastChecked=Date.now();
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),10000);
 fetch('./version.json?check='+Date.now(),{cache:'no-store',signal:controller.signal})
  .then(r=>{if(!r.ok)throw new Error('Version HTTP '+r.status);return r.json();})
  .then(data=>{
   const latest=typeof data?.build==='string'?data.build:'';
   if(/^[0-9a-f]{40}$/.test(latest)&&latest!==current){available=true;show();}
  })
  .catch(()=>{}) // Connection failures must never affect live traffic.
  .finally(()=>{clearTimeout(timeout);checking=false;});
}
document.body.appendChild(banner);
check();
setInterval(check,intervalMs);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)check();});
window.addEventListener('pageshow',()=>check());
window.addEventListener('focus',()=>check());
})();