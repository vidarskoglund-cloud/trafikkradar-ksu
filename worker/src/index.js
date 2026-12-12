import { createMellomReader } from './mellom-reader.mjs';
import { createPowerBudget, createSharedPowerReader } from './power-budget.mjs';
import { DurableObject } from "cloudflare:workers";
const POWER_SOURCE_ENABLED=true; // Limited public planned-outage pilot
const readPowerPilot = createSharedPowerReader({enabled:POWER_SOURCE_ENABLED});
export class PowerStore extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.read=createPowerBudget({storage:ctx.storage,read:createMellomReader({enabled:POWER_SOURCE_ENABLED})});
  }
  async fetch(request){
    if(request.method!=='GET'||new URL(request.url).pathname!=='/read')return new Response(null,{status:404});
    if(!POWER_SOURCE_ENABLED)return Response.json({available:false,activeKnown:false,planned:[],state:'disabled'},{status:503});
    const result=await this.read();
    return Response.json(result,{status:result.available?200:503});
  }
}
import { advanceHarbourStays, publicHarbourStays } from "./harbour-stays.js";
import { advanceVesselTrails, publicVesselTrails } from "./vessel-trails.js";
import { rescueIdentity } from "./redningsselskapet-registry.js";
import { ambulanceIdentity } from "./ambulance-vessels.js";
import { buildPushPayload } from "@block65/webcrypto-web-push";
import { pushCategories, validPushSubscription, advanceAircraftPush, selectAircraftPush, advancePolicePush, publicAircraftRole, LOCAL_PUSH_SOURCES, localPushSnapshot, advanceLocalPush } from "./push-aircraft.js";

const ADSB_PAUSE_UNTIL_MS = 0; // ADS-B tracking enabled.
const KSU = { lat: 63.1118, lon: 7.8245, radiusNm: 150 };
const TRACK_KEEP_MS = 20 * 60 * 1000;
const FLIGHTAWARE_QUERY_COST_USD = 0.005;
const FLIGHTAWARE_MONTHLY_BUDGET_USD = 4.50;
const FLIGHTAWARE_USAGE_CACHE_MS = 10 * 60 * 1000;

// Allowlisted generic public event context; never copy source narrative or personal details.
// Only explicit public roadway hazards from "Ro og orden", not individual incidents.
function publicOrderRoadHazard(text){
 return /\b(?:sjanglet|sjangler|gått|går|løpt|løper)\s+ut\s*i\s+veibanen\b/iu.test(text)
  || /\b(?:gjenstand|hindring|trafikkfare)\s+(?:i|på)\s+veibanen\b/iu.test(text);
}
// Accept only a named public venue from the official structured area field.
function publicPolicePlace(area){
 const name=String(area||'').trim().replace(/^Kristiansund\s*[,–-]\s*/i,'');
 if(!/^[\p{L}][\p{L} -]{2,73}$/u.test(name))return null;
 if(!/(?:stadion(?:et)?|idrettshall(?:en)?|idrettsanlegg(?:et)?|idrettspark(?:en)?|sportshall(?:en)?|arena(?:en)?|hallen|park(?:en)?|torg(?:et)?|plassen|kulturhus(?:et)?|bibliotek(?:et)?|kjøpesenter(?:et)?|bussterminal(?:en)?)$/iu.test(name))return null;
 if(/^(?:stadion(?:et)?|idrettshall(?:en)?|idrettsanlegg(?:et)?|arena(?:en)?|hallen|park(?:en)?|torg(?:et)?|plassen|kulturhus(?:et)?|bibliotek(?:et)?|kjøpesenter(?:et)?|bussterminal(?:en)?)$/iu.test(name))return null;
 return name;
}
// First publication is separate from last thread update; never use an edit as first message.
function firstPoliceMessageAt(row,messages,updatedAt){
 const valid=value=>{
  const time=Date.parse(typeof value==='string'?value:'');
  return Number.isFinite(time)&&time<=updatedAt?time:null;
 };
 const times=(Array.isArray(messages)?messages:[]).map(m=>valid(m?.publishedOn)??valid(m?.createdOn)).filter(t=>t!==null);
 const first=times.length?Math.min(...times):valid(row?.createdOn);
 return first===null?null:new Date(first).toISOString();
}
// Only reviewed public district names, never addresses or free-text locations.
function publicPoliceDistrict(area,messages,kind){
 const cleaned=String(area||'').replace(/^Kristiansund\s*[,–-]\s*/i,'').trim();
 const names=['Frei','Rensvik','Nordlandet','Kirkelandet','Gomalandet','Innlandet','Dale','Kvernberget'];
 const named=names.find(n=>n.toLowerCase()===cleaned.toLowerCase())||null;
 // Rensvik is a locality on Frei. Use it only when the official message
 // explicitly states this generic event took place there, not a mere mention.
 if(named==='Frei'&&kind==='orden'&&Array.isArray(messages)){
  const hasRensvik=messages.slice(0,30).some(m=>{
   const raw=m?.text??m?.message??m?.content;
   return typeof raw==='string'&&raw.length<=4000&&/(?:^|[.!]\s+)politipatrulje kom over en slåsskamp på et privat arrangement på Rensvik(?:[.!]|$)/i.test(raw.trim());
  });
  if(hasRensvik)return 'Rensvik';
 }
 return named;
}
function publicPoliceContext(messages,kind){
 if(!Array.isArray(messages))return {};
 const report=/^(?:melding om|meldt om|det er meldt om|politiet har mottatt melding om)\s+/i;
 const categories={
  trafikk:[
   [/^(?:trafikkulykke|sammenstøt mellom (?:to biler|to kjøretøy|en personbil og en lastebil))$/i,'Melding om trafikkulykke'],
   [/^(?:bil|personbil|vogntog) (?:som har |har )?(?:kjørt ut av veien|kjørt utfor veien|kjørt i grøfta)$/i,'Melding om utforkjøring'],
   [/^(?:vogntog|lastebil) (?:som har |har )?satt seg fast$/i,'Melding om kjøretøy som sitter fast'],
   [/^(?:steinras|jordras|snøras) (?:over|på) (?:veien|vegen|veibanen)$/i,'Melding om ras over vei']
  ],
  brann:[
   [/^brann i (?:en )?(?:bil|personbil|lastebil|buss)$/i,'Melding om kjøretøybrann'],
   [/^brann i (?:en |et )?(?:bygning|garasje|verksted|bygg)$/i,'Melding om bygningsbrann'],
   [/^røykutvikling$/i,'Melding om røykutvikling'],
   [/^brann i (?:terreng|skog|gress)$/i,'Melding om terrengbrann']
  ],
  redning:[
   [/^(?:båt|fartøy) (?:i nød|som har gått på grunn|med motorstans)$/i,'Melding om fartøy med behov for assistanse'],
   [/^(?:en )?person i (?:vannet|sjøen)$/i,'Melding om redningshendelse i vann'],
   [/^(?:båt|fartøy) (?:som har |har )?kantret$/i,'Melding om kantring'],
   [/^(?:steinras|jordras|snøras) (?:over|på) (?:veien|vegen|veibanen)$/i,'Melding om ras over vei']
  ]
 };
 const outcomes=[
  [/^patruljen fikk skilt partene før noen ble skadet$/i,'Partene ble skilt før noen ble skadet'],
  [/^(?:veien|vegen|veibanen) er (?:åpnet|åpnet igjen|gjenåpnet)$/i,'Veien er åpnet igjen'],
  [/^(?:veien|vegen|veibanen) er (?:stengt|sperret)$/i,'Veien er stengt'],
  [/^trafikken går (?:sakte |rolig )?forbi$/i,'Trafikken går forbi'],
  [/^brannen er (?:slukket|slokt)$/i,'Brannen er slukket'],
  [/^brannvesenet har kontroll på brannen$/i,'Brannvesenet har kontroll'],
  [/^mulig elektrisk feil undersøkes som årsak til brannen$/i,'Mulig elektrisk feil undersøkes som årsak'],
  [/^redningsaksjonen er avsluttet$/i,'Redningsaksjonen er avsluttet']
 ];
 const clauses=m=>{
  const raw=m?.text??m?.message??m?.content;
  if(typeof raw!=='string'||raw.length>4000)return [];
  // Do not turn questions or a truncated sentence into a confirmed statement.
  return (raw.match(/[^.!?\n]+[.!?]?/g)||[]).filter(x=>!x.endsWith('?')).map(x=>x.trim().replace(/[.!]+$/,'').replace(/\s+/g,' ')).filter(Boolean);
 };
 const entryTime=m=>Date.parse(m?.updatedOn||m?.createdOn||m?.publishedOn||'');
 const found=new Set();
 const reportTimes=[];
 const boardLabel='Funn av mulig surfebrett i fjæra';
 const boardReport=/^(?:det er funnet|politiet har fått melding om funn av) (?:et )?surfebrett(?: eller lignende)? i fj(?:ø|æ)ra(?: (?:nedenfor|ved|langs|på) [\p{L}\p{N} /,-]{1,120})?$/iu;
 for(const m of messages.slice(0,30))for(const clause of clauses(m)){
  if(kind==='redning'&&boardReport.test(clause)){
   found.add(boardLabel);reportTimes.push(entryTime(m));continue;
  }
  if(kind==='orden'&&/^politipatrulje kom over en slåsskamp på et privat arrangement på Rensvik$/i.test(clause)){found.add('Slåsskamp på privat arrangement');continue;}
  if(!report.test(clause))continue;
  const event=clause.replace(report,'');
  for(const [pattern,label] of categories[kind]||[])if(pattern.test(event))found.add(label);
 }
 const result={};
 if(found.size===1){
  result.event_context=[...found][0];
  if(result.event_context===boardLabel&&reportTimes.length&&reportTimes.every(Number.isFinite))
   result.event_context_at=new Date(Math.min(...reportTimes)).toISOString();
 }
 const entries=messages.slice(0,30).map(m=>({m,time:entryTime(m)}));
 if(entries.length&&messages.length<=30&&entries.every(x=>Number.isFinite(x.time))){
  const latestTime=Math.max(...entries.map(x=>x.time));
  const newest=entries.filter(x=>x.time===latestTime);
  if(newest.length===1){
   const facts=new Set();
   for(const clause of clauses(newest[0].m))for(const [pattern,label] of outcomes)if(pattern.test(clause))facts.add(label);
   if(result.event_context===boardLabel&&clauses(newest[0].m).some(c=>/^(?:eier|eieren) av (?:brettet|surfebrettet) er kontaktet(?: nå)?$/i.test(c)))facts.add('Eieren av brettet er kontaktet');
   if(facts.size===1){
    result.latest_context=[...facts][0];
    result.latest_context_at=new Date(latestTime).toISOString();
   }
  }
 }
 return result;
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
  };
}

function keyFor(a) {
  return String(a?.hex || a?.r || a?.flight || "").trim().toLowerCase();
}

