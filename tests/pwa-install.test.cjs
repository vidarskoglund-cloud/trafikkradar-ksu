const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../pwa-install.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function fixture({ua='Android',standalone=false,dismissed=false,touch=0}={}){
 const ids=['pwa-install-banner','pwa-install-section','pwa-install-button','pwa-install-suggest','pwa-install-dismiss','pwa-install-guide','map-settings-panel'];
 const nodes=Object.fromEntries(ids.map(id=>[id,{hidden:true,open:false,events:{},addEventListener(e,fn){this.events[e]=fn},showModal(){this.open=true},focus(){this.focused=true}}]));
 const events={},store=new Map(dismissed?[['ksu-install-suggestion-dismissed-v1','1']]:[]);
 const media={matches:standalone,addEventListener(e,fn){this.change=fn}};
 const window={matchMedia:()=>media,addEventListener(e,fn){events[e]=fn}};
 vm.runInNewContext(source,{window,document:{getElementById:id=>nodes[id]},navigator:{userAgent:ua,maxTouchPoints:touch},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}});
 return {nodes,events,store,media,click:id=>nodes[id].events.click()};
}
test('iPhone offers manual guide and permanent dismissal of suggestion',async()=>{
 const f=fixture({ua:'iPhone'});
 assert.equal(f.nodes['pwa-install-banner'].hidden,false);
 await f.click('pwa-install-suggest');
 assert.equal(f.nodes['map-settings-panel'].open,true);
 assert.equal(f.nodes['pwa-install-guide'].hidden,false);
 assert.match(f.nodes['pwa-install-guide'].textContent,/nettleseren.*Hjem-skjerm/);
 assert.doesNotMatch(f.nodes['pwa-install-guide'].textContent,/Safari/);
 assert.equal(f.nodes['pwa-install-guide'].focused,true);
 f.click('pwa-install-dismiss');
 assert.equal(f.nodes['pwa-install-banner'].hidden,true);
 assert.equal(f.nodes['pwa-install-section'].hidden,false);
 assert.equal(f.store.get('ksu-install-suggestion-dismissed-v1'),'1');
 assert.equal(fixture({ua:'iPhone',dismissed:true}).nodes['pwa-install-banner'].hidden,true);
});
test('Edge on iPhone uses the same browser-neutral instructions',async()=>{
 const f=fixture({ua:'Mozilla/5.0 (iPhone) EdgiOS/143.0'});
 await f.click('pwa-install-button');
 assert.match(f.nodes['pwa-install-guide'].textContent,/Del-menyen i nettleseren/);
 assert.match(f.nodes['pwa-install-guide'].textContent,/Vis mer/);
 assert.doesNotMatch(f.nodes['pwa-install-guide'].textContent,/Safari/);
});
test('Android invokes native installation only after explicit click',async()=>{
 const f=fixture();let calls=0,prevented=0;
 f.events.beforeinstallprompt({preventDefault(){prevented++},prompt:async()=>{calls++},userChoice:Promise.resolve({outcome:'accepted'})});
 assert.equal(prevented,1);assert.equal(calls,0);
 await f.click('pwa-install-button');
 assert.equal(calls,1);assert.equal(f.nodes['pwa-install-banner'].hidden,true);
 assert.equal(f.nodes['pwa-install-section'].hidden,true);
});
test('Android fallback, cancel, appinstalled and standalone mode',async()=>{
 const f=fixture();await f.click('pwa-install-button');
 assert.match(f.nodes['pwa-install-guide'].textContent,/Chrome/);
 const g=fixture();g.events.beforeinstallprompt({preventDefault(){},prompt:async()=>{},userChoice:Promise.resolve({outcome:'dismissed'})});
 await g.click('pwa-install-suggest');
 assert.equal(g.nodes['pwa-install-banner'].hidden,false);
 g.events.appinstalled();assert.equal(g.nodes['pwa-install-section'].hidden,true);
 assert.equal(fixture({standalone:true}).nodes['pwa-install-banner'].hidden,true);
 assert.equal(fixture({ua:'Macintosh',touch:5}).nodes['pwa-install-banner'].hidden,false);
 assert.equal(fixture({ua:'Windows'}).nodes['pwa-install-banner'].hidden,true);
});
test('install controls are unique and keep existing app identity',()=>{
 for(const id of ['pwa-install-banner','pwa-install-section','pwa-install-button','pwa-install-suggest','pwa-install-dismiss','pwa-install-guide'])assert.equal(html.split('id="'+id+'"').length,2,id);
 assert.match(html,/pwa-install\.js\?v=2/);
 const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'../manifest.webmanifest'),'utf8'));
 assert.equal(manifest.id,'./');assert.equal(manifest.start_url,'./');assert.equal(manifest.display,'standalone');
});
