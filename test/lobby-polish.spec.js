const {test,expect}=require('@playwright/test');
const baseURL=process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

test('home presents distinct compact mode cards and separate rules guide',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto(baseURL);
  const modes=page.locator('.lobby-mode-card');
  await expect(modes).toHaveCount(3);
  await expect(page.locator('.lobby-emoji-btn')).toHaveCount(12);
  await expect(page.locator('#btn-public-rooms')).toHaveAccessibleName('Public Rooms');
  await expect(page.locator('#btn-private-rooms')).toHaveAccessibleName('Private Room');
  await expect(page.locator('#btn-practice')).toHaveAccessibleName('Practice vs Pip');
  await expect(page.locator('#btn-quick-play')).toHaveCount(0);
  await page.locator('#btn-how').click();
  const guide=page.getByRole('dialog',{name:'Rules & instructions'});
  await expect(guide).toBeVisible();
  await expect(guide).toContainText('Jail');
  await expect(guide).toContainText('auction');
  await expect(guide.locator('.rules-step')).toHaveCount(6);
  await page.keyboard.press('Escape');
  await expect(guide).not.toBeVisible();
  await expect(page.locator('#btn-how')).toBeFocused();
  await page.setViewportSize({width:360,height:640});
  await expect(page.locator('#btn-public-rooms')).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('public waiting room left panel stays compact with visible roster and back',async({page})=>{
  await page.setViewportSize({width:1536,height:720});
  await page.goto(baseURL);
  await page.locator('#username-input').fill('LayoutQA');
  await page.locator('#btn-public-rooms').click();
  await page.locator('#btn-create-public').click();
  const left=page.locator('.room-left');
  await expect(left).toBeVisible();
  await expect(page.getByRole('button',{name:'Back to lobby'})).toBeVisible();
  await expect(page.locator('.room-roster h3')).toContainText('Players');
  const leftBox = await left.boundingBox();
  const rightBox = await page.locator('.lobby-card:has(.waiting-grid)').boundingBox();
  expect(leftBox.x).toBeLessThanOrEqual(16);
  expect(1536 - (rightBox.x + rightBox.width)).toBeLessThanOrEqual(16);
  expect(leftBox.width).toBeGreaterThanOrEqual(218);
  const board=await page.locator('.monopoly-board-wrapper').boundingBox();
  expect(board.width).toBeGreaterThan(600);
  expect(Math.abs(board.width-board.height)).toBeLessThan(3);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'Back to lobby'}).click();
  await expect(page.locator('#btn-public-rooms')).toBeVisible();
});

test('silent cinematic lobby restores all pawn colors and respects reduced motion', async ({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(baseURL);
  const video=page.locator('.lobby-scene');
  await expect(page.locator('.lobby-emoji-btn')).toHaveCount(12);
  await expect(video).toHaveClass(/ready/);
  await expect(video).toHaveJSProperty('muted',true);
  await expect(video).toHaveCSS('opacity','1');
  await expect(page.getByRole('button',{name:'Pause background video'})).toHaveCount(0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(video).toHaveJSProperty('paused',true);
  await page.locator('#username-input').fill('VideoQA');
  await page.locator('#btn-private-rooms').click();
  await page.locator('#btn-create-private').click();
  await expect(page.locator('.lobby-emoji-btn')).toHaveCount(12);
  await expect(video).toHaveJSProperty('paused',true);
});