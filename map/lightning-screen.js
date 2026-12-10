// Screen-only lightning episodes. Reuses the existing MET Frost snapshot.
(function(root){
 function createLightningScreen(){
  let latest=0,active=null,focused=false,suppressed=false;
  const HOLD=30000,QUIET=1800000,FRESH=600000;
  function update(rows,healthy,now,distance){
   if(!healthy){active=null;return false;}
   const recent=(Array.isArray(rows)?rows:[]).filter(r=>{
    const t=Date.parse(r?.time||'');
    return Number.isFinite(t)&&t<=now+60000&&now-t<=QUIET&&
     Number.isFinite(r?.lat)&&Number.isFinite(r?.lon)&&distance(r.lat,r.lon)<=25;
   }).sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
   if(!recent.length)return false;
   const last=Date.parse(recent[0].time),previous=latest;
   latest=Math.max(latest,last);
   if(last<=previous||now-last>FRESH||(previous&&last-previous<=QUIET))return false;
   suppressed=false;
   active={until:now+HOLD,rows:recent.filter(r=>now-Date.parse(r.time)<=FRESH),latest:recent[0]};
   return true;
  }
  function current(now){return active&&now<active.until?active:null;}
  function canFocus(now,{mode='auto',paused=false,gesture=false,popup=false,layer=true}={}){
   return Boolean(current(now)&&!suppressed&&mode!=='manual'&&!paused&&!gesture&&!popup&&layer);
  }
  return {update,current,canFocus,markFocused(){focused=true;},wasFocused(){return focused;},release(){focused=false;},suppressFocus(){focused=false;suppressed=true;},dismiss(){active=null;}};
 }
 if(typeof module!=='undefined'&&module.exports)module.exports={createLightningScreen};
 else root.KsuLightningScreen=createLightningScreen();
})(globalThis);
