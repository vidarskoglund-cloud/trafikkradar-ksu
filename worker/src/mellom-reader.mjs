import {createPowerPilot} from './power-pilot.mjs';

// Public map endpoint verified in one-shot remote preview, 2026-12-04.
// Do not enable before reuse and polling interval are agreed.
const SOURCE='https://powerapi.prod.hub.quant.embriq.no/outage/netowner/7080010004369/outage';

export function createMellomReader({enabled=false,fetcher=fetch,clock=Date.now}={}){
 if(enabled!==true)return createPowerPilot({clock});
 let retryAt=0;
 return createPowerPilot({clock,load:async()=>{
   if(clock()<retryAt)throw new Error('retry pause');
   try{
     const r=await fetcher(SOURCE,{method:'GET',headers:{Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(12000)});
     if(!r.ok||!/json/i.test(r.headers.get('content-type')||'')){
       if(r.body)await r.body.cancel();
       throw new Error('source unavailable');
     }
     const data=await r.json();
     if(!Array.isArray(data?.outages)||!Array.isArray(data?.plannedOutages))throw new Error('invalid source format');
     return data;
   }catch(e){retryAt=clock()+300000;throw e;}
 }});
}
