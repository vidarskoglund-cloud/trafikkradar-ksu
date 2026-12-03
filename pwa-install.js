/* PWA install helper: native prompt where offered, otherwise manual guidance. */
(function(){
'use strict';
const key='ksu-install-suggestion-dismissed-v1';
const media=window.matchMedia('(display-mode: standalone)');
const ua=navigator.userAgent||'';
const ios=/iPhone|iPad|iPod/i.test(ua)||(/Macintosh/i.test(ua)&&navigator.maxTouchPoints>1);
const android=/Android/i.test(ua);
const banner=document.getElementById('pwa-install-banner');
const section=document.getElementById('pwa-install-section');
const button=document.getElementById('pwa-install-button');
const suggestion=document.getElementById('pwa-install-suggest');
const dismiss=document.getElementById('pwa-install-dismiss');
const guide=document.getElementById('pwa-install-guide');
const settings=document.getElementById('map-settings-panel');
if(!banner||!section||!button||!suggestion||!dismiss||!guide||!settings)return;
let pending=null,installed=false,busy=false,dismissed=false;
try{dismissed=localStorage.getItem(key)==='1';}catch(_){}
const standalone=()=>installed||media.matches||navigator.standalone===true;
function render(){
 const hide=standalone();
 section.hidden=hide;
 banner.hidden=hide||dismissed||!(ios||android);
 button.disabled=busy;
 suggestion.disabled=busy;
 if(hide)guide.hidden=true;
}
function showGuide(){
 if(standalone())return;
 if(!settings.open)settings.showModal();
 guide.textContent=ios
  ?'Åpne Del-menyen i nettleseren (eventuelt via nettleserens meny). Velg Legg til på Hjem-skjerm. Trykk eventuelt Vis mer eller bla ned. Kontroller at Åpne som nettapp er aktivert, og trykk Legg til.'
  :android
  ?'Åpne nettlesermenyen (⋮), velg Installer app eller Legg til på startskjermen, og bekreft. Hvis valget mangler, prøv Chrome eller Samsung Internet.'
  :'Bruk nettleserens meny for å installere nettstedet som app, hvis nettleseren støtter det.';
 guide.hidden=false;guide.focus();
}
async function install(){
 if(standalone()||busy)return;
 if(!pending){showGuide();return;}
 const prompt=pending;pending=null;busy=true;render();
 try{
  await prompt.prompt();
  const choice=await prompt.userChoice;
  if(choice?.outcome==='accepted'){installed=true;guide.hidden=true;}
 }catch(_){showGuide();}
 finally{busy=false;render();}
}
window.addEventListener('beforeinstallprompt',event=>{
 if(standalone())return;
 event.preventDefault();pending=event;render();
});
window.addEventListener('appinstalled',()=>{installed=true;pending=null;render();});
if(media.addEventListener)media.addEventListener('change',render);
else if(media.addListener)media.addListener(render);
button.addEventListener('click',install);
suggestion.addEventListener('click',install);
dismiss.addEventListener('click',()=>{
 dismissed=true;
 try{localStorage.setItem(key,'1');}catch(_){}
 render();
});
render();
})();
