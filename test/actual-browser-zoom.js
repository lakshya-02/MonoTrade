
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('@playwright/test');
// Optional real browser-zoom regression. Start the app first and run this script.
// Uses isolated bundled Chromium, not any personal browser profile.
const out=path.join(process.cwd(),'output','playwright-actual-zoom');
fs.mkdirSync(out,{recursive:true});
const url=process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const extension=path.join(out,'extension');
fs.mkdirSync(extension,{recursive:true});
fs.writeFileSync(path.join(extension,'manifest.json'),JSON.stringify({
  manifest_version:3,name:'MonoTrade isolated zoom check',version:'1.0',
  permissions:['tabs'],background:{service_worker:'worker.js'}
}));
fs.writeFileSync(path.join(extension,'worker.js'),'chrome.runtime.onInstalled.addListener(()=>{});');
(async()=>{
  const context=await chromium.launchPersistentContext(fs.mkdtempSync(path.join(out,'isolated-profile-')),{
    channel:'chromium',headless:true,viewport:null,
    args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--window-size=1440,900']
  });
  try {
    const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:15000});
    const page=await context.newPage();
    await page.goto(url);
    await page.locator('#username-input').fill('Real Zoom QA');
    await page.locator('#btn-practice').click();
    await page.locator('.dice-roll-btn').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('.dice-roll-btn')?.disabled===false);
    const dimensions=()=>page.evaluate(()=>({
      viewport:[innerWidth,innerHeight],client:[document.documentElement.clientWidth,document.documentElement.clientHeight],
      scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight],dpr:devicePixelRatio
    }));
    await worker.evaluate(async(base)=>{ const tab=(await chrome.tabs.query({})).find(t=>t.url?.startsWith(base+'/')); if (!tab) throw Error('Isolated local tab not found'); await chrome.tabs.setZoom(tab.id,1); },url);
    await page.waitForFunction(()=>innerWidth>1000);
    const before=await dimensions();
    for (const factor of [1.25,1.5,1.75,2]) {
      const zoom=await worker.evaluate(async({base,factor})=>{
        const tab=(await chrome.tabs.query({})).find(t=>t.url?.startsWith(base+'/'));
        if (!tab) throw Error('Isolated local tab not found');
        await chrome.tabs.setZoom(tab.id,factor);
        return await chrome.tabs.getZoom(tab.id);
      },{base:url,factor});
      await page.waitForFunction(({w,factor})=>Math.abs(innerWidth-w/factor)<=3,{w:before.viewport[0],factor});
      if (factor===2) await page.waitForFunction(()=>document.querySelectorAll('.game-center-area .sidebar-players .player-card').length===2);
      const after=await dimensions();
      const layout=await page.evaluate(()=>{
        const board=document.querySelector('.monopoly-board').getBoundingClientRect();
        const area=document.querySelector('.game-board-area').getBoundingClientRect();
        const button=document.querySelector('.dice-roll-btn').getBoundingClientRect();
        const roster=document.querySelectorAll('.game-center-area .sidebar-players .player-card').length;
        const footer=document.querySelector('.game-page > .sidebar-tab-header')?.getBoundingClientRect();
        const visibleBottom=Math.min(innerHeight,area.bottom,footer?.height>0?footer.top:innerHeight);
        const bottomTiles=[...document.querySelectorAll('.board-tile[data-edge="bottom"]')];
        return {board:[board.x,board.y,board.right,board.bottom],roll:[button.x,button.y,button.right,button.bottom],roster,
          viewport:[innerWidth,innerHeight],visibleBottom,bottomCount:bottomTiles.length,
          bottomVisible:bottomTiles.every(tile=>tile.getBoundingClientRect().bottom<=visibleBottom+1)};
      });
      console.log(JSON.stringify({zoom,before,after,layout},null,2));
      await page.screenshot({scale:'css',path:path.join(out,`actual-browser-${Math.round(factor*100)}-percent.png`)});
      if (Math.abs(zoom-factor)>.001 || after.scroll[0]>after.client[0]+1 || (factor===2&&layout.roster!==2) ||
          layout.board[2]-layout.board[0]<200 || layout.board[3]-layout.board[1]<200 ||
          layout.board[0]<-1 || layout.board[1]<-1 || layout.board[2]>layout.viewport[0]+1 || layout.board[3]>layout.visibleBottom+1 ||
          layout.bottomCount<9 || !layout.bottomVisible ||
          layout.roll[0]<0 || layout.roll[1]<0 || layout.roll[2]>layout.viewport[0] || layout.roll[3]>layout.viewport[1]) throw Error(`${factor*100}% layout or bottom-row clipping check failed`);
    }
    console.log('PASS: Chrome extension verified actual tab zoom 125–200%, reflow and bottom-row visibility');
  } finally { await context.close(); }
})().catch(err=>{console.error(err);process.exitCode=1});
