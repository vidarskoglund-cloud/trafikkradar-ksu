import {DurableObject} from 'cloudflare:workers';
import {createPowerBudget,createSharedPowerReader} from '../worker/src/power-budget.mjs';

// Isolated workerd test. No upstream networking, production bindings or real data.
export class PowerStore extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);
  this.storage=ctx.storage;
  this.read=createPowerBudget({storage:this.storage,read:async()=>{
   const calls=(await this.storage.get('synthetic_calls')||0)+1;
   await this.storage.put('synthetic_calls',calls);
   return {available:true,activeKnown:true,activeCount:0,planned:[]};
  }});
 }
 async fetch(request){
  if(new URL(request.url).pathname==='/count')return Response.json({calls:await this.storage.get('synthetic_calls')||0});
  const data=await this.read();
  return Response.json(data,{status:data.available?200:503});
 }
}
const read=createSharedPowerReader({enabled:true});
export default {async fetch(request,env){
 const path=new URL(request.url).pathname;
 if(path==='/ready')return new Response('ready');
 if(path==='/count')return env.POWER_STORE.get(env.POWER_STORE.idFromName('mellom-global-v1')).fetch('https://power-store/count');
 if(path!=='/power-outages')return new Response(null,{status:404});
 const data=await read(env);
 return Response.json(data,{status:data.available?200:503});
}};
