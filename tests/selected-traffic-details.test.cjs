const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function fixture(){
 const a=app.indexOf('function vesselTypeCard(v){'),b=app.indexOf('let lastTypeCardIdentity=',a);
 assert.ok(a>=0&&b>a);
 const escape=x=>String(x??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 return new Function('escapeVesselText','vesselKind','sharedHarbourStay','sharedHarbourStayLabel','compactHarbourVessel','formatAisTime','compactStayMarkup','vesselMovementContext','vesselDimensionIllustration',app.slice(a,b)+';return vesselTypeCard')(escape,()=> 'Skip',v=>v.stay||null,()=> 'Opphold 20 min',v=>v.stationary===true,v=>v||'',()=>'<div data-compact-stay>Opphold</div>',()=>({detail:'Havneanløp ikke bekreftet'}),()=>'<svg></svg>');
}
test('moving vessel keeps name, speed, course and AIS age before technical disclosure',()=>{
 const card=fixture()({name:'Test <skip>',speed:8.7,course:70,mmsi:'123456789',msgtime:'kl. 10:20'});
 assert.match(card,/Test &lt;skip&gt;/);
 assert.match(card,/data-vessel-speed>8\.7 knop/);
 assert.match(card,/data-vessel-course>70°/);
 const details=card.indexOf('<details class="vessel-compact-details live-technical-details">');
 assert.ok(details>card.indexOf('data-moving-ais'));
 assert.ok(details<card.indexOf('MMSI: 123456789'));
 assert.match(card,/data-vessel-field="IMO" hidden/);
});
test('stationary vessel retains stay and timestamp; quay stay remains an estimate',()=>{
 const card=fixture()({name:'Test',stationary:true,stay:{kind:'quay'},msgtime:'kl. 10:20'});
 assert.match(card,/vessel-detail-stationary/);
 assert.match(card,/data-compact-stay/);
 assert.match(card,/data-stationary-ais/);
 assert.match(card,/Opphold 20 min \(AIS-estimat\)/);
 assert.doesNotMatch(card,/data-vessel-speed/);
});
test('aircraft route and movement remain visible and technical disclosure persists for the same object',()=>{
 const a=app.indexOf('const aircraftDetailsKey=planeKey(shown)'),b=app.indexOf('select(shown,false);',a);
 const section=app.slice(a,b);
 assert.ok(a>=0&&b>a);
 assert.ok(section.indexOf('class="movement-status')<section.indexOf('class="aircraft-metrics"'));
 assert.ok(section.indexOf('class="aircraft-metrics"')<section.indexOf('class="aircraft-technical-details'));
 assert.match(section,/dataset\.detailsKey===aircraftDetailsKey&&previousDetails\?\.open/);
 assert.match(section,/dataset\.detailsKey=aircraftDetailsKey/);
 assert.match(section,/focus\(\{preventScroll:true\}\)/);
 assert.match(app,/field\.hidden=value==null\|\|value===''\;/);
 assert.match(html,/\.live-technical-details summary:focus-visible/);
});

test('photos and secondary information are accessible but collapsed by default',()=>{
 const card=fixture()({name:'Angvik',speed:5.6,course:160});
 const details=card.indexOf('<details class="vessel-compact-details live-technical-details">');
 assert.ok(details>=0&&card.indexOf('id="vessel-photo-slot"')>details);
 assert.match(card,/Flere detaljer og bilde/);
 assert.match(app,/<details class="type-info aircraft-type-disclosure live-technical-details"><summary>Flytype og bilde/);
 assert.match(app,/Flere flytider/);
});

test('AIS freshness warns for old, missing and implausibly future observations',()=>{
 const a=app.indexOf('function vesselPositionStatus('),b=app.indexOf('let lastTypeCardIdentity=',a);
 assert.ok(a>=0&&b>a);
 const status=new Function('formatAisTime',app.slice(a,b)+';return vesselPositionStatus')(x=>x);
 const now=Date.parse('2026-12-03T13:20:00Z');
 assert.deepEqual(status('2026-12-03 13:19:00',now),{state:'fresh',text:'AIS-posisjon · 60 sek gammel'});
 assert.deepEqual(status('2026-12-03T13:17:00Z',now),{state:'old',text:'AIS-posisjon · 3 min gammel'});
 assert.equal(status(null,now).state,'unknown');
 assert.equal(status('2026-12-03T13:25:00Z',now).state,'unknown');
 assert.match(app,/aisNode\.dataset\.aisFreshness=status\.state/);
});
