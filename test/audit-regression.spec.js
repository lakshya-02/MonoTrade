const { test, expect } = require('@playwright/test');
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

async function startPractice(page, fromPrivate = false) {
  if (fromPrivate) {
    await page.locator('#btn-private-rooms').click();
    await page.locator('#btn-create-private').click();
    await page.locator('#btn-practice-bot').click();
  } else {
    await page.locator('#btn-practice').click();
  }
  await expect(page.locator('.player-token')).toHaveCount(2);
  await expect(page.locator('.dice-roll-btn')).toBeEnabled();
  return page.evaluate(() => ({ room: window.gameState.roomCode, players: window.gameState.players.map(p => p.id) }));
}

test('finish practice and start a new Pip room: scoreboard matches authoritative roster', async ({ page }) => {
  await page.goto(baseURL);
  await page.locator('#username-input').fill('RoomSwitchQA');
  const first = await startPractice(page);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#topbar-quit-btn').click();
  await expect(page.locator('.victory-overlay')).toBeVisible();
  await page.locator('#btn-victory-lobby').click();
  const second = await startPractice(page, true);
  expect(second.room).not.toBe(first.room);
  expect(second.players.filter(id => first.players.includes(id))).toHaveLength(1);
  await expect(page.locator('.sidebar-players .player-card')).toHaveCount(2);
  const dom = await page.locator('.sidebar-players .pc-name').allTextContents();
  expect(dom.filter(name => name.includes('Pip'))).toHaveLength(1);
  await page.reload();
  await expect(page.locator('.player-token')).toHaveCount(2);
  await expect(page.locator('.sidebar-players .player-card')).toHaveCount(2);
  expect(await page.evaluate(() => window.gameState.roomCode)).toEqual(second.room);
});


