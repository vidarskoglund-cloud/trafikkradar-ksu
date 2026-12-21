(function(root){
'use strict';
// Verified identities for the owner's photographs. This is presentation metadata:
// positions, dimensions, coverage and movement continue to come from live AIS.
const vessels=[
 {mmsi:'259604000',imo:'9196735',name:'Fjordprinsessen',aliases:['FJORDPRINSESSEN'],
  photo:'images/vessels/fjordprinsessen.jpg'},
 {mmsi:'258375000',imo:'9267596',name:'Ro Chief',aliases:['RO CHIEF'],
  category:'servicefartoy',label:'Brønnbåt (havbruk)',photo:'images/vessels/ro-chief.jpg'},
 {mmsi:'257086160',name:'Lilfix',aliases:['LILFIX'],
  category:'slepebat',label:'Arbeidsbåt / slepebåt',photo:'images/vessels/lilfix.jpg'},
 {mmsi:'257083000',name:'Framnæs',aliases:['FRAMNÆS','FRAMNAES'],
  category:'lokalferge',label:'Sundbåt – Framnæs',photo:'images/vessels/framnaes.jpg'},
 {mmsi:'257398700',name:'Kvikk',aliases:['KVIKK'],
  category:'lokalferge',label:'Lokalt passasjerfartøy (Gripruta)',photo:'images/vessels/kvikk.jpg'},
 {mmsi:'257812000',imo:'9367011',name:'BB Orca',aliases:['BB ORCA'],
  category:'servicefartoy',label:'Avlusningsfartøy (havbruk)',photo:'images/vessels/bb-orca.jpg'},
 {mmsi:'257037570',name:'Aqua King',aliases:['AQUA KING'],
  category:'servicefartoy',label:'Servicefartøy (havbruk)',photo:'images/vessels/aqua-king.jpg'},
 {mmsi:'259014530',imo:'9923683',name:'Multi Electric',aliases:['MULTI ELECTRIC'],
  category:'servicefartoy',label:'Servicefartøy (havbruk)',photo:'images/vessels/multi-electric.jpg'},
 {mmsi:'257096170',imo:'9894911',name:'Frøy Junior',aliases:['FRØY JUNIOR','FROY JUNIOR','FROEY JUNIOR'],
  category:'servicefartoy',label:'Servicefartøy (havbruk)',photo:'images/vessels/froy-junior.jpg'},
 {mmsi:'259047520',imo:'1061116',name:'Tarefjord',aliases:['TAREFJORD'],
  category:'fiskefartoy',label:'Taretråler',photo:'images/vessels/tarefjord.jpg'},
 {mmsi:'257066890',name:'Vågøy',aliases:['VÅGØY','VAAGOEY','VAAGOY','VAGOY'],
  category:'fiskefartoy',label:'Taretråler',photo:'images/vessels/vaagoy.jpg'}
].map(v=>Object.freeze({...v,aliases:Object.freeze(v.aliases)}));
const byMmsi=new Map(vessels.map(v=>[v.mmsi,v]));
const byImo=new Map(vessels.filter(v=>v.imo).map(v=>[v.imo,v]));
function identify(v){
 const mmsi=String(v?.mmsi??'').trim();
 const rawImo=String(v?.imo??'').trim();
 const imo=rawImo==='0'?'':rawImo; // AIS uses zero when an IMO is unavailable.
 // Never let a matching name or IMO override a supplied, different MMSI.
 const known=(mmsi?byMmsi.get(mmsi):byImo.get(imo))||null;
 if(!known||known.imo&&imo&&known.imo!==imo)return null;
 const name=String(v?.name??'').normalize('NFC').trim().replace(/\s+/g,' ').toUpperCase();
 if(name&&!known.aliases.includes(name))return null;
 return known;
}
const api=Object.freeze({identify});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.KsuLocalVessels=api;
})(globalThis);
