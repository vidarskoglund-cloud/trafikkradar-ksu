const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../vessel-photos.js'),'utf8');
const registry=fs.readFileSync(path.join(__dirname,'../local-vessels.js'),'utf8');
const cacheName=source.match(/const CACHE='([^']+)'/)[1];
const vessels=[
 {mmsi:'257398700',name:'KVIKK',file:'kvikk'},
 {mmsi:'257812000',imo:'9367011',name:'BB ORCA',file:'bb-orca'},
 {mmsi:'257037570',name:'AQUA KING',file:'aqua-king'},
 {mmsi:'259014530',imo:'9923683',name:'MULTI ELECTRIC',file:'multi-electric'},
 {mmsi:'257096170',imo:'9894911',name:'FROEY JUNIOR',file:'froy-junior'},
 {mmsi:'259047520',imo:'1061116',name:'TAREFJORD',file:'tarefjord'},
 {mmsi:'257066890',name:'VAAGOEY',file:'vaagoy'}
];

// Only the DOM operations used by the public photo functions are needed here.
// Connection follows parentage so removed image callbacks behave like a browser.
class Element{
 constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.parentNode=null;this.dataset={};this.hidden=false;this.className='';this.id='';}
 get isConnected(){return Boolean(this.root||this.parentNode?.isConnected);}
 append(...items){
  for(const item of items){
   if(item instanceof Element){item.remove();item.parentNode=this;}
   this.children.push(item);
  }
 }
 remove(){
  if(this.parentNode){const siblings=this.parentNode.children;const i=siblings.indexOf(this);if(i>=0)siblings.splice(i,1);this.parentNode=null;}
 }
 replaceChildren(...items){for(const child of this.children)if(child instanceof Element)child.parentNode=null;this.children=[];this.append(...items);}
 get textContent(){return this.children.map(c=>c instanceof Element?c.textContent:String(c)).join('');}
 set textContent(text){this.replaceChildren(String(text));}
 set innerHTML(text){this.textContent=String(text).replace(/<[^>]*>/g,'');}
 set src(value){this._src=value;this.connectedWhenSrcAssigned=this.isConnected;}
 get src(){return this._src;}
 querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
 querySelectorAll(selector){
  const matches=node=>selector[0]==='.'?node.className.split(/\s+/).includes(selector.slice(1)):
   selector[0]==='#'?node.id===selector.slice(1):node.tagName===selector.toUpperCase();
  const found=[];
  function walk(node){for(const child of node.children)if(child instanceof Element){if(matches(child))found.push(child);walk(child);}}
  walk(this);return found;
 }
}

function fixture({cached={},pages={}}={}){
 const body=new Element('body');body.root=true;
 const storage=new Map([[cacheName,JSON.stringify(cached)]]);
 const requests=[];
 const document={body,createElement:tag=>new Element(tag),getElementById:id=>body.querySelector('#'+id)};
 const context=vm.createContext({
  document,URLSearchParams,AbortSignal,console,
  localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
  fetch:async(url)=>{requests.push(url);return {ok:true,json:async()=>({query:{pages}})};}
 });
 context.window=context;
 vm.runInContext(registry,context);vm.runInContext(source,context);
 function popup(v){
  const popup=new Element('div'),host=new Element('div');host.className='vessel-popup-photo-slot';
  host.dataset.vesselPhotoKey=String(v.mmsi||v.name||'');host.textContent='Venter på bilde';
  popup.append(host);body.append(popup);return {popup,host};
 }
 function card(identity){
  document.getElementById('type-info')?.remove();
  const card=new Element('section');card.id='type-info';card.dataset.photoIdentity=identity;
  const slot=new Element('div');slot.id='vessel-photo-slot';
  const fallback=new Element('div');fallback.id='vessel-photo-fallback';fallback.textContent='Nøytral fartøysillustrasjon';
  const note=new Element('small');note.id='vessel-photo-note';note.textContent='Søker etter fartøyfoto';
  card.append(slot,fallback,note);body.append(card);return {card,slot,fallback,note};
 }
 return {context,requests,popup,card};
}

function cacheEntry(v,photo){
 return [[v.mmsi,v.imo||'',v.name.toUpperCase()].join(':'),{photo,until:Date.now()+3600000}];
}
function assertLocalCredit(node){
 assert.match(node.textContent,/Foto: Vidar Skoglund · Kristiansund Live/);
 assert.doesNotMatch(node.textContent,/Wikimedia|Commons|CC BY|undefined/);
}

