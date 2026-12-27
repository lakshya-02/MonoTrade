const { test, expect } = require('@playwright/test');
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

async function startMatch(host, guest, beforeStart = async () => {}) {
  await host.goto(baseURL);
  await host.locator('#username-input').fill('Recovery Host');
  await host.locator('#btn-private-rooms').click();
  await host.locator('#btn-create-private').click();
  await expect(host.locator('#btn-leave-lobby')).toBeVisible();
  const room = await host.evaluate(() => window.state.roomCode);
  await guest.goto(baseURL + '/#lobby/' + room);
  await guest.locator('#username-input').fill('Recovery Guest');
  await guest.locator('#btn-join-submit').click();
  await expect(host.locator('#player-list .lobby-player-card-3d')).toHaveCount(2);
  await beforeStart();
  await host.locator('#btn-start-game').click();
  await expect(host.locator('.player-token')).toHaveCount(2);
  await expect(guest.locator('.player-token')).toHaveCount(2);
  return room;
}

const readSeat = page => page.evaluate(() => {
  const { myPlayerId, players } = window.gameState;
  const { money, position, properties } = players.find(player => player.id === myPlayerId);
  return { myPlayerId, count: players.length, money, position, properties };
});

test('a lost initial board snapshot retries the read without starting a second match', async ({ page }) => {
  await page.goto(baseURL);
  await page.locator('#username-input').fill('Lost snapshot');
  await page.evaluate(() => {
    const socket = window.state.socket;
    const receive = socket.onevent;
    window.sent = [];
    socket.onAnyOutgoing(event => window.sent.push(event));
    socket.onevent = function(packet) {
      if (packet.data[0] === 'game-state-update') {
        socket.onevent = receive;
        return;
      }
      receive.call(this, packet);
    };
  });
  await page.locator('#btn-practice').click();
  await expect(page.locator('.dice-roll-btn')).toBeEnabled({timeout: 12000});
  const sent = await page.evaluate(() => window.sent);
  expect(sent.filter(name => name === 'start-game')).toHaveLength(1);
  expect(sent.filter(name => name === 'get-game-state').length).toBeGreaterThanOrEqual(2);
});

test('a short network outage restores the authenticated seat without a reload', async ({ browser }) => {
  const host = await browser.newPage();
  const guest = await browser.newPage();
  try {
    const room = await startMatch(host, guest);
    const before = await readSeat(guest);
    const original = await guest.evaluate(() => window.state.socket.id);
    await guest.context().setOffline(true);
    // Engine.IO ignores browser offline events on localhost. Close the transport
    // there so the test also exercises real reconnects on the dev server.
    await guest.evaluate(() => {
      if (location.hostname === 'localhost') window.state.socket.io.engine.close();
    });
    await expect.poll(() => host.evaluate(id =>
      window.gameState.players.find(player => player.id === id)?.isConnected, before.myPlayerId)).toBe(false);
    await guest.context().setOffline(false);
    await expect.poll(() => guest.evaluate(() => window.state.authenticatedRoom?.roomCode),
      { timeout: 12000 }).toBe(room);
    expect(await guest.evaluate(() => window.state.socket.id)).not.toBe(original);
    expect(await readSeat(guest)).toEqual(before);
    await expect.poll(() => host.evaluate(id =>
      window.gameState.players.find(player => player.id === id)?.isConnected, before.myPlayerId)).toBe(true);
  } finally {
    await Promise.all([host.close(), guest.close()]);
  }
});

test('hidden tab keeps its seat and the foreground can recover after a lost reconnect reply', async ({ browser }) => {
  test.setTimeout(45000);
  const host = await browser.newPage();
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  try {
    const room = await startMatch(host, guest);
    const seat = await readSeat(guest);
    const isPresent = () => host.evaluate(id => window.gameState.players.find(player => player.id === id).isConnected, seat.myPlayerId);
    const originalSocket = await guest.evaluate(() => {
      const socket = window.state.socket;
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      return socket.id;
    });
    const other = await guest.context().newPage();
    await other.goto('about:blank');
    await other.bringToFront();
    expect(await isPresent()).toBe(true);
    expect(await guest.evaluate(() => window.state.socket.id)).toBe(originalSocket);
    await guest.bringToFront();
    await guest.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      const socket = window.state.socket;
      const receive = socket.onevent;
      socket.onevent = function(packet) {
        if (packet.data?.[0] === 'room-joined') {
          socket.onevent = receive;
          return;
        }
        receive.call(this, packet);
      };
    });
    await guest.context().setOffline(true);
    await guest.evaluate(() => window.state.socket.io.engine.close());
    await expect.poll(isPresent).toBe(false);
    await guest.context().setOffline(false);
    await expect.poll(() => guest.evaluate(() => window.state.authenticatedRoom?.socketId ?? null), { timeout: 16000 })
      .not.toBeNull();
    expect(await guest.evaluate(() => window.state.socket.id)).not.toBe(originalSocket);
    expect(await readSeat(guest)).toEqual(seat);
    await expect.poll(isPresent).toBe(true);

    await guest.reload();
    await expect(guest.locator('.player-token')).toHaveCount(2);
    await expect.poll(() => readSeat(guest)).toEqual(seat);
    expect(await guest.evaluate(() => window.state.authenticatedRoom.roomCode)).toBe(room);
  } finally {
    await Promise.all([host.close(), guestContext.close()]);
  }
});

