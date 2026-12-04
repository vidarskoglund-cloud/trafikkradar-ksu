// Polling stays off unless explicitly enabled. No automatic map focus.
export function startPowerPolling({enabled=false,controller,load,schedule=setInterval,cancel=clearInterval}={}){
 if(enabled!==true)return {stop(){}};
 let stopped=false,pending=false;
 async function refresh(){
   if(stopped||pending)return;
   pending=true;
   try{
     const data=await load();
     if(!stopped)controller.setFeed(data);
   }catch{
     if(!stopped)controller.setFeed({available:false});
   }finally{pending=false;}
 }
 const timer=schedule(refresh,300000);
 void refresh();
 return {stop(){stopped=true;cancel(timer);}};
}
