const { test, expect } = require('@playwright/test');

for (const pip of [false, true]) {
  test(`practice auction ${pip ? 'against Pip' : 'alone'} settles and restores the turn clock`, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      const now = Date.now;
      Date.now = () => now() + 120000;
    });
    await page.goto(process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173');
    await page.locator('#username-input').fill('PracticeQA');
    await page.locator('#btn-create-private').click();
    const settings = page.locator('#room-settings');
    await settings.waitFor();
    if (!(await settings.evaluate(el => el.open))) await settings.locator('summary').click();
    await page.locator('#setting-turn-timer').selectOption('30');
    if (!pip) await page.locator('label[for="setting-solo-mode"]').click();
    await page.locator(pip ? '#btn-practice-bot' : '#btn-start-game').click();
    const clock = page.locator('.timer-text');
    await expect(clock).toHaveText(/^(30|2\d)$/);

    // Play through non-property landings using the real server dice.
    const auction = page.locator('body:not(:has(.card-modal-overlay[open])) .prop-btn-danger').filter({ hasText: /^Auction$/ });
    const action = page.locator('.card-dismiss-hint:visible, body:not(:has(dialog[open])) :is(.dice-roll-btn, .dice-end-turn-btn):visible:enabled');
    while (true) {
      await action.or(auction).first().waitFor({ timeout: 15000 });
      if (await auction.isVisible()) break;
      await action.first().click({ timeout: 5000 });
    }
    await auction.click();
    await expect(clock).toHaveText('Ⅱ');
    await expect(page.locator('#auction-clock')).toHaveText(/[1-6]s left/);
    if (pip) await expect(page.locator('#auction-bidder-name')).toContainText('Pip');
    const position = await page.evaluate(() => window.gameState.auction.position);
    await page.locator('#auction-custom-input').fill('401');
    await page.locator('#auction-bid-btn').click();
    await expect(page.locator('#auction-modal-overlay')).toHaveCount(0);
    await expect(clock).toHaveText(/^(30|2\d)$/);
    expect(await page.evaluate(pos => {
      const state = window.gameState;
      return state.players.find(p => p.id === state.myPlayerId).properties.includes(pos);
    }, position)).toBe(true);
  });
}
