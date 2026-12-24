const { test, expect } = require('@playwright/test');
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

test('a kicked lobby guest returns home and opens another table without reconnecting or refreshing', async ({ browser }) => {
  const host = await browser.newPage();
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  for (const page of [host, guest]) page.on('pageerror', error => errors.push(error.message));
  try {
    await host.goto(baseURL);
    await host.locator('#username-input').fill('Auth host');
    await host.locator('#btn-private-rooms').click();
    await host.locator('#btn-create-private').click();
    const first = await host.locator('.lobby-room-code').innerText();
    await guest.goto(baseURL + '/#lobby/' + first);
    await guest.locator('#username-input').fill('Auth guest');
    await guest.locator('#btn-join-submit').click();
    await expect(guest.locator('.lobby-room-code')).toHaveText(first);
    await expect(host.locator('#player-list .lobby-player-card-3d')).toHaveCount(2);
    const originalSocket = await guest.evaluate(() => window.state.socket.id);
    const formerToken = await guest.evaluate(room => JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens') || '{}')[room], first);
    expect(formerToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    guest.once('dialog', dialog => dialog.accept());
    host.once('dialog', dialog => dialog.accept());
    await host.locator('.btn-kick').click();
    await expect(host.locator('#player-list .lobby-player-card-3d')).toHaveCount(1);
    await expect(guest.locator('#btn-private-rooms')).toBeVisible();
    await expect.poll(() => guest.evaluate(room => ({ room: window.state.roomCode, token: JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens') || '{}')[room] || null }), first)).toEqual({ room: null, token: null });
    await guest.locator('#btn-private-rooms').click();
    await guest.locator('#btn-create-private').click();
    await expect(guest.locator('.lobby-room-code')).toBeVisible();
    const fresh = await guest.locator('.lobby-room-code').innerText();
    expect(fresh).not.toBe(first);
    expect(await guest.evaluate(() => window.state.socket.id)).toBe(originalSocket);
    expect(await guest.evaluate(() => window.state.currentPlayer.isHost)).toBe(true);
    await expect(host.locator('.lobby-room-code')).toHaveText(first);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all([host.close(), guest.close()]);
  }
});
