const { test, expect } = require('@playwright/test');
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const gameModule = url => /\/(?:src\/pages\/game\.js|assets\/game-[^/]+\.js)$/.test(url.pathname);

async function startPractice(page) {
  await page.goto(baseURL + '/#lobby');
  await page.locator('#username-input').fill('Cold route QA');
  await page.locator('#btn-practice').click();
  await page.waitForURL(/#game\//);
  return page.evaluate(() => location.hash.split('/')[1]);
}

async function savedToken(page, code) {
  return page.evaluate(room => JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens') || '{}')[room], code);
}

test('slow game import replaces the old lobby; Back preserves the seat and ignores a late module', async ({ browser }) => {
  test.setTimeout(45000);
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let requested = false;
  await page.route(gameModule, async route => { requested = true; await gate; await route.continue().catch(() => {}); });
  try {
    const room = await startPractice(page);
    await expect.poll(() => requested).toBe(true);
    const token = await savedToken(page, room);
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    await expect(page.locator('#game-route-loading')).toBeVisible();
    await expect(page.locator('#lobby-page')).toHaveCount(0);
    await expect(page.getByText('Opening your game')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reload and reconnect' })).toBeVisible({ timeout: 14000 });
    await page.getByRole('button', { name: 'Back to Lobby' }).click();
    await expect(page.locator('#btn-practice')).toBeVisible();
    expect(await savedToken(page, room)).toBe(token);
    release();
    await expect.poll(() => page.evaluate(() => Boolean(window.gameState))).toBe(true);
    await expect(page.locator('#btn-practice')).toBeVisible();
    await expect(page.locator('.monopoly-board')).toHaveCount(0);
    await page.goto(baseURL + '/#game/' + room);
    await expect(page.locator('.player-token')).toHaveCount(2, { timeout: 15000 });
    await expect(page.locator('.dice-roll-btn')).toBeEnabled();
  } finally {
    release();
    await context.close();
  }
});

test('failed game import offers a reload that preserves the authenticated practice seat', async ({ browser, browserName }) => {
  test.setTimeout(35000);
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  let block = true;
  await page.route(gameModule, route => block ? route.abort() : route.continue());
  try {
    const room = await startPractice(page);
    const token = await savedToken(page, room);
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    await expect(page.locator('#game-route-loading')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reload and reconnect' })).toBeVisible({ timeout: 14000 });
    block = false;
    await page.getByRole('button', { name: 'Reload and reconnect' }).click();
    if (browserName === 'webkit') {
      // Intercepted resource failures can stay cached across a WebKit reload.
      // Preserve the tab's credential and simulate a fresh browser cache.
      await expect.poll(() => savedToken(page, room)).toMatch(/^[A-Za-z0-9_-]{32}$/);
      const storage = await page.evaluate(() => ({ ...sessionStorage }));
      const fresh = await browser.newContext({ serviceWorkers: 'block' });
      try {
        await fresh.addInitScript(saved => Object.entries(saved).forEach(([k,v]) => sessionStorage.setItem(k,v)), storage);
        const restored = await fresh.newPage();
        await restored.goto(baseURL + '/#game/' + room);
        await expect(restored.locator('.player-token')).toHaveCount(2, { timeout: 15000 });
        await expect(restored.locator('.dice-roll-btn')).toBeEnabled();
        expect(await savedToken(restored, room)).toMatch(/^[A-Za-z0-9_-]{32}$/);
      } finally { await fresh.close(); }
    } else {
      await expect(page.locator('.player-token')).toHaveCount(2, { timeout: 15000 });
      await expect(page.locator('.dice-roll-btn')).toBeEnabled();
      expect(await savedToken(page, room)).toMatch(/^[A-Za-z0-9_-]{32}$/);
    }
  } finally {
    await context.close();
  }
});