test('Chromium resumes a frozen guest and restores its pending trade', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chrome DevTools Protocol lifecycle emulation');
  const host = await browser.newPage();
  const guest = await browser.newPage();
  try {
    await startMatch(host, guest);
    const seat = await readSeat(guest);
    const cdp = await guest.context().newCDPSession(guest);
    await host.locator('.topbar-trade-btn').click();
    await host.locator('.trade-player-card').click();
    await host.locator('#trade-offer-money').fill('75');
    await host.locator('#trade-request-money').fill('25');
    await host.locator('#trade-send-btn').click();
    await expect(guest.locator('#trade-proposal-overlay')).toBeVisible();
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    try {
      expect(await host.evaluate(id => window.gameState.players.find(player => player.id === id).isConnected, seat.myPlayerId)).toBe(true);
    } finally {
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    }
    await guest.context().setOffline(true);
    await guest.evaluate(() => window.state.socket.io.engine.close());
    await guest.context().setOffline(false);
    await expect(guest.locator('#trade-proposal-overlay')).toBeVisible();
    await guest.locator('#trade-accept-btn').click();
    await expect.poll(async () => (await readSeat(guest)).money).toBe(seat.money + 50);
  } finally {
    await Promise.all([host.close(), guest.close()]);
  }
});

test('scheduled socket handoff preserves both live seats and the turn deadline', async ({ browser }) => {
  const host = await browser.newPage();
  const guest = await browser.newPage();
  try {
    const room = await startMatch(host, guest, () => guest.evaluate(() => {
      const socket = window.state.socket;
      const receive = socket.onevent;
      window.rolloverDisconnects = 0;
      const schedule = window.setTimeout;
      window.rolloverWokeEarly = false;
      window.setTimeout = (callback, delay, ...args) => {
        if (callback.name === 'rollover' && delay > 500 && !window.rolloverWokeEarly) {
          window.rolloverWokeEarly = true;
          return schedule(callback, delay - 350, ...args);
        }
        return schedule(callback, delay, ...args);
      };
      socket.on('disconnect', () => window.rolloverDisconnects++);
      socket.onevent = function(packet) {
        if (packet.data[0] === 'game-started') {
          packet.data[1].connectionLifetimeMs = 6000;
          socket.onevent = receive;
        }
        receive.call(this, packet);
      };
    }));
    const before = await readSeat(guest);
    const previousSocketId = await guest.evaluate(() => window.state.socket.id);
    const deadline = await host.evaluate(() => window.gameState.turnExpiresAt);
    await host.evaluate(() => {
      window.offlineEvents = 0;
      window.state.socket.on('player-disconnected', () => window.offlineEvents++);
    });
    await expect.poll(() => guest.evaluate(() => window.state.authenticatedRoom?.socketId), { timeout: 12000 })
      .not.toBe(previousSocketId);
    expect(await guest.evaluate(() => window.rolloverWokeEarly)).toBe(true);
    expect(await guest.evaluate(() => window.state.authenticatedRoom.roomCode)).toBe(room);
    expect(await readSeat(guest)).toEqual(before);
    expect(await host.evaluate(() => window.gameState.turnExpiresAt)).toBe(deadline);
    expect(await host.evaluate(() => window.offlineEvents)).toBe(0);
    expect(await guest.evaluate(() => window.rolloverDisconnects)).toBe(0);
    await guest.locator('#chat-input').fill('Chat after handoff');
    await guest.locator('#chat-input').press('Enter');
    await expect(host.getByText('Chat after handoff', { exact: true })).toBeVisible();
  } finally {
    await Promise.all([host.close(), guest.close()]);
  }
});
