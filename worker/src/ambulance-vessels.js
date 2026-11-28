// Identiteter kontrollert mot publiserte AIS-fartoydata og faglige fartoykilder.
// Kun eksakt MMSI klassifiserer fartoy som ambulansebat.
// AIS-posisjon viser ikke om fartoyet er pa et aktivt ambulanseoppdrag.
export const AMBULANCE_VESSELS=Object.freeze({
 "259020730":{name:"Mørejenta",base:"Smøla",type:"Ambulansebåt"},
 "259020720":{name:"Romsdalsjenta",base:"Aukra",type:"Ambulansebåt"},
 "259020240":{name:"Liv",base:"Larsnes / Sande",type:"Ambulanse- og passasjerbåt",imo:"9964998"}
});
export function ambulanceIdentity(v){
 return AMBULANCE_VESSELS[String(v?.mmsi??"").trim()]||null;
}
