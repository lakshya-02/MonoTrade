const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const evidenceDir = path.join(process.cwd(), 'output', 'playwright');
const targetSizes = [
  [1917, 962],
  [1920, 1080],
  [1600, 900],
  [1440, 900],
  [1366, 768],
  [1280, 720],
  [1024, 768],
  [844, 390],
  [390, 844],
  [360, 640],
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
  await page.locator('#btn-private-rooms').click();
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
  const card = page.locator('.card-dismiss-hint');
  if (await card.isVisible()) await card.click();
  const auction = page.locator('.prop-card .prop-btn-danger');
  if (await auction.isVisible()) await auction.click();
}

test.describe('Monotrade gameplay UI', () => {
  test('practice shortcut starts a private match with Pip', async ({page}) => {
    await page.goto(baseURL);
    await page.locator('#btn-practice').click();
    await expect(page.locator('.player-token')).toHaveCount(2);
    await expect(page.locator('.sidebar-players')).toContainText('Pip (bot)');
    await expect(page.locator('#right-votekick-btn')).toBeHidden();
    await expect(page.locator('.dice-roll-btn')).toBeEnabled();
  });

  test('painted pieces start at top-left and chat respects composition', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await startSoloGame(page);
    const go = await page.locator('.board-tile[data-pos="0"]').boundingBox();
    const first = await page.locator('.board-tile[data-pos="1"]').boundingBox();
    expect(first.y).toBeCloseTo(go.y, 0);
    expect(first.x).toBeGreaterThan(go.x);
    const token = page.locator('.player-token');
    await expect(token).toHaveAccessibleName(/token on GO/);
    const pawn = await token.boundingBox();
    expect(pawn.x + pawn.width / 2).toBeGreaterThan(go.x + go.width);
    expect(pawn.y + pawn.height / 2).toBeGreaterThan(go.y + go.height);
    const images = page.locator('.board-tile image, .player-token image');
    await expect(images).toHaveCount(17);
    await expect(page.locator('.board-tile svg.tax-character')).toHaveCount(2);
    await expect(page.locator('.board-tile svg.city-flag')).toHaveCount(22);
    await expect(page.locator('.board-tile svg.city-flag .flag-edge')).toHaveCount(22);
    const nativeFlagEdges = await page.locator('.board-tile svg.city-flag').evaluateAll(flags => flags.every(flag => {
      const edge = flag.querySelector('.flag-edge');
      const view = flag.viewBox.baseVal;
      return edge.getAttribute('vector-effect') === 'non-scaling-stroke'
        && Number(edge.getAttribute('width')) === view.width
        && Number(edge.getAttribute('height')) === view.height
        && flag.getAttribute('preserveAspectRatio') === 'xMidYMid meet';
    }));
    expect(nativeFlagEdges).toBe(true);
    await images.evaluateAll(nodes => Promise.all(nodes.map(node => {
      const image = new Image();
      image.src = node.getAttribute('href');
      return image.decode();
    })));
    const input = page.locator('#chat-input');
    await input.fill('こんにちは');
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
    await expect(input).toHaveValue('こんにちは');
    await input.press('Enter');
    await expect(input).toHaveValue('');
    await expect(page.getByText('こんにちは', { exact: true })).toHaveCount(1);
  });

  test('one reviewed dark scene ignores legacy light preferences', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => localStorage.setItem('monopoly_theme', 'light'));
    await page.goto(baseURL);
    const body = page.locator('body');
    await expect(body).toHaveClass(/dark-theme/);
    await expect(body).not.toHaveClass(/light-theme/);
    await expect(page.locator('.theme-switch')).toHaveCount(0);
    await startSoloGame(page);
    await expect(body).toHaveClass(/dark-theme/);
    await expect(page.locator('.theme-switch')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.monopoly-board')).toBeVisible();
    await expect(body).toHaveClass(/dark-theme/);
  });

  test('board and roll button stay framed at every target resolution', async ({ page }) => {
    const errors = watchErrors(page);
    await startSoloGame(page);

    await expect(page.locator('[data-tab="log"]')).toHaveCount(0);
    for (const [width, height] of targetSizes) {
      await page.setViewportSize({ width, height });
      await expect(page.locator('.dice-roll-btn')).toBeInViewport({ ratio: 1 });

      await expect.poll(() => page.evaluate(() => {
        const go = document.querySelector('.board-tile[data-pos="0"]').getBoundingClientRect();
        const token = document.querySelector('.player-token').getBoundingClientRect();
        const center = document.querySelector('.board-center').getBoundingClientRect();
        return token.width > 0 && token.left + token.width / 2 >= go.right &&
          token.top + token.height / 2 >= go.bottom && token.right <= center.right && token.bottom <= center.bottom;
      })).toBe(true);
      const layout = await page.evaluate(() => {
        const board = document.querySelector('.monopoly-board');
        const visual = board.getBoundingClientRect();
        const tiles = [...document.querySelectorAll('.board-tile')];
        const sidebar = document.querySelector('.game-sidebar');
        const positions = new Set(tiles.map(tile => tile.dataset.pos));
        return {
          areaWidth: document.querySelector('.game-board-area').clientWidth,
          layoutWidth: board.offsetWidth,
          layoutHeight: board.offsetHeight,
          visual: { left: visual.left, top: visual.top, right: visual.right, bottom: visual.bottom },
          bottomVisible: tiles
            .filter(tile => tile.dataset.edge === 'bottom')
            .every(tile => tile.getBoundingClientRect().bottom <= innerHeight + 1),
          textOverflow: tiles.filter(tile => {
            const text = tile.querySelector('.tile-name');
            return text && (text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1);
          }).map(tile => tile.querySelector('.tile-name').textContent),
          horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
          sidebarVisible: getComputedStyle(sidebar).visibility !== 'hidden'
            && sidebar.getBoundingClientRect().left < innerWidth,
          positions: positions.size,
        };
      });

      if (width > 1100 && height >= 590) {
        expect(Math.abs(layout.layoutWidth - layout.areaWidth)).toBeLessThanOrEqual(2);
        expect(layout.layoutWidth/layout.layoutHeight).toBeGreaterThanOrEqual(.87);
        expect(layout.layoutWidth/layout.layoutHeight).toBeLessThanOrEqual(1.5);
      } else {
        expect(Math.abs(layout.layoutWidth - layout.layoutHeight)).toBeLessThanOrEqual(1);
      }
      expect(layout.layoutWidth).toBeGreaterThan(Math.min(500, height * 0.72, width * 0.88));
      expect(layout.visual.left).toBeGreaterThanOrEqual(-1);
      expect(layout.visual.top).toBeGreaterThanOrEqual(-1);
      expect(layout.visual.right).toBeLessThanOrEqual(width + 1);
      expect(layout.visual.bottom).toBeLessThanOrEqual(height + 1);
      expect(layout.bottomVisible).toBe(true);
      expect(layout.textOverflow, `Tile labels at ${width}x${height}`).toEqual([]);
      expect(layout.horizontalOverflow).toBe(false);
      expect(layout.positions).toBe(40);
      expect(layout.sidebarVisible).toBe(width > 1100);

      await page.screenshot({ path: path.join(evidenceDir, `e2e-game-${width}x${height}.png`) });
    }

    expect(errors).toEqual([]);
  });

  test('double-clicking Roll sends one request and displays the result', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await startSoloGame(page);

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
    await expect(page.locator('.dice-result')).toContainText('Total:', { timeout: 6000 });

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

    await expect(page.getByRole('dialog', { name: 'Community Chest' })).toBeVisible();
    await expect(page.locator('.draw-front image')).toHaveAttribute('href', '/pieces/chest.webp');
    await expect(page.locator('.card-dismiss-hint')).toBeFocused();
    const card = await page.locator('.card-3d-container').boundingBox();
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(1024);
    expect(card.y + card.height).toBeLessThanOrEqual(600);
    await page.locator('.card-dismiss-hint').click();
    await expect(page.locator('.card-modal-overlay')).toHaveCount(0);

    await page.evaluate(async () => {
      const { showCardDrawModal } = await import('/src/components/cardModal.js');
      showCardDrawModal('chance', 'Advance to Nice.');
      window.state.socket.disconnect();
    });
    await expect(page.locator('.card-modal-overlay')).toHaveCount(0);
    await page.evaluate(() => window.state.socket.connect());
    await expect(page.locator('.dice-roll-btn')).toBeEnabled();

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
    await page.keyboard.press('Escape');
    await expect(page.locator('.game-sidebar')).not.toBeInViewport();
    expect(errors).toEqual([]);
  });

  test('phone navigation reaches each panel in portrait and landscape', async ({ page }) => {
    const errors = watchErrors(page);
    await startSoloGame(page);
    for (const [width, height] of [[390, 844], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await expect(page.locator('.dice-roll-btn')).toBeInViewport({ ratio: 1 });
      for (const tab of ['players', 'properties', 'chat']) {
        await page.locator(`[data-tab="${tab}"]`).click();
        const content = tab === 'players' ? '.game-sidebar .sidebar-players' : '#tab-pane-' + tab;
        await expect(page.locator(content)).toBeInViewport();
        await page.locator('.drawer-header button').click();
      }
    }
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
    await expect(page.locator('.dice-roll-btn')).toBeEnabled();
  });

  test('public countdown stops on disconnect and resumes after refresh', async ({ page: host, context }) => {
    test.setTimeout(105000);
    const guest = await context.newPage();
    const errors = watchErrors(host);
    const guestErrors = watchErrors(guest);
    await guest.setViewportSize({ width: 390, height: 844 });
    await host.addInitScript(() => {
      const now = Date.now;
      Date.now = () => now() + 120000;
    });
    await host.goto(baseURL);
    await host.locator('#username-input').fill('PublicHost');
    await host.locator('#btn-public-rooms').click();

    const code = (await host.locator('.lobby-room-code').innerText()).trim();

    await guest.goto(baseURL);
    await guest.locator('#username-input').fill('PublicGuest');
    await guest.locator('#btn-public-rooms').click();

    await expect(guest.locator('.lobby-room-code')).toHaveText(code);
    const countdown = host.locator('#public-countdown');
    await expect(countdown).toHaveText(/Starting in (60|5\d)s/);
    await expect(countdown).toHaveAttribute('data-active', 'true');
    await guest.evaluate(() => window.state.socket.disconnect());
    await expect(countdown).toHaveAttribute('data-active', 'false');
    await guest.reload();
    await expect(guest.locator('.lobby-room-code')).toHaveText(code);
    await expect(countdown).toHaveAttribute('data-active', 'true');
    await expect(host.locator('.game-page .monopoly-board')).toBeVisible({ timeout: 75000 });
    await expect(guest.locator('.player-token')).toHaveCount(2);
    expect([...errors, ...guestErrors]).toEqual([]);
  });

  test('Public Rooms menu creates a public lobby on a phone', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(baseURL);
    await expect(page.locator('#btn-public-rooms')).toBeInViewport();
    await page.locator('#btn-public-rooms').click();
    await expect(page.locator('.lobby-room-code')).toBeVisible();
    await expect(page.locator('#public-countdown')).toBeVisible();
    await page.locator('#btn-leave-lobby').click();
    await expect(page.locator('#btn-public-rooms')).toBeVisible();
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
    await host.getByRole('button', { name: 'Violet', exact: true }).click();
    await host.locator('#btn-private-rooms').click();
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
    await expect(guest.locator('.lobby-emoji-btn[aria-label^="Violet"]')).toBeDisabled();
    expect(identities[0].color).toBe('#a981ff');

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
    expect(markerColors).toContain('#a981ff');
    for (const page of [host, guest]) {
      await expect(page.locator('#right-votekick-btn')).toBeHidden();
      await expect(page.locator('.host-controls-btn')).toHaveCount(0);
    }

    await host.screenshot({ path: path.join(evidenceDir, 'e2e-two-player-game.png') });
    await guest.reload({ waitUntil: 'networkidle' });
    await guest.locator('.monopoly-board').waitFor({ state: 'visible' });
    await expect(guest.locator('.player-token')).toHaveCount(2);
    const refreshed = await guest.evaluate(() => window.gameState.players.map(player => ({
      avatar: player.avatar,
      color: player.color,
    })));
    expect(refreshed).toEqual(identities.map(({ avatar, color }) => ({ avatar, color })));
    await host.locator('.topbar-trade-btn').click();
    expect((await host.locator('.trade-player-avatar').boundingBox()).width).toBeLessThanOrEqual(42);
    await host.locator('.trade-player-card').click();
    await host.locator('#trade-offer-money').fill('25');
    await host.locator('#trade-send-btn').click();
    await expect(host.locator('#trade-pending-overlay')).toBeVisible();
    await host.getByLabel('Minimize trade').click();
    await expect(host.locator('.dice-roll-btn')).toBeEnabled();
    await host.getByLabel('Restore trade').click();
    await guest.locator('.trade-btn-accept').click();
    await expect(host.locator('.trade-overlay')).toHaveCount(0);
    await expect.poll(() => guest.evaluate(() => window.gameState.players.map(p => p.money))).toEqual([1475, 1525]);
    guest.once('dialog', dialog => dialog.accept());
    await guest.locator('#topbar-quit-btn').click();
    await expect(host.locator('.victory-overlay')).toBeVisible();
    await expect(guest.locator('.victory-overlay')).toBeVisible();
    await host.locator('#btn-victory-lobby').click();
    await host.locator('#btn-private-rooms').click();
    await host.locator('#btn-create-private').click();
    await expect(host.locator('.lobby-room-code')).not.toHaveText(roomCode);
    expect([...hostErrors, ...guestErrors]).toEqual([]);

    await hostContext.close();
    await guestContext.close();
  });

  test('three-to-two transition hides voting and closes an open kick dialog', async ({ browser }) => {
    const contexts = [];
    try {
      for (const width of [1440, 390, 1440]) {
        contexts.push(await browser.newContext({ viewport: { width, height: 900 } }));
      }
      const [host, guest, third] = await Promise.all(contexts.map(context => context.newPage()));
      await host.goto(baseURL);
      await host.locator('#username-input').fill('PairHost');
      await host.locator('#btn-private-rooms').click();
      await host.locator('#btn-create-private').click();
      const roomCode = (await host.locator('.lobby-room-code').textContent()).trim();
      for (const [page, name] of [[guest, 'PairGuest'], [third, 'PairThird']]) {
        await page.goto(`${baseURL}/#lobby/${roomCode}`);
        await page.locator('#username-input').fill(name);
        await page.locator('#btn-join-submit').click();
        await expect(page.locator('.lobby-room-code')).toHaveText(roomCode);
      }
      await expect(host.locator('.lobby-player-card-3d:not(.is-empty)')).toHaveCount(3);
      await host.locator('#btn-start-game').click();
      for (const page of [host, guest, third]) {
        await page.waitForURL(/#game\//);
        await expect(page.locator('.player-token')).toHaveCount(3);
        if (page === guest) await page.locator('.game-page > .sidebar-tab-header [data-tab=\"players\"]').click();
        await expect(page.locator('#right-votekick-btn')).toBeVisible();
        await expect(page.locator('#right-votekick-btn')).toBeEnabled();
        await expect(page.locator('.host-controls-btn')).toHaveCount(0);
      }
      await host.locator('#right-votekick-btn').click();
      await expect(host.locator('.vote-kick-overlay[open] .vote-kick-player')).toHaveCount(2);

      third.once('dialog', dialog => dialog.accept());
      await third.locator('#topbar-quit-btn').click();
      for (const page of [host, guest]) {
        await expect.poll(() => page.evaluate(() => window.gameState.players.filter(p => !p.isBankrupt).length)).toBe(2);
        await expect(page.locator('#right-votekick-btn')).toBeHidden();
        await expect(page.locator('#right-votekick-btn')).toBeDisabled();
        await expect(page.locator('.host-controls-btn')).toHaveCount(0);
        await expect(page.locator('.vote-kick-overlay[open]')).toHaveCount(0);
        await expect(page.locator('.victory-overlay')).toHaveCount(0);
      }

      guest.once('dialog', dialog => dialog.accept());
      await guest.locator('#topbar-quit-btn').click();
      await expect(host.locator('.victory-overlay')).toBeVisible();
    } finally {
      await Promise.all(contexts.map(context => context.close()));
    }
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