test('all seven identities render their own photographs and attribution in popup and detail',async()=>{
 for(const v of vessels){
  const f=fixture(),p=f.popup(v),identity='vessel:'+v.mmsi,c=f.card(identity);
  await f.context.loadVesselPopupPhoto(v,p.popup);
  const popupImage=p.host.querySelector('img');
  assert.equal(popupImage?.src,'images/vessels/'+v.file+'.jpg');
  assert.equal(popupImage.connectedWhenSrcAssigned,true);
  assertLocalCredit(p.host);
  await f.context.loadSelectedVesselPhoto(v,identity);
  const image=c.slot.querySelector('img');
  assert.equal(image?.src,popupImage.src);
  assert.equal(image.connectedWhenSrcAssigned,true);
  assert.equal(image.parentNode.hidden,true);
  assert.equal(c.fallback.hidden,false);
  image.onload();
  assert.equal(image.parentNode.hidden,false);
  assert.equal(c.fallback.hidden,true);
  assertLocalCredit(c.slot);
  assert.doesNotMatch(c.note.textContent,/Commons|CC BY/);
  assert.equal(f.requests.length,0);
 }
});

test('local photos bypass cached misses and cached wrong photos without network requests',async()=>{
 const wrong={confirmedId:true,src:'https://upload.wikimedia.org/wrong.jpg',source:'https://commons.wikimedia.org/wiki/File:wrong.jpg',credit:'Wrong photographer',license:'CC BY 4.0'};
 for(const prior of [null,wrong]){
  const f=fixture({cached:Object.fromEntries(vessels.map(v=>cacheEntry(v,prior)))});
  for(const v of vessels){
   const p=f.popup(v);await f.context.loadVesselPopupPhoto(v,p.popup);
   assert.equal(p.host.querySelector('img')?.src,'images/vessels/'+v.file+'.jpg');
   assertLocalCredit(p.host);
  }
  assert.equal(f.requests.length,0);
 }
});

test('a namesake or conflicting MMSI, name or IMO never receives a local image',async()=>{
 const f=fixture();
 const mismatches=vessels.flatMap(v=>[
  {name:v.name}, {...v,mmsi:'999999999'}, {...v,name:'OTHER VESSEL'},
  ...(v.imo?[{...v,imo:'9999999'}]:[])
 ]);
 for(const v of mismatches){
  const p=f.popup(v),identity='vessel:'+(v.mmsi||v.name),c=f.card(identity);
  await f.context.loadVesselPopupPhoto(v,p.popup);
  await f.context.loadSelectedVesselPhoto(v,identity);
  assert.equal(p.host.querySelector('img'),null);
  assert.equal(c.slot.querySelector('img'),null);
  assert.equal(c.fallback.hidden,false);
  assert.equal(c.note.textContent,'Fartøysillustrasjon');
 }
 assert.ok(f.requests.length>0);
});

test('Angvik retains its verified Commons photograph, photographer and license if the local registry is unavailable',async()=>{
 const f=fixture(),v={mmsi:'257982900',name:'ANGVIK'},p=f.popup(v),c=f.card('vessel:257982900');
 delete f.context.KsuLocalVessels;
 await f.context.loadVesselPopupPhoto(v,p.popup);
 await f.context.loadSelectedVesselPhoto(v,'vessel:257982900');
 const image=c.slot.querySelector('img');image.onload();
 for(const node of [p.host,c.slot]){
  assert.match(node.querySelector('img').src,/commons\.wikimedia\.org/);
  assert.match(node.textContent,/Harald Oppedal/);
  assert.match(node.textContent,/CC BY-SA 3\.0/);
  assert.match(node.textContent,/Wikimedia Commons/);
 }
 assert.equal(f.requests.length,0);
});

test('ordinary verified Commons search results retain their source and license links',async()=>{
 const page={title:'File:MV_TEST_VESSEL_MMSI_257000001.jpg',imageinfo:[{
  thumburl:'https://upload.wikimedia.org/test-vessel.jpg',
  descriptionurl:'https://commons.wikimedia.org/wiki/File:MV_TEST_VESSEL_MMSI_257000001.jpg',
  extmetadata:{LicenseShortName:{value:'CC BY-SA 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/4.0/'},Artist:{value:'Commons photographer'}}
 }]};
 const f=fixture({pages:{one:page}}),v={mmsi:'257000001',name:'TEST VESSEL'},p=f.popup(v),c=f.card('vessel:257000001');
 await f.context.loadVesselPopupPhoto(v,p.popup);
 await f.context.loadSelectedVesselPhoto(v,'vessel:257000001');
 c.slot.querySelector('img').onload();
 assert.equal(f.requests.length,1);
 assert.match(p.host.textContent,/Commons photographer · CC BY-SA 4\.0 · Wikimedia Commons/);
 assert.match(c.slot.textContent,/Commons photographer · CC BY-SA 4\.0 · Wikimedia Commons/);
 assert.ok(c.slot.querySelectorAll('a').some(a=>a.href==='https://creativecommons.org/licenses/by-sa/4.0/'));
});

