const { test, expect } = require('@playwright/test');
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

async function startSolo(page) {
  await page.goto(baseURL);
  await page.locator('#username-input').fill('MotionTester');
  await page.locator('#btn-private-rooms').click();
  await page.locator('#btn-create-private').click();
  await page.locator('label[for="setting-solo-mode"]').click();
  await page.locator('#btn-start-game').click();
  await page.waitForURL(/#game\//);
  await expect(page.locator('.player-token')).toHaveCount(1);
  await expect(page.locator('.dice-roll-btn')).toBeEnabled();
  await page.evaluate(() => {
    window.motionTrace = { positions: [], event: null };
    const token = document.querySelector('.player-token');
    const observer = new MutationObserver(() => {
      const position = token.getAttribute('data-moving-position');
      if (position !== null) window.motionTrace.positions.push(Number(position));
    });
    observer.observe(token, { attributes: true, attributeFilter: ['data-moving-position'] });
    window.state.socket.once('dice-rolled', data => { window.motionTrace.event = data; });
  });
}

// A two-step roll exposes the real movement marker for only ~172ms.
// Observe in the browser before clicking instead of polling a transient DOM
// locator from the test process (whose polling can miss a whole short roll).
async function interruptDuringMotion(page, mode) {
  await page.evaluate(mode => {
    window.motionInterruption = { position: null, snapshot: null };
    const token = document.querySelector('.player-token');
    const observer = new MutationObserver(() => {
      const position = token.getAttribute('data-moving-position');
      if (position === null) return;
      observer.disconnect();
      window.motionInterruption.position = Number(position);
      const socket = window.state.socket;
      if (mode === 'disconnect') socket.disconnect();
      else {
        socket.once('game-state-update', data => {
          window.motionInterruption.snapshot = data.gameState || data;
        });
        socket.emit('get-game-state');
      }
    });
    observer.observe(token, { attributes: true, attributeFilter: ['data-moving-position'] });
  }, mode);
}

test('each authoritative roll traverses tiles and settles to the snapshot', async ({ page }) => {
  await startSolo(page);
  await page.locator('.dice-roll-btn').click();
  await expect.poll(() => page.evaluate(() => window.motionTrace.positions.length), { timeout: 6000 }).toBeGreaterThan(0);
  await expect(page.locator('.player-token[data-moving-position]')).toHaveCount(0, { timeout: 6000 });
  const trace = await page.evaluate(() => window.motionTrace);
  const total = trace.event.dice[0] + trace.event.dice[1];
  expect(trace.positions.slice(0, total)).toEqual(Array.from({ length: total }, (_, i) => i + 1));
  const authoritative = Object.values(trace.event.gameState.players).find(p => p.id === trace.event.playerId);
  const tileName = trace.event.gameState.board[authoritative.position].name;
  await expect(page.locator('.player-token')).toHaveAttribute('aria-label', new RegExp('token on ' + tileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  expect(await page.locator('.player-token').evaluate(el => el.getAnimations().length)).toBe(0);
});

test('disconnect during pawn playback cancels old motion; reconnect applies current snapshot', async ({ page }) => {
  await startSolo(page);
  await interruptDuringMotion(page, 'disconnect');
  await page.locator('.dice-roll-btn').click();
  await page.waitForFunction(() => window.motionInterruption.position !== null && !window.state.socket.connected, null, { timeout: 6000 });
  expect(await page.evaluate(() => window.motionInterruption.position)).toBeGreaterThan(0);
  await expect(page.locator('.player-token[data-moving-position]')).toHaveCount(0);
  await page.evaluate(() => window.state.socket.connect());
  await page.waitForFunction(() => window.state.socket.connected);
  await expect(page.locator('.player-token[data-moving-position]')).toHaveCount(0);
  await page.waitForTimeout(1700);
  const trace = await page.evaluate(() => window.motionTrace);
  const authoritative = Object.values(trace.event.gameState.players).find(p => p.id === trace.event.playerId);
  const finalName = trace.event.gameState.board[authoritative.position].name;
  expect(await page.locator('.player-token').getAttribute('aria-label')).toContain(finalName);
});

test('reduced motion snaps without an outstanding pawn or die animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startSolo(page);
  await page.locator('.dice-roll-btn').click();
  await expect(page.locator('.dice-result')).toContainText('Total:', { timeout: 2500 });
  await expect(page.locator('.player-token[data-moving-position]')).toHaveCount(0);
  expect(await page.locator('.die-cube').evaluateAll(nodes => nodes.every(node => !node.getAnimations().length))).toBeTruthy();
});

test('a fresh authoritative snapshot supersedes in-flight pawn playback without leaving a stale marker', async ({ page }) => {
  await startSolo(page);
  await interruptDuringMotion(page, 'snapshot');
  await page.locator('.dice-roll-btn').click();
  await page.waitForFunction(() => window.motionInterruption.snapshot !== null, null, { timeout: 6000 });
  const interruption = await page.evaluate(() => window.motionInterruption);
  expect(interruption.position).toBeGreaterThan(0);
  const latest = interruption.snapshot;
  await expect(page.locator('.player-token[data-moving-position]')).toHaveCount(0);
  const localPlayer = Object.values(latest.players).find(player => player.id === latest.currentPlayerId);
  await expect(page.locator('.player-token')).toHaveAccessibleName(new RegExp('token on ' + latest.board[localPlayer.position].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await page.waitForTimeout(1500);
  await expect(page.locator('.player-token[data-moving-position]')).toHaveCount(0);
});
