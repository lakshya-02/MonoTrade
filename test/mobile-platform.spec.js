const { test, expect, devices } = require('@playwright/test');
const path = require('node:path');

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const profiles = [
  ['webkit', 'iPhone SE'], ['webkit', 'iPhone 13'],
  ['webkit', 'iPad Mini'], ['webkit', 'iPad Pro 11'],
  ['chromium', 'Galaxy S8'], ['chromium', 'Galaxy S24'],
];

async function assertTableFits(page) {
  await expect.poll(() => page.evaluate(() => {
    const board = document.querySelector('.monopoly-board').getBoundingClientRect();
    const footer = document.querySelector('.game-page > .sidebar-tab-header')?.getBoundingClientRect();
    const bottom = footer?.height > 0 ? footer.top : innerHeight;
    return board.width > 200 && board.height > 200 && board.x >= 0 && board.y >= 0 &&
      board.right <= innerWidth + 1 && board.bottom <= bottom + 1 &&
      document.documentElement.scrollWidth === innerWidth && document.documentElement.scrollHeight === innerHeight;
  })).toBe(true);
  await expect(page.locator('.board-center-status')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.dice-roll-btn')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.die-face.display-face')).toHaveCount(2);
}

for (const [engine, name] of profiles) {
  test(`${name} emulation joins, chats, reconnects, rotates, and leaves a private match`, async ({ browser, browserName }, testInfo) => {
    test.skip(browserName !== engine, `Requires ${engine} device profile`);
    test.slow();
    const desktop = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
    const mobile = await browser.newContext({ ...devices[name], reducedMotion: 'reduce' });
    const guest = await mobile.newPage();
    const host = await desktop.newPage();
    const capture = label => {
      const folder = process.env.MONOTRADE_QA_SCREENSHOTS;
      if (folder) return guest.screenshot({ path: path.join(folder, `${testInfo.title.split(' emulation')[0]}-${label}.png`) });
    };
    const portrait = devices[name].viewport;
    const landscape = devices[`${name} landscape`].viewport;
    const errors = [];
    guest.on('pageerror', error => errors.push(error.message));
    try {
      await host.goto(baseURL);
      await host.locator('#username-input').fill('Viewport Host');
      await host.locator('#btn-private-rooms').click();
      await host.locator('#btn-create-private').click();
      const code = (await host.locator('.lobby-room-code').textContent()).trim();

      await guest.goto(`${baseURL}/#lobby/${code}`);
      await guest.locator('#username-input').fill('Touch Guest');
      await guest.locator('#btn-join-submit').tap();
      await expect(guest.locator('.lobby-room-code')).toHaveText(code);
      await host.locator('#setting-auction [data-value="4"]').click();
      await expect(guest.locator('.room-setting-readonly').filter({ hasText: /Auction/ })).toContainText('4');
      await expect(guest.locator('.room-controls button[data-value]')).toHaveCount(0);

      const help = guest.locator('#btn-how');
      await help.tap();
      const rules = guest.locator('#how[open]');
      await expect(rules).toBeVisible();
      await guest.keyboard.press('Escape');
      await expect(rules).toHaveCount(0);
      await expect(help).toBeFocused();
      await capture('waiting-portrait');

      const jump = guest.locator('#btn-room-chat');
      if (await jump.isVisible()) await jump.tap();
      const input = guest.locator('#chat-input');
      await input.tap();
      // Reduce the layout viewport with the composer focused, as browser chrome
      // changes can do. This is independent of a physical OS keyboard.
      await guest.setViewportSize({ ...portrait, height: portrait.height - 64 });
      await input.fill('Waiting room check');
      await guest.locator('#chat-send-btn').tap();
      await expect(host.getByText('Waiting room check', { exact: true })).toBeVisible();

      await host.locator('#btn-start-game').click();
      await expect(guest.locator('.player-token')).toHaveCount(2);
      await assertTableFits(guest);
      await host.locator('.dice-roll-btn').click();
      await expect(guest.locator('.dice-total')).toHaveText(/^(?:[2-9]|1[0-2])$/);
      const player = await guest.evaluate(() => window.gameState.myPlayerId);
      await guest.reload();
      await expect(guest.locator('.player-token')).toHaveCount(2);
      await expect.poll(() => guest.evaluate(() => window.gameState.myPlayerId)).toBe(player);
      await capture('game-portrait');

      await guest.setViewportSize(landscape);
      await assertTableFits(guest);
      const inspect = guest.getByRole('button', { name: 'Inspect spaces', exact: true });
      if (await inspect.isVisible()) {
        await inspect.tap();
        const sheet = guest.getByRole('dialog', { name: 'Inspect spaces', exact: true });
        await expect(sheet).toBeInViewport({ ratio: 1 });
        await sheet.getByRole('button', { name: /Cusco/ }).tap();
      } else {
        await guest.locator('.board-tile[data-pos="1"]').tap();
      }
      const deed = guest.getByRole('dialog', { name: 'Cusco details', exact: true });
      await expect(deed.locator('.prop-card')).toBeInViewport({ ratio: 1 });
      await deed.getByRole('button', { name: 'Close', exact: true }).tap();

      const drawerTab = guest.locator('.game-page > .sidebar-tab-header [data-tab="chat"]');
      if (await drawerTab.isVisible()) await drawerTab.tap();
      await expect(guest.locator('#chat-send-btn')).toBeInViewport({ ratio: 1 });
      await input.fill('In-match check');
      await guest.locator('#chat-send-btn').tap();
      await expect(host.getByText('In-match check', { exact: true })).toBeVisible();
      if (await drawerTab.isVisible()) {
        await guest.locator('.drawer-header button').tap();
        await expect(drawerTab).toBeFocused();
      }
      await capture('game-landscape');
      guest.once('dialog', dialog => dialog.accept());
      await guest.getByRole('button', { name: 'Back to lobby', exact: true }).tap();
      await expect(guest.locator('#btn-practice')).toBeVisible();
      await expect.poll(() => guest.evaluate(() => window.state.roomCode)).toBeNull();
      await expect.poll(() => host.evaluate(id => window.gameState.players.find(p => p.id === id)?.isConnected, player)).toBe(false);
      expect(errors).toEqual([]);
    } finally {
      await Promise.all([desktop.close(), mobile.close()]);
    }
  });
}
