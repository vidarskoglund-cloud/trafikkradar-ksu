const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {visiblePublicNotices,osloDate}=require('../map/public-defence-notices.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const notice={title:'Eksempel på offentlig kunngjøring',description:'Generell informasjon til publikum.',from:'2026-12-11',to:'2026-12-13',url:'https://www.forsvaret.no/eksempel'};
test('only current manually curated notices with an official HTTPS source are shown',()=>{
 assert.equal(visiblePublicNotices([notice],'2026-12-11').length,1);
 assert.equal(visiblePublicNotices([notice],'2026-12-13').length,1);
 assert.equal(visiblePublicNotices([notice],'2026-12-10').length,0);
 assert.equal(visiblePublicNotices([notice],'2026-12-14').length,0);
 assert.equal(visiblePublicNotices([{...notice,url:'https://example.com/notice'},{...notice,url:'http://www.forsvaret.no/eksempel'},{...notice,url:'https://www.forsvaret.no/'},{...notice,from:'invalid'}],'2026-12-12').length,0);
 assert.equal(osloDate(new Date('2026-12-10T23:30:00Z')),'2026-12-11');
});
test('public notices are local static content, not a live-position feed',()=>{
 const code=read('map/public-defence-notices.js'),html=read('index.html');
 assert.match(code,/const notices=Object\.freeze\(\[\]\)/);
 assert.doesNotMatch(code,/\bfetch\s*\(|setInterval\s*\(|flyTo\s*\(|sendPush\s*\(/);
 assert.match(html,/id="defence-public-overview"/);
 assert.match(html,/map\/public-defence-notices\.js\?v=1/);
});
test('AIS type 35 only has display styling and explicit source-qualified wording',()=>{
 const app=read('app.js'),html=read('index.html');
 assert.match(app,/type===35\?'military-report'/);
 assert.match(app,/if\(t===35\)return 'AIS-type: militær operasjon \(oppgitt type\)'/);
 assert.match(html,/\.vessel-wrap-military-report \.vessel-shape \.hull/);
});