test('expired tab credential displays the full persistent recovery path', async ({page}) => {
  await page.goto(baseURL);
  await page.locator('#username-input').fill('ExpiredSeatQA');
  const {room} = await startPractice(page);
  await page.evaluate(code => {
    const tokens = JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens'));
    tokens[code] = 'A'.repeat(32);
    sessionStorage.setItem('monopoly_reconnect_tokens', JSON.stringify(tokens));
  }, room);
  await page.reload();
  const recovery = page.getByRole('dialog', {name:'Unable to reconnect'});
  await expect(recovery).toBeVisible();
  await expect(recovery.locator('.game-recovery-message')).toContainText('Reconnect session expired.');
  await expect(page.locator('.dice-roll-btn')).toBeDisabled();
  // The user can read the message instead of being silently redirected after 3s.
  await page.waitForTimeout(3300);
  await expect(recovery).toBeVisible();
  await recovery.getByRole('button',{name:'Back to Lobby'}).click();
  await expect(page.locator('#btn-private-rooms')).toBeVisible();
  expect(await page.evaluate(code => JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens') || '{}')[code], room)).toBeUndefined();
});

test('completed practice match survives refresh and can return to lobby', async ({page}) => {
  await page.goto(baseURL);
  await page.locator('#username-input').fill('EndRefreshQA');
  await startPractice(page);
  page.once('dialog', d => d.accept());
  await page.locator('#topbar-quit-btn').click();
  await expect(page.locator('.victory-overlay')).toBeVisible();
  await page.reload();
  await expect(page.locator('.victory-overlay')).toBeVisible();
  await page.locator('#btn-victory-lobby').click();
  await expect(page.locator('#btn-practice')).toBeVisible();
});

test('server sequence survives refreshed local state and ordinary copied invite cannot claim a seat', async ({browser}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(baseURL);
    await page.locator('#username-input').fill('SequenceQA');
    const match = await startPractice(page);
    const before = await page.evaluate(room => ({
      playerId: window.gameState.myPlayerId,
      sequence: JSON.parse(sessionStorage.getItem('monopoly_command_sequences'))[room],
      token: JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens'))[room]
    }), match.room);
    expect(before.sequence).toBeGreaterThan(0);
    // Simulate a stale/missing local counter without deleting the tab credential.
    await page.evaluate(() => sessionStorage.removeItem('monopoly_command_sequences'));
    await page.reload();
    await expect(page.locator('.dice-roll-btn')).toBeEnabled();
    const after = await page.evaluate(room => ({
      playerId: window.gameState.myPlayerId,
      sequence: JSON.parse(sessionStorage.getItem('monopoly_command_sequences'))[room],
      token: JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens'))[room]
    }), match.room);
    expect(after.playerId).toBe(before.playerId);
    expect(after.token).not.toBe(before.token);
    expect(after.sequence).toBeGreaterThanOrEqual(before.sequence);
    const next = await page.evaluate(room => new Promise(resolve => {
      window.state.socket.once('command-ack', resolve);
      window.state.socket.emit('vote-kick', {targetPlayerId:'nobody',roomCode:room});
    }), match.room);
    expect(next.commandSeq).toBeGreaterThan(after.sequence);
    expect(next.accepted).toBe(false);
    const visitorContext = await browser.newContext();
    try {
      const guest = await visitorContext.newPage();
      await guest.goto(baseURL + '/#lobby/' + match.room);
      await guest.locator('#username-input').fill('LinkVisitor');
      await guest.locator('#btn-join-submit').click();
      await expect(guest.getByText('Game has already started.', {exact:true})).toBeVisible();
      await expect(guest.locator('.monopoly-board')).toHaveCount(0);
      expect(await guest.evaluate(room => JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens') || '{}')[room],match.room)).toBeUndefined();
    } finally { await visitorContext.close(); }
    // A duplicated tab with copied sessionStorage also cannot displace the
    // original connected socket on this local server; the token is a bearer.
    const clone = await context.newPage();
    await clone.addInitScript(({room,playerId,token}) => {
      sessionStorage.setItem('monopoly_player_id',playerId);
      sessionStorage.setItem('monopoly_reconnect_tokens',JSON.stringify({[room]:token}));
    },{room:match.room,playerId:after.playerId,token:after.token});
    await clone.goto(baseURL + '/#game/' + match.room);
    await expect(clone.getByRole('dialog',{name:'Reconnecting to your seat'})).toBeVisible({timeout:12000});
    await expect(clone.locator('.game-recovery-message')).toContainText('still connected');
    await expect(page.locator('.dice-roll-btn')).toBeEnabled();
    // The same conflict occurs when a refresh opens before the old socket
    // closes. Recovery must keep trying after the warning.
    await page.close();
    await expect(clone.getByRole('dialog',{name:'Reconnecting to your seat'})).toHaveCount(0, {timeout:15000});
    await expect(clone.locator('.dice-roll-btn')).toBeEnabled();
    expect(await clone.evaluate(() => window.gameState.myPlayerId)).toBe(after.playerId);
  } finally { await context.close(); }
});

test('lost command receipt does not create a new mutation on identical manual repeat', async ({page}) => {
  await page.goto(baseURL);
  await page.locator('#username-input').fill('ReceiptQA');
  await startPractice(page);
  await page.evaluate(() => {
    const socket = window.state.socket;
    window.originalOnevent = socket.onevent.bind(socket);
    window.outgoingVotes = [];
    window.receiptQueries = [];
    socket.onAnyOutgoing((event,data) => {
      if (event === 'vote-kick') window.outgoingVotes.push(data);
      if (event === 'get-game-state' && data?.commandId) window.receiptQueries.push(data);
    });
    // Simulate missing private acknowledgements/receipts, but keep regular snapshots.
    socket.onevent = function(packet) {
      if (packet.data?.[0] === 'command-ack' ||
          (packet.data?.[0] === 'game-state-update' && packet.data?.[1]?.commandReceipt)) return;
      return window.originalOnevent(packet);
    };
    socket.emit('vote-kick',{targetPlayerId:'unavailable'});
  });
  await expect(page.locator('.game-toast').filter({hasText:'Command result unconfirmed'})).toBeVisible({timeout:8000});
  expect(await page.evaluate(() => window.outgoingVotes.length)).toBe(1);
  expect(await page.evaluate(() => window.receiptQueries.length)).toBeGreaterThan(0);
  const result = await page.evaluate(() => {
    const socket = window.state.socket;
    socket.onevent = window.originalOnevent;
    return new Promise(resolve => {
      socket.once('command-ack', ack => resolve({ack, outgoing:window.outgoingVotes}));
      socket.emit('vote-kick',{targetPlayerId:'unavailable'});
    });
  });
  expect(result.ack.accepted).toBe(false);
  expect(result.ack.duplicate).toBe(true);
  expect(result.outgoing).toHaveLength(2);
  expect(result.outgoing[1].commandId).toBe(result.outgoing[0].commandId);
  expect(result.outgoing[1].commandSeq).toBe(result.outgoing[0].commandSeq);
});

test('offline chat draft is retained, then cleared only on server echo', async ({page}) => {
  await page.goto(baseURL);
  await page.locator('#username-input').fill('DraftQA');
  await startPractice(page);
  const input = page.locator('#chat-input');
  await page.evaluate(() => window.state.socket.disconnect());
  await input.fill('Draft नमस्ते 👩‍💻');
  await input.press('Enter');
  await expect(input).toHaveValue('Draft नमस्ते 👩‍💻');
  await expect(page.locator('.chat-send-status')).toContainText('Disconnected');
  await page.evaluate(() => window.state.socket.connect());
  await expect(page.locator('.dice-roll-btn')).toBeEnabled();
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await expect(page.getByText('Draft नमस्ते 👩‍💻',{exact:true})).toHaveCount(1);
});

test('server roll readiness disables reduced-motion repeat until the shared deadline', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(baseURL);
  await page.locator('#username-input').fill('CooldownQA');
  await startPractice(page);
  const button = page.locator('.dice-roll-btn');
  // Controlled client fixture: real authoritative state, explicit near-future
  // readiness deadline; server gate itself is covered in rollPolicy.test.js.
  await page.evaluate(async () => {
    const socket = window.state.socket;
    const snapshot = await new Promise(resolve => {
      socket.once('game-state-update', resolve);
      socket.emit('get-game-state');
    });
    const payload = {...snapshot, rollReadyAt: snapshot.serverTime + 800};
    for (const listener of socket.listeners('game-state-update')) listener(payload);
  });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute('title','Next roll ready shortly.');
  await expect(button).toBeEnabled({timeout:2500});
});

test('game-page listener ignores a late packet from an unrelated room', async ({page}) => {
  await page.goto(baseURL);
  await page.locator('#username-input').fill('RoomScopeQA');
  const match = await startPractice(page);
  await page.evaluate(({room}) => {
    const socket = window.state.socket;
    const other = room === 'ZZZZZZ' ? 'XXXXXX' : 'ZZZZZZ';
    for (const listener of socket.listeners('chat-message')) {
      listener({roomCode:other,username:'Other',message:'Wrong-room message',isPrivate:false});
      listener({roomCode:room,username:'Current',message:'Current-room message',isPrivate:false});
    }
  }, match);
  await expect(page.getByText('Current-room message',{exact:true})).toHaveCount(1);
  await expect(page.getByText('Wrong-room message',{exact:true})).toHaveCount(0);
});
