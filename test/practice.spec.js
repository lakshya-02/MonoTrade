const { test, expect } = require('@playwright/test');

for (const pip of [false, true]) {
  test(`practice auction ${pip ? 'against Pip' : 'alone'} settles and restores the turn clock`, async ({ page }) => {
    test.setTimeout(90000);
    const rollThrottleErrors = [];
    page.on('console', message => {
      if (/\[game:roll\].*(already being processed|Too many requests)/i.test(message.text())) rollThrottleErrors.push(message.text());
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      const now = Date.now;
      Date.now = () => now() + 120000;
    });
    await page.goto(process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173');
    await page.locator('#username-input').fill('PracticeQA');
    await page.locator('#btn-private-rooms').click();
    await page.locator('#btn-create-private').click();
    const settings = page.locator('#room-settings');
    await settings.waitFor();
    await page.locator('#setting-turn-timer [data-value="30"]').click();
    await expect(page.locator('#setting-turn-timer [data-value="30"]')).toHaveAttribute('aria-pressed','true');
    if (!pip) {
      await page.locator('label[for="setting-solo-mode"]').click();
      await expect(page.locator('#setting-solo-mode')).toBeChecked();
      await expect(page.locator('#btn-start-game')).toBeEnabled();
    }
    await page.locator(pip ? '#btn-practice-bot' : '#btn-start-game').click();
    const clock = page.locator('.timer-text');
    await expect(clock).toHaveText(/^(30|2\d)$/);

    // Play through non-property landings using the real server dice.
    const auction = page.locator('body:not(:has(.card-modal-overlay[open])) .prop-btn-danger').filter({ hasText: /^Auction$/ });
    const action = page.locator('.card-dismiss-hint:visible, body:not(:has(dialog[open])) :is(.dice-roll-btn, .dice-end-turn-btn):visible:enabled');
    // A solo turn can transition from End turn to Roll while WebKit is checking
    // the old element's actionability. Re-read the authoritative phase and
    // enabled controls after a timeout; only retry a genuinely superseded action.
    const readActionState = () => page.evaluate(() => {
      const state = window.gameState;
      const visible = el => el && !!el.getBoundingClientRect().width && !!el.getBoundingClientRect().height && getComputedStyle(el).visibility !== 'hidden';
      const dialogOpen = !!document.querySelector('dialog[open]');
      const candidates = ['.card-dismiss-hint', '.dice-roll-btn', '.dice-end-turn-btn'];
      return {
        phase: state.phase,
        turn: state.currentTurnPlayerId,
        pending: state.pendingAction?.type || null,
        positions: state.players.map(p => [p.id, p.position]),
        available: candidates.filter(selector => {
          const el = document.querySelector(selector);
          return visible(el) && !el.disabled && (selector === '.card-dismiss-hint' || !dialogOpen);
        })
      };
    });
    for (let attempts = 0; ; attempts++) {
      expect(attempts, 'Expected a buy-decision before the bounded practice loop ends').toBeLessThan(75);
      await action.or(auction).first().waitFor({ timeout: 15000 });
      if (await auction.isVisible()) break;
      const before = await readActionState();
      const selected = before.available[0];
      if (!selected) {
        await expect.poll(async () => (await auction.isVisible()) || (await readActionState()).available.length > 0).toBeTruthy();
        continue;
      }
      try {
        await page.locator(selected + ':visible:enabled').first().click({ timeout: 1500 });
      } catch (error) {
        if (error.name !== 'TimeoutError') throw error;
        const after = await readActionState();
        const progressed = JSON.stringify([before.phase, before.turn, before.pending, before.positions]) !== JSON.stringify([after.phase, after.turn, after.pending, after.positions]);
        // Pip can own the next turn with no human controls enabled yet.
        // The next bounded wait still requires a real action or buy decision.
        const superseded = !after.available.includes(selected);
        if (!progressed || !superseded) throw error;
      }
    }
    await auction.click();
    await expect(clock).toHaveText('Ⅱ');
    await expect(page.locator('#auction-clock')).toHaveText(/[1-6]s left/);
    if (pip) await expect(page.locator('#auction-bidder-name')).toContainText('Pip');
    const position = await page.evaluate(() => window.gameState.auction.position);
    await page.locator('#auction-custom-input').fill('401');
    await page.locator('#auction-bid-btn').click();
    await expect(page.locator('#auction-modal-overlay')).toHaveCount(0);
    // Doubles retain a normal roll window; otherwise the new room opens its
    // authoritative 15-second end-turn window without changing turn duration.
    await expect.poll(async () => page.evaluate(() => {
      const state = window.gameState;
      const seconds = Number(document.querySelector('.timer-text').textContent);
      if (state.phase === 'rolling') return state.endTurnReadyAt == null && seconds >= 25 && seconds <= 30;
      if (state.phase === 'end-turn') return state.endTurnReadyAt != null && seconds >= 10 && seconds <= 15;
      return false;
    })).toBe(true);
    expect(rollThrottleErrors).toEqual([]);
    expect(await page.evaluate(pos => {
      const state = window.gameState;
      return state.players.find(p => p.id === state.myPlayerId).properties.includes(pos);
    }, position)).toBe(true);
  });
}
