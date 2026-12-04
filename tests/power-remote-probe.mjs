// One-shot public map connectivity diagnostic. Never imported by production.
export default {
 async fetch(request) {
  const path=new URL(request.url).pathname;
  if(request.method!=='GET')return new Response(null,{status:405});
  if(path==='/ready')return new Response('ready');
  if(path!=='/check')return new Response(null,{status:404});
  const result={checked_at:new Date().toISOString(),ok:false,stage:'fetch'};
  try{
   const response=await fetch('https://powerapi.prod.hub.quant.embriq.no/outage/netowner/7080010004369/outage',{
     method:'GET',headers:{Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(12000)
   });
   result.http_status=response.status;
   result.stage='response';
   if(response.status>=300&&response.status<400){result.redirect=true;}
   result.content_type=response.headers.get('content-type');
   if(response.ok&&/json/i.test(result.content_type||'')){
     result.stage='json';
     const body=await response.json();
     result.expected_arrays=Array.isArray(body?.outages)&&Array.isArray(body?.plannedOutages);
     if(result.expected_arrays){
       result.active_entries=body.outages.length;
       result.planned_entries=body.plannedOutages.length;
       result.ok=true;
     }
   }else if(response.body){await response.body.cancel();}
  }catch(error){result.error=String(error?.name||'Error');
   const msg=String(error?.message||'');
   result.error_category=/redirect/i.test(msg)?'redirect':/dns|resolve/i.test(msg)?'dns':/tls|certificate|ssl/i.test(msg)?'tls':/timeout|abort/i.test(msg)?'timeout':/network|fetch|connect/i.test(msg)?'network_or_fetch':'other';}
  return Response.json(result,{status:result.ok?200:502,headers:{'Cache-Control':'no-store'}});
 }
};
