const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const evidenceDir = path.join(process.cwd(), 'output', 'playwright');
const targetSizes = [
  [1920, 1080],
  [1600, 900],
  [1440, 900],
  [1366, 768],
  [1280, 720],
  [1024, 768],
];

fs.mkdirSync(evidenceDir, { recursive: true });

function watchErrors(page) {
  const errors = [];
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', error => errors.push(error.message));
  return errors;
}

async function startSoloGame(page, name = `QA${Date.now().toString().slice(-5)}`) {
  await page.goto(baseURL, { waitUntil: 'networkidle' });
  await page.locator('#username-input').fill(name);
  await page.locator('#btn-create-private').click();
  await page.locator('#setting-solo-mode').waitFor({ state: 'attached' });
  await page.locator('label[for="setting-solo-mode"]').click();
  await expect(page.locator('#setting-solo-mode')).toBeChecked();
  await expect(page.locator('#btn-start-game')).toBeEnabled();
  await page.locator('#btn-start-game').click();
  await page.waitForURL(/#game\//);
  await page.locator('.monopoly-board').waitFor({ state: 'visible' });
  await page.waitForTimeout(500);
}

async function closeOptionalDecision(page) {
  const propertyCard = page.locator('.prop-card');
  if (await propertyCard.count()) {
    const auction = propertyCard.locator('.prop-btn-danger');
    if (await auction.count() && await auction.isVisible()) await auction.click();
  }
  const cardButton = page.locator('.card-dismiss-hint');
  if (await cardButton.count() && await cardButton.isVisible()) await cardButton.click();
}

test.describe('Monotrade gameplay UI', () => {
  test('board camera stays framed at every target resolution', async ({ page }) => {
    const errors = watchErrors(page);
    await startSoloGame(page);

    for (const [width, height] of targetSizes) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.body.classList.remove('game-sidebar-open'));
      await page.waitForTimeout(160);

      const layout = await page.evaluate(() => {
        const board = document.querySelector('.monopoly-board');
        const visual = board.getBoundingClientRect();
        const tiles = [...document.querySelectorAll('.board-tile')];
        const sidebar = document.querySelector('.game-sidebar');
        const controls = document.querySelector('.board-camera-controls').getBoundingClientRect();
        return {
          layoutWidth: board.offsetWidth,
          layoutHeight: board.offsetHeight,
          visual: { left: visual.left, top: visual.top, right: visual.right, bottom: visual.bottom },
          bottomVisible: tiles
            .filter(tile => tile.dataset.edge === 'bottom')
            .every(tile => tile.getBoundingClientRect().bottom <= innerHeight + 1),
          textOverflow: tiles.filter(tile => {
            const text = tile.querySelector('.tile-name');
            return text && (text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1);
          }).length,
          horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
          sidebarVisible: getComputedStyle(sidebar).visibility !== 'hidden'
            && sidebar.getBoundingClientRect().left < innerWidth,
          resetVisible: Boolean(document.querySelector('#btn-zoom-reset')?.offsetParent),
          controlsOverlapBoard: !(
            controls.right <= visual.left
            || controls.left >= visual.right
            || controls.bottom <= visual.top
            || controls.top >= visual.bottom
          ),
        };
      });

      expect(Math.abs(layout.layoutWidth - layout.layoutHeight)).toBeLessThanOrEqual(1);
      expect(layout.layoutWidth).toBeGreaterThan(500);
      expect(layout.visual.left).toBeGreaterThanOrEqual(-1);
      expect(layout.visual.top).toBeGreaterThanOrEqual(-1);
      expect(layout.visual.right).toBeLessThanOrEqual(width + 1);
      expect(layout.visual.bottom).toBeLessThanOrEqual(height + 1);
      expect(layout.bottomVisible).toBe(true);
      expect(layout.textOverflow).toBe(0);
      expect(layout.horizontalOverflow).toBe(false);
      expect(layout.resetVisible).toBe(true);
      expect(layout.controlsOverlapBoard).toBe(false);
      expect(layout.sidebarVisible).toBe(width > 1100);

      await page.screenshot({ path: path.join(evidenceDir, `e2e-game-${width}x${height}.png`) });
    }

    expect(errors).toEqual([]);
  });

  test('camera drag, reset, and confirmed roll are deterministic', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await startSoloGame(page);

    const initialRotation = await page.locator('.monopoly-board-wrapper')
      .evaluate(element => element.style.getPropertyValue('--board-rotation'));
    await page.mouse.move(430, 250);
    await page.mouse.down();
    await page.mouse.move(530, 290, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(350);
    const draggedRotation = await page.locator('.monopoly-board-wrapper')
      .evaluate(element => element.style.getPropertyValue('--board-rotation'));
    expect(draggedRotation).not.toBe(initialRotation);

    await page.locator('#btn-zoom-reset').click();
    await page.waitForTimeout(450);
    const resetRotation = parseFloat(await page.locator('.monopoly-board-wrapper')
      .evaluate(element => element.style.getPropertyValue('--board-rotation')));
    expect(Math.abs(resetRotation)).toBeLessThan(0.2);

    await page.evaluate(() => {
      window.__rollEmitCount = 0;
      const socket = window.state.socket;
      const originalEmit = socket.emit.bind(socket);
      socket.emit = function emit(event, ...args) {
        if (event === 'roll-dice') window.__rollEmitCount += 1;
        return originalEmit(event, ...args);
      };
    });

    await page.locator('.dice-roll-btn').dblclick({ delay: 20 });
    await expect(page.locator('.game-board-area')).toHaveClass(/is-camera-locked/);
    await expect(page.locator('.dice-result')).toContainText('Total:', { timeout: 6000 });
    await page.waitForFunction(() => !document.querySelector('.game-board-area').classList.contains('is-camera-locked'));

    expect(await page.evaluate(() => window.__rollEmitCount)).toBe(1);
    expect(await page.locator('.player-token').count()).toBe(1);
    expect(await page.locator('.prop-overlay').count()).toBeLessThanOrEqual(1);
    const visibleContextActions = await page.locator('.dice-area button').evaluateAll(buttons =>
      buttons.filter(button => button.offsetParent).length,
    );
    expect(visibleContextActions).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });

  test('card modal, edge deed, and mobile drawer remain usable', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 1024, height: 600 });
    await startSoloGame(page);

    await page.evaluate(async () => {
      const modal = await import('/src/components/cardModal.js');
      modal.showCardDrawModal(
        'community-chest',
        'Receive consultancy fee. Collect $25. The complete message remains readable.',
      );
    });
    await page.waitForTimeout(700);

    const card = await page.locator('.card-3d-container').boundingBox();
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(1024);
    expect(card.y + card.height).toBeLessThanOrEqual(600);
    await page.locator('.card-dismiss-hint').click();
    await expect(page.locator('.card-modal-overlay')).toHaveCount(0);

    await page.locator('.board-tile[data-pos="39"]').click();
    const deed = await page.locator('.prop-card').boundingBox();
    expect(deed.x).toBeGreaterThanOrEqual(0);
    expect(deed.y).toBeGreaterThanOrEqual(0);
    expect(deed.x + deed.width).toBeLessThanOrEqual(1024);
    expect(deed.y + deed.height).toBeLessThanOrEqual(600);
    await page.keyboard.press('Escape');

    await page.locator('.game-sidebar-toggle').click();
    await expect(page.locator('.game-sidebar')).toBeVisible();
    await expect(page.locator('#chat-input')).toBeVisible();
    await expect(page.locator('.chat-send-btn')).toBeVisible();
    await page.screenshot({ path: path.join(evidenceDir, 'e2e-drawer-1024x600.png') });
    expect(errors).toEqual([]);
  });

  test('disconnect disables Roll and reconnect restores authoritative phase', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await startSoloGame(page);

    await page.evaluate(() => window.state.socket.disconnect());
    await expect(page.locator('.dice-roll-btn')).toBeDisabled();
    await expect(page.locator('.dice-availability')).toContainText('Reconnecting');

    await page.evaluate(() => window.state.socket.connect());
    await page.waitForFunction(() => window.state.socket.connected);
    await page.waitForTimeout(800);
    await expect(page.locator('.topbar-player-name')).not.toHaveText('Synchronizing');
    expect(errors).toEqual([]);
  });

  test('two players keep distinct tokens and colours through refresh', async ({ browser }) => {
    const hostContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const guestContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    const hostErrors = watchErrors(host);
    const guestErrors = watchErrors(guest);

    await host.goto(baseURL, { waitUntil: 'networkidle' });
    await host.locator('#username-input').fill('HostQA');
    await host.locator('#btn-create-private').click();
    const roomCode = (await host.locator('.lobby-room-code').textContent()).trim();

    await guest.goto(`${baseURL}/#lobby/${roomCode}`, { waitUntil: 'networkidle' });
    await guest.locator('#username-input').fill('GuestQA');
    await guest.locator('#btn-join-submit').click();
    await guest.locator('.lobby-room-code').waitFor({ state: 'visible' });
    await expect(host.locator('.lobby-player-card-3d:not(.is-empty)')).toHaveCount(2);

    const identities = await host.evaluate(() => window.state.players.map(player => ({
      id: player.id,
      avatar: player.avatar,
      color: player.color,
    })));
    expect(new Set(identities.map(player => player.avatar)).size).toBe(2);
    expect(new Set(identities.map(player => player.color)).size).toBe(2);
    await expect(guest.locator('.lobby-emoji-btn[aria-label^="Rocket"]')).toBeDisabled();

    await host.locator('#btn-start-game').click();
    await Promise.all([
      host.waitForURL(/#game\//),
      guest.waitForURL(/#game\//),
    ]);
    await host.locator('.player-token').first().waitFor({ state: 'visible' });
    await expect(host.locator('.player-token')).toHaveCount(2);
    const markerColors = await host.locator('.player-token').evaluateAll(tokens =>
      tokens.map(token => token.style.getPropertyValue('--token-color')),
    );
    expect(new Set(markerColors).size).toBe(2);
    await expect(host.locator('#right-votekick-btn')).toBeVisible();
    await expect(guest.locator('.host-controls-btn')).toBeHidden();

    await host.screenshot({ path: path.join(evidenceDir, 'e2e-two-player-game.png') });
    await guest.reload({ waitUntil: 'networkidle' });
    await guest.locator('.monopoly-board').waitFor({ state: 'visible' });
    const refreshed = await guest.evaluate(() => window.gameState.players.map(player => ({
      avatar: player.avatar,
      color: player.color,
    })));
    expect(refreshed).toEqual(identities.map(({ avatar, color }) => ({ avatar, color })));
    expect([...hostErrors, ...guestErrors]).toEqual([]);

    await hostContext.close();
    await guestContext.close();
  });

  test('reduced motion settles dice without a long animation', async ({ page }) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 720 });
    await startSoloGame(page);

    const started = Date.now();
    await page.locator('.dice-roll-btn').click();
    await expect(page.locator('.dice-result')).toContainText('Total:', { timeout: 2500 });
    expect(Date.now() - started).toBeLessThan(2500);
    await closeOptionalDecision(page);
    expect(errors).toEqual([]);
  });
});