test('lookup completion cannot write into a changed or detached popup',async()=>{
 const f=fixture(),v=vessels[0],changed=f.popup(v),detached=f.popup(v);
 const a=f.context.loadVesselPopupPhoto(v,changed.popup);
 changed.host.dataset.vesselPhotoKey=vessels[1].mmsi;changed.host.textContent='Nytt fartøy';
 const b=f.context.loadVesselPopupPhoto(v,detached.popup);detached.popup.remove();
 await Promise.all([a,b]);
 assert.equal(changed.host.textContent,'Nytt fartøy');
 assert.equal(detached.host.textContent,'Venter på bilde');
 assert.equal(changed.host.querySelector('img'),null);
 assert.equal(detached.host.querySelector('img'),null);
});

test('an obsolete popup image error cannot erase its replacement, including the same identity',async()=>{
 const f=fixture(),v=vessels[0],p=f.popup(v);
 await f.context.loadVesselPopupPhoto(v,p.popup);
 const old=p.host.querySelector('img');
 await f.context.loadVesselPopupPhoto(v,p.popup);
 const current=p.host.querySelector('img');
 assert.notEqual(old,current);assert.equal(old.isConnected,false);
 old.onerror();
 assert.equal(p.host.querySelector('img'),current);assertLocalCredit(p.host);
 p.popup.remove();current.onerror();
 assert.equal(p.host.querySelector('img'),current);
});

test('selected detail lookup and old image callbacks cannot overwrite the current card',async()=>{
 const f=fixture(),a=vessels[0],b=vessels[1],ida='vessel:'+a.mmsi,idb='vessel:'+b.mmsi;
 f.card(ida);
 const pending=f.context.loadSelectedVesselPhoto(a,ida);
 const changed=f.card(idb);await pending;
 assert.equal(changed.slot.querySelector('img'),null);
 await f.context.loadSelectedVesselPhoto(b,idb);
 const old=changed.slot.querySelector('img');
 await f.context.loadSelectedVesselPhoto(b,idb);
 const current=changed.slot.querySelector('img');
 old.onload();old.onerror();
 assert.equal(changed.slot.querySelector('img'),current);
 assert.equal(current.parentNode.hidden,true);assert.equal(changed.fallback.hidden,false);
 current.onload();
 const children=changed.slot.children.slice();
 old.onload();old.onerror();
 assert.deepEqual(changed.slot.children,children);
 assert.equal(changed.fallback.hidden,true);assertLocalCredit(changed.slot);
});

test('failed local photos retain neutral detail fallback and a usable popup message',async()=>{
 const f=fixture(),v=vessels[0],p=f.popup(v),id='vessel:'+v.mmsi,c=f.card(id);
 await f.context.loadVesselPopupPhoto(v,p.popup);
 await f.context.loadSelectedVesselPhoto(v,id);
 p.host.querySelector('img').onerror();c.slot.querySelector('img').onerror();
 assert.equal(p.host.textContent,'Bilde kunne ikke lastes');
 assert.equal(c.slot.querySelector('img'),null);
 assert.equal(c.fallback.hidden,false);
 assert.equal(c.note.textContent,'Fartøysillustrasjon');
 assert.equal(f.requests.length,0);
});


test('Angvik prefers the new owner photograph over the previous Commons image',async()=>{
 const f=fixture(),v={mmsi:'257982900',name:'ANGVIK'},p=f.popup(v),c=f.card('vessel:257982900');
 await f.context.loadVesselPopupPhoto(v,p.popup);
 await f.context.loadSelectedVesselPhoto(v,'vessel:257982900');
 const img=c.slot.querySelector('img');img.onload();
 for(const node of [p.host,c.slot]){
  assert.equal(node.querySelector('img').src,'images/vessels/angvik.jpg');
  assertLocalCredit(node);
 }
 assert.equal(f.requests.length,0);
 for(const wrong of [{name:'ANGVIK'},{mmsi:'999999999',name:'ANGVIK'},{mmsi:'257982900',name:'OTHER'}]){
  const pp=f.popup(wrong);await f.context.loadVesselPopupPhoto(wrong,pp.popup);
  assert.notEqual(pp.host.querySelector('img')?.src,'images/vessels/angvik.jpg');
 }
});
