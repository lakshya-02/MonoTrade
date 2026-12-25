const {test,expect}=require('@playwright/test');
const baseURL=process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
test('three entry points, public listing and automatic start with two actual browsers',async({browser})=>{
  test.setTimeout(100000);
  const hostContext=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const guestContext=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  try{
    const host=await hostContext.newPage(), guest=await guestContext.newPage();
    await host.goto(baseURL);await guest.goto(baseURL);
    await expect(host.locator('.lobby-mode-grid button')).toHaveCount(3);
    await expect(host.getByRole('button',{name:'Quick Play'})).toHaveCount(0);
    await host.locator('#username-input').fill('Public Host QA');
    await host.locator('#btn-public-rooms').click();
    await expect(host.getByRole('heading',{name:'Find your table'})).toBeVisible();

    const room=(await host.locator('.lobby-room-code').innerText()).trim();
    await guest.locator('#username-input').fill('Public Guest QA');
    await guest.locator('#btn-public-rooms').click();

    await expect(host.locator('.room-roster')).toContainText('Public Guest QA');
    await expect(host.locator('#public-countdown')).toContainText('Starting');
    await Promise.all([host.waitForURL(/#game\//,{timeout:75000}),guest.waitForURL(/#game\//,{timeout:75000})]);
    await expect(host.locator('.player-token')).toHaveCount(2);
    await expect(guest.locator('.player-token')).toHaveCount(2);
  }finally{await hostContext.close();await guestContext.close();}
});
test('private creation and invite code are one submenu and home has no hidden quick-play action',async({page})=>{
  await page.setViewportSize({width:390,height:844});await page.goto(baseURL);
  await expect(page.locator('.lobby-mode-grid button')).toHaveCount(3);
  await expect(page.locator('#btn-create-private')).toHaveCount(0);
  await expect(page.locator('#room-code-input')).toHaveCount(0);
  await page.locator('#btn-private-rooms').click();
  await expect(page.getByRole('heading',{name:'Private room'})).toBeVisible();
  await expect(page.locator('#btn-create-private')).toBeVisible();
  await expect(page.locator('#room-code-input')).toBeVisible();
  await page.locator('#btn-back').click();
  await expect(page.locator('.lobby-mode-grid button')).toHaveCount(3);
});
test('ambient skyline respects reduced motion and recent events use italic typography',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(baseURL);
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);
  const center=page.locator('.board-center');
  await expect.poll(()=>center.evaluate(e=>getComputedStyle(e).backgroundImage)).toContain('/skyline.svg');
  expect(await center.evaluate(e=>getComputedStyle(e).backgroundImage)).not.toContain('#still');
  await expect(page.locator('.board-center-event > div').first()).toHaveCSS('font-style','italic');
  // Capture only the bottom river/boat area, not the changing game timer or text.
  const box=await center.boundingBox();
  const clip={x:Math.ceil(box.x+2),y:Math.ceil(box.y+box.height*.85),width:Math.floor(box.width-4),height:Math.floor(box.height*.15-3)};
  await page.waitForTimeout(800);
  const moving=await page.screenshot({clip});
  await expect.poll(async()=>!(await page.screenshot({clip})).equals(moving),{timeout:8000,intervals:[700,1200,1800]}).toBe(true);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect.poll(()=>center.evaluate(e=>getComputedStyle(e).backgroundImage)).toContain('skyline.svg#still');
  await page.waitForTimeout(500);
  const still=await page.screenshot({clip});
  await page.waitForTimeout(1400);
  expect((await page.screenshot({clip})).equals(still)).toBe(true);
});
