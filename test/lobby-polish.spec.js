const {test,expect}=require('@playwright/test');
const baseURL=process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

test('home presents distinct compact mode cards and separate rules guide',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto(baseURL);
  const modes=page.locator('.lobby-mode-card');
  await expect(modes).toHaveCount(3);
  await expect(page.locator('.lobby-emoji-btn')).toHaveCount(8);
  await expect(page.locator('.lobby-emoji-btn[data-token-name="Lime"]')).toBeVisible();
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

  await expect(page.getByRole('heading',{name:'Find your table'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Back to lobby'})).toBeVisible();
  await expect(page.locator('.lobby-room-code')).toBeInViewport();
  await expect(page.locator('.room-roster-heading')).toContainText('1 / 6');
  await expect(page.locator('.empty-seat')).toHaveCount(5);
  await expect(page.locator('.monopoly-board')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for (const [width, height] of [[1270, 625], [1024, 600]]) {
    await page.setViewportSize({ width, height });
    const card = await page.locator('#lobby-card').boundingBox();
    expect(card.width).toBeLessThanOrEqual(1140);
    expect(card.height).toBeLessThan(500);
    await expect(page.locator('#public-countdown')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#chat-send-btn')).toBeInViewport({ ratio: 1 });
    await expect.poll(() => page.locator('#lobby-page').evaluate(el =>
      [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]
    )).toEqual([0, 0]);
  }
  await page.getByRole('button',{name:'Back to lobby'}).click();
  await expect(page.locator('#btn-public-rooms')).toBeVisible();
});

test('silent cinematic lobby shows eight pawns and respects reduced motion', async ({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(baseURL);
  const video=page.locator('.lobby-scene');
  await expect(page.locator('.lobby-emoji-btn')).toHaveCount(8);
  await expect(video).toHaveClass(/ready/);
  await expect(video).toHaveJSProperty('muted',true);
  await expect(video).toHaveCSS('opacity','1');
  const glass=await page.locator('#lobby-card').evaluate(el=>getComputedStyle(el).backgroundColor);
  expect(glass).toMatch(/rgba\([^,]+,[^,]+,[^,]+,\s*0\.[0-8]\d*\)/);
  await expect(page.locator('.lobby-mode-grid button')).toHaveCount(3);
  await expect(page.locator('.lobby-tagline')).toHaveCSS('text-align','center');
  await expect(page.locator('.lobby-home-heading')).toHaveCSS('text-align','center');
  await expect(page.getByRole('button',{name:'Pause background video'})).toHaveCount(0);
  await page.locator('#username-input').fill('VideoQA');
  const initialVideo = await video.elementHandle();
  await page.locator('#btn-private-rooms').click();
  await expect(video).toHaveClass(/ready/);
  await expect(video).toHaveJSProperty('paused',false);
  await expect(video).toHaveCSS('opacity','1');
  expect(await video.evaluate((element, original)=>element===original,initialVideo)).toBe(true);
  const menuTime = await video.evaluate(element=>element.currentTime);
  await expect.poll(()=>video.evaluate(element=>element.currentTime)).not.toBe(menuTime);
  await page.locator('#btn-create-private').click();
  await expect(page.locator('.lobby-room-code')).toBeVisible();
  await expect(page.locator('.lobby-emoji-btn')).toHaveCount(8);
  await expect(video).toHaveClass(/ready/);
  await expect(video).toHaveJSProperty('paused',false);
  await expect(video).toHaveJSProperty('muted',true);
  await expect(video).toHaveCSS('opacity','1');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(video).toHaveJSProperty('paused',true);
  await expect(video).not.toHaveClass(/ready/);
});
test('eight pawns stay in two rows and a saved legacy pawn remains selectable',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('monopoly_emoji','slate'));
  await page.setViewportSize({width:1280,height:720});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(baseURL);
  const tokens=page.locator('.lobby-emoji-btn');
  const verifyGrid=async()=>{
    await expect(tokens).toHaveCount(8);
    await expect(tokens.locator('svg')).toHaveCount(8);
    await expect(tokens.filter({hasText:'Lime'})).toBeVisible();
    await expect(tokens.filter({hasText:'Slate'})).toHaveAttribute('aria-pressed','true');
    const layout=await tokens.evaluateAll(buttons=>({
      columns:new Set(buttons.map(b=>Math.round(b.getBoundingClientRect().left))).size,
      rows:new Set(buttons.map(b=>Math.round(b.getBoundingClientRect().top))).size
    }));
    expect(layout).toEqual({columns:4,rows:2});
  };
  await verifyGrid();
  await page.locator('#username-input').fill('Legacy Pawn QA');
  await page.locator('#btn-private-rooms').click();
  await verifyGrid();
  await page.locator('#btn-create-private').click();
  await expect(page.locator('.lobby-room-code')).toBeVisible();
  await verifyGrid();
  await page.locator('.lobby-emoji-btn[data-token-name="Lime"]').click();
  await expect(page.locator('.lobby-emoji-btn[data-token-name="Lime"]')).toHaveAttribute('aria-pressed','true');
});

test('compact private lobby chat and guest settings stay accessible and synchronized', async ({browser})=>{
  const hostContext=await browser.newContext({viewport:{width:1280,height:720},reducedMotion:'reduce'});
  const guestContext=await browser.newContext({viewport:{width:1024,height:560},reducedMotion:'reduce'});
  try {
    const host=await hostContext.newPage(),guest=await guestContext.newPage();
    await host.goto(baseURL);
    await host.locator('#username-input').fill('ChatHostQA');
    await host.locator('#btn-private-rooms').click();
    await host.locator('#btn-create-private').click();
    await expect(host.locator('.lobby-room-code')).toBeVisible();
    const code=(await host.locator('.lobby-room-code').textContent()).trim();
    await guest.goto(baseURL);
    await guest.locator('#username-input').fill('ChatGuestQA');
    await guest.locator('#btn-private-rooms').click();
    await guest.locator('#room-code-input').fill(code);
    await guest.locator('#btn-join-submit').click();
    await expect(guest.locator('.lobby-room-code')).toHaveText(code);
    await expect(host.locator('.room-roster-heading')).toContainText('2 /');
    const values=guest.locator('.room-setting-readonly');
    await expect(values).toHaveCount(6);
    await expect(guest.locator('#room-settings button')).toHaveCount(0);
    await expect(guest.locator('#setting-privacy')).toContainText('Private');
    await expect(guest.locator('#setting-capacity')).toContainText('6');
    await host.locator('#setting-starting-money [data-value="2500"]').click();
    await expect(guest.locator('#setting-starting-money')).toContainText('$2500');
    await host.locator('#setting-turn-timer [data-value="60"]').click();
    await expect(guest.locator('#setting-turn-timer')).toContainText('60s');
    await host.locator('#setting-capacity [data-value="4"]').click();
    await expect(guest.locator('#setting-capacity')).toContainText('4');
    await guest.locator('#btn-room-chat').click();
    const composer=guest.locator('#chat-input');
    await expect(composer).toBeFocused();
    await expect(composer).toBeInViewport();
    await composer.fill('Compact chat QA');
    await guest.locator('#chat-send-btn').click();
    await expect(host.locator('.chat-msg-text').filter({hasText:'Compact chat QA'})).toBeVisible();
    await guest.locator('#chat-recipient').selectOption(await guest.locator('#chat-recipient option').filter({hasText:'ChatHostQA'}).getAttribute('value'));
    await composer.fill('Private compact QA');
    await composer.press('Enter');
    await expect(host.locator('.chat-msg-private').filter({hasText:'Private compact QA'})).toBeVisible();
    await expect(guest.locator('.chat-msg-private').filter({hasText:'Private compact QA'}).locator('.chat-msg-private-indicator')).toContainText('ChatHostQA');
  } finally {await hostContext.close();await guestContext.close();}
});
