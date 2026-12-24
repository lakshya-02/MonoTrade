const {test,expect,devices}=require('@playwright/test');
const url=process.env.PLAYWRIGHT_BASE_URL||'http://localhost:5173';

const configs=[
 {name:'iPhone SE', landscape:{width:568,height:320}, portraitTablet:false},
 {name:'iPhone 13', landscape:{width:664,height:390}, portraitTablet:false},
 {name:'iPad Mini', landscape:{width:1024,height:768}, portraitTablet:true},
 {name:'iPad Pro 11', landscape:{width:1194,height:834}, portraitTablet:true}
];
for(const {name,landscape,portraitTablet} of configs){
 test(`${name} WebKit profile keeps names, board, footer and touch drawers usable`,async({browser,browserName})=>{
  test.skip(browserName!=='webkit','Safari-like WebKit device-profile check');
  const context=await browser.newContext({...devices[name],reducedMotion:'reduce'});
  const page=await context.newPage();
  try{
   await page.goto(url);
   await page.locator('#username-input').fill('PhoneQA');
   await page.locator('#btn-practice').tap();
   await expect(page.locator('.player-token')).toHaveCount(2);
   async function checkBoard(){
    await expect.poll(()=>page.evaluate(()=>{
     const board=document.querySelector('.monopoly-board').getBoundingClientRect();
     const area=document.querySelector('.game-board-area').getBoundingClientRect();
     const footer=document.querySelector('.game-page > .sidebar-tab-header')?.getBoundingClientRect();
     const limit=Math.min(innerHeight,area.bottom,footer?.height>0?footer.top:innerHeight);
     return board.width>200&&board.bottom<=limit+1&&board.x>=0&&board.right<=innerWidth+1&&
       [...document.querySelectorAll('.board-tile')].every(tile=>{
         const r=tile.getBoundingClientRect();
         const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
         return r.width>0&&r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=limit+1&&
           (hit?.closest('.board-tile')===tile || !!hit?.closest('.player-token'));
       })&&document.documentElement.scrollWidth===innerWidth;
    })).toBe(true);
   }
   async function checkActiveName(){
    const name=page.locator('.sidebar-players .player-card.is-turn .pc-name').filter({visible:true});
    await expect(name).toHaveText('PhoneQA');
    await expect.poll(()=>name.evaluate(el=>el.clientWidth>=40&&el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await expect(name).toBeInViewport();
    await expect(page.locator('.sidebar-players .player-card.is-turn .turn-badge').filter({visible:true})).toBeInViewport();
   }
   await checkBoard();
   if(portraitTablet) {
    await expect.poll(()=>page.evaluate(()=>document.querySelector('.monopoly-board').offsetWidth / innerWidth)).toBeGreaterThan(.94);
    await expect(page.locator('.game-center-area > .sidebar-players')).toBeInViewport({ratio:1});
    await checkActiveName();
   }
   await page.setViewportSize(landscape);
   await checkBoard();
   await checkActiveName();
   const nav=page.locator('.game-page > .sidebar-tab-header');
   if(await nav.isVisible()){
    await nav.locator('[data-tab="chat"]').tap();
    await expect(page.locator('#chat-input')).toBeInViewport({ratio:1});
    await page.locator('#chat-input').fill('Touch profile QA');
    await page.locator('#chat-send-btn').tap();
    await expect(page.getByText('Touch profile QA',{exact:true})).toBeVisible();
    await page.locator('.drawer-header button').tap();
   }
   await page.setViewportSize(devices[name].viewport);
   const inspect=page.getByRole('button',{name:'Inspect spaces'});
   if(await inspect.isVisible()){
    await inspect.tap();const sheet=page.getByRole('dialog',{name:'Inspect spaces'});
    await expect(sheet.locator('.board-inspector-card')).toHaveCount(40);
    await sheet.getByRole('button',{name:/Cusco/}).tap();
    await expect(page.locator('.prop-card')).toBeVisible();
    await page.locator('.prop-card').getByRole('button',{name:'Close'}).tap();
    await checkBoard();
   }
  }finally{await context.close();}
 });
}
