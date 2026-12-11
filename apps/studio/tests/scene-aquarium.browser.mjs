import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'vite';
import {chromium} from '../../../channels/birdesengor/web/node_modules/playwright-core/index.mjs';
import workshop from '../scene-workshop.cjs';
import {siteSceneSource} from '../scene-workshop-site.mjs';

const scratch = await mkdtemp(path.join(os.tmpdir(),'studio-aquarium-'));
const service = new workshop.SceneWorkshop({userDataDir:scratch,site:siteSceneSource(),runner:{}});
const server = await createServer({root:path.resolve(import.meta.dirname,'..'),logLevel:'error',
  server:{host:'127.0.0.1',port:0,strictPort:true}});
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:'+server.httpServer.address().port;
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH ??
    '/home/raistlin/.claude-server-commander/puppeteer-cache/chrome/linux-155.0.8059.39/chrome-linux64/chrome',
    args:['--no-sandbox','--disable-dev-shm-usage']});
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  // Use the same Studio template, controller and save/load service as the desktop window.
  await page.route(origin+'/room-test',r=>r.fulfill({contentType:'text/html',body:'<div class="scene-editor-root" data-panel="library"></div>'}));
  await page.goto(origin+'/room-test');
  const load = await service.load();
  await page.evaluate(async packet=>{
    const {sceneTemplate}=await import('/src/scene-workspace/template.mjs');
    const {mountSceneEditor}=await import('/src/scene-workspace/scene-editor.mjs');
    await import('/src/scene-workspace/editor.css');
    const host=document.querySelector('.scene-editor-root');
    host.innerHTML=sceneTemplate;
    window.testWorkshop=mountSceneEditor(host);
    window.testWorkshop.load(packet);
  },load);
  const tank=page.locator('#scene-room-details .ceiling-aquarium');
  await tank.waitFor();
  await page.locator('#open-background').click();
  await page.locator('#aquarium-reset').click();
  await tank.waitFor();
  await page.locator('#aquarium-enabled').uncheck();
  assert.equal(await tank.isVisible(),false);
  assert.equal(await page.locator('.room-pelt-edge').count(),0);
  assert.equal(await page.locator('#scene-photo').isVisible(),true);
  await page.locator('#aquarium-enabled').check();
  const glide=tank.locator('[data-species="mantle"] > animateTransform[type="translate"]').first();
  const travel=await glide.getAttribute('values');
  await page.locator('#aquarium-speed').fill('1.25');
  await page.locator('#aquarium-speed').press('Tab');
  await page.locator('#aquarium-intensity').fill('0.55');
  await page.locator('#aquarium-intensity').press('Tab');
  assert.equal(await glide.getAttribute('dur'),'27.2s');
  assert.notEqual(await glide.getAttribute('values'),travel);
  const values={mantleSpeed:1.1,mantleSize:.9,coilSpeed:.8,coilSize:1.1,veilSpeed:.75,veilSize:1.05,light:0,particles:0,depth:0,body:0};
  for(const [key,value] of Object.entries(values)){
    const control=page.locator('#aquarium-'+key);
    await control.fill(String(value));await control.press('Tab');
  }
  assert.ok(Math.abs(parseFloat(await glide.getAttribute('dur'))-34/1.25/1.1)<.001);
  assert.equal(await tank.locator('[data-size="mantle"]').getAttribute('transform'),'scale(0.9)');
  assert.deepEqual(await tank.locator('[data-size="coil"]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('transform'))),['scale(1.1)','scale(1.1)']);
  assert.ok((await tank.locator('.aquarium-surface-light animate[attributeName="opacity"]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('values')))).every(v=>v.split(';').every(n=>Number(n)===0)));
  assert.ok((await tank.locator('.aquarium-particles animate[attributeName="opacity"]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('values')))).every(v=>v==='0;0;0;0'));
  const bubbleSettings={bubblesEnabled:false,bubbleIntensity:.4,bubbleFrequency:1.5,bubbleDistance:58,bubbleSize:1.45};
  const bubbleLayer=tank.locator('.aquarium-bubbles');
  assert.equal(await bubbleLayer.locator('[data-bubble-source]').count(),4);
  assert.equal(await bubbleLayer.locator('.aquarium-bubble').count(),16);
  await page.locator('#aquarium-bubblesEnabled').uncheck();
  assert.equal(await bubbleLayer.isVisible(),false);
  await page.locator('#aquarium-bubblesEnabled').check();
  await page.locator('#aquarium-bubbleIntensity').fill('0');
  await page.locator('#aquarium-bubbleIntensity').press('Tab');
  assert.equal(await bubbleLayer.isVisible(),false);
  for(const [key,value] of Object.entries(bubbleSettings).filter(([key])=>key!=='bubblesEnabled')){
    const control=page.locator('#aquarium-'+key);
    await control.fill(String(value));await control.press('Tab');
  }
  assert.equal(await bubbleLayer.isVisible(),true);
  const bubbleTravel=await bubbleLayer.locator('animateTransform[type="translate"]').first().getAttribute('values');
  const bubbleScale=await bubbleLayer.locator('animateTransform[type="scale"]').first().getAttribute('values');
  assert.ok(bubbleTravel.split(';').length>20);
  assert.ok(parseFloat(bubbleScale.split(';')[2])>1);

  assert.ok(Math.abs(parseFloat(await bubbleLayer.locator('animateTransform[type="translate"]').first().getAttribute('dur'))-72/1.25/1.5)<.001);
  await page.locator('#aquarium-bubblesEnabled').uncheck();
  assert.equal(await bubbleLayer.isVisible(),false);
  const counts={mantleCount:2,coilCount:4,veilCount:2};
  for(const [key,value] of Object.entries(counts)){
    const control=page.locator('#aquarium-'+key);
    await control.fill(String(value));await control.press('Tab');
  }
  await tank.waitFor();
  assert.equal(await tank.locator('.aquarium-swimmer').count(),8);
  assert.equal(await tank.locator('[data-species="mantle"]').count(),2);
  assert.equal(await tank.locator('[data-species="coil"]').count(),4);
  assert.equal(await tank.locator('[data-species="veil"]').count(),2);
  assert.ok((await tank.locator('[data-species="mantle"] > animateTransform[type="translate"]').evaluateAll(nodes=>nodes.map(n=>parseFloat(n.getAttribute('begin'))))).some(n=>n<0));
  for(const key of Object.keys(counts)){
    await page.locator('#aquarium-'+key).fill('0');
    await page.locator('#aquarium-'+key).press('Tab');
  }
  await tank.waitFor();
  assert.equal(await tank.locator('.aquarium-swimmer').count(),0);
  assert.equal(await tank.locator('.aquarium-surface-light').count(),1);
  for(const [key,value] of Object.entries(counts)){
    await page.locator('#aquarium-'+key).fill(String(value));
    await page.locator('#aquarium-'+key).press('Tab');
  }
  await tank.waitFor();
  assert.equal(await tank.locator('.aquarium-swimmer').count(),8);

  await page.locator('#aquarium-coilCount').fill('0');
  await page.locator('#aquarium-coilCount').press('Tab');
  await tank.waitFor();
  assert.equal(await tank.locator('[data-species="coil"]').count(),0);
  counts.coilCount=0;
  await page.locator('#play').click();
  assert.ok(await tank.locator('svg').evaluate(svg=>svg.animationsPaused()));
  const draft=await page.evaluate(()=>window.testWorkshop.snapshot());
  await service.save({...draft,expectedSourceHash:load.sourceHash});
  const reopened=await service.load();
  assert.equal(reopened.origin,'draft');
  assert.deepEqual(reopened.presentation.aquarium,{enabled:true,speed:1.25,intensity:.55,...values,...counts,...bubbleSettings});
  await page.evaluate(packet=>window.testWorkshop.load(packet),reopened);
  await tank.waitFor();
  assert.ok(Math.abs(parseFloat(await glide.getAttribute('dur'))-34/1.25/1.1)<.001);
  await page.locator('#open-background').click();
  await page.locator('#aquarium-reset').click();
  await tank.waitFor();
  assert.equal(await tank.locator('.aquarium-swimmer').count(),4);
  assert.equal(await glide.getAttribute('dur'),'34s');
  assert.equal(await bubbleLayer.isVisible(),true);
  assert.deepEqual((await page.evaluate(()=>window.testWorkshop.snapshot())).presentation.aquarium,{enabled:true,speed:1,intensity:1});
  assert.deepEqual(errors,[]);
  console.log('PASS Studio room preview, all tuning controls and reset, pause, isolated draft save and reopen');
} finally {
  await browser?.close();
  await server.close();
  await rm(scratch,{recursive:true,force:true});
}
