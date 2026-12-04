import {test,expect} from '@playwright/test';
test.use({serviceWorkers:'block',viewport:{width:1280,height:900}});

test('main map renders the power layer with synthetic upstream and preserves existing layer controls',async({page})=>{
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 let powerRequests=0;
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.hostname==='127.0.0.1'){
   if(url.pathname==='/app.js'){
    const response=await route.fetch();
    const body=(await response.text()).replace('const POWER_PILOT_ENABLED=false;','const POWER_PILOT_ENABLED=true;');
    return route.fulfill({response,body});
   }
   return route.continue();
  }
  if(url.hostname==='unpkg.com'&&url.pathname.startsWith('/leaflet@1.9.4/'))return route.continue();
  if(/^(?:[abc]\.)?tile\.openstreetmap\.org$/.test(url.hostname)&&route.request().resourceType()==='image')return route.continue();
  if(url.pathname==='/power-outages'){
   powerRequests++;
   return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{available:true,activeKnown:true,activeCount:0,partial:false,planned:[{from:'2026-12-07T08:00:00Z',to:'2026-12-07T11:00:00Z',description:'Fiktiv integrasjonstest',status:'planned',polygon:[[63.12,7.69],[63.13,7.73],[63.11,7.74]]}]}});
  }
  return route.abort();
 });
 await page.goto('http://127.0.0.1:8765/index.html',{waitUntil:'domcontentloaded'});
 await expect.poll(()=>page.evaluate(()=>window.KsuPowerHealth?.())).toBe('available');
 const power=page.locator('#map-layer-power');
 await expect(power).toBeEnabled();
 await expect(power).toBeChecked();
 await expect(page.locator('#power-overview-status')).toHaveText('Strøm · Mellom – 0 aktive meldt · 1 planlagt område');
 await page.locator('#power-overview-status').click();
 await expect(page.locator('#power-overview-list')).toContainText('Fiktiv integrasjonstest');
 const areas=page.locator('path[stroke="#f59e0b"]');
 await expect(areas).toHaveCount(1);
 await page.locator('.live-settings-link').click();
 await expect(page.locator('#map-settings-panel')).toBeVisible();
 await expect(page.locator('#map-layer-aircraft')).toBeChecked();
 await expect(page.locator('#map-layer-vessels')).toBeChecked();
 await power.uncheck();
 await expect(areas).toHaveCount(0);
 await power.check();
 await expect(areas).toHaveCount(1);
 await page.locator('#map-settings-panel .map-settings-done').click();
 await page.screenshot({path:'power-main-preview.png',fullPage:false});
 expect(powerRequests).toBe(1);
 expect(errors.filter(x=>/power|attachPowerLayer|startPowerPolling/i.test(x))).toEqual([]);
});
