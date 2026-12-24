const {test,expect}=require('@playwright/test');
const url=process.env.PLAYWRIGHT_BASE_URL||'http://localhost:5173';
const sizes=[[1917,962],[1536,720],[1440,900],[1280,720],[1101,768]];
test('desktop waiting and active table use responsive 25/50/25 and 20/60/20 tracks without clipping',async({page})=>{
  await page.setViewportSize({width:1917,height:962});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(url);
  await page.locator('#username-input').fill('Table balance QA');
  await page.locator('#btn-private-rooms').click();
  await page.locator('#btn-create-private').click();
  await expect(page.locator('.room-left')).toBeVisible();
  async function check(leftSelector,centerSelector,rightSelector){
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height});
      await expect.poll(async()=>page.evaluate(([l,c,r])=>{
        const box=selector=>{const e=document.querySelector(selector);if(!e)return null;return e.getBoundingClientRect();};
        const left=box(l),center=box(c),right=box(r),board=box('.monopoly-board-wrapper');
        if(!left||!center||!right||!board)return false;
        const sum=left.width+center.width+right.width;
        const wide=innerWidth>=1600, ratios=wide?[.25,.50,.25]:[.20,.60,.20];
        return Math.abs(left.width/sum-ratios[0])<.018 &&
          Math.abs(center.width/sum-ratios[1])<.018 &&
          Math.abs(right.width/sum-ratios[2])<.018 &&
          left.left>=0 && right.right<=innerWidth+1 &&
          board.width>=Math.min(center.width,center.height)-16 &&
          board.left>=center.left-1 && board.right<=center.right+1 &&
          Math.abs(board.width-board.height)<3 && board.bottom<=innerHeight+1 &&
          Math.abs(board.left+board.width/2-(center.left+center.width/2))<4 &&
          document.documentElement.scrollWidth<=innerWidth;
      },[leftSelector,centerSelector,rightSelector]),{message:'Balanced table '+width+'x'+height}).toBe(true);
    }
  }
  await check('.room-left','.room-table .game-board-area','.lobby-card:has(.waiting-grid)');
  await page.locator('#btn-practice-bot').click();
  await expect(page.locator('.player-token')).toHaveCount(2);
  await expect(page.locator('.game-layout .player-card.is-turn')).toHaveCSS('background-color','rgb(33, 75, 85)');
  await expect(page.locator('.dice-roll-btn')).toHaveCSS('background-color','rgb(255, 136, 130)');
  await expect(page.locator('.dice-roll-btn')).toHaveCSS('color','rgb(16, 46, 56)');
  await check('.game-left-sidebar','.game-center-area','.game-sidebar');
});