function distanceNm(lat1, lon1, lat2, lon2) {
  const R = 3440.065;
  const toRad = (d) => d * Math.PI / 180;
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lon2 - lon1);
  const h = Math.sin(dp / 2) ** 2 +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function aircraftLabel(a) {
  return String(a?.flight || a?.r || a?.hex || "Ukjent fly").trim().toUpperCase();
}
function vesselNumber(v, keys) {
  for (const key of keys) {
    const n = Number(v?.[key]);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function vesselText(v, keys) {
  for (const key of keys) {
    const x = v?.[key];
    if (x !== undefined && x !== null && String(x).trim()) return String(x).trim();
  }
  return "";
}

function normalizeVesselFeature(feature) {
  const p = feature?.properties || feature || {};
  const geometry = feature?.geometry || {};
  const coords = geometry.coordinates;
  // Kystverket provides vessel movement as GeoJSON LineString; the last
  // coordinate pair is the latest reported position.
  const point = geometry.type === "LineString" && Array.isArray(coords)
    ? coords[coords.length - 1]
    : geometry.type === "MultiLineString" && Array.isArray(coords)
      ? coords[coords.length - 1]?.slice(-1)?.[0]
      : coords;
  const lon = vesselNumber(p, ["longitude","lon","lng","x"]) ?? (Array.isArray(point) && point[0] != null ? Number(point[0]) : NaN);
  const lat = vesselNumber(p, ["latitude","lat","y"]) ?? (Array.isArray(point) && point[1] != null ? Number(point[1]) : NaN);
  const shipType = vesselNumber(p, ["ship_type","shipType","shiptype","type"]);
  const mmsi = vesselText(p, ["mmsi","MMSI"]);
  const name = vesselText(p, ["ship_name","name","shipName","vesselName","vessel_name"]);
  const speed = vesselNumber(p, ["speed","speedOverGround","sog","speed_over_ground"]);
  const course = vesselNumber(p, ["cog","courseOverGround","course","course_over_ground"]);
  const heading = vesselNumber(p, ["true_heading","trueHeading","heading"]);
  const destination = vesselText(p, ["destination","dest"]);
  const msgtime = vesselText(p, ["msgtime","timestamp","time","date_time_utc"]);
  // Static fields are optional; never manufacture missing IMO or vessel dimensions.
  const imo = vesselText(p, ["imo","IMO","imo_number","imoNumber"]);
  const length = vesselNumber(p, ["length","ship_length","shipLength","length_overall","loa"]);
  const width = vesselNumber(p, ["width","breadth","ship_width","shipWidth","beam"]);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon, shipType, mmsi, name, speed, course, heading, destination, msgtime, imo, length, width };
}

// Vessel identities verified in docs/PRIORITERT-TRAFIKK.md, 24 Nov 2026.
// Planned vessel transfers are NOT confirmed active service.
const KYSTEKSPRESSEN_VESSELS = Object.freeze({
  "258416000": {name:"EKSPRESSEN", imo:"9481829", status:"observed_2026",route:"800"},
  "259604000": {name:"FJORDPRINSESSEN", imo:"9196735", status:"observed_2026",route:"800"},
  "257151900": {name:"VINGTOR", imo:"9616814", status:"planned_dec_2026",route:"800"},
  "257781000": {name:"NJORD", imo:"9631539", status:"planned_dec_2026",route:"800"},
  "257605000": {name:"FRØYA", imo:"9616826", status:"planned_dec_2026",route:"805"},
});
function kystekspressenIdentity(v) {
  const mmsi=String(v?.mmsi??"").trim();
  const name=String(v?.name??"").trim().toUpperCase();
  if(mmsi)return KYSTEKSPRESSEN_VESSELS[mmsi]||null;
  return Object.values(KYSTEKSPRESSEN_VESSELS).find(x=>x.status==="observed_2026"&&x.name===name)||null;
}
// AIS ship type 50 is reserved for pilot vessels. Do not infer pilot status
// from a vague substring of a ship's name.
function isPilotVessel(v){
 const type=Number(v?.shipType);
 const name=String(v?.name||"").trim().toUpperCase();
 return type===50||/^(?:LOS[ -]?\d{1,4}(?:\b|[- ])|PILOT[ -]?(?:\d{1,4}|BOAT|VESSEL)\b|LOSB[AÅ]T\b)/i.test(name);
}
function recentAisFix(msgtime,now=Date.now()){
  if(!msgtime)return false;
  const ms=Date.parse(String(msgtime));
  return Number.isFinite(ms)&&ms<=now+120000&&now-ms<=20*60*1000;
}
function includeVesselInRadar(v,now=Date.now()){
  const speed=v.speed===null||v.speed===undefined||v.speed===""?NaN:Number(v.speed);
  const d=Number(v.distanceNm);
  if(!Number.isFinite(d))return false;
  // Verified Redningsselskapet MMSI are retained within AIS range even when
  // stopped; do not invent positions or infer active rescue operations.
  if((rescueIdentity(v)||ambulanceIdentity(v)||isPilotVessel(v)||v.category==="hurtigrute"||v.category==="hurtigbat"||v.category==="mulig_hurtigbat")&&d<=110&&recentAisFix(v.msgtime,now))return true;
  // Sundbaten Angvik is a specifically identified local ferry. Missing AIS
  // speed must not hide its fresh position in the inner harbour.
  // Never display a stale position or assume a missing position.
  if(String(v.mmsi||"").trim()==="257982900"&&
     Number.isFinite(Number(v.lat))&&Number.isFinite(Number(v.lon))&&
     distanceNm(63.1115,7.7600,Number(v.lat),Number(v.lon))<=2.2&&
     recentAisFix(v.msgtime,now))return true;
  // All slow targets in the inner harbour are secondary and require fresh AIS.
  // No additional upstream request; they are already in the current GeoJSON.
  if(Number.isFinite(speed)&&speed>=0&&speed<1.5&&d<=25&&
      Number.isFinite(Number(v.lat))&&Number.isFinite(Number(v.lon))&&
      distanceNm(63.1115,7.7600,Number(v.lat),Number(v.lon))<=2.2&&
      recentAisFix(v.msgtime,now))return true;
  if(Number.isFinite(speed)&&speed>=1)
    return d<=25||(Boolean(v.category)&&d<=110);
  const identified=kystekspressenIdentity(v);
  return Boolean(identified&&identified.status==="observed_2026"&&
    d<=110&&recentAisFix(v.msgtime,now));
}

function relevantPassengerVessel(v) {
  const t = Number(v?.shipType);
  if (Number.isFinite(t) && ((t >= 40 && t <= 49) || (t >= 60 && t <= 69))) return true;
  const name = String(v?.name || "").toUpperCase();
  return /(HAVILA|HURTIGRUTEN|NORDLYS|POLARLYS|KONG HARALD|NORDKAPP|RICHARD WITH|MIDNATSOL|FINNMARKEN|TROLLFJORD)/.test(name);
}


function mergeAircraft(...sources) {
  const byKey = new Map();

  const add = (a, source) => {
    const key = keyFor(a);
    if (!key) return;

    const copy = { ...a, _source: source };
    if (!byKey.has(key)) {
      byKey.set(key, copy);
      return;
    }

    const old = byKey.get(key);
    const names = new Set(
      String(old._source || "")
        .split(" + ")
        .filter(Boolean)
        .concat(source)
    );
    byKey.set(key, {
      ...copy,
      ...old,
      _source: [...names].join(" + "),
    });
  };

  for (const source of sources) {
    for (const a of source.ac || []) add(a, source.name);
  }
  return [...byKey.values()];
}

function pushReady(env){return Boolean(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT);}
// Never log raw exceptions, endpoints, subscription keys or response bodies.
function safePushErrorName(error){
 const name=error?.name;
 return ["TypeError","DataError","OperationError","InvalidAccessError","NotSupportedError","SyntaxError","AbortError","TimeoutError","InvalidCharacterError","Error"].includes(name)?name:"UnknownError";
}
function logPushFailure(stage,details={}){
 console.warn("Push delivery diagnostic",{stage,...details});
}
async function deliverPush(env,subscription,title,body,tag){
 if(!pushReady(env)||!validPushSubscription(subscription)){logPushFailure("validation");return 400;}
 let payload;
 try{
  payload=await buildPushPayload({data:JSON.stringify({title,body,tag,url:"https://vidarskoglund-cloud.github.io/trafikkradar-ksu/"}),options:{ttl:120}},subscription,{subject:env.VAPID_SUBJECT,publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY});
 }catch(error){logPushFailure("payload",{errorName:safePushErrorName(error)});throw error;}
 let response;
 try{
  response=await fetch(subscription.endpoint,{...payload,redirect:"error",signal:AbortSignal.timeout(8000)});
 }catch(error){logPushFailure("fetch",{errorName:safePushErrorName(error)});throw error;}
 if(!response.ok){
  let reason;
  // Apple returns a short JSON reason. Only report known, fixed enum values.
  try{
   const size=Number(response.headers.get("content-length"));
   if(size>0&&size<=1024&&response.headers.get("content-type")?.includes("application/json")){
    const value=(await response.json())?.reason;
    if(["BadJwtToken","BadVapidPublicKey","VapidPkHashMismatch","BadAuthorization","BadWebPushRequest","BadContentEncoding","BadPayload","BadTtl","BadUrgency","BadTopic","BadDeviceToken","ExpiredToken","Unregistered","Forbidden","TooManyRequests","PayloadTooLarge","InvalidProviderToken","MissingProviderToken","ExpiredProviderToken"].includes(value))reason=value;
   }
  }catch{}
  logPushFailure("provider",{status:response.status,...(reason?{reason}:{})});
 }
 return response.status;
}
export class TrackStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.aircraftFetchPromise = null;
  }

  async fetch(request, env) {
    const url = new URL(request.url);

    if(request.method==="POST" && url.pathname==="/water-retention"){
      const payload=await request.json();
      const now=Date.now();
      const notices=await this.ctx.storage.transaction(async txn=>{
        const state=(await txn.get("water-retention-v1"))||{};
        const result=[];
        for(const n of (Array.isArray(payload.notices)?payload.notices:[])){
          const id=String(n.id||"");
          if(!/^\d+$/.test(id))continue;
          const closed=["boil_advisory_lifted_reported","supply_restored_reported"].includes(n.incident_status);
          const active=n.incident_status==="boil_advisory_reported";
          const prev=state[id];
          // Stable observation fallback when the municipality provides no reliable timestamp.
          const fingerprint=JSON.stringify([n.title,n.incident_status,n.display_title,n.article_diagnostic?.evidence||[]]);
          const observedAt=prev?.fingerprint===fingerprint&&prev?.observedAt?prev.observedAt:now;
          if(active||n.incident_status==="water_leak_reported")state[id]={status:n.incident_status,closedAt:null,fingerprint,observedAt};
          else if(closed)state[id]={status:n.incident_status,closedAt:prev?.closedAt||now,fingerprint,observedAt};
          else if(n.incident_status==="unknown"&&n.article_diagnostic?.water_content_detected)state[id]={...prev,fingerprint,observedAt};
          const at=state[id]?.closedAt;
          if(!active&&at&&now-at>=86400000)continue;
          const sourceAt=Date.parse(n.source_updated_at||"");
          const age=now-(Number.isFinite(sourceAt)&&sourceAt<=now?sourceAt:observedAt);
          if(n.incident_status==="water_leak_reported"&&age>=86400000){result.push({...n,incident_status:"water_leak_stale",display_title:"Vannlekkasje – status uavklart",live_visible:false});continue;}
          if(active&&age>=259200000){result.push({...n,incident_status:"boil_advisory_stale",display_title:"Kokeanbefaling – status uavklart",live_visible:false});continue;}
          result.push({...n,...(closed&&at?{closed_observed_at:new Date(at).toISOString()}: {})});
        }
        await txn.put("water-retention-v1",state);
        return result;
      });
      return Response.json({notices});
    }

    if(request.method==="POST" && url.pathname==="/vessel-trails-observe"){
      const data=await request.json();
      const items=Array.isArray(data?.vessels)?data.vessels:[];
      const previous=(await this.ctx.storage.get("vessel-trails"))||{};
      const next=advanceVesselTrails(previous,items);
      if(next.changed)await this.ctx.storage.put("vessel-trails",next.tracks);
      return new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json"}});
    }
    if(request.method==="GET" && url.pathname==="/vessel-trails"){
      const tracks=(await this.ctx.storage.get("vessel-trails"))||{};
      return new Response(JSON.stringify(publicVesselTrails(tracks)),{headers:{"Content-Type":"application/json"}});
    }

    if (request.method === "POST" && url.pathname === "/harbour-observe") {
      const payload=await request.json();
      const items=Array.isArray(payload?.vessels)?payload.vessels:[];
      const previous=(await this.ctx.storage.get("harbour-stays"))||{active:{},history:[]};
      const result=advanceHarbourStays(previous,items);
      if(result.changed)await this.ctx.storage.put("harbour-stays",result.state);
      return new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json"}});
    }
    if (request.method === "GET" && url.pathname === "/harbour-stays") {
      const state=(await this.ctx.storage.get("harbour-stays"))||{active:{},history:[]};
      return new Response(JSON.stringify(publicHarbourStays(state)),{headers:{"Content-Type":"application/json"}});
    }

    if(request.method==="GET"&&url.pathname==="/coverage-status"){
      const entries=await this.ctx.storage.list({prefix:"coverage-v1:",reverse:true,limit:24});
      const rows=[...entries.values()];
      return Response.json({ok:true,hours:rows.length,polls:rows.reduce((n,r)=>n+r.polls,0),failures:rows.reduce((n,r)=>n+r.failures,0),cooldowns:rows.reduce((n,r)=>n+r.cooldowns,0),samples:rows.reduce((n,r)=>n+Object.values(r.cells).reduce((m,c)=>m+c.reduce((a,b)=>a+b,0),0),0),latest:[...entries.keys()][0]||null});
    }
    if (request.method === "GET" && url.pathname === "/aircraft-shared") {
      const now = Date.now();
      const cached = (await this.ctx.storage.get("aircraftSharedSnapshot")) || null;
      if (cached?.source_transport==="flight-data-server" && Number.isFinite(Number(cached.generated_at_ms)) &&
          now - Number(cached.generated_at_ms) < 60000) {
        return new Response(JSON.stringify({ ...cached, cache: "hit" }), {
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      }

      if (!this.aircraftFetchPromise) {
        this.aircraftFetchPromise = (async () => {
          // One shared polling path for the scheduled push and Worker aircraft API.
          // On first use, verify both existing cached servers once. After that,
          // query the reserve only on primary failure or cooldown.
          const cooldown = (await this.ctx.storage.get("aircraftSourceCooldown")) || {};
          const verifyBoth=!(await this.ctx.storage.get("aircraftProxyVerifiedV1"));
          const result=await readFlightServers(cooldown,verifyBoth);
          await this.ctx.storage.put("aircraftSourceCooldown",result.cooldown);
          if(result.verifiedBoth)await this.ctx.storage.put("aircraftProxyVerifiedV1",true);
          const selected=result.selected;
          const attempted=Object.values(result.diagnostics);
          const failure=attempted.find(x=>x.reason!=="cooldown")||attempted[0]||{};
          const adsbfi={name:"adsb.fi",ok:Boolean(selected),status:selected?.status??failure.status??0,ac:selected?.ac||[],
            waiting:!selected&&attempted.length>0&&attempted.every(x=>x.reason==="cooldown")};
          const generated=Date.now();
          const snapshot = {
            ok: adsbfi.ok,
            generated_at: new Date(generated).toISOString(),
            generated_at_ms: generated,
            source_updated_at_ms: selected?.sourceAt??null,
            source_transport:"flight-data-server",
            source_server:selected?.server??null,
            proxy_status:result.diagnostics,
            sources: {
              "adsb.lol": { ok:false,status:0,count:0 },
              "airplanes.live": { ok:false,status:0,count:0 },
              "adsb.fi": { ok:adsbfi.ok,status:adsbfi.status,count:adsbfi.ac.length,waiting:adsbfi.waiting,
                transport:"flight-data-server",server:selected?.server??null }
            },
            ac: mergeAircraft(adsbfi),
          };

          if (snapshot.ok) {
            await this.ctx.storage.put("aircraftSharedSnapshot", snapshot);
          }
          // Coverage measures provider snapshots, not interpolated browser positions.
          try {
            const day=new Date(snapshot.generated_at_ms).toISOString().slice(0,10);
            const storageKey="coverage-v1:"+new Date(snapshot.generated_at_ms).toISOString().slice(0,13);
            const stats=await this.ctx.storage.get(storageKey)||{day,source:"adsb.fi",polls:0,failures:0,cooldowns:0,cells:{}};
            if(!adsbfi.ok){if(adsbfi.waiting)stats.cooldowns++;else stats.failures++;}
            else {
              stats.polls++;
              for(const a of adsbfi.ac){
                if(a.lat==null||a.lon==null||a.seen_pos==null)continue;
                const lat=Number(a.lat),lon=Number(a.lon),age=Number(a.seen_pos);
                if(!Number.isFinite(lat)||!Number.isFinite(lon)||!Number.isFinite(age)||age<0||age>300||distanceNm(KSU.lat,KSU.lon,lat,lon)>25)continue;
                const raw=a.alt_baro??a.alt_geom;
                const alt=raw==null?NaN:Number(raw);
                const band=raw==="ground"?"ground":!Number.isFinite(alt)?"unknown":alt<500?"0-499":alt<1500?"500-1499":alt<3000?"1500-2999":alt<10000?"3000-9999":"10000+";
                const cell=Math.floor((lat-KSU.lat)*60)+":"+Math.floor((lon-KSU.lon)*60*Math.cos(KSU.lat*Math.PI/180))+":"+band;
                const c=stats.cells[cell]||[0,0,0,0,0];
                c[age<=3?0:age<=10?1:age<=20?2:age<=60?3:4]++;
                stats.cells[cell]=c;
              }
            }
            await this.ctx.storage.put(storageKey,stats);
          }catch(error){console.warn("Coverage storage failed",String(error?.message||error));}

          return snapshot;
        })().finally(() => {
          this.aircraftFetchPromise = null;
        });
      }

      const snapshot = await this.aircraftFetchPromise;
      return new Response(JSON.stringify({ ...snapshot, cache: "miss" }), {
        status: snapshot.ok ? 200 : 502,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    if (request.method === "POST" && url.pathname === "/update") {
      const payload = await request.json();
      const ac = Array.isArray(payload?.ac) ? payload.ac : [];
      const now = Date.now();
      const tracks = (await this.ctx.storage.get("tracks")) || {};

      for (const a of ac) {
        const key = keyFor(a);
        const lat = Number(a?.lat);
        const lon = Number(a?.lon);
        if (!key || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;

        const arr = Array.isArray(tracks[key]) ? tracks[key] : [];
        const last = arr[arr.length - 1];
        const moved =
          !last ||
          Math.abs(last.lat - lat) > 0.0005 ||
          Math.abs(last.lon - lon) > 0.0005;
        const oldEnough = !last || now - last.t >= 12000;

        if (!last || (moved && oldEnough)) {
          arr.push({ lat, lon, t: now });
        }

        tracks[key] = arr.filter((p) => now - p.t <= TRACK_KEEP_MS);
      }

      for (const key of Object.keys(tracks)) {
        const fresh = tracks[key].filter((p) => now - p.t <= TRACK_KEEP_MS);
        if (fresh.length) tracks[key] = fresh;
        else delete tracks[key];
      }

      await this.ctx.storage.put("tracks", tracks);

      return new Response(JSON.stringify({ ok: true, tracks }), {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    if (request.method === "GET" && url.pathname === "/tracks") {
      const tracks = (await this.ctx.storage.get("tracks")) || {};
      return new Response(JSON.stringify({ ok: true, tracks }), {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    if (request.method === "POST" && url.pathname === "/subscriptions") {
      const data=await request.json();
      const subscription=data?.subscription||data;
      if(!validPushSubscription(subscription))return Response.json({ok:false,error:"Invalid subscription"},{status:400});
      const subscriptions=(await this.ctx.storage.get("subscriptions"))||{};
      const old=subscriptions[subscription.endpoint];
      if(old&&(old.subscription?.keys?.auth!==subscription.keys.auth||old.subscription?.keys?.p256dh!==subscription.keys.p256dh))
        return Response.json({ok:false,error:"Subscription mismatch"},{status:403});
      // Old clients may register, but never implicitly opt in to server alerts.
      const categories=Array.isArray(data?.categories)?pushCategories(data.categories):pushCategories(old?.categories);
      if(!old&&Object.keys(subscriptions).length>=200)return Response.json({ok:false,error:"Subscription limit"},{status:429});
      subscriptions[subscription.endpoint]={subscription,categories,updated_at:Date.now(),last_test:old?.last_test||0};
      await this.ctx.storage.put("subscriptions",subscriptions);
      return Response.json({ok:true,categories});
    }

    if(request.method==="POST"&&url.pathname==="/subscriptions/test-claim"){
      const subscription=await request.json();
      if(!validPushSubscription(subscription))return Response.json({ok:false},{status:400});
      const subscriptions=(await this.ctx.storage.get("subscriptions"))||{};
      const row=subscriptions[subscription.endpoint];
      if(!row||row.subscription?.keys?.auth!==subscription.keys.auth||row.subscription?.keys?.p256dh!==subscription.keys.p256dh)return Response.json({ok:false},{status:403});
      const now=Date.now(),windowStart=Math.floor(now/60000)*60000;
      const limit=(await this.ctx.storage.get("push-test-limit"))||{};
      const count=limit.at===windowStart?limit.count:0;
      if(now-(row.last_test||0)<60000||count>=10)return Response.json({ok:false},{status:429});
      row.last_test=now;
      await this.ctx.storage.put("subscriptions",subscriptions);
      await this.ctx.storage.put("push-test-limit",{at:windowStart,count:count+1});
      return Response.json({ok:true});
    }

    if (request.method === "GET" && url.pathname === "/subscriptions/status") {
      const subscriptions=(await this.ctx.storage.get("subscriptions"))||{};
      return Response.json({ok:true,count:Object.keys(subscriptions).length,opted_in:Object.values(subscriptions).filter(x=>pushCategories(x.categories).length).length});
    }

    if (request.method === "GET" && url.pathname === "/subscriptions") {
      const subscriptions=(await this.ctx.storage.get("subscriptions"))||{};
      return Response.json({ok:true,subscriptions:Object.values(subscriptions).filter(x=>validPushSubscription(x.subscription)&&pushCategories(x.categories).length).map(x=>({subscription:x.subscription,categories:pushCategories(x.categories)}))});
    }

    if (request.method === "DELETE" && url.pathname === "/subscriptions") {
      const endpoint=url.searchParams.get("endpoint")||"";
      const subscriptions=(await this.ctx.storage.get("subscriptions"))||{};
      if(endpoint&&subscriptions[endpoint]){
        delete subscriptions[endpoint];
        await this.ctx.storage.put("subscriptions",subscriptions);
      }
      return Response.json({ok:true});
    }

    if(request.method==="POST"&&url.pathname==="/local-push-state"){
      const data=await request.json();
      const category=data.category,snapshot=data.snapshot,at=Number(snapshot?.at);
      if(!LOCAL_PUSH_SOURCES.some(x=>x.category===category)||!Number.isFinite(at)||Date.now()-at>900000||at>Date.now()+60000||!Array.isArray(snapshot?.events))return Response.json({ok:false},{status:400});
      const key="local-push-state-v1:"+category;
      const previous=await this.ctx.storage.get(key);
      if(at<=Number(previous?.at||0))return Response.json({ok:true,events:[]});
      const result=advanceLocalPush(previous,snapshot,category);
      await this.ctx.storage.put(key,result.state);
      return Response.json({ok:true,events:result.events});
    }

    if(request.method==="POST"&&url.pathname==="/police-push-state"){
      const data=await request.json();
      const at=Number(data.at);
      const previous=await this.ctx.storage.get("police-push-state-v1");
      if(!Number.isFinite(at)||at<=Number(previous?.at||0)||Date.now()-at>600000||at>Date.now()+60000)return Response.json({ok:true,events:[]});
      const result=advancePolicePush(previous,Array.isArray(data.incidents)?data.incidents:[],at);
      await this.ctx.storage.put("police-push-state-v1",result.state);
      return Response.json({ok:true,events:result.events});
    }

    if(request.method==="POST"&&url.pathname==="/aircraft-push-state"){
      const data=await request.json();
      const at=Number(data.at);
      const previous=await this.ctx.storage.get("aircraft-push-state-v1");
      if(!Number.isFinite(at)||at<=Number(previous?.at||0)||Date.now()-at>120000)return Response.json({ok:true,events:[]});
      const result=advanceAircraftPush(previous,Array.isArray(data.observations)?data.observations:[],at);
      await this.ctx.storage.put("aircraft-push-state-v1",result.state);
      return Response.json({ok:true,events:result.events});
    }

    if ((request.method === "GET" || request.method === "POST") && url.pathname === "/flightaware-usage-cache") {
      if (request.method === "POST") {
        const payload = await request.json().catch(() => ({}));
        await this.ctx.storage.put("flightawareActualUsage", {
          ...payload,
          cached_at: Date.now(),
        });
        return new Response(JSON.stringify({ ok: true }), {
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      }

      const state = (await this.ctx.storage.get("flightawareActualUsage")) || null;
      return new Response(JSON.stringify({ ok: true, usage: state }), {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    // Shared callsign/day guard. Only one visitor can reserve a paid
    // overflight lookup; a cached route is returned to later visitors.
    if (url.pathname === "/overflight-route-cache" &&
        ["GET","POST","PUT"].includes(request.method)) {
      const payload=request.method==="GET" ? Object.fromEntries(url.searchParams) :
        await request.json().catch(()=>({}));
      const callsign=String(payload.callsign||"").trim().toUpperCase();
      const day=String(payload.day||"");
      if (!/^[A-Z0-9-]{2,16}$/.test(callsign) || !/^\d{4}-\d{2}-\d{2}$/.test(day))
        return new Response(JSON.stringify({ok:false}),{status:400});
      const key="overflightRoute:"+day+":"+callsign;
      const current=(await this.ctx.storage.get(key))||null;
      if (request.method==="GET")
        return Response.json({ok:true,found:!!current,state:current?.state||"missing",route:current?.route||null});
      if (request.method==="POST") {
        if(current)return Response.json({ok:true,allowed:false,state:current.state,route:current.route||null});
        await this.ctx.storage.put(key,{state:"pending",at:Date.now()});
        return Response.json({ok:true,allowed:true});
      }
      if(!current)return new Response(JSON.stringify({ok:false}),{status:409});
      const route=payload.route||null;
      await this.ctx.storage.put(key,{state:route?"found":"empty",route,at:Date.now()});
      return Response.json({ok:true});
    }

    if ((request.method === "GET" || request.method === "POST") && url.pathname === "/flightaware-budget") {
      const month = new Date().toISOString().slice(0, 7);
      let state = (await this.ctx.storage.get("flightawareBudget")) || { month, spent: 0, calls: 0 };
      if (state.month !== month) state = { month, spent: 0, calls: 0 };

      if (request.method === "POST") {
        const payload = await request.json().catch(() => ({}));
        const cost = Number(payload?.cost || 0);
        if (!Number.isFinite(cost) || cost < 0) {
          return new Response(JSON.stringify({ ok: false, error: "Invalid cost" }), {
            status: 400,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          });
        }
        if (state.spent + cost > FLIGHTAWARE_MONTHLY_BUDGET_USD) {
          return new Response(JSON.stringify({
            ok: false,
            allowed: false,
            month: state.month,
            spent: state.spent,
            budget: FLIGHTAWARE_MONTHLY_BUDGET_USD,
          }), {
            status: 429,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          });
        }
        state.spent = Number((state.spent + cost).toFixed(3));
        state.calls += 1;
        await this.ctx.storage.put("flightawareBudget", state);
      }

      return new Response(JSON.stringify({
        ok: true,
        allowed: state.spent + FLIGHTAWARE_QUERY_COST_USD <= FLIGHTAWARE_MONTHLY_BUDGET_USD,
        month: state.month,
        spent: state.spent,
        calls: state.calls,
        budget: FLIGHTAWARE_MONTHLY_BUDGET_USD,
      }), {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    return new Response("Not found", { status: 404 });
  }
}

function localFlightAwareEligible(lat, lon, alt) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  const dNm = distanceNm(KSU.lat, KSU.lon, lat, lon);
  const h = Number(alt);
  if (!Number.isFinite(h)) return dNm <= 10;
  if (dNm <= 10 && h <= 18000) return true;
  if (dNm <= 15 && h <= 12000) return true;
  if (dNm <= 20 && h <= 8000) return true;
  return false;
}

function routeUsable(route) {
  if (!route) return false;
  const codes = String(route.airport_codes || "").toLowerCase();
  const aps = Array.isArray(route._airports) ? route._airports : [];
  return route.plausible !== false && codes !== "unknown" && (aps.length >= 2 || (codes && codes !== "unknown"));
}

function faAirport(ap) {
  if (!ap) return null;
  const iata = ap.code_iata || "";
  const icao = ap.code_icao || "";
  const code = iata || icao || ap.code_lid || ap.code || "";
  if (!code) return null;
  return {
    code,
    iata,
    icao,
    name: ap.name || "",
    city: ap.city || "",
    country_code: ap.country_code || ap.country_iso_code || (/^[A-Za-z]{2}$/.test(String(ap.country || "")) ? ap.country : ""),
    // Coordinates are optional in AeroAPI airport objects; never infer them.
    ...(Number.isFinite(Number(ap.latitude)) && Number.isFinite(Number(ap.longitude))
      ? { lat: Number(ap.latitude), lon: Number(ap.longitude) } : {}),
  };
}

function flightTimeScore(f) {
  const now = Date.now();
  const values = [
    f?.actual_off, f?.estimated_out, f?.scheduled_out,
    f?.actual_on, f?.estimated_in, f?.scheduled_in,
  ];
  const times = values.map((v) => Date.parse(v || "")).filter(Number.isFinite);
  if (!times.length) return Number.MAX_SAFE_INTEGER;
  return Math.min(...times.map((t) => Math.abs(t - now)));
}

async function flightAwareUsage(env, force = false) {
  if (!env.FLIGHTAWARE_API_KEY) return null;

  const id = env.TRACK_STORE.idFromName("ksu");
  const stub = env.TRACK_STORE.get(id);

  if (!force) {
    try {
      const cachedResponse = await stub.fetch("https://track-store/flightaware-usage-cache");
      if (cachedResponse.ok) {
        const cached = await cachedResponse.json();
        const usage = cached?.usage || null;
        if (usage && Number.isFinite(Number(usage.cached_at)) &&
            Date.now() - Number(usage.cached_at) < FLIGHTAWARE_USAGE_CACHE_MS) {
          return usage;
        }
      }
    } catch (error) {}
  }

  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);

  const u = new URL("https://aeroapi.flightaware.com/aeroapi/account/usage");
  u.searchParams.set("start", start.toISOString());
  u.searchParams.set("all_keys", "true");

  try {
    const r = await fetch(u.toString(), {
      headers: {
        "Accept": "application/json",
        "x-apikey": env.FLIGHTAWARE_API_KEY,
        "User-Agent": "Flyradar-KSU/1.0",
      },
    });
    if (!r.ok) return null;

    const j = await r.json();
    const usage = {
      total_calls: Number(j?.total_calls || 0),
      total_pages: Number(j?.total_pages || 0),
      total_cost: Number(j?.total_cost || 0),
      total_discount_cost: Number(j?.total_discount_cost || 0),
      total_successful_calls: Number(j?.total_successful_calls || 0),
      total_failed_calls: Number(j?.total_failed_calls || 0),
      resource_details: Array.isArray(j?.resource_details) ? j.resource_details : [],
      source: "flightaware",
      fetched_at: new Date().toISOString(),
    };

    await stub.fetch("https://track-store/flightaware-usage-cache", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(usage),
    }).catch(() => null);

    return usage;
  } catch (error) {
    return null;
  }
}

async function flightAwareRoute(env, callsign, recentOnly = false) {
  if (!env.FLIGHTAWARE_API_KEY) return null;

  const actualUsage = await flightAwareUsage(env);
  if (!actualUsage) return null;
  const actualCost = Number(actualUsage.total_cost || 0);
  if (!Number.isFinite(actualCost) ||
      actualCost + FLIGHTAWARE_QUERY_COST_USD > FLIGHTAWARE_MONTHLY_BUDGET_USD) {
    return null;
  }

  const id = env.TRACK_STORE.idFromName("ksu");
  const stub = env.TRACK_STORE.get(id);
  const reserve = await stub.fetch("https://track-store/flightaware-budget", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cost: FLIGHTAWARE_QUERY_COST_USD }),
  });
  if (!reserve.ok) return null;

  const u = new URL("https://aeroapi.flightaware.com/aeroapi/flights/" + encodeURIComponent(callsign));
  u.searchParams.set("max_pages", "1");
  const r = await fetch(u.toString(), {
    headers: {
      "Accept": "application/json",
      "x-apikey": env.FLIGHTAWARE_API_KEY,
      "User-Agent": "Flyradar-KSU/1.0",
    },
  });
  if (!r.ok) return null;

  const j = await r.json();
  const flights = Array.isArray(j?.flights) ? j.flights.slice() : [];
  flights.sort((a, b) => flightTimeScore(a) - flightTimeScore(b));

  const f = flights.find((x) => x?.origin && x?.destination &&
    (!recentOnly || flightTimeScore(x) <= 18 * 60 * 60 * 1000)) || null;
  if (!f) return null;

  const from = faAirport(f.origin);
  const to = faAirport(f.destination);
  if (!from || !to) return null;

  return {
    plausible: true,
    airport_codes: `${from.code}-${to.code}`,
    _airports: [from, to],
    _source: "flightaware",
    fa_flight_id: f.fa_flight_id || null,
    ident: f.ident || callsign,
  };
}

// Reuse the two existing browser flight-data servers, not direct adsb.fi
// requests from Cloudflare. These endpoints already provide cached snapshots.
const FLIGHT_DATA_SERVERS=Object.freeze([{"name":"Flydataserver 1","id":"server1","url":"https://desktop-vtqabk8.tail5aa693.ts.net/aircraft"},{"name":"Flydataserver 2","id":"server2","url":"https://desktop-h4q75hk.tail5aa693.ts.net/aircraft"}]);
const FLIGHT_SOURCE_MAX_AGE_MS=60000;
async function fetchFlightServer(server,fetcher=fetch,clock=Date.now){
 let response;
 try{
  response=await fetcher(server.url,{headers:{Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(8000)});
 }catch{return {ok:false,status:0,reason:"network"};}
 if(!response.ok)return {ok:false,status:response.status,reason:"http"};
 let data;
 try{data=await response.json();}catch{return {ok:false,status:502,reason:"invalid-json"};}
 const ac=Array.isArray(data?.ac)?data.ac:data?.aircraft;
 const updated=Date.parse(typeof data?.updated==="string"?data.updated:"");
 const now=clock(),age=now-updated;
 if(data?.ok!==true||!Array.isArray(ac)||!Number.isFinite(updated))return {ok:false,status:502,reason:"invalid-format"};
 if(age>FLIGHT_SOURCE_MAX_AGE_MS||age< -5000)return {ok:false,status:502,reason:"stale-or-future-snapshot"};
 return {ok:true,status:response.status,reason:"ok",ac,sourceAt:Math.min(updated,now)};
}
async function readFlightServers(previous={},verifyBoth=false,fetcher=fetch,clock=Date.now){
 const cooldown={...previous},diagnostics={};
 let selected=null,attempted=0;
 for(const server of FLIGHT_DATA_SERVERS){
  if(selected&&!verifyBoth)break;
  const old=cooldown[server.id],now=clock();
  if(!verifyBoth&&Number(old?.retry_at)>now){
   diagnostics[server.id]={status:old.status??0,reason:"cooldown",retry_at:old.retry_at};
   continue;
  }
  const result=await fetchFlightServer(server,fetcher,clock);
  attempted++;
  diagnostics[server.id]={status:result.status,reason:result.reason};
  if(result.ok){
   delete cooldown[server.id];
   if(!selected)selected={...result,server:server.name};
  }else{
   const retry=clock()+(result.status===429?300000:result.status===403?900000:120000);
   cooldown[server.id]={status:result.status,retry_at:retry};
   diagnostics[server.id].retry_at=retry;
  }
 }
 return {selected,diagnostics,cooldown,verifiedBoth:verifyBoth&&attempted===FLIGHT_DATA_SERVERS.length};
}

// Kvernberget METAR observations and Kristiansund forecast are separate
// products: the former is measured, the latter is modelled.
const WEATHER_STATION='ENKB';
const WEATHER_CACHE_SECONDS=600;
const WEATHER_USER_AGENT='Kristiansund-Trafikkradar/1.0 (https://vidarskoglund-cloud.github.io/trafikkradar-ksu/)';
function numOrNull(value){
 if(value===null||value===undefined||value==='')return null;
 const n=Number(value);return Number.isFinite(n)?n:null;
}
function weatherObservation(rows,now=Date.now()){
 const row=(Array.isArray(rows)?rows:[]).find(r=>String(r?.icaoId||r?.station||r?.id||'').toUpperCase()===WEATHER_STATION);
 if(!row)return null;
 const rawTime=row.obsTime??row.reportTime??row.receiptTime;
 const parsed=typeof rawTime==='number'?rawTime*1000:Date.parse(String(rawTime||''));
 if(!Number.isFinite(parsed)||parsed>now+300000||now-parsed>2*60*60*1000)return null;
 const ktToMs=n=>n===null?null:Math.round(n*0.514444*10)/10;
 const dir=numOrNull(row.wdir);
 // AWC JSON 'altim' is already in hPa for many stations. Accept inches
 // of mercury only where the input is clearly in the 25-35 inHg range.
 const rawPressure=numOrNull(row.altim);
 const pressure=rawPressure!==null
  ?(rawPressure>=850&&rawPressure<=1100?Math.round(rawPressure):
    rawPressure>=25&&rawPressure<=35?Math.round(rawPressure*33.8639):null)
  :null;
 return {
  station:WEATHER_STATION,observed_at:new Date(parsed).toISOString(),
  temperature_c:numOrNull(row.temp),
  wind_mps:ktToMs(numOrNull(row.wspd)),
  gust_mps:ktToMs(numOrNull(row.wgst)),
  wind_direction_deg:dir!==null&&dir<=360?dir:null,
  visibility_m:numOrNull(row.visib)!==null?Math.round(Number(row.visib)*1609.344):null,
  pressure_hpa:pressure,
  raw:String(row.rawOb||row.raw||'').slice(0,350),
  source:'Aviation Weather Center / METAR ENKB'
 };
}
function weatherForecast(body){
 const times=body?.properties?.timeseries;
 if(!Array.isArray(times)||!times.length)return null;
 const first=times[0];
 const values=first?.data?.instant?.details;
 if(!values)return null;
 return {
  location:'Kristiansund sentrum',
  valid_at:String(first.time||''),
  temperature_c:numOrNull(values.air_temperature),
  wind_mps:numOrNull(values.wind_speed),
  gust_mps:numOrNull(values.wind_speed_of_gust),
  wind_direction_deg:numOrNull(values.wind_from_direction),
  precipitation_next_hour_mm:numOrNull(first?.data?.next_1_hours?.details?.precipitation_amount),
  symbol:String(first?.data?.next_1_hours?.summary?.symbol_code||''),
  source:'MET Norway Locationforecast'
 };
}
async function fetchWeather(){
 const requestHeaders={'User-Agent':WEATHER_USER_AGENT,Accept:'application/json'};
 const result=await Promise.allSettled([
  fetch('https://aviationweather.gov/api/data/metar?ids=ENKB&format=json',{
   headers:requestHeaders,signal:AbortSignal.timeout(10000)
  }).then(async r=>{if(!r.ok)throw new Error('METAR '+r.status);return r.json();}),
  fetch('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=63.1115&lon=7.7600',{
   headers:requestHeaders,signal:AbortSignal.timeout(10000)
  }).then(async r=>{if(!r.ok)throw new Error('MET '+r.status);return r.json();})
 ]);
 const observation=result[0].status==='fulfilled'?weatherObservation(result[0].value):null;
 const forecast=result[1].status==='fulfilled'?weatherForecast(result[1].value):null;
 return {
  ok:Boolean(observation||forecast),
  observation,forecast,generated_at:new Date().toISOString(),
  sources:{observation:result[0].status==='fulfilled'?'available':'unavailable',
   forecast:result[1].status==='fulfilled'?'available':'unavailable'}
 };
}
function validatedWeatherAlertGeometry(g){
  if(!g||!['Polygon','MultiPolygon'].includes(g.type)||!Array.isArray(g.coordinates))return null;
  const polygons=g.type==='Polygon'?[g.coordinates]:g.coordinates;
  let count=0;
  if(!polygons.length)return null;
  for(const polygon of polygons){
    if(!Array.isArray(polygon)||!polygon.length)return null;
    for(const ring of polygon){
      if(!Array.isArray(ring)||ring.length<4)return null;
      count+=ring.length;if(count>50000)return null;
      if(!ring.every(c=>Array.isArray(c)&&c.length>=2&&Number.isFinite(c[0])&&Number.isFinite(c[1])&&Math.abs(c[0])<=180&&Math.abs(c[1])<=90))return null;
      if(ring[0][0]!==ring[ring.length-1][0]||ring[0][1]!==ring[ring.length-1][1])return null;
    }
  }
  return {type:g.type,coordinates:g.coordinates};
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);

    const isPushSubscribe = ["/push/subscribe","/push/test"].includes(url.pathname) && request.method === "POST";
    if (request.method !== "GET" && !isPushSubscribe) {
      return new Response(
        JSON.stringify({ error: "Method not allowed" }),
        { status: 405, headers: corsHeaders() }
      );
    }

    if(url.pathname==="/coverage-status"&&env.TRACK_STORE){
      const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
      const response=await stub.fetch("https://track-store/coverage-status");
      return new Response(response.body,{status:response.status,headers:corsHeaders()});
    }
    if (url.pathname === "/police") {
      // Free official public police feed. Keep private incident details out
      // of the public radar: only category, general area and publication time.
      const headers = { ...corsHeaders(), "Cache-Control": "public, max-age=60, s-maxage=300" };
      const cache = caches.default;
      const key = new Request("https://flyradar-ksu.vidar-skoglund.workers.dev/police?v=13");
      const hit = await cache.match(key);
      if (hit) return hit;
      try {
        const records = new Map();
        let pages = 0;
        let sawValidFormat = false;
        const now = Date.now();
        for (let skip = 0; skip < 150; skip += 50) {
          const params = new URLSearchParams({
            take: "50", skip: String(skip),
            sortByEnum: "LastMessageOn",
            timeSpanType: "LastQuarter"
          });
          const response = await fetch("https://api.politiloggen.politiet.no/messagethreads?" + params, {
            headers: { Accept: "application/json", "User-Agent": "KristiansundTrafikkradar/1.0 (+https://vidarskoglund-cloud.github.io/trafikkradar-ksu/)" },
            signal: AbortSignal.timeout(9500)
          });
          if (!response.ok) throw new Error("Politiloggen HTTP " + response.status);
          const body = await response.json();
          if (!Array.isArray(body?.messageThreads)) throw new Error("Uventet svarformat fra Politiloggen");
          sawValidFormat = true;
          pages++;
          for (const row of body.messageThreads) {
            const district = String(row?.district?.name || row?.district || "").toLowerCase();
            const municipality = String(row?.municipality?.name || row?.municipality || "").toLowerCase();
            if (!district.includes("møre og romsdal") || !municipality.includes("kristiansund")) continue;
            const rawCategory = String(row?.category?.name || row?.category || "");
            const category = rawCategory.toLowerCase();
            // Include every official category in the list, with a generic label.
            // Only public infrastructure/emergency contexts may get a map point.
            let kind = "annen";
            if (/trafikk|ulykke/.test(category)) kind = "trafikk";
            else if (/brann/.test(category)) kind = "brann";
            else if (/redning|sjø|vaer|vær/.test(category)) kind = "redning";
            else if (category.trim()==="ro og orden") kind = "orden";
            const dateRaw = row?.updatedOn || row?.createdOn || "";
            const timestamp = Date.parse(dateRaw);
            if (!Number.isFinite(timestamp) || timestamp > now + 300000 || now - timestamp > 24 * 3600000) continue;
            const id = String(row?.id || "").trim();
            if (!id || !/^[a-zA-Z0-9_-]{4,70}$/.test(id)) continue;
            const area = String(row?.area || "Kristiansund").replace(/[<>]/g,"").trim().slice(0,75);
            const active = row?.isActive === true;
            // Only a generic public event type is used; never re-publish
            // narrative/person details or guess a road from a broad area.
            const messages=Array.isArray(row?.messages)?row.messages:[];
            const publicText=messages.map(m=>String(m?.text||m?.message||m?.content||'')).join(' ').slice(0,900);
            const roadHazard=kind==='orden'&&publicOrderRoadHazard(publicText);
            const publicPlace=publicPolicePlace(area);
            const mapEligible=['trafikk','brann','redning'].includes(kind)||roadHazard||(kind==='orden'&&Boolean(publicPlace));
            const categoryLabel=/^[\p{L}][\p{L} /-]{0,43}$/u.test(rawCategory.trim())?rawCategory.trim():'Politihendelse';
            const avoidedCollision=/\b(?:hindre|unngå|avverge)\s+(?:en\s+)?kollisjon\b/i.test(publicText);
            const dangerousOvertaking=/\b(?:farlig\s+forbikjøring(?:en)?|forbikjøring(?:en)?\b[^.!?]{0,100}\bfarlig)\b/i.test(publicText);
            const classification=kind==='annen'?categoryLabel:kind==='orden'?(roadHazard?'Hendelse i veibanen':publicPlace&&/ordensforstyrrelse/i.test(publicText)?'Ordensforstyrrelse':'Ro og orden'):/fartskontroll|trafikkontroll|laserkontroll|hastighetskontroll/i.test(publicText)
              ? 'Trafikkontroll'
              : kind==='trafikk'&&(/trafikkulykke|utforkjøring/i.test(publicText)||(!avoidedCollision&&/kollisjon/i.test(publicText)))
                ? 'Trafikkulykke'
                : kind==='trafikk'&&dangerousOvertaking?'Farlig forbikjøring'
                : kind==='brann'?'Brannmelding':kind==='redning'?'Redningsmelding':'Trafikkmelding';
            // Explicit named road structures only; no inferred position along them.
            const structures=[
              ['Atlanterhavstunnelen',/\batlanterhavstunnel(?:en)?\b/i],
              ['Freifjordtunnelen',/\bfreifjordtunnel(?:en)?\b/i],
              ['Nordsundbrua',/\bnordsundbru(?:a|en)?\b/i],
              ['Omsundbrua',/\bomsundbru(?:a|en)?\b/i],
              ['Bergsøysundbrua',/\bbergsøysundbru(?:a|en)?\b/i],
              ['Sørsundbrua',/\bsørsundbru(?:a|en)?\b/i]
            ].filter(([,pattern])=>pattern.test(area+' '+publicText));
            const landmark=mapEligible&&(kind!=='orden'||roadHazard)&&classification!=='Trafikkontroll'&&structures.length===1?structures[0][0]:null;
            // Per the official feed, we only have textual area labels.
            // Never fabricate latitude/longitude from place names.
            // Extract only a public street name, never house numbers or narratives.
            // Accept both compound street names (Langveien, Dalegata)
            // and multiword names (Helsings gate). The frontend must confirm
            // an exact street-name match in the municipal address register.
            const suffix='(?:gate|gata|vei|veien|veg|vegen|allé|alleen|bakke|bakken|plass|plassen|stred|stredet|kai|kaia|torg|torget|sving|svingen|lia|lien|haugen|veita|stien|trappa|trappen)';
            const streetPattern=new RegExp('\\b(?:i|ved|på)\\s+([A-ZÆØÅ][\\p{L}-]*(?:\\s+[\\p{L}-]+){0,3}\\s'+suffix+'|[A-ZÆØÅ][\\p{L}-]*'+suffix+')(?=\\s|[.,;:()]|$)','u');
            const areaPattern=new RegExp('^(?:Kristiansund\\s*[,–-]\\s*)?([\\p{L} -]{2,65}'+suffix+')$','iu');
            const streetMatch=area.match(areaPattern)||publicText.match(streetPattern);
            const street=mapEligible&&(kind!=='orden'||roadHazard)&&classification!=='Trafikkontroll'&&streetMatch?streetMatch[1].trim():null;
            const districtArea=publicPoliceDistrict(area,messages,kind);
            const areaOnly=!mapEligible&&['orden','annen'].includes(kind)&&Boolean(districtArea)&&!/kontroll/i.test(classification);
            const safeArea=districtArea|| (mapEligible&&/^[\p{L}][\p{L} /,-]{0,74}$/u.test(area)?area:'Kristiansund');
            records.set(id, { id, category:kind, label:classification==='Redningsmelding'&&category.trim()==='sjø'?'Sjømelding':classification,
              area:safeArea, area_only:areaOnly, street, landmark, public_place:mapEligible&&classification!=='Trafikkontroll'?publicPlace:null, map_eligible:mapEligible&&classification!=='Trafikkontroll', first_at:firstPoliceMessageAt(row,messages,timestamp), updated_at:new Date(timestamp).toISOString(), active,
              ...(classification!=='Trafikkontroll'?publicPoliceContext(messages,kind):{}) });
          }
          if (!body.hasMoreResults || !body.messageThreads.length) break;
        }
        if (!sawValidFormat) throw new Error("Mangler svar fra Politiloggen");
        const incidents = [...records.values()]
          .sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at));
        const out = new Response(JSON.stringify({
          ok:true, source:"Politiet – Politiloggen (NLOD 2.0)",
          checked_at:new Date().toISOString(), partial: pages === 3,
          location_scope:"Kristiansund kommune", incidents
        }), { headers });
        try { await cache.put(key,out.clone()); } catch (_) {}
        return out;
      } catch (error) {
        return new Response(JSON.stringify({
          ok:false,source:"Politiet – Politiloggen",
          error:"Datakilden er midlertidig utilgjengelig",
          detail:String(error?.message || error).slice(0,130)
        }), { status:503, headers:{...corsHeaders(),"Cache-Control":"no-store"} });
      }
    }

    if (url.pathname === "/speedboat") {
      // Entur access through the Worker avoids browser CORS/preflight problems.
      // No credentials or paid services; cache to keep request volume low.
      const headers = { ...corsHeaders(), "Cache-Control": "public, max-age=60, s-maxage=300" };
      const cache = caches.default;
      const key = new Request("https://flyradar-ksu.vidar-skoglund.workers.dev/speedboat?version=1");
      const hit = await cache.match(key);
      if (hit) return hit;
      const enturHeaders = { "ET-Client-Name": "vidarskoglund-trafikkradar" };
      const getEntur = async (path) => {
        const r = await fetch("https://api.entur.io" + path, { headers: enturHeaders, signal: AbortSignal.timeout(11000) });
        if (!r.ok) throw new Error("Entur geocoder HTTP " + r.status);
        return r.json();
      };
      try {
        const searches = [
          { q: "Kristiansund hurtigbåtkai", limit: "25", layers: "stopPlace", multimodal: "all" },
          { q: "Kristiansund trafikkterminal", limit: "25", layers: "stopPlace", multimodal: "all" },
          { q: "Kristiansund", limit: "40", layers: "stopPlace", multimodal: "all" }
        ];
        const selected = new Map();
        for (const search of searches) {
          const params = new URLSearchParams({ ...search, lang: "no" });
          const data = await getEntur("/geocoder/v3/autocomplete?" + params);
          for (const feature of data.features || []) {
            const p = feature.properties || {};
            const name = String(p.names?.default || p.name || "").toLowerCase();
            const id = String(p.id || feature.id || "");
            const c = feature.geometry?.coordinates;
            if (!/^NSR:StopPlace:\d+$/.test(id) || !Array.isArray(c) ||
                Math.abs(Number(c[1]) - 63.112) > 0.065 ||
                Math.abs(Number(c[0]) - 7.73) > 0.08) continue;
            const modes = p.transportModes || [];
            const water = modes.some(m => /water|ferry/i.test(String(m?.mode || m)));
            const named = /hurtigbåt|hurtigbat|trafikkterminal|fausken/i.test(name);
            if (!name.includes("kristiansund") || (!water && !named)) continue;
            selected.set(id, { id, name, preferred: water || /hurtigbåt|hurtigbat/i.test(name) });
          }
          if ([...selected.values()].some(v => v.preferred)) break;
        }
        const stops = [...selected.values()].sort((a,b) => Number(b.preferred) - Number(a.preferred)).slice(0,3);
        if (!stops.length) throw new Error("Fant ikke stoppested ved Kristiansund hurtigbåtkai i Entur");
        const query = `query KsuSpeedboat($id:String!){
          stopPlace(id:$id){ id name estimatedCalls(timeRange:93600,numberOfDepartures:120,arrivalDeparture:both){
            aimedArrivalTime expectedArrivalTime actualArrivalTime
            aimedDepartureTime expectedDepartureTime actualDepartureTime
            forAlighting forBoarding realtime cancellation predictionInaccurate
            serviceJourney{line{publicCode transportMode}}
            destinationDisplay{frontText}
          }}
        }`;
        const calls = [], found = [];
        for (const stop of stops) {
          const response = await fetch("https://api.entur.io/journey-planner/v3/graphql", {
            method: "POST",
            headers: { ...enturHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ query, variables: { id: stop.id } }),
            signal: AbortSignal.timeout(11000)
          });
          if (!response.ok) throw new Error("Entur journey-planner HTTP " + response.status);
          const result = await response.json();
          if (result.errors?.length) throw new Error("Entur GraphQL: " + String(result.errors[0].message).slice(0,150));
          if (result.data?.stopPlace) {
            found.push({ id: stop.id, name: result.data.stopPlace.name });
            calls.push(...(result.data.stopPlace.estimatedCalls || []));
          }
          if (calls.some(c => ["800","805"].includes(String(c?.serviceJourney?.line?.publicCode || "")))) break;
        }
        const filtered = calls.filter(c => ["800","805"].includes(String(c?.serviceJourney?.line?.publicCode || "")));
        const response = new Response(JSON.stringify({
          ok: true, source: "Entur Journey Planner v3",
          checked_at: new Date().toISOString(), stops: found,
          calls: filtered, scanned_calls: calls.length
        }), { headers });
        try { await cache.put(key, response.clone()); } catch (_) {}
        return response;
      } catch (error) {
        return new Response(JSON.stringify({
          ok: false, state: "entur_unavailable",
          reason: String(error?.message || error).slice(0,180)
        }), { status: 503, headers: { ...corsHeaders(), "Cache-Control": "no-store" } });
      }
    }

    if (url.pathname === "/datex/roads") {
      const headers = { ...corsHeaders(), "Cache-Control": "public, max-age=60, s-maxage=300" };
      if (!env.DATEX_USERNAME || !env.DATEX_PASSWORD) {
        return new Response(JSON.stringify({ ok: false, state: "credentials_missing" }), { status: 503, headers: { ...corsHeaders(), "Cache-Control": "no-store" } });
      }
      const cache = caches.default;
      const cacheKey = new Request("https://flyradar-ksu.vidar-skoglund.workers.dev/datex/roads?geocoded=v1");
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
      const lastGoodKey = new Request("https://flyradar-ksu.vidar-skoglund.workers.dev/datex/roads?last_good=v1");
      const lastGood = async (reason) => {
        try {
          const cached = await cache.match(lastGoodKey);
          if (!cached) return null;
          const prev = await cached.json();
          const age = Date.now() - Date.parse(prev?.checked_at);
          if (!prev?.ok || !prev?.roads || !Number.isFinite(age) || age < 0 || age > 21600000) return null;
          return new Response(JSON.stringify({...prev, stale: true, stale_reason: reason,
            status_note: "Tidligere DATEX-registreringer, oppdatering feilet. Aktiv status er ikke bekreftet."}),
            {headers:{...corsHeaders(),"Cache-Control":"no-store"}});
        } catch (_) { return null; }
      };
      const roads = [
        ["Freifjordtunnelen", /freifjord(?:tunnel|tunell)/i],
        ["Atlanterhavstunnelen", /atlanterhavstunnel/i],
        ["Bergsøysundbrua", /bergs(?:ø|o|oe)ysund/i],
        ["Omsundbrua", /omsundbrua/i],
        ["Nordsundbrua", /nordsundbrua/i]
      ];
      const perRoad = Object.fromEntries(roads.map(([name]) => [name, []]));
      const local = [];
      const seen = new Set();
      let records = 0, processedBytes = 0, complete = false;
      try {
        const upstream = await fetch("https://datex-server-get-v3-1.atlas.vegvesen.no/datexapi/GetSituation/pullsnapshotdata", {
          headers: {
            Authorization: "Basic " + btoa(env.DATEX_USERNAME + ":" + env.DATEX_PASSWORD),
            Accept: "application/xml, text/xml;q=0.9"
          },
          redirect: "manual",
          signal: AbortSignal.timeout(25000)
        });
        if (!upstream.ok || !upstream.body) {
          if (upstream.body) await upstream.body.cancel();
          return (await lastGood("upstream_error")) || new Response(JSON.stringify({ ok: false, state: "upstream_error", http_status: upstream.status }),
            { status: 503, headers: { ...corsHeaders(), "Cache-Control": "no-store" } });
        }
        const reader = upstream.body.getReader(), decoder = new TextDecoder();
        let buffer = "";
        // A bounded scan fits Workers CPU/time limits; larger snapshots are marked partial.
        const maxBytes = 12 * 1024 * 1024;
        const field = (source, tag) => {
          const re = new RegExp("<(?:[\\w.-]+:)?" + tag + "\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?" + tag + "\\s*>", "i");
          const m = source.match(re);
          return m ? m[1].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "";
        };
        const processRecord = (raw) => {
          records++;
          // Filter first; expensive per-record parsing is only needed for local roads.
          // Alert-C external location names may refer to a broader nearby route.
          const location = field(raw, "locationDescription").slice(0, 320);
          if (!location) return;
          const matchedRoads = roads.filter(([, pattern]) => pattern.test(location)).map(([name]) => name);
          if (!matchedRoads.length && !/kristiansund/i.test(location)) return;
          const type = (raw.match(/xsi:type=["'][^"']*:([^"']+)/i) || [])[1] || "Unknown";
          const comment = field(raw, "comment").slice(0, 300);
          const id = (raw.match(/\bid=["']([^"']+)["']/i) || [])[1] || "";
          const baseId = id.replace(/_\d+$/, "");
          const start = field(raw, "overallStartTime") || null;
          const end = field(raw, "overallEndTime") || null;
          const validity = field(raw, "validityStatus") || null;
          // DATEX coordinatesForDisplay are WGS84 latitude / longitude.
          // Never infer a marker position from place names or Alert-C codes.
          const position = (raw.match(/<(?:[\w.-]+:)?coordinatesForDisplay\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?coordinatesForDisplay\s*>/i) || [])[1] || "";
          const lat = Number(field(position, "latitude"));
          const lon = Number(field(position, "longitude"));
          const coordinatesValid = position && Number.isFinite(lat) && Number.isFinite(lon) &&
            lat >= 62.9 && lat <= 63.35 && lon >= 7.35 && lon <= 8.6;
          const item = { place: location, type, message: comment, start, end, validity,
            ...(coordinatesValid ? { lat, lon } : {}) };
          for (const name of matchedRoads) {
            const dedupe = name + "|" + (baseId || location + comment);
            if (seen.has(dedupe)) continue;
            seen.add(dedupe);
            if (perRoad[name].length < 5) perRoad[name].push(item);
          }
          if (/kristiansund/i.test(location)) {
            const dedupe = "local|" + (baseId || location + comment);
            if (!seen.has(dedupe)) {
              seen.add(dedupe);
              if (local.length < 15) local.push(item);
            }
          }
        };
        const opening = /<(?:[\w.-]+:)?situationRecord\b/;
        const closing = /<\/(?:[\w.-]+:)?situationRecord\s*>/;
        while (processedBytes < maxBytes) {
          const part = await reader.read();
          if (part.done) { complete = true; break; }
          processedBytes += part.value.byteLength;
          buffer += decoder.decode(part.value, { stream: true });
          let open;
          while ((open = buffer.search(opening)) !== -1) {
            const afterOpen = buffer.slice(open);
            const end = afterOpen.search(closing);
            if (end < 0) { buffer = afterOpen; break; }
            const closingTag = afterOpen.slice(end).match(closing)?.[0] || "";
            const raw = afterOpen.slice(0, end + closingTag.length);
            processRecord(raw);
            buffer = afterOpen.slice(end + closingTag.length);
          }
          if (open === -1 && buffer.length > 200) buffer = buffer.slice(-200);
          if (buffer.length > 2 * 1024 * 1024) {
            throw Error("Oversized XML record");
          }
        }
        if (!complete) await reader.cancel();
        const result = {
          ok: true, source: "Statens vegvesen DATEX II 3.1",
          checked_at: new Date().toISOString(),
          complete, bytes_read: processedBytes, records,
          coverage: complete ? "complete_snapshot" : "partial_snapshot",
          roads: perRoad, local,
          geocoded: [...Object.values(perRoad).flat(), ...local].filter((event) =>
            Number.isFinite(event.lat) && Number.isFinite(event.lon)).length,
          status_note: "Registrerte DATEX-hendelser, ikke verifisert som aktive. Fravær av treff betyr ikke åpen vei."
        };
        const response = new Response(JSON.stringify(result), { headers });
        // Cache failures must not turn a successful DATEX parse into an outage.
        try { await cache.put(cacheKey, response.clone()); } catch (_) {}
        try { await cache.put(lastGoodKey, new Response(JSON.stringify(result),
          {headers:{...corsHeaders(),"Cache-Control":"public, max-age=21600"}})); } catch (_) {}
        return response;
      } catch (error) {
        return (await lastGood("processing_error")) || new Response(JSON.stringify({ ok: false, state: "processing_error",
          category: /timeout|abort/i.test(String(error?.name || "")) ? "timeout" : "network_or_xml",
          checked_at: new Date().toISOString(), records, bytes_read: processedBytes }),
          { status: 503, headers: { ...corsHeaders(), "Cache-Control": "no-store" } });
      }
    }

    if (url.pathname === "/datex/local-preview") {
      // Limited discovery of relevant complete records, not a production status feed.
      const headers = { ...corsHeaders(), "Cache-Control": "no-store" };
      if (!env.DATEX_USERNAME || !env.DATEX_PASSWORD) {
        return new Response(JSON.stringify({ ok: false, state: "credentials_missing" }), { status: 503, headers });
      }
      const names = [
        ["Freifjordtunnelen", /freifjord(?:tunnel|tunell)/i],
        ["Atlanterhavstunnelen", /atlanterhavstunnel/i],
        ["Bergsøysundbrua", /bergs(?:ø|o|oe)ysund/i],
        ["Omsundbrua", /omsund/i],
        ["Nordsundbrua", /nordsund/i],
        ["Kristiansund", /kristiansund/i]
      ];
      const found = Object.fromEntries(names.map(([name]) => [name, []]));
      const startedAt = Date.now();
      try {
        const resp = await fetch(
          "https://datex-server-get-v3-1.atlas.vegvesen.no/datexapi/GetSituation/pullsnapshotdata",
          { headers: {
              Authorization: "Basic " + btoa(env.DATEX_USERNAME + ":" + env.DATEX_PASSWORD),
              Accept: "application/xml, text/xml;q=0.9"
            }, redirect: "manual", signal: AbortSignal.timeout(25000) }
        );
        if (!resp.ok) {
          if (resp.body) await resp.body.cancel();
          return new Response(JSON.stringify({ ok: false, state: "upstream_error", http_status: resp.status }), { status: 503, headers });
        }
        // Retain only a limited XML prefix, and only return small public-road excerpts.
        const limit = 12 * 1024 * 1024;
        let xml = "", bytes = 0, truncated = false;
        const reader = resp.body?.getReader();
        if (!reader) throw Error("No stream");
        const decoder = new TextDecoder();
        while (bytes < limit) {
          const p = await reader.read();
          if (p.done) break;
          const take = Math.min(p.value.byteLength, limit - bytes);
          xml += decoder.decode(p.value.subarray(0, take), { stream: true });
          bytes += take;
          if (take < p.value.byteLength) { truncated = true; break; }
        }
        if (bytes >= limit) truncated = true;
        if (truncated) await reader.cancel();
        xml += decoder.decode();
        const re = /<(?:[A-Za-z_][\w.-]*:)?situationRecord\b[^>]*>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?situationRecord\s*>/g;
        let completeRecords = 0;
        const strip = (value) => value.replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim();
        for (const match of xml.matchAll(re)) {
          completeRecords++;
          const raw = match[0];
          for (const [name, pattern] of names) {
            if (!pattern.test(raw) || found[name].length >= 4) continue;
            const type = (raw.match(/xsi:type=["'][^"']*:([^"']+)/) || [])[1] || "unknown";
            // Collect only short fields directly useful for investigating the feed.
            const descriptions = [...raw.matchAll(/<(?:[A-Za-z_][\w.-]*:)?(?:alertCLocationName|locationDescription|comment|areaName)\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?(?:alertCLocationName|locationDescription|comment|areaName)\s*>/g)]
              .map(m => strip(m[1])).filter(Boolean).slice(0, 4).map(v => v.slice(0, 180));
            found[name].push({ type, descriptions });
          }
        }
        return new Response(JSON.stringify({
          ok: true, source: "Statens vegvesen DATEX II 3.1",
          scanned_bytes: bytes, truncated, complete_records_in_prefix: completeRecords,
          matches: found, checked_at: new Date().toISOString(),
          elapsed_ms: Date.now() - startedAt,
          note: "Exploratory incomplete XML prefix; entries have not been validated as active events"
        }), { headers });
      } catch (error) {
        return new Response(JSON.stringify({ ok: false, state: "preview_error",
          category: /timeout|abort/i.test(String(error?.name || "")) ? "timeout" : "fetch_or_parse"
        }), { status: 503, headers });
      }
    }

    if (url.pathname === "/datex/inspect") {
      // Read-only, bounded DATEX schema discovery. No raw XML, credentials
      // or authorization headers are returned to public callers.
      const headers = { ...corsHeaders(), "Cache-Control": "no-store" };
      if (!env.DATEX_USERNAME || !env.DATEX_PASSWORD) {
        return new Response(JSON.stringify({ ok: false, state: "credentials_missing" }), { status: 503, headers });
      }
      const start = Date.now();
      try {
        const upstream = await fetch(
          "https://datex-server-get-v3-1.atlas.vegvesen.no/datexapi/GetSituation/pullsnapshotdata",
          {
            headers: {
              Authorization: "Basic " + btoa(env.DATEX_USERNAME + ":" + env.DATEX_PASSWORD),
              Accept: "application/xml, text/xml;q=0.9"
            },
            redirect: "manual",
            signal: AbortSignal.timeout(25000)
          }
        );
        if (!upstream.ok) {
          if (upstream.body) await upstream.body.cancel();
          return new Response(JSON.stringify({ ok: false, state: "upstream_error", http_status: upstream.status }),
            { status: 503, headers });
        }
        // The entire upstream feed can be large. Inspect a bounded prefix;
        // if truncated, never interpret a missing keyword as no event.
        const limit = 12 * 1024 * 1024;
        let xml = "", bytes = 0, truncated = false;
        const reader = upstream.body?.getReader();
        if (!reader) throw Error("No upstream body");
        const decoder = new TextDecoder();
        while (bytes < limit) {
          const part = await reader.read();
          if (part.done) break;
          const remaining = limit - bytes;
          const slice = part.value.byteLength > remaining ? part.value.subarray(0, remaining) : part.value;
          xml += decoder.decode(slice, { stream: true });
          bytes += slice.byteLength;
          if (part.value.byteLength > remaining) { truncated = true; break; }
        }
        if (bytes >= limit) truncated = true;
        if (truncated) await reader.cancel();
        xml += decoder.decode();
        const tags = new Map();
        for (const match of xml.matchAll(/<([A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)\b/g)) {
          const tag = match[2];
          tags.set(tag, (tags.get(tag) || 0) + 1);
        }
        const terms = [
          "Freifjord", "Atlanterhavstunnel", "Bergsøysund", "Bergsoysund",
          "Omsund", "Nordsund", "Kristiansund", "Krifast", "Gjemnes",
          "E39", "Rv70", "Fv64"
        ];
        const matched = [];
        for (const term of terms) {
          const positions = [];
          const lower = xml.toLocaleLowerCase("nb-NO"), needle = term.toLocaleLowerCase("nb-NO");
          let at = 0;
          while (positions.length < 3 && (at = lower.indexOf(needle, at)) !== -1) {
            const left = Math.max(0, at - 110), right = Math.min(xml.length, at + needle.length + 110);
            const context = xml.slice(left, right)
              .replace(/<[^>]*>/g, " ").replace(/&(?:#\d+|#x[\da-f]+|\w+);/gi, " ")
              .replace(/\s+/g, " ").trim().slice(0, 180);
            positions.push(context);
            at += needle.length;
          }
          if (positions.length) matched.push({ term, examples: positions });
        }
        const root = xml.match(/<(?!\?|!)([A-Za-z_][\w:.-]*)\b/);
        const topTags = [...tags.entries()].sort((a,b) => b[1] - a[1]).slice(0, 35)
          .map(([name,count]) => ({ name, count }));
        return new Response(JSON.stringify({
          ok: true, source: "Statens vegvesen DATEX II 3.1",
          checked_at: new Date().toISOString(),
          bytes_inspected: bytes, truncated, root_tag: root?.[1] || null,
          top_tags: topTags, matching_terms: matched,
          elapsed_ms: Date.now() - start,
          note: truncated ? "Partial XML prefix; no-match does not imply no active event" :
            "Tag counts describe the returned XML; not yet a validated geographic filter"
        }), { headers: { ...corsHeaders(), "Cache-Control": "no-store" } });
      } catch (error) {
        return new Response(JSON.stringify({ ok: false, state: "inspection_error",
          error_category: /timeout|abort/i.test(String(error?.name || "")) ? "timeout" : "fetch_or_parse",
          checked_at: new Date().toISOString() }), { status: 503, headers });
      }
    }

    if (url.pathname === "/datex/check") {
      // Read-only connectivity check. Never return credentials or traffic XML.
      // Keep this on the feature branch until credentials are installed and tested.
      const headers = { ...corsHeaders(), "Cache-Control": "no-store" };
      if (!env.DATEX_USERNAME || !env.DATEX_PASSWORD) {
        return new Response(JSON.stringify({
          ok: false, configured: false, state: "credentials_missing",
          bindings: {
            datex_username: Boolean(env.DATEX_USERNAME),
            datex_password: Boolean(env.DATEX_PASSWORD),
            flightaware_key: Boolean(env.FLIGHTAWARE_API_KEY),
            track_store: Boolean(env.TRACK_STORE)
          },
          source: "Statens vegvesen DATEX II 3.1"
        }), { status: 503, headers });
      }
      // No cached diagnostics: stale errors obscure new deployments.
      let result;
      let stage = "authorization";
      const startedAt = Date.now();
      try {
        const authorization = "Basic " + btoa(env.DATEX_USERNAME + ":" + env.DATEX_PASSWORD);
        stage = "upstream_fetch";
        const upstream = await fetch(
          "https://datex-server-get-v3-1.atlas.vegvesen.no/datexapi/GetSituation/pullsnapshotdata",
          { headers: { Authorization: authorization, Accept: "application/xml, text/xml;q=0.9" },
            signal: AbortSignal.timeout(15000), redirect: "manual" }
        );
        const contentType = upstream.headers.get("Content-Type") || "";
        const xml = upstream.ok && /(?:xml|octet-stream)/i.test(contentType);
        if (upstream.body) await upstream.body.cancel();
        result = {
          ok: Boolean(xml), configured: true,
          elapsed_ms: Date.now() - startedAt,
          state: xml ? "xml_response" : upstream.status === 401 || upstream.status === 403 ?
            "access_denied" : upstream.status === 200 ? "unexpected_format" : "upstream_error",
          http_status: upstream.status,
          source: "Statens vegvesen DATEX II 3.1",
          checked_at: new Date().toISOString()
        };
      } catch (error) {
        // Expose only safe categories, never exception messages or credentials.
        const kind = String(error?.name || "");
        const category = kind === "TimeoutError" || kind === "AbortError" ?
          "timeout" : kind === "TypeError" ? "network_or_redirect" :
          stage === "authorization" ? "authorization_encoding" : "unknown";
        result = {
          ok: false, configured: true, state: "connection_error",
          error_category: category, stage,
          elapsed_ms: Date.now() - startedAt,
          source: "Statens vegvesen DATEX II 3.1",
          checked_at: new Date().toISOString()
        };
      }
      return new Response(JSON.stringify(result), {
        status: result.ok ? 200 : 503,
        headers: { ...corsHeaders(), "Cache-Control": "no-store" }
      });
    }

    // Independent thunder feed: official warning polygons and Frost observations.
    // Public municipal notices: article links only, no inferred active outage status.
    // Diagnostic only: inspect the public integration, not private grid data.
    // Source adapter prepared; explicitly disabled until reuse is approved.
    if(url.pathname==='/power-outages'){
      if(request.method!=='GET')return new Response(null,{status:405,headers:{...corsHeaders(),Allow:'GET'}});
      const result=await readPowerPilot(env);
      return new Response(JSON.stringify(result),{
        status:result.available?200:503,
        headers:{...corsHeaders(),"Cache-Control":"no-store"}
      });
    }
    if(url.pathname==='/power-source-check'){
      const key=new Request('https://flyradar-ksu.vidar-skoglund.workers.dev/power-source-check?v=3');
      const cached=await caches.default.match(key);if(cached)return cached;
      const ua='KristiansundTrafikkradar/1.0 (+https://vidarskoglund-cloud.github.io/trafikkradar-ksu/)';
      const headers={'User-Agent':ua};
      const get=async(address)=>fetch(address,{headers,signal:AbortSignal.timeout(10000)});
      try{
        const page=await get('https://mellom.no/driftsmeldinger/');
        if(!page.ok)throw Error('Mellom HTTP '+page.status);
        const html=await page.text();
        const frames=new Map();
        for(const m of html.matchAll(/<iframe\b[^>]*?\b(?:src|data-src)\s*=\s*["']([^"']+)["'][^>]*>/gi)){
          try{
            const u=new URL(m[1].replace(/&amp;/gi,'&'),'https://mellom.no/');
            if(u.origin==='https://quantinsight.net'&&/^\/(?:outage|announcement)\/index\.html$/i.test(u.pathname))
              frames.set(u.pathname,u.href);
          }catch(_){}
        }
        const integrations=await Promise.all([...frames.entries()].slice(0,2).map(async([path,address])=>{
          const query_keys=[...new URL(address).searchParams.keys()];
          try{
            const response=await get(address),raw=await response.text(),scripts=new Set();
            for(const m of raw.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)){
              try{
                const u=new URL(m[1],address);
                if(u.origin==='https://quantinsight.net'&&/\.js$/i.test(u.pathname))scripts.add(u.origin+u.pathname);
              }catch(_){}
            }
            const script_diagnostics=await Promise.all([...scripts].slice(0,2).map(async script=>{
              try{
                const jsResponse=await get(script);
                if(!jsResponse.ok)return {script,http_status:jsResponse.status};
                const js=await jsResponse.text();
                if(js.length>5000000)return {script,http_status:jsResponse.status,error:'bundle_too_large'};
                const candidates=new Set();
                // Report public URL origins and literal route paths, never query
                // values, credentials, authorization headers or bundle contents.
                for(const m of js.matchAll(/https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?(?:\/[a-zA-Z0-9_./-]*)?/g)){
                  try{
                    const u=new URL(m[0]);
                    if(!/quant|outage|announcement|api|azurewebsites|firebase|supabase/i.test(u.hostname+u.pathname))continue;
                    if(/token|secret|password|credential|auth|login|internal|admin/i.test(u.pathname))continue;
                    candidates.add(u.origin+u.pathname);
                  }catch(_){}
                }
                for(const m of js.matchAll(/["'](\/(?:api|outage|outages|announcement|announcements|public|config)(?:\/[a-zA-Z0-9_.-]+)*)["']/gi)){
                  if(!/token|secret|password|credential|auth|login|internal|admin/i.test(m[1]))candidates.add(m[1]);
                }
                return {script,http_status:jsResponse.status,script_length:js.length,candidate_paths:[...candidates].slice(0,35)};
              }catch(_){return {script,error:'bundle_fetch_failed'};}
            }));
            return {path,query_keys,http_status:response.status,html_length:raw.length,
              script_paths:[...scripts].slice(0,10),requires_javascript:/without JavaScript enabled/i.test(raw),script_diagnostics};
          }catch(_){return {path,query_keys,error:'public_page_unavailable'};}
        }));
        // Read only the public configuration referenced by the public outage app.
        // Expose no credential values, identifiers, tokens, or private grid data.
        let config_diagnostic;
        try{
          const config=await get('https://quantinsight.net/outage/properties.json');
          const type=config.headers.get('content-type')||'';
          config_diagnostic={http_status:config.status,content_type:type};
          if(config.ok&&/json/i.test(type)){
            const raw=await config.text();
            if(raw.length<=100000){
              const data=JSON.parse(raw),paths=new Set(),keys=new Set();
              function inspect(value,depth){
                if(depth>5||!value||typeof value!=='object')return;
                for(const [k,v] of Object.entries(value).slice(0,100)){
                  if(/token|secret|password|credential|auth|login|internal|admin|key|tenant|customer|company|subscription|identifier|id$/i.test(k))continue;
                  if(/^[a-zA-Z][a-zA-Z0-9_.-]{0,50}$/.test(k))keys.add(k);
                  if(typeof v==='string'&&/url|endpoint|base|api|host|path/i.test(k)){
                    try{
                      const u=new URL(v,'https://quantinsight.net');
                      if(u.protocol==='https:'&&!u.username&&!u.password&&!/token|secret|password|credential|auth|login|internal|admin|\/[0-9a-f-]{24,}/i.test(u.pathname))paths.add(u.origin+u.pathname);
                    }catch(_){}
                  }else if(typeof v==='object')inspect(v,depth+1);
                }
              }
              inspect(data,0);
              config_diagnostic={...config_diagnostic,config_length:raw.length,public_config_keys:[...keys].slice(0,50),candidate_paths:[...paths].slice(0,25)};
            }else config_diagnostic.error='config_too_large';
          }
        }catch(_){config_diagnostic={error:'public_config_unavailable'};}
        const out=new Response(JSON.stringify({ok:true,source:'Mellom',integrations,config_diagnostic,checked_at:new Date().toISOString(),note:'Public page discovery only; no outage observations or reuse permission verified.'}),{
          headers:{...corsHeaders(),'Cache-Control':'public, max-age=300, s-maxage=300'}
        });
        try{await caches.default.put(key,out.clone());}catch(_){}
        return out;
      }catch(_){return new Response(JSON.stringify({ok:false,error:'public_source_unavailable'}),{status:503,headers:{...corsHeaders(),'Cache-Control':'no-store'}});}
    }

    // Schema discovery for the experimental vehicle feed. Only schema metadata, no vehicle records.
    if(request.method==='GET'&&url.pathname==='/buses/schema'){
      const key=new Request('https://flyradar-ksu.vidar-skoglund.workers.dev/buses/schema?v=1');
      const cached=await caches.default.match(key);if(cached)return cached;
      const query='{ __schema { queryType { name } types { kind name fields { name type { kind name ofType { kind name ofType { kind name ofType { kind name } } } } } enumValues { name } } } }';
      try{
        const response=await fetch('https://api.entur.io/realtime/v2/vehicles/graphql',{method:'POST',headers:{'ET-Client-Name':'vidarskoglund-trafikkradar','Content-Type':'application/json'},body:JSON.stringify({query}),signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw Error('entur_http_'+response.status);
        const data=await response.json();
        if(data.errors?.length||!Array.isArray(data.data?.__schema?.types))throw Error('schema_unavailable');
        const typeName=t=>t?.kind==='NON_NULL'?typeName(t.ofType)+'!':t?.kind==='LIST'?'['+typeName(t.ofType)+']':t?.name||'?';
        const types=data.data.__schema.types.filter(t=>!t.name.startsWith('__')&&(t.fields||t.enumValues)).map(t=>({name:t.name,fields:t.fields?.map(f=>f.name+':'+typeName(f.type)),values:t.enumValues?.map(v=>v.name)}));
        const out=new Response(JSON.stringify({ok:true,types}),{headers:{...corsHeaders(),'Cache-Control':'public, max-age=86400'}});
        try{await caches.default.put(key,out.clone());}catch(_){}
        return out;
      }catch(error){return new Response(JSON.stringify({ok:false,error:String(error?.message||'schema_unavailable').slice(0,160)}),{status:503,headers:{...corsHeaders(),'Cache-Control':'no-store'}});}
    }

    // Experimental FRAM position feed. No map consumers yet.
    if(request.method==='GET'&&url.pathname==='/buses'){
      const cacheKey=new Request('https://flyradar-ksu.vidar-skoglund.workers.dev/buses?schema=3');
      const cached=await caches.default.match(cacheKey);if(cached)return cached;
      const headers={...corsHeaders(),'Cache-Control':'public, max-age=8, s-maxage=8'};
      const checked_at=new Date().toISOString();
      const query='{ vehicles(codespaceId:"MOR") { vehicleId mode direction lastUpdated location { latitude longitude } line { lineRef publicCode lineName } serviceJourney { id } destinationName originName speed bearing delay inCongestion vehicleStatus occupancyStatus monitoredCall { stopPointRef order vehicleAtStop } } }';
      try{
        const response=await fetch('https://api.entur.io/realtime/v2/vehicles/graphql',{
          method:'POST',headers:{'ET-Client-Name':'vidarskoglund-trafikkradar','Content-Type':'application/json'},body:JSON.stringify({query}),signal:AbortSignal.timeout(10000)
        });
        if(!response.ok)throw Error('entur_http_'+response.status);
        const data=await response.json();
        if(data.errors?.length||!Array.isArray(data.data?.vehicles))throw Error('entur_graphql_response_invalid');
        // Initial geographic rectangle, not a municipal boundary. Includes Kristiansund and Frei.
        const bounds={south:62.98,north:63.20,west:7.60,east:8.05};
        const rows=data.data.vehicles;
        const positions=rows.flatMap(v=>{
          const lat=v?.location?.latitude,lon=v?.location?.longitude,updated=v?.lastUpdated;
          if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<bounds.south||lat>bounds.north||lon<bounds.west||lon>bounds.east)return [];
          const ms=Date.parse(updated),age=Number.isFinite(ms)?Math.round((Date.parse(checked_at)-ms)/1000):null;
          return [{vehicle_id:v.vehicleId??null,mode:v.mode??null,lat,lon,last_updated:updated??null,age_seconds:age,fresh:age!==null&&age>=-30&&age<=120,line_ref:v.line?.lineRef??null,route:v.line?.publicCode??null,line_name:v.line?.lineName??null,journey_id:v.serviceJourney?.id??null,origin:v.originName??null,destination:v.destinationName??null,direction:v.direction??null,speed_raw:v.speed??null,bearing:v.bearing??null,delay_raw:v.delay??null,in_congestion:v.inCongestion??null,vehicle_status:v.vehicleStatus??null,occupancy:v.occupancyStatus??null,stop_ref:v.monitoredCall?.stopPointRef??null,at_stop:v.monitoredCall?.vehicleAtStop??null}];
        });
        const buses=positions.filter(v=>v.mode==='BUS'||v.mode==='COACH');
        const coverage=Object.fromEntries(['vehicle_id','route','destination','speed_raw','bearing','delay_raw','at_stop','occupancy'].map(k=>[k,buses.filter(v=>v[k]!==null&&v[k]!=='').length]));
        const out=new Response(JSON.stringify({ok:true,experimental:true,source:'Entur Vehicle Positions',codespace:'MOR',checked_at,bounds,region_count:rows.length,local_count:positions.length,bus_count:buses.length,fresh_count:buses.filter(v=>v.fresh).length,other_modes:positions.filter(v=>!['BUS','COACH'].includes(v.mode)).reduce((counts,v)=>(counts[v.mode??'UNKNOWN']=(counts[v.mode??'UNKNOWN']||0)+1,counts),{}),field_coverage:coverage,positions:buses,units_verified:false}),{headers});
        try{await caches.default.put(cacheKey,out.clone());}catch(_){}
        return out;
      }catch(error){
        const out=new Response(JSON.stringify({ok:false,experimental:true,source:'Entur Vehicle Positions',codespace:'MOR',checked_at,error:String(error?.message||'entur_unavailable').slice(0,160)}),{status:503,headers});
        try{await caches.default.put(cacheKey,out.clone());}catch(_){}
        return out;
      }
    }

    // Read-only RSS pilot. No article bodies or map geocoding.
    if(request.method==='GET'&&url.pathname==='/local-news'){
      const key=new Request('https://flyradar-ksu.vidar-skoglund.workers.dev/local-news?schema=2');
      const cached=await caches.default.match(key);if(cached)return cached;
      const sources=[
        {name:'NRK Møre og Romsdal',url:'https://www.nrk.no/mr/toppsaker.rss',local:false,hosts:['nrk.no']},
        {name:'Tidens Krav',url:'https://www.tk.no/service/rss',local:false,hosts:['tk.no']},
        {name:'KSU 24/7',url:'https://ksu247.no/feed/',local:true,hosts:['ksu247.no']}
      ];
      const now=Date.now();
      const decode=s=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ').replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/gi,m=>{
        const named={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' '};
        if(named[m.toLowerCase()]!==undefined)return named[m.toLowerCase()];
        const n=m.startsWith('&#x')?parseInt(m.slice(3,-1),16):parseInt(m.slice(2,-1),10);
        return Number.isInteger(n)&&n>0&&n<=0x10ffff?String.fromCodePoint(n):' ';
      }).replace(/\s+/g,' ').trim();
      const field=(s,name)=>decode(s.match(new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i'))?.[1]||'');
      const results=await Promise.all(sources.map(async source=>{
        const status={name:source.name,feed:source.url,ok:false,received:0,relevant:0};
        try{
          const res=await fetch(source.url,{headers:{'User-Agent':'KristiansundLive/1.0 (+https://vidarskoglund-cloud.github.io/trafikkradar-ksu/)','Accept':'application/rss+xml, application/atom+xml, application/xml, text/xml'},signal:AbortSignal.timeout(10000)});
          status.http_status=res.status;
          if(!res.ok)throw Error('http_'+res.status);
          const xml=await res.text();
          if(xml.length>2000000||!/<(?:rss|feed|rdf:RDF)\b/i.test(xml))throw Error('not_supported_feed');
          const items=[...xml.matchAll(/<(?:item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/(?:item|entry)>/gi)].slice(0,100);
          status.received=items.length;status.with_description=0;status.excluded_outside=0;status.unverified=0;
          const articles=[];
          for(const [,item] of items){
            const title=field(item,'title'),date=field(item,'pubDate')||field(item,'published')||field(item,'updated')||field(item,'dc:date');
            let link=field(item,'link')||decode(item.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1]||'');
            let url;try{url=new URL(link,source.url);}catch(_){continue;}
            if(url.protocol!=='https:'||!source.hosts.some(h=>url.hostname===h||url.hostname.endsWith('.'+h)))continue;
            const ts=Date.parse(date);
            if(!title||!Number.isFinite(ts)||ts>now+300000||now-ts>48*3600000)continue;
            const description=field(item,'description')||field(item,'summary');
            if(description)status.with_description++;
            const local=/\b(?:Kristiansund|Frei|Nordlandet|Innlandet|Kirkelandet|Goma|Kvernberget|Løkkemyra|Omsund(?:brua)?|Nordsundbrua|Krifast|Rokilde|Dale|Rensvik|Bjerkelund|Storbakken|Bolga|Freiøya|Nordmørsveien|Gomalandet|Kongens plass|Kaibakken|Vågekaia|Fosnagata|Hollendergata|Atlanten|Karihola|Skorpa|Viadukta|Brunsvika|Dunkarsundet|Sundbåten|Kvalvik fort)\b/iu;
            const outside=/\b(?:Tingvoll(?:ost)?|Molde|Ålesund|Trondheim|Pstereo|Hjelset|Sunndalsøra|Surnadal|Aure|Smøla|Batnfjordsøra|Elnesvågen|Averøy|Bruhagen|Kårvåg|Oslo|Bergen)\b/iu;
            const titleLocal=local.test(title),descLocal=local.test(description),titleOutside=outside.test(title);
            const category=/(?:brann|røykutvikling|eksplosjon)/iu.test(title)?'brann':/(?:ulykke|kollisjon|påkjørsel|redningsaksjon)/iu.test(title)?'ulykke':/(?:veiarbeid|veg(?:en)? stengt|vei(?:en)? stengt|trafikk|kø|omkjøring|innstilt|forsinket)/iu.test(title)?'trafikk':/(?:julemarked|konsert|festival|arrangement|åpning)/iu.test(title)?'arrangement':/(?:kommune|bystyre|vannavsteng|kokevarsel|strømbrudd)/iu.test(title)?'kommunalt':'øvrig';
            if(titleOutside){status.excluded_outside++;continue;}
            if(!titleLocal&&!descLocal){status.unverified++;continue;}
            const relevance=titleLocal?'local_title_candidate':'local_description_candidate';
            url.hash='';for(const p of [...url.searchParams.keys()])if(/^utm_/i.test(p))url.searchParams.delete(p);
            articles.push({title:title.slice(0,240),url:url.href,source:source.name,published_at:new Date(ts).toISOString(),relevance,category,location_verified:false});
          }
          status.ok=true;status.relevant=articles.length;
          return {status,articles};
        }catch(e){status.error=String(e?.message||'feed_unavailable').slice(0,100);return {status,articles:[]};}
      }));
      const seen=new Set();
      const articles=results.flatMap(r=>r.articles).sort((a,b)=>Date.parse(b.published_at)-Date.parse(a.published_at)).filter(a=>{const k=a.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();if(seen.has(k))return false;seen.add(k);return true;}).slice(0,30);
      const ok=results.some(r=>r.status.ok);
      const out=new Response(JSON.stringify({ok,experimental:true,checked_at:new Date(now).toISOString(),window_hours:48,sources:results.map(r=>r.status),articles}),{status:ok?200:503,headers:{...corsHeaders(),'Cache-Control':'public, max-age=300, s-maxage=300'}});
      try{await caches.default.put(key,out.clone());}catch(_){}
      return out;
    }

    // Read-only photo inventory. The fixed category is the only upstream source.
    // A bounded page avoids long-running requests and unlimited Worker subrequests.
    if(url.pathname==='/historical-wiki-catalog'){
      if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
      const reply=(body,status=200,ttl=3600)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders(),'Cache-Control':'public, max-age='+ttl+', s-maxage='+ttl}});
      const cursor=url.searchParams.get('cursor')||'';
      if(cursor.length>500||/[\x00-\x1f\x7f]/.test(cursor))return reply({ok:false,error:'invalid_cursor'},400,0);
      const cacheUrl=new URL('https://flyradar-ksu.vidar-skoglund.workers.dev/historical-wiki-catalog');
      cacheUrl.searchParams.set('schema','3');
      if(cursor)cacheUrl.searchParams.set('cursor',cursor);
      const cacheKey=new Request(cacheUrl.toString());
      const cached=await caches.default.match(cacheKey);if(cached)return cached;
      const category='Kategori:Bilder av Vidar Skoglund';
      const apiBase='https://lokalhistoriewiki.no/api.php';
      const api=async params=>{
        const q=new URLSearchParams({action:'query',format:'json',formatversion:'2',...params});
        const res=await fetch(apiBase+'?'+q,{headers:{'User-Agent':'KristiansundLive/1.0 (+https://vidarskoglund-cloud.github.io/trafikkradar-ksu/) photo inventory'},signal:AbortSignal.timeout(12000)});
        if(!res.ok)throw Error('upstream_http_'+res.status);
        const d=await res.json();if(d.error)throw Error('mediawiki_'+String(d.error.code||'error').slice(0,80));return d;
      };
      try{
        const params={list:'categorymembers',cmtitle:category,cmtype:'file',cmprop:'ids|title',cmlimit:'20'};
        if(cursor)params.cmcontinue=cursor;
        const listing=await api(params);
        const members=listing.query?.categorymembers;
        if(!Array.isArray(members))throw Error('invalid_category_response');
        const next=listing.continue?.cmcontinue||null;
        if(next&&next===cursor)throw Error('repeated_category_cursor');
        const ids=members.map(m=>m.pageid).filter(id=>Number.isSafeInteger(id)&&id>0);
        let detail={query:{pages:[]}};
        const warnings=[];
        let descriptions={query:{pages:[]}},native={query:{pages:[]}};
        if(ids.length){
          const pageids=ids.join('|');
          // Preserve the previously verified request. Native EXIF and latest revisions
          // are independent optional queries; failure must not discard the inventory.
          detail=await api({pageids,prop:'imageinfo|fileusage',iiprop:'url|size|extmetadata',iilimit:'1',iiurlwidth:'480',fulimit:'500',funamespace:'0'});
          const optional=await Promise.allSettled([
            api({pageids,prop:'imageinfo',iiprop:'metadata|timestamp'}),
            api({pageids,prop:'revisions',rvprop:'content',rvslots:'main'})
          ]);
          if(optional[0].status==='fulfilled')native=optional[0].value;
          else warnings.push({source:'native_exif',error:String(optional[0].reason?.message||'unavailable').slice(0,150)});
          if(optional[1].status==='fulfilled')descriptions=optional[1].value;
          else warnings.push({source:'file_descriptions',error:String(optional[1].reason?.message||'unavailable').slice(0,150)});
          if(native.continue)warnings.push({source:'native_exif',error:'partial_response'});
          if(descriptions.continue)warnings.push({source:'file_descriptions',error:'partial_response'});
        }
        const nativePages=new Map((native.query?.pages||[]).map(p=>[p.pageid,p]));
        const descriptionPages=new Map((descriptions.query?.pages||[]).map(p=>[p.pageid,p]));
        const pages=new Map((detail.query?.pages||[]).map(p=>[p.pageid,p]));
        const clean=(v,max=2500)=>typeof v==='string'?v.slice(0,max):null;
        const items=members.map(m=>{
          const p=pages.get(m.pageid)||{},info=p.imageinfo?.[0]||{},meta=info.extmetadata||{};
          const value=(key,max)=>clean(meta[key]?.value,max);
          // MediaWiki's native image metadata is distinct from extmetadata.
          // Keep only fields relevant to photo identity, date, rights and location.
          const nativeInfo=nativePages.get(m.pageid)?.imageinfo?.[0]||{};
          const descriptionPage=descriptionPages.get(m.pageid)||{};
          const exif={};
          const allowed=new Set(['gpslatitude','gpslatituderef','gpslongitude','gpslongituderef','datetimeoriginal','datetimedigitized','artist','copyright','imagedescription']);
          for(const field of Array.isArray(nativeInfo.metadata)?nativeInfo.metadata:[]){
            const k=String(field.name||'').toLowerCase();
            if(!allowed.has(k))continue;
            const v=field.value;
            if(v==null)continue;
            if(JSON.stringify(v).length<=1500)exif[k]=v;
          }
          const fileText=clean(descriptionPage.revisions?.[0]?.slots?.main?.content??descriptionPage.revisions?.[0]?.content,4000);
          const hasRawGps=exif.gpslatitude!=null&&exif.gpslongitude!=null;
          // Do not convert DMS or rational EXIF values until their format has been verified.
          // API upload time is not necessarily the date of photography.
          return {pageid:m.pageid,title:m.title,file_page:clean(info.descriptionurl,2000)||'https://lokalhistoriewiki.no/wiki/'+encodeURIComponent(String(m.title).replace(/ /g,'_')),
            image_url:clean(info.url,2000),thumbnail_url:clean(info.thumburl,2000),width:info.width||null,height:info.height||null,
            metadata:{description_html:value('ImageDescription'),artist_html:value('Artist'),credit_html:value('Credit'),date:value('DateTimeOriginal',200)||value('DateTime',200),license:value('LicenseShortName',200),license_url:value('LicenseUrl',1000),usage_terms:value('UsageTerms',300),gps_latitude:value('GPSLatitude',100),gps_longitude:value('GPSLongitude',100)},
            exif,raw_gps_present:hasRawGps,file_description_wikitext:fileText,upload_timestamp:clean(nativeInfo.timestamp,100),native_metadata_available:!!nativePages.get(m.pageid)?.imageinfo?.length,
            articles:(p.fileusage||[]).map(a=>({pageid:a.pageid,title:a.title})),metadata_available:!!p.imageinfo?.length,location_verified:false};
        });
        const out=reply({ok:true,category,checked_at:new Date().toISOString(),count:items.length,next_cursor:next,article_usage_complete:!detail.continue,warnings,items},200,warnings.length?60:3600);
        try{await caches.default.put(cacheKey,out.clone());}catch(_){}
        return out;
      }catch(e){
        const out=reply({ok:false,category,error:String(e?.message||'upstream_unavailable').slice(0,150)},503,60);
        try{await caches.default.put(cacheKey,out.clone());}catch(_){}
        return out;
      }
    }

    // Fixed, read-only diagnostic. No user-supplied destination or map integration.
    if(url.pathname==='/historical-wiki-check'){
      if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
      const key=new Request('https://flyradar-ksu.vidar-skoglund.workers.dev/historical-wiki-check?schema=1');
      const cached=await caches.default.match(key);if(cached)return cached;
      const q=new URLSearchParams({action:'query',list:'categorymembers',cmtitle:'Kategori:Bilder av Vidar Skoglund',cmtype:'file',cmlimit:'5',format:'json',formatversion:'2'});
      const sources=[
        ['category','https://lokalhistoriewiki.no/wiki/Kategori:Bilder_av_Vidar_Skoglund'],
        ['api','https://lokalhistoriewiki.no/api.php?'+q]
      ];
      const results=await Promise.all(sources.map(async ([name,target])=>{
        try{
          const r=await fetch(target,{headers:{'User-Agent':'KristiansundLive/1.0 (+https://vidarskoglund-cloud.github.io/trafikkradar-ksu/) read-only diagnostic'},redirect:'follow',signal:AbortSignal.timeout(12000)});
          const out={name,http_status:r.status,content_type:r.headers.get('content-type')||''};
          if(name==='api'&&r.ok){
            const d=await r.json();
            out.api_error=d.error?.code||null;
            out.members=Array.isArray(d.query?.categorymembers)?d.query.categorymembers.slice(0,5).map(x=>String(x.title||'').slice(0,300)):null;
            out.has_more=Boolean(d.continue);
          }else if(r.body){await r.body.cancel();}
          return out;
        }catch(e){return {name,error:String(e?.name||'Error'),message:String(e?.message||'').slice(0,180)};}
      }));
      const api=results.find(r=>r.name==='api');
      const ok=api?.http_status===200&&Array.isArray(api.members)&&!api.api_error;
      const out=new Response(JSON.stringify({ok,checked_at:new Date().toISOString(),results}),{status:ok?200:503,headers:{...corsHeaders(),'Cache-Control':'public, max-age=600, s-maxage=600'}});
      try{await caches.default.put(key,out.clone());}catch(_){}
      return out;
    }

    if(url.pathname==='/water-notices'){
      const origin='https://www.kristiansund.kommune.no';
      const key=new Request('https://flyradar-ksu.vidar-skoglund.workers.dev/water-notices?schema=6');
      const cached=await caches.default.match(key);if(cached)return cached;
      try{
        const response=await fetch(origin+'/aktuelt/',{headers:{'User-Agent':'KristiansundTrafikkradar/1.0 (+https://vidarskoglund-cloud.github.io/trafikkradar-ksu/)'},signal:AbortSignal.timeout(15000)});
        if(!response.ok)throw Error('municipal HTTP '+response.status);
        const html=await response.text(), links=new Map();
        const decode=s=>s.replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|#160);/gi,' ').replace(/&amp;/gi,'&').replace(/&aring;/gi,'å').replace(/&oslash;/gi,'ø').replace(/&aelig;/gi,'æ').replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n))).replace(/\s+/g,' ').trim();
        for(const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
          let url;try{url=new URL(match[1],origin);}catch(_){continue;}
          if(url.origin!==origin||!/^\/aktuelt\/[^/]+\.\d+\.aspx$/i.test(url.pathname))continue;
          const title=decode(match[2]);
          if(!title||!/vannlek{1,2}asje|kokevarsel|vannavsteng|vannet stenges|vannforsyning|drikkevann|vannet tilbake|vannet åpnes|koking av vann/i.test(title))continue;
          if(/beredskapsøvelse|øvelse|årsrapport/i.test(title))continue;
          const id=url.pathname.match(/\.(\d+)\.aspx$/)[1];
          links.set(id,{id,title:title.slice(0,180),url:url.origin+url.pathname});
        }
        // Only publish source headlines. An article listing does not establish
        // whether an outage or boil-water advisory is currently active.
        const notices=await Promise.all([...links.values()].slice(0,4).map(async notice=>{
          try{
            const article=await fetch(notice.url,{headers:{'User-Agent':'KristiansundTrafikkradar/1.0 (+https://vidarskoglund-cloud.github.io/trafikkradar-ksu/)'},signal:AbortSignal.timeout(10000)});
            const info={http_status:article.status,content_type:article.headers.get('content-type')||''};
            if(!article.ok)return {...notice,article_diagnostic:info};
            const raw=await article.text();
            const main=raw.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1]||raw.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]||'';
            const cleaned=decode(main.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' '));
            const dates=[...raw.matchAll(/<meta\b[^>]*>/gi)].map(m=>{const attrs=Object.fromEntries([...m[0].matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(a=>[a[1].toLowerCase(),a[2]]));return attrs;}).filter(a=>/^(article:modified_time|og:updated_time|datemodified)$/i.test(a.property||a.name||a.itemprop||"")).map(a=>Date.parse(a.content||"")).filter(t=>Number.isFinite(t)&&t<=Date.now());
            const source_updated_at=dates.length?new Date(Math.max(...dates)).toISOString():null;
            const evidence=cleaned.match(/.{0,65}(?:kokevarsel|kok(?:e|es) vann|vannlek{1,2}asje|vannet er tilbake|vannet er åpnet|vannforsyningen|lekkasjen er reparert|opphevet).{0,100}/gi)||[];
            // Municipality updates are newest first in the article. Prefer the
            // first explicit boil-water status, and never infer an all-clear.
            const boil=cleaned.match(/(?:koke(?:varselet|varsel|anbefalingen|anbefaling)|kok vann)[^.!?]{0,180}/gi)||[];
            const latestBoil=boil.find(t=>/opphevet|gjelder|kok vann/i.test(t));
            const active=latestBoil&&(/gjelder (?:til|frem til|inntil)|kok vann/i.test(latestBoil))&&!/er opphevet|har opphevet/i.test(latestBoil);
            const lifted=latestBoil&&/er opphevet|har opphevet/i.test(latestBoil)&&!/gjelder (?:til|frem til|inntil)/i.test(latestBoil);
            const restored=/vannet er tilbake/i.test(cleaned);
            const leakReported=/vannlek{1,2}asje/i.test(notice.title)&&/pågående\s+vannlek{1,2}asje|jobber med å (?:stanse|stoppe|reparere) lekkasjen/i.test(cleaned)&&!/lekkasjen er (?:reparert|stanset|utbedret)|vannet er tilbake/i.test(cleaned);
            const incident_status=active?'boil_advisory_reported':lifted?'boil_advisory_lifted_reported':restored?'supply_restored_reported':leakReported?'water_leak_reported':'unknown';
            const display_title=active&&restored?'Vannet er tilbake – kokeanbefaling gjelder':active?'Kokeanbefaling gjelder':lifted?'Kokevarsel meldt opphevet':restored?'Vannet meldt tilbake':leakReported?'Vannlekkasje sist meldt pågående':notice.title;
            return {...notice,incident_status,display_title,source_updated_at,article_diagnostic:{...info,html_length:raw.length,article_text_length:cleaned.length,cookie_banner_detected:/cookiebot|cookieconsent|cookie-consent|informasjonskapsler/i.test(raw),water_content_detected:evidence.length>0,evidence:evidence.slice(0,6)}};
          }catch(e){return {...notice,article_diagnostic:{error:['TimeoutError','AbortError'].includes(e?.name)?'timeout':'fetch_or_parse_error'}};}
        }));
        let visibleNotices=notices,retention_available=false;
        if(env.TRACK_STORE){
          try{
            const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
            const retention=await stub.fetch("https://track-store/water-retention",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({notices})});
            if(retention.ok){const data=await retention.json();if(Array.isArray(data.notices)){visibleNotices=data.notices;retention_available=true;}}
          }catch(_){}
        }
        const out=new Response(JSON.stringify({ok:true,notices:visibleNotices,retention_available,checked_at:new Date().toISOString(),source:'Kristiansund kommune',status_verified:false}),{headers:{...corsHeaders(),'Cache-Control':'public, max-age=300, s-maxage=300'}});
        try{await caches.default.put(key,out.clone());}catch(_){}
        return out;
      }catch(_){return new Response(JSON.stringify({ok:false,notices:[],error:'municipal_source_unavailable'}),{status:503,headers:{...corsHeaders(),'Cache-Control':'no-store'}});}
    }

    if(url.pathname==='/thunder'){
      const origin='https://flyradar-ksu.vidar-skoglund.workers.dev';
      const ua='KristiansundTrafikkradar/1.0 (+https://vidarskoglund-cloud.github.io/trafikkradar-ksu/)';
      const now=Date.now(), center=[63.1103,7.7279], radius=150;
      const distance=(lat,lon)=>{
        const rad=Math.PI/180, a=Math.sin((lat-center[0])*rad/2)**2+
          Math.cos(lat*rad)*Math.cos(center[0]*rad)*Math.sin((lon-center[1])*rad/2)**2;
        return 6371*2*Math.asin(Math.sqrt(Math.min(1,a)));
      };
      async function cachedPart(name,seconds,load){
        const key=new Request(origin+'/internal-cache/thunder-'+name);
        const cached=await caches.default.match(key);
        if(cached)return cached.json();
        const value=await load();
        if(value.state==='ok'){
          try{await caches.default.put(key,new Response(JSON.stringify(value),{
            headers:{'Content-Type':'application/json','Cache-Control':'public, max-age='+seconds}
          }));}catch(_){}
        }
        return value;
      }
      const [warnings,lightning]=await Promise.all([
        cachedPart('warnings',600,async()=>{
          try{
            const response=await fetch('https://api.met.no/weatherapi/metalerts/2.0/current.json?event=lightning&lang=no&geographicDomain=land',{
              headers:{'User-Agent':ua},signal:AbortSignal.timeout(15000)});
            if(!response.ok)throw Error('MET HTTP '+response.status);
            const data=await response.json();
            if(!Array.isArray(data.features))throw Error('Invalid warnings');
            const features=data.features.flatMap(f=>{
              const p=f.properties||{},interval=f.when?.interval||[];
              const level=String(p.riskMatrixColor||'').toLowerCase();
              if(p.status!=='Actual'||!['Alert','Update'].includes(p.type)||
                !['yellow','orange','red'].includes(level)||!p.id||
                !Number.isFinite(Date.parse(interval[0]))||!(Date.parse(interval[1])>now)||
                !['Polygon','MultiPolygon'].includes(f.geometry?.type))return [];
              // Preserve official geometry; restrict to the regional bounding box.
              const coords=f.geometry.coordinates.flat(f.geometry.type==='Polygon'?1:2)
                .filter(c=>Array.isArray(c)&&Number.isFinite(c[0])&&Number.isFinite(c[1]));
              if(!coords.length)return [];
              const local=coords.reduce((b,c)=>[Math.min(b[0],c[0]),Math.min(b[1],c[1]),Math.max(b[2],c[0]),Math.max(b[3],c[1])],[180,90,-180,-90]);
              if(local[2]<4.6||local[0]>10.9||local[3]<61.75||local[1]>64.47)return [];
              return [{type:'Feature',geometry:f.geometry,properties:{id:String(p.id),level,
                title:String(p.eventAwarenessName||'Tordenvær'),area:String(p.area||''),
                start:interval[0],end:interval[1]}}];
            });
            return {state:'ok',features};
          }catch(_){return {state:'unavailable',features:[]};}
        }),
        cachedPart('observations',60,async()=>{
          if(!env.FROST_CLIENT_ID)return {state:'not_configured',strikes:[]};
          try{
            const url=new URL('https://frost.met.no/lightning/v0.ualf');
            url.searchParams.set('referencetime','latest');
            url.searchParams.set('maxage','PT1H');
            url.searchParams.set('geometry','POLYGON((4.6 61.75,10.9 61.75,10.9 64.47,4.6 64.47,4.6 61.75))');
            const response=await fetch(url,{headers:{Authorization:'Basic '+btoa(String(env.FROST_CLIENT_ID).trim()+':'),'User-Agent':ua},signal:AbortSignal.timeout(20000)});
            if(response.status===404)return {state:'ok',strikes:[]};
            if(!response.ok)return {state:'unavailable',strikes:[],upstream_status:response.status,error:({400:'invalid_request',401:'unauthorized',403:'forbidden',429:'rate_limited',503:'service_unavailable'})[response.status]||'upstream_error'};
            const body=await response.text(), strikes=[], seen=new Set();
            let parsedRows=0;
            for(const line of body.split(/\r?\n/)){
              const fields=line.trim().split(/\s+/);
              if(!line.trim())continue;
              const a=/^\d{4}$/.test(fields[0])?fields:fields.slice(1);
              if(a.length<10||!a.slice(0,10).every(x=>x!==''&&Number.isFinite(Number(x))))continue;
              const [y,m,d,h,min,sec,ns,lat,lon,ka]=a.slice(0,10).map(Number);
              if(y<2000||m<1||m>12||d<1||d>31||h<0||h>23||min<0||min>59||sec<0||sec>60||ns<0||ns>=1e9||Math.abs(lat)>90||Math.abs(lon)>180)continue;
              parsedRows++;
              const t=Date.UTC(y,m-1,d,h,min,sec,Math.floor(ns/1e6));
              if(t<now-3600000||t>now+60000||distance(lat,lon)>radius)continue;
              const id=[t,ns,lat,lon].join(':');
              if(seen.has(id))continue;seen.add(id);
              strikes.push({id,lat,lon,time:new Date(t).toISOString(),ka});
            }
            if(body.trim()&&!parsedRows)return {state:'unavailable',strikes:[],upstream_status:200,error:'unrecognized_ualf_format'};
            strikes.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
            return {state:'ok',strikes:strikes.slice(0,2000),upstream_status:200};
          }catch(e){return {state:'unavailable',strikes:[],error:['TimeoutError','AbortError'].includes(e?.name)?'timeout':'connection_or_processing_error'};}
        })
      ]);
      return new Response(JSON.stringify({ok:true,warnings,lightning,generated_at:new Date().toISOString()}),{
        headers:{...corsHeaders(),'Cache-Control':'public, max-age=60'}
      });
    }

    if(url.pathname==='/weather-alerts'){
      const key=new Request('https://flyradar-ksu.vidar-skoglund.workers.dev/weather-alerts?v=2');
      const hit=await caches.default.match(key);if(hit)return hit;
      try{
        const response=await fetch('https://api.met.no/weatherapi/metalerts/2.0/current.json?lat=63.1115&lon=7.7600&lang=no&geographicDomain=land',{headers:{'User-Agent':'KristiansundTrafikkradar/1.0 (+https://vidarskoglund-cloud.github.io/trafikkradar-ksu/)'},signal:AbortSignal.timeout(15000)});
        if(!response.ok)throw Error('MET HTTP '+response.status);
        const data=await response.json();
        if(!Array.isArray(data.features))throw Error('Invalid alerts');
        const alerts=data.features.flatMap(f=>{
          const p=f.properties||{},level=String(p.riskMatrixColor||'').toLowerCase();
          const interval=f.when?.interval||[];
          if(p.status!=='Actual'||!['orange','red'].includes(level)||!['Alert','Update'].includes(p.type)||!p.id||!Number.isFinite(Date.parse(interval[0]))||!(Date.parse(interval[1])>Date.now()))return [];
          // Preserve the official geometry; never invent a polygon or truncate rings.
          const geometry=validatedWeatherAlertGeometry(f.geometry);
          return [{id:String(p.id),level,title:String(p.eventAwarenessName||p.event||'Farevarsel'),area:String(p.area||'Kristiansund'),start:interval[0],end:interval[1],geometry}];
        });
        const out=new Response(JSON.stringify({ok:true,alerts,checked_at:new Date().toISOString()}),{headers:{...corsHeaders(),'Cache-Control':'public, max-age=600, s-maxage=600'}});
        try{await caches.default.put(key,out.clone());}catch(_){}
        return out;
      }catch(e){return new Response(JSON.stringify({ok:false}),{status:503,headers:{...corsHeaders(),'Cache-Control':'no-store'}});}
    }
    if(url.pathname==='/weather'){
      // A bounded shared edge cache prevents each website visitor from
      // issuing separate requests to weather providers.
      const cacheKey=new Request('https://flyradar-ksu.vidar-skoglund.workers.dev/weather');
      const cache=caches.default;
      const cached=await cache.match(cacheKey);
      if(cached)return cached;
      let payload;
      try{payload=await fetchWeather();}
      catch(e){payload={ok:false,observation:null,forecast:null,generated_at:new Date().toISOString()};}
      const response=new Response(JSON.stringify(payload),{
       status:200,headers:{...corsHeaders(),'Cache-Control':'public, max-age=120, s-maxage='+WEATHER_CACHE_SECONDS}
      });
      if(payload.ok)await cache.put(cacheKey,response.clone());
      return response;
    }

    // Diagnostic only: OpenSky is not yet used for the live map.
    if (url.pathname === "/test-opensky") {
      const endpoint = "https://opensky-network.org/api/states/all?lamin=62.5&lomin=6.5&lamax=63.8&lomax=9.0";
      try {
        const response = await fetch(endpoint, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
        let count = null;
        let valid = false;
        if (response.ok) {
          const payload = await response.json();
          valid = Array.isArray(payload?.states);
          count = valid ? payload.states.length : null;
        }
        return new Response(JSON.stringify({
          ok: response.ok && valid,
          provider: "OpenSky Network",
          http_status: response.status,
          aircraft_count: count,
          rate_limit_remaining: response.headers.get("X-Rate-Limit-Remaining"),
          note: "One-off connectivity diagnostic; not connected to map"
        }), { status: 200, headers: { ...corsHeaders(), "Cache-Control": "public, max-age=600" } });
      } catch (error) {
        return new Response(JSON.stringify({ ok: false, provider: "OpenSky Network", error: String(error?.message || error) }),
          { status: 200, headers: { ...corsHeaders(), "Cache-Control": "public, max-age=600" } });
      }
    }

    if(url.pathname==="/vessel-trails"){
      if(!env.TRACK_STORE)return new Response(JSON.stringify({ok:false,error:"Shared store unavailable"}),{status:503,headers:{...corsHeaders(),"Cache-Control":"no-store"}});
      try{
        const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
        const result=await stub.fetch("https://track-store/vessel-trails");
        return new Response(result.body,{status:result.status,headers:{...corsHeaders(),"Cache-Control":"no-store"}});
      }catch(error){
        return new Response(JSON.stringify({ok:false,error:"Shared AIS track lookup unavailable"}),{status:503,headers:{...corsHeaders(),"Cache-Control":"no-store"}});
      }
    }
    if (url.pathname === "/harbour-stays") {
      if(!env.TRACK_STORE)return new Response(JSON.stringify({ok:false,error:"Shared store unavailable"}),{status:503,headers:{...corsHeaders(),"Cache-Control":"no-store"}});
      try{
        const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
        const result=await stub.fetch("https://track-store/harbour-stays");
        return new Response(result.body,{status:result.status,headers:{...corsHeaders(),"Cache-Control":"no-store"}});
      }catch(error){
        return new Response(JSON.stringify({ok:false,error:"Shared stay lookup unavailable"}),{status:503,headers:{...corsHeaders(),"Cache-Control":"no-store"}});
      }
    }

    if (url.pathname === "/vessels") {
      // Share the same short-lived AIS response between visitors in one Cloudflare colo.
      // A cached response avoids re-parsing the nationwide GeoJSON on every page refresh.
      const aisCache = caches.default;
      const aisCacheKey = new Request("https://flyradar-ksu.vidar-skoglund.workers.dev/vessels?cache=v4");
      try {
        const cached = await aisCache.match(aisCacheKey);
        if (cached) return cached;
      } catch (error) {
        // Cache API failures must not interrupt vessel tracking.
        console.warn("AIS cache lookup unavailable:", String(error?.message || error));
      }
      try {
        const aisUrl = "https://kystdatahuset.kystverket.no/ws/api/ais/realtime/geojson";
        let data, lastAisError;
        // Retry once on transient upstream errors. Never retry permanent 4xx.
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const r = await fetch(aisUrl, {
              headers: { "User-Agent": "Flyradar-KSU/1.0", "Accept": "application/geo+json, application/json" },
              signal: AbortSignal.timeout(12000),
            });
            if (!r.ok) {
              if (r.status >= 400 && r.status < 500) throw new Error("AIS permanent HTTP " + r.status);
              throw new Error("AIS HTTP " + r.status);
            }
            data = await r.json();
            break;
          } catch (error) {
            lastAisError = error;
            if (String(error?.message || "").includes("permanent") || attempt === 1) break;
            await new Promise(resolve => setTimeout(resolve, 400));
          }
        }
        if (!data) throw lastAisError || new Error("AIS upstream unavailable");
        const rows = Array.isArray(data?.features) ? data.features : (Array.isArray(data) ? data : null);
        if (!rows) throw new Error("AIS upstream returned invalid dataset");
        // A nationwide feed with no records is not evidence of empty local waters.
        if (rows.length === 0) throw new Error("AIS upstream returned empty nationwide dataset");
        const vessels = [];
        let parsedCount = 0, within25 = 0, withSpeed25 = 0, slowHarbourCount=0;
        // Single traversal: normalize once and calculate distance once.
        // Do not classify/allocate full vessel objects for targets beyond 110 NM.
        for (const feature of rows) {
          const v = normalizeVesselFeature(feature);
          if (!v) continue;
          parsedCount++;
          const distanceNmFromKsu = distanceNm(KSU.lat, KSU.lon, v.lat, v.lon);
          if (distanceNmFromKsu <= 25) {
            within25++;
            if (Number.isFinite(v.speed)) withSpeed25++;
          }
          if (distanceNmFromKsu > 110) continue;
          const name = String(v.name || "").toUpperCase();
          const dest = String(v.destination || "").toUpperCase();
          const coastal = /(HAVILA|HURTIGRUTEN|NORDLYS|POLARLYS|KONG HARALD|NORDKAPP|RICHARD WITH|MIDNATSOL|FINNMARKEN|TROLLFJORD|NORDSTJERNEN|LOFOTEN|VESTERALEN|SPITSBERGEN|CAPELLA|CASTOR|POLARIS|POLLUX)/.test(name);
          const fastNamed = /(TRONDHEIMSFJORD|TER NINGEN|TERNINGEN|TYRHAUG|FJORDPRINSESSEN|FJORDDRONNINGEN)/.test(name);
          const fastRoute = Number(v.shipType) >= 40 && Number(v.shipType) <= 49 &&
            /(TRONDHEIM|KRISTIANSUND|BREKSTAD|EDOY|EDØY)/.test(dest);
          const known = kystekspressenIdentity(v);
          const observed = known?.status === "observed_2026";
          const pilot=isPilotVessel(v);
          // AIS 30 = fishing, 31/32 = towing, 52 = tug. These generic
          // categories are not evidence for fish-farm service or local ferries.
          const type=Number(v.shipType);
          const ferryByName=/^(?:M\/F|MF|FERGE)\s+[A-ZÆØÅ0-9]/i.test(name);
          const localFerry=type>=60&&type<=69&&ferryByName;
          const genericKind=type===30?"fiskefartoy":([31,32,52].includes(type)?"slepebat":localFerry?"lokalferge":"");
          const category = coastal ? "hurtigrute" : observed ? "hurtigbat" : fastNamed ? "hurtigbat" : fastRoute ? "mulig_hurtigbat" : pilot ? "losbat" : genericKind;
          const rescue=rescueIdentity(v);
          const ambulance=ambulanceIdentity(v);
          const row = { ...v, distanceNm: distanceNmFromKsu, category:rescue?"redningsskoyte":ambulance?"ambulansebat":category,
            rescue:rescue?{rs:rescue.rs,name:rescue.name}:null,
            ambulance:ambulance?{name:ambulance.name,base:ambulance.base}:null,
            kystekspressen: known ? { name: known.name, route: known.route, status: known.status } : null };
          if (includeVesselInRadar(row)) {
            const slowHarbour = row.speed!==null && row.speed!=="" &&
              Number.isFinite(Number(row.speed)) && Number(row.speed)<1.5 &&
              distanceNm(63.1115,7.7600,row.lat,row.lon)<=2.2;
            if (!slowHarbour || slowHarbourCount<60 || String(row.mmsi)==="257982900" || Boolean(row.rescue) || Boolean(row.ambulance) || Boolean(row.category==="hurtigrute"||row.category==="hurtigbat"||row.category==="mulig_hurtigbat"||row.category==="losbat")) {
              vessels.push(row);
              if(slowHarbour)slowHarbourCount++;
            }
          }
        }
        // Guard observations and cache from an upstream schema/coordinate failure.
        if (parsedCount === 0) throw new Error("AIS upstream returned no parseable coordinates");
        vessels.sort((a, b) => a.distanceNm - b.distanceNm);
        // Shared AIS trails and harbour stays use the same upstream fetch.
        // Both are independent of which browser is open.
        if(env.TRACK_STORE && ctx?.waitUntil){
          ctx.waitUntil((async()=>{
            try{
              const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
              await stub.fetch("https://track-store/vessel-trails-observe",{
                method:"POST",headers:{"Content-Type":"application/json"},
                body:JSON.stringify({vessels})
              });
            }catch(error){console.warn("Shared AIS trails unavailable",String(error?.message||error));}
          })());
        }
        // One shared server record, independent of which browser is open.
        // Never block the AIS response if storage is temporarily unavailable.
        if(env.TRACK_STORE && ctx?.waitUntil){
          ctx.waitUntil((async()=>{
            try{
              const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
              await stub.fetch("https://track-store/harbour-observe",{
                method:"POST",headers:{"Content-Type":"application/json"},
                body:JSON.stringify({vessels:vessels.filter(v=>distanceNm(63.1115,7.7600,v.lat,v.lon)<=2.2)})
              });
            }catch(error){console.warn("Harbour observation unavailable",String(error?.message||error));}
          })());
        }
        const diagnostic = {
          upstream_type: Array.isArray(data) ? "array" : String(data?.type || typeof data),
          upstream_rows: rows.length,
          parsed_coordinates: parsedCount,
          within_25_nm: within25,
          with_speed: withSpeed25,
          moving: vessels.length,
          sample_property_keys: rows.length ? Object.keys(rows[0]?.properties || rows[0] || {}).slice(0,25) : [],
          sample_geometry: rows.slice(0,3).map(v => ({ type: v?.geometry?.type || null, coordinates: JSON.stringify(v?.geometry?.coordinates ?? null).slice(0,160), lat: v?.properties?.latitude ?? null, lon: v?.properties?.longitude ?? null }))
        };

        const response = new Response(JSON.stringify({
          ok: true,
          source: "kystverket",
          generated_at: new Date().toISOString(),
          count: vessels.length,
          diagnostic,
          vessels,
        }), {
          headers: { ...corsHeaders(), "Cache-Control": "public, max-age=15, s-maxage=15" },
        });
        // Cache only successful responses; failed upstream reads must never poison the cache.
        // 15-second AIS pilot; preserve shared edge caching and success-only writes.
        if (ctx?.waitUntil) ctx.waitUntil(
          aisCache.put(aisCacheKey, response.clone()).catch(error =>
            console.warn("AIS cache write unavailable:", String(error?.message || error))));
        return response;
      } catch (error) {
        return new Response(JSON.stringify({
          ok: false,
          source: "kystverket",
          error: String(error?.message || "AIS unavailable"),
          vessels: [],
        }), {
          status: 502,
          headers: { ...corsHeaders(), "Cache-Control": "no-store" },
        });
      }
    }

    if (url.pathname === "/route") {
      const callsign = (url.searchParams.get("callsign") || "").trim().toUpperCase();
      const lat = Number(url.searchParams.get("lat"));
      const lon = Number(url.searchParams.get("lon"));
      const alt = Number(url.searchParams.get("alt"));
      const faScope = (url.searchParams.get("fa_scope") || "").toLowerCase();
      const speed = Number(url.searchParams.get("speed"));
      const freeOnly = url.searchParams.get("free_only") === "1";
      // High-altitude, fast transit; exclude local approaches in the browser.
      // Server independently enforces altitude, speed and 50 NM radius.
      const overflight = faScope === "overflight" &&
        Number.isFinite(lat) && Number.isFinite(lon) &&
        distanceNm(KSU.lat, KSU.lon, lat, lon) <= 50 &&
        Number.isFinite(alt) && alt >= 25000 &&
        Number.isFinite(speed) && speed >= 300;
      const allowFlightAware = !freeOnly && (overflight ||
        faScope === "ksu" ||
        (faScope === "active50" && Number.isFinite(lat) && Number.isFinite(lon) &&
          distanceNm(KSU.lat, KSU.lon, lat, lon) <= 50) ||
        (faScope === "zone25" && Number.isFinite(lat) && Number.isFinite(lon) &&
          distanceNm(KSU.lat, KSU.lon, lat, lon) <= 25) ||
        (faScope === "local" && localFlightAwareEligible(lat, lon, alt)));

      if (!callsign) {
        return new Response(JSON.stringify({ error: "Missing callsign" }), {
          status: 400,
          headers: corsHeaders(),
        });
      }

      let route = null;
      let source = null;
      let adsbLolAttempted = false;
      let adsbLolResult = "not-tried";
      let adsbLolErrorType = null;
      let flightAwareAttempted = false;
      let flightAwareResult = "not-tried";

      // For a verified transit, ask FlightAware first (within the existing
      // server-side monthly budget), then the free source if necessary.
      if (overflight && !freeOnly) {
        // Durable Object serializes reservations across all browsers/edge colos.
        const day=new Date().toISOString().slice(0,10);
        const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
        const payload={callsign,day};
        try {
          const reservation=await stub.fetch("https://track-store/overflight-route-cache",{
            method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify(payload)
          });
          if(reservation.ok){
            const state=await reservation.json();
            if(routeUsable(state.route)){
              route=state.route;source="flightaware";flightAwareResult="cached";
            }else if(state.allowed){
              flightAwareAttempted=true;
              let faRoute=null;
              try { faRoute=await flightAwareRoute(env,callsign,true); }
              catch (_) { flightAwareResult="error"; }
              if(routeUsable(faRoute)){
                route=faRoute;source="flightaware";flightAwareResult="found";
              }else if(flightAwareResult!=="error")flightAwareResult="no-route";
              await stub.fetch("https://track-store/overflight-route-cache",{
                method:"PUT",headers:{"Content-Type":"application/json"},
                body:JSON.stringify({...payload,route:routeUsable(faRoute)?faRoute:null})
              }).catch(()=>null);
            }else flightAwareResult="already-checked";
          }else flightAwareResult="cache-unavailable";
        }catch(_){flightAwareResult="cache-unavailable";}
        // Fail closed on cache errors: do not charge or repeat paid requests.
      }

      if (!routeUsable(route)) {
      try {
        adsbLolAttempted = true;
        const body = {
          planes: [{
            callsign,
            ...(Number.isFinite(lat) ? { lat } : {}),
            ...(Number.isFinite(lon) ? { lng: lon } : {}),
          }],
        };

        const r = await fetch("https://api.adsb.lol/api/0/routeset", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "Flyradar-KSU/1.0",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(3500),
        });

        if (r.ok) {
          const rows = await r.json();
          route = Array.isArray(rows) ? (rows[0] || null) : null;
          if (routeUsable(route)) {
            source = "adsb.lol";
            adsbLolResult = "found";
          } else {
            adsbLolResult = "no-route";
          }
        } else {
          adsbLolResult = "http-" + r.status;
        }
      } catch (error) {
        adsbLolResult = "error";
        adsbLolErrorType = error?.name === "AbortError" || error?.name === "TimeoutError"
          ? "timeout"
          : error instanceof SyntaxError ? "invalid-json"
          : "network-or-upstream";
      }

      }
      if (!routeUsable(route) && allowFlightAware && !overflight) {
        flightAwareAttempted = true;
        try {
          const faRoute = await flightAwareRoute(env, callsign);
          if (routeUsable(faRoute)) {
            route = faRoute;
            source = "flightaware";
            flightAwareResult = "found";
          } else {
            flightAwareResult = "no-route";
          }
        } catch (error) {
          flightAwareResult = "error";
        }
      }

      return new Response(JSON.stringify({
        ok: true,
        callsign,
        source,
        flightaware_allowed: allowFlightAware,
        free_only: freeOnly,
        overflight,
        diagnostics: {
          adsb_lol_attempted: adsbLolAttempted,
          adsb_lol_result: adsbLolResult,
          adsb_lol_error_type: adsbLolErrorType,
          flightaware_attempted: flightAwareAttempted,
          flightaware_result: flightAwareResult,
        },
        route: routeUsable(route) ? route : null,
      }), {
        status: 200,
        headers: { ...corsHeaders(), "Cache-Control": routeUsable(route)
          ? "public, max-age=1800" : "no-store" },
      });
    }

    if (url.pathname === "/flightaware/status") {
      try {
        const id = env.TRACK_STORE.idFromName("ksu");
        const stub = env.TRACK_STORE.get(id);
        const [r, actualUsage] = await Promise.all([
          stub.fetch("https://track-store/flightaware-budget"),
          flightAwareUsage(env, true),
        ]);
        const budget = await r.json();
        const actualCost = Number(actualUsage?.total_cost);
        const actualAllowed = Boolean(
          actualUsage &&
          Number.isFinite(actualCost) &&
          actualCost + FLIGHTAWARE_QUERY_COST_USD <= FLIGHTAWARE_MONTHLY_BUDGET_USD
        );
        return new Response(JSON.stringify({
          ok: true,
          enabled: Boolean(env.FLIGHTAWARE_API_KEY),
          ...budget,
          allowed: Boolean(budget?.allowed && actualAllowed),
          actual_usage: actualUsage,
          actual_cost: Number.isFinite(actualCost) ? actualCost : null,
          usage_guard_ok: actualAllowed,
          usage_note: actualUsage
            ? "FlightAware usage can lag by about 10-20 minutes; internal budget is enforced in parallel."
            : "FlightAware usage unavailable; paid fallback is fail-closed.",
        }), {
          headers: { ...corsHeaders(), "Cache-Control": "no-store" },
        });
      } catch (error) {
        return new Response(JSON.stringify({ ok: false, enabled: Boolean(env.FLIGHTAWARE_API_KEY) }), {
          status: 500,
          headers: { ...corsHeaders(), "Cache-Control": "no-store" },
        });
      }
    }

    if (url.pathname === "/push/public-key") {
      if (!pushReady(env)) {
        return new Response(JSON.stringify({ ok: false, enabled: false }), {
          status: 503,
          headers: { ...corsHeaders(), "Cache-Control": "no-store" },
        });
      }
      return new Response(JSON.stringify({ ok: true, enabled: true, publicKey: env.VAPID_PUBLIC_KEY }), {
        status: 200,
        headers: { ...corsHeaders(), "Cache-Control": "no-store" },
      });
    }

    if (url.pathname === "/push/subscribe" && request.method === "POST") {
      try {
        const subscription = await request.json();
        const id = env.TRACK_STORE.idFromName("ksu");
        const stub = env.TRACK_STORE.get(id);
        const r = await stub.fetch("https://track-store/subscriptions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(subscription),
        });
        const body = await r.text();
        return new Response(body, {
          status: r.status,
          headers: { ...corsHeaders(), "Cache-Control": "no-store" },
        });
      } catch (error) {
        return new Response(JSON.stringify({ ok: false, error: "Subscription failed" }), {
          status: 500,
          headers: { ...corsHeaders(), "Cache-Control": "no-store" },
        });
      }
    }

    if(url.pathname==="/push/test"&&request.method==="POST"){
      const headers={...corsHeaders(),"Cache-Control":"no-store"};
      if(!pushReady(env))return Response.json({ok:false,error:"Push not configured"},{status:503,headers});
      try{
        const subscription=await request.json();
        if(!validPushSubscription(subscription))return Response.json({ok:false},{status:400,headers});
        const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
        const claim=await stub.fetch("https://track-store/subscriptions/test-claim",{method:"POST",body:JSON.stringify(subscription)});
        if(!claim.ok)return Response.json({ok:false},{status:claim.status,headers});
        const status=await deliverPush(env,subscription,"Kristiansund Live – test","Dette er en testmelding sendt fra serveren.","ksu-server-test");
        if(status===404||status===410)await stub.fetch("https://track-store/subscriptions?endpoint="+encodeURIComponent(subscription.endpoint),{method:"DELETE"});
        return Response.json({ok:status>=200&&status<300},{status:status>=200&&status<300?200:502,headers});
      }catch(error){logPushFailure("test",{errorName:safePushErrorName(error)});return Response.json({ok:false},{status:502,headers});}
    }

    if (url.pathname === "/push/status") {
      try {
        const id = env.TRACK_STORE.idFromName("ksu");
        const stub = env.TRACK_STORE.get(id);
        const r = await stub.fetch("https://track-store/subscriptions/status");
        const data = await r.json();
        return new Response(JSON.stringify({
          ok: true,
          enabled: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT),
          subscriptions: data?.count || 0,
          opted_in: data?.opted_in || 0,
        }), {
          headers: { ...corsHeaders(), "Cache-Control": "no-store" },
        });
      } catch (error) {
        return new Response(JSON.stringify({ ok: false }), {
          status: 500,
          headers: { ...corsHeaders(), "Cache-Control": "no-store" },
        });
      }
    }

    if (url.pathname === "/health") {
      return new Response(
        JSON.stringify({
          ok: true,
          service: "flyradar-ksu-worker",
          location: "KSU",
          flightaware_enabled: Boolean(env.FLIGHTAWARE_API_KEY),
          flightaware_budget_usd: FLIGHTAWARE_MONTHLY_BUDGET_USD,
        }),
        {
          status: 200,
          headers: {
            ...corsHeaders(),
            "Cache-Control": "no-store",
          },
        }
      );
    }

    // Read-only shared flight tracks. Does not call an ADS-B provider.
    if (request.method === "GET" && url.pathname === "/tracks") {
      if (!env.TRACK_STORE) return new Response(JSON.stringify({ ok: false, tracks: {} }), {
        status: 503, headers: { ...corsHeaders(), "Cache-Control": "no-store" }
      });
      try {
        const id = env.TRACK_STORE.idFromName("ksu");
        const response = await env.TRACK_STORE.get(id).fetch("https://track-store/tracks");
        if (!response.ok) throw new Error("Track store unavailable");
        const body = await response.json();
        return new Response(JSON.stringify({ ok: true, tracks: body?.tracks || {} }), {
          headers: { ...corsHeaders(), "Cache-Control": "public, max-age=15" }
        });
      } catch (_) {
        return new Response(JSON.stringify({ ok: false, tracks: {} }), {
          status: 503, headers: { ...corsHeaders(), "Cache-Control": "no-store" }
        });
      }
    }

    if (url.pathname !== "/" && url.pathname !== "/aircraft") {
      return new Response(
        JSON.stringify({ error: "Not found" }),
        { status: 404, headers: corsHeaders() }
      );
    }

    if (Date.now() < ADSB_PAUSE_UNTIL_MS) {
      return new Response(JSON.stringify({ ok: false, paused: true, resume_at: new Date(ADSB_PAUSE_UNTIL_MS).toISOString(), ac: [] }), {
        status: 503, headers: { ...corsHeaders(), "Cache-Control": "no-store" }
      });
    }

    const sharedId = env.TRACK_STORE.idFromName("ksu");
    const sharedStub = env.TRACK_STORE.get(sharedId);
    const sharedResponse = await sharedStub.fetch("https://track-store/aircraft-shared");
    const shared = await sharedResponse.json();

    if (!sharedResponse.ok || !shared?.ok || !Array.isArray(shared?.ac)) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "All aircraft sources failed",
          sources: shared?.sources || {},
          proxy_status: shared?.proxy_status || {},
        }),
        {
          status: 502,
          headers: {
            ...corsHeaders(),
            "Cache-Control": "no-store",
          },
        }
      );
    }



    const ac = shared.ac;

    let tracks = {};
    try {
      const id = env.TRACK_STORE.idFromName("ksu");
      const stub = env.TRACK_STORE.get(id);
      const trackResponse = await stub.fetch("https://track-store/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ac }),
      });
      if (trackResponse.ok) {
        const trackJson = await trackResponse.json();
        tracks = trackJson?.tracks || {};
      }
    } catch (error) {
      tracks = {};
    }

    return new Response(
      JSON.stringify({
        ok: true,
        generated_at: new Date().toISOString(),
        center: KSU,
        count: ac.length,
        tracks,
        cache: shared.cache || "shared",
        sources: shared.sources || {},
        source_server:shared.source_server??null,
        source_updated_at_ms:shared.source_updated_at_ms??null,
        proxy_status:shared.proxy_status??{},
        ac,
      }),
      {
        status: 200,
        headers: {
          ...corsHeaders(),
          "Cache-Control": "public, max-age=10, s-maxage=15",
        },
      }
    );
  },

  async scheduled(controller, env, ctx) {
    if (Date.now() < ADSB_PAUSE_UNTIL_MS) return;

    // Dedicated server-side AIS observation: operates without open web browsers.
    // Keep existing AIS and shared aircraft observation cadence.
    if(env.TRACK_STORE && ctx?.waitUntil){
      ctx.waitUntil((async()=>{
        try{
          const response=await this.fetch(new Request("https://flyradar-ksu.vidar-skoglund.workers.dev/vessels"),env,ctx);
          if(!response.ok)console.warn("Scheduled harbour AIS unavailable",response.status);
        }catch(error){console.warn("Scheduled harbour check failed",String(error?.message||error));}
      })());
    }
    // Police is independent of the aircraft source and only polls when opted in.
    // Every fifth minute, reuse the existing cached public feed and store only
    // thread identifiers for deduplication. No catch-up alerts after a gap.
    if(env.TRACK_STORE&&ctx?.waitUntil&&pushReady(env)&&new Date(controller.scheduledTime).getUTCMinutes()%5===0){
      ctx.waitUntil((async()=>{
        const stats={stage:"subscriptions",subscribers:0,events:0,attempted:0,accepted:0,failed:0};
        try{
          const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
          const response=await stub.fetch("https://track-store/subscriptions");
          if(!response.ok){stats.stage="subscriptions-unavailable";return;}
          const data=await response.json();
          const subscribers=(data.subscriptions||[]).filter(row=>row.categories.includes("police"));
          stats.subscribers=subscribers.length;
          if(!subscribers.length){stats.stage="no-opt-in";return;}
          stats.stage="source";
          const feed=await this.fetch(new Request("https://flyradar-ksu.vidar-skoglund.workers.dev/police"),env,ctx);
          if(!feed.ok){stats.stage="source-unavailable";stats.sourceStatus=feed.status;return;}
          const snapshot=await feed.json(),at=Date.parse(snapshot?.checked_at||"");
          if(!snapshot?.ok||snapshot.location_scope!=="Kristiansund kommune"||!Array.isArray(snapshot.incidents)||!Number.isFinite(at)||Date.now()-at>600000||at>Date.now()+60000){stats.stage="invalid-or-stale-source";return;}
          stats.stage="state";
          const state=await stub.fetch("https://track-store/police-push-state",{method:"POST",body:JSON.stringify({at,incidents:snapshot.incidents.map(({id,category,active,updated_at})=>({id,category,active,updated_at}))})});
          if(!state.ok){stats.stage="state-unavailable";return;}
          const {events}=await state.json();
          stats.events=events?.length||0;
          stats.stage="dispatch";
          for(const row of subscribers){
            for(const event of events||[]){
              if(stats.attempted>=20){stats.stage="batch-limit";return;}
              stats.attempted++;
              try{
                const status=await deliverPush(env,row.subscription,event.title,"Politiloggen · Kristiansund kommune. Se Kristiansund Live for offentlig melding.","ksu-police-"+event.key);
                if(status>=200&&status<300)stats.accepted++;else stats.failed++;
                if(status===404||status===410){
                  try{await stub.fetch("https://track-store/subscriptions?endpoint="+encodeURIComponent(row.subscription.endpoint),{method:"DELETE"});}catch{}
                  break;
                }
              }catch{stats.failed++;}
            }
          }
          stats.stage=stats.attempted?"dispatch-complete":"no-new-events";
        }catch(error){stats.stage="cycle-error";stats.errorName=safePushErrorName(error);}
        finally{console.log("Police push cycle",stats);}
      })());
    }
    // Stagger the remaining public source checks across separate cron minutes.
    // Only subscribed categories cause a source request; existing caches apply.
    const minute=new Date(controller.scheduledTime).getUTCMinutes();
    const due=LOCAL_PUSH_SOURCES.find(x=>minute%x.every===x.offset);
    if(due&&env.TRACK_STORE&&ctx?.waitUntil&&pushReady(env)){
      ctx.waitUntil((async()=>{
        const stats={category:due.category,stage:"subscriptions",subscribers:0,events:0,attempted:0,accepted:0,failed:0};
        try{
          const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
          const response=await stub.fetch("https://track-store/subscriptions");
          if(!response.ok){stats.stage="subscriptions-unavailable";return;}
          const data=await response.json();
          const subscribers=(data.subscriptions||[]).filter(row=>row.categories.includes(due.category));
          stats.subscribers=subscribers.length;
          if(!subscribers.length){stats.stage="no-opt-in";return;}
          stats.stage="source";
          const feed=await this.fetch(new Request("https://flyradar-ksu.vidar-skoglund.workers.dev"+due.path),env,ctx);
          if(!feed.ok){stats.stage="source-unavailable";stats.sourceStatus=feed.status;return;}
          const snapshot=localPushSnapshot(due.category,await feed.json(),Date.now(),(lat,lon)=>distanceNm(KSU.lat,KSU.lon,lat,lon));
          if(!snapshot){stats.stage="invalid-or-stale-source";return;}
          stats.stage="state";
          const state=await stub.fetch("https://track-store/local-push-state",{method:"POST",body:JSON.stringify({category:due.category,snapshot})});
          if(!state.ok){stats.stage="state-unavailable";return;}
          const {events}=await state.json();
          stats.events=events?.length||0;
          stats.stage="dispatch";
          const bodies={water:"Kristiansund kommune har publisert en vannmelding. Se kilden for gjeldende status.",roads:"Registrert i Statens vegvesens DATEX. Kontroller aktuell vegstatus.",weather:"Offentlig farevarsel fra MET for Kristiansund. Se varselet for detaljer.",lightning:"Lyn registrert innen 25 NM. Dette er en observasjon, ikke et offentlig farevarsel."};
          for(const row of subscribers){
            for(const event of events||[]){
              if(stats.attempted>=20){stats.stage="batch-limit";return;}
              stats.attempted++;
              try{
                const status=await deliverPush(env,row.subscription,event.title,bodies[due.category],"ksu-"+due.category+"-"+event.key);
                if(status>=200&&status<300)stats.accepted++;else stats.failed++;
                if(status===404||status===410){
                  try{await stub.fetch("https://track-store/subscriptions?endpoint="+encodeURIComponent(row.subscription.endpoint),{method:"DELETE"});}catch{}
                  break;
                }
              }catch{stats.failed++;}
            }
          }
          stats.stage=stats.attempted?"dispatch-complete":"no-new-events";
        }catch(error){stats.stage="cycle-error";stats.errorName=safePushErrorName(error);}
        finally{console.log("Local push cycle",stats);}
      })());
    }
    // Use the existing once-per-minute shared aircraft request, not a second poll.
    if(env.TRACK_STORE&&ctx?.waitUntil)ctx.waitUntil((async()=>{
      const stats={stage:"snapshot",sourceRows:0,eligible:0,within50:0,within25:0,events50:0,events25:0,subscribers:0,attempted:0,accepted:0,failed:0};
      try{
        const stub=env.TRACK_STORE.get(env.TRACK_STORE.idFromName("ksu"));
        const response=await stub.fetch("https://track-store/aircraft-shared");
        const shared=await response.json().catch(()=>null);
        stats.source=shared?.source_server??null;
        stats.proxyStatus=shared?.proxy_status??{};
        if(!response.ok){stats.stage="source-unavailable";stats.sourceStatus=response.status;return;}
        const at=Number(shared?.source_updated_at_ms??shared?.generated_at_ms);
        if(!shared?.ok||!Array.isArray(shared.ac)||!Number.isFinite(at)||Date.now()-at>120000){stats.stage="invalid-or-stale-snapshot";return;}
        stats.sourceRows=shared.ac.length;
        stats.snapshotAgeSec=Math.max(0,Math.round((Date.now()-at)/1000));
        const observations=shared.ac.flatMap(a=>{
          if(a.lat==null||a.lon==null||a.lat===""||a.lon===""||a.seen_pos==null)return [];
          const lat=Number(a.lat),lon=Number(a.lon),reportedAge=Number(a.seen_pos);
          const age=reportedAge+Math.max(0,(Date.now()-at)/1000);
          const key=keyFor(a);
          if(!/^[a-f0-9]{6}$/.test(key)||!Number.isFinite(lat)||!Number.isFinite(lon)||!Number.isFinite(reportedAge)||reportedAge<0||!Number.isFinite(age)||age>60)return [];
          const distance=distanceNm(KSU.lat,KSU.lon,lat,lon);
          return [{key,distance,label:aircraftLabel(a).slice(0,24),role:publicAircraftRole(a)}];
        });
        stats.eligible=observations.length;
        stats.within50=observations.filter(a=>a.distance<=50).length;
        stats.within25=observations.filter(a=>a.distance<=25).length;
        stats.stage="state";
        // A valid baseline is maintained even without subscribers.
        const state=await stub.fetch("https://track-store/aircraft-push-state",{method:"POST",body:JSON.stringify({at,observations})});
        if(!state.ok){stats.stage="state-unavailable";stats.stateStatus=state.status;return;}
        const {events}=await state.json();
        stats.events50=events?.filter(e=>e.category==="aircraft50").length||0;
        stats.events25=events?.filter(e=>e.category==="aircraft25").length||0;
        stats.roleEvents=events?.filter(e=>["rescue","ambulance"].includes(e.category)).length||0;
        if(!pushReady(env)){stats.stage="push-disabled";return;}
        if(!events?.length){stats.stage="no-new-events";return;}
        stats.stage="subscriptions";
        const subs=await stub.fetch("https://track-store/subscriptions");
        if(!subs.ok){stats.stage="subscriptions-unavailable";stats.subscriptionStatus=subs.status;return;}
        const {subscriptions}=await subs.json();
        stats.subscribers=(subscriptions||[]).length;
        stats.stage="dispatch";
        let sent=0;
        for(const row of subscriptions||[]){
          for(const event of selectAircraftPush(events,row.categories)){
            if(sent>=20){stats.stage="batch-limit";return;}
            sent++;
            stats.attempted++;
            const radius=event.category==="aircraft25"?25:50;
            try{
              const role=event.category==="rescue"||event.category==="ambulance";
              const status=role
                ? await deliverPush(env,row.subscription,event.category==="rescue"?"Redningsluftfartøy observert":"Luftambulanse observert","Registrert i regionen rundt Kristiansund. Ikke bekreftelse på et oppdrag.","ksu-"+event.category)
                : await deliverPush(env,row.subscription,"Fly innen "+radius+" NM",event.label+" · "+event.distance.toFixed(1)+" NM fra KSU","ksu-"+event.key+"-"+radius);
              if(status>=200&&status<300)stats.accepted++;else stats.failed++;
              if(status===404||status===410){
                try{await stub.fetch("https://track-store/subscriptions?endpoint="+encodeURIComponent(row.subscription.endpoint),{method:"DELETE"});}catch(error){console.warn("Expired push subscription cleanup failed",safePushErrorName(error));}
                break;
              }
            }catch(error){stats.failed++;console.warn("Aircraft push delivery failed",safePushErrorName(error));}
          }
        }
        stats.stage=stats.attempted?"dispatch-complete":"no-matching-subscriptions";
      }catch(error){stats.stage="cycle-error";stats.errorName=safePushErrorName(error);}
      finally{console.log("Aircraft push cycle",stats);}
    })());
  }
};
