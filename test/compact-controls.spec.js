const { test, expect } = require('@playwright/test');
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

test('compact navigation never overlaps playable board and reduced-motion drawer does not slide', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:390,height:844});
  await page.goto(baseURL);
  await page.locator('#username-input').fill('Compact QA');
  await page.locator('#btn-private-rooms').click();
  await page.locator('#btn-create-private').click();
  await page.locator('#btn-practice-bot').click();
  await expect(page.locator('.player-token')).toHaveCount(2);
  const back=page.getByRole('button',{name:'Back to lobby'});
  const inspect=page.getByRole('button',{name:'Inspect spaces'});
  for(const [width,height] of [[320,450],[320,568],[360,540],[390,640],[599,600],[600,600],[720,450],[800,600],[844,390],[1100,768]]){
    await page.setViewportSize({width,height});
    await expect(back).toBeInViewport({ratio:1});
    await expect(inspect).toBeInViewport({ratio:1});
    await expect.poll(()=>page.evaluate(()=>{
      const board=document.querySelector('.monopoly-board').getBoundingClientRect();
      const controls=[...document.querySelectorAll('.game-back-btn,.game-inspect-btn')];
      return controls.filter(el=>{
        const r=el.getBoundingClientRect();
        return r.width>0&&r.height>0&&r.x<board.right&&r.right>board.x&&r.y<board.bottom&&r.bottom>board.y;
      }).map(el=>el.textContent);
    }),{message:`Controls overlay board at ${width}×${height}`}).toEqual([]);
  }
  await page.setViewportSize({width:320,height:450});
  await page.locator('.board-tile[data-pos="1"]').click();
  await expect(page.locator('.prop-card')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.prop-card')).toHaveCount(0);
  const tab=page.locator('.game-page > .sidebar-tab-header [data-tab="chat"]');
  await tab.click();
  await expect(page.locator('.game-sidebar')).toHaveCSS('transition-duration','0s');
  await expect(page.locator('#chat-send-btn')).toBeInViewport({ratio:1});
  await page.keyboard.press('Escape');
  await expect(tab).toBeFocused();

  await page.setViewportSize({width:390,height:650});
  await tab.click();
  const input=page.locator('#chat-input');
  await input.fill('Draft during resize');
  await page.setViewportSize({width:390,height:620});
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Draft during resize');
  await expect(page.locator('#chat-send-btn')).toBeInViewport({ratio:1});
  await page.keyboard.press('Escape');
  await expect(tab).toBeFocused();
});
