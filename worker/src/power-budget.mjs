// A single globally named Durable Object owns the upstream request budget.
// Persist the reservation BEFORE fetching, including failures/restarts.
const INTERVAL=300000;
const unknown=()=>({available:false,activeKnown:false,planned:[],state:'unavailable'});
const disabled=()=>({...unknown(),state:'disabled'});
function current(record,now){
 if(!record?.result?.available)return unknown();
 return {...record.result,planned:record.result.planned.filter(p=>Date.parse(p.to)>now).map(p=>({...p,status:Date.parse(p.from)<=now?'scheduled-window':'planned'}))};
}
export function createPowerBudget({storage,read,clock=Date.now}){
 let pending=null;
 async function run(){
  try{
   const now=clock(),record=await storage.get('power-budget-v1');
   if(Number.isFinite(record?.nextAt)&&now<record.nextAt)return current(record,now);
   const reservation={nextAt:now+INTERVAL,result:null};
   await storage.put('power-budget-v1',reservation);
   let result=unknown();
   try{result=await read();}catch{}
   if(result?.available!==true)result=unknown();
   await storage.put('power-budget-v1',{nextAt:Math.max(reservation.nextAt,clock()+INTERVAL),result});
   return current({result},clock());
  }catch{return unknown();}
 }
 return async function(){
  if(!pending)pending=run();
  try{return await pending;}finally{pending=null;}
 };
}
export function createSharedPowerReader({enabled=false}={}){
 return async function(env){
  if(enabled!==true)return disabled();
  try{
   const ns=env?.POWER_STORE;
   if(!ns)return unknown();
   const r=await ns.get(ns.idFromName('mellom-global-v1')).fetch('https://power-store/read');
   if(!r.ok)return unknown();
   const result=await r.json();
   return result?.available===true&&Array.isArray(result.planned)?result:unknown();
  }catch{return unknown();}
 };
}
