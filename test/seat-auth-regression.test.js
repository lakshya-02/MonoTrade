const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { commandSocket } = require('./socketCommands');

const wait = (socket, event) => once(socket, event, { signal: AbortSignal.timeout(4000) }).then(([data]) => data);
const request = (socket, event, data, response) => {
  const result = wait(socket, response);
  socket.emit(event, data);
  return result;
};
const responseKind = (socket, command, data, successes) => new Promise((resolve, reject) => {
  const events = [...successes, 'error', 'room-error'];
  const timer = setTimeout(() => { cleanup(); reject(new Error('No response to ' + command)); }, 4000);
  const handlers = events.map(event => [event, payload => { cleanup(); resolve({ event, payload }); }]);
  function cleanup() { clearTimeout(timer); handlers.forEach(([event, handler]) => socket.off(event, handler)); }
  handlers.forEach(([event, handler]) => socket.on(event, handler));
  socket.emit(command, data);
});
const identity = (playerId) => ({ playerId, username: playerId });

test('a revoked guest seat cannot access the old room, but can enter a fresh one without refreshing', { timeout: 15000 }, async t => {
  process.env.REDIS_URL = '';
  process.env.VERCEL = '1';
  process.env.VERCEL_ENV = 'test';
  const { server, io } = require('../server/index');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const clients = [];
  t.after(async () => {
    clients.forEach(socket => socket.disconnect());
    await new Promise(resolve => io.close(resolve));
  });
  const connect = async () => {
    const socket = commandSocket('http://127.0.0.1:' + server.address().port, {
      path: '/api/socket', addTrailingSlash: false, transports: ['websocket'], reconnection: false,
    });
    clients.push(socket);
    await wait(socket, 'connect');
    return socket;
  };

  await t.test('host kick releases the old binding, not merely the token', async () => {
    const [host, guest, observer, probe] = await Promise.all(Array.from({ length: 4 }, connect));
    const old = await request(host, 'create-room', identity('host'), 'room-created');
    const guestJoin = await request(guest, 'join-room', { ...identity('guest'), roomCode: old.roomCode }, 'room-joined');
    await request(observer, 'join-room', { ...identity('observer'), roomCode: old.roomCode }, 'room-joined');

    assert.match((await request(guest, 'create-room', identity('guest'), 'error')).message, /leave your current room/i);
    assert.match((await request(observer, 'kick-player', { roomCode: old.roomCode, playerId: 'guest' }, 'error')).message, /only the private lobby host/i);
    const removed = wait(guest, 'kicked');
    const roster = wait(observer, 'player-left');
    host.emit('kick-player', { roomCode: old.roomCode, playerId: 'guest' });
    assert.equal((await removed).roomCode, old.roomCode);
    assert.equal(io.sockets.sockets.get(guest.id).data.roomCode, undefined, 'Kick must immediately revoke the local admission binding');
    assert.equal(io.sockets.sockets.get(host.id).data.roomCode, old.roomCode);
    assert.equal((await roster).players.some(p => p.id === 'guest'), false);

    // The old socket must not receive later room or private messages.
    const leaked = [];
    guest.on('chat-message', data => leaked.push(data));
    const observerMessage = wait(observer, 'chat-message');
    await request(host, 'send-chat', { roomCode: old.roomCode, message: 'remaining seats only' }, 'chat-message');
    await observerMessage;
    const rejectedChat = await request(host, 'send-chat', { roomCode: old.roomCode, targetPlayerId: 'guest', message: 'not authorized', chatId: 'removed' }, 'chat-result');
    assert.equal(rejectedChat.accepted, false);
    assert.equal(leaked.length, 0);
    assert.match((await request(probe, 'join-room', { ...identity('guest'), roomCode: old.roomCode, reconnectToken: guestJoin.reconnectToken }, 'room-error')).message, /expired/i);

    // A revoked guest should be able to open a new table on the same socket.
    const response = await responseKind(guest, 'create-room', identity('guest'), ['room-created']);
    assert.equal(response.event, 'room-created', JSON.stringify(response.payload));
    const fresh = response.payload;
    assert.notEqual(fresh.roomCode, old.roomCode);
    assert.notEqual(fresh.reconnectToken, guestJoin.reconnectToken);
    assert.equal(fresh.player.isHost, true);
    assert.match((await request(guest, 'join-room', { ...identity('guest'), roomCode: old.roomCode, reconnectToken: guestJoin.reconnectToken }, 'error')).message, /leave your current room/i);
  });

  await t.test('vote kick in a running match also revokes the binding and token', async () => {
    const [host, guest, voter, probe] = await Promise.all(Array.from({ length: 4 }, connect));
    const table = await request(host, 'create-room', identity('vote-host'), 'room-created');
    const joined = await request(guest, 'join-room', { ...identity('vote-guest'), roomCode: table.roomCode }, 'room-joined');
    await request(voter, 'join-room', { ...identity('vote-voter'), roomCode: table.roomCode }, 'room-joined');
    await request(host, 'start-game', { roomCode: table.roomCode }, 'game-started');
    await request(host, 'vote-kick', { roomCode: table.roomCode, targetPlayerId: 'vote-guest' }, 'vote-kick-updated');
    const notice = wait(guest, 'kicked');
    const resolution = wait(host, 'vote-kick-resolved');
    voter.emit('vote-kick', { roomCode: table.roomCode, targetPlayerId: 'vote-guest' });
    await notice;
    assert.equal((await resolution).passed, true);
    assert.equal(io.sockets.sockets.get(guest.id).data.roomCode, undefined);
    assert.match((await request(probe, 'join-room', { ...identity('vote-guest'), roomCode: table.roomCode, reconnectToken: joined.reconnectToken }, 'room-error')).message, /expired/i);
    const fresh = await request(guest, 'create-room', identity('vote-guest'), 'room-created');
    assert.notEqual(fresh.roomCode, table.roomCode);
  });

  await t.test('a fresh seat admission cannot inherit a revoked seat chat receipt', async () => {
    const [host, guest] = await Promise.all([connect(), connect()]);
    const table = await request(host, 'create-room', identity('receipt-host'), 'room-created');
    const original = await request(guest, 'join-room', { ...identity('receipt-guest'), roomCode: table.roomCode }, 'room-joined');
    const payload = { roomCode: table.roomCode, chatId: 'same-chat-id', message: 'original message' };
    await request(guest, 'send-chat', payload, 'chat-message');
    const offline = wait(host, 'player-status-changed');
    guest.disconnect();
    await offline;
    const resumed = await connect();
    const rejoin = await request(resumed, 'join-room', { ...identity('receipt-guest'), roomCode: table.roomCode, reconnectToken: original.reconnectToken }, 'room-joined');
    assert.notEqual(rejoin.reconnectToken, original.reconnectToken);
    const retry = await request(resumed, 'send-chat', payload, 'chat-result');
    assert.equal(retry.accepted, true);
    assert.equal(retry.duplicate, true, 'Reconnect rotation must preserve the admission receipt');
    await request(resumed, 'leave-room', { roomCode: table.roomCode }, 'room-left');
    const fresh = await request(resumed, 'join-room', { ...identity('receipt-guest'), roomCode: table.roomCode }, 'room-joined');
    assert.notEqual(original.reconnectToken, fresh.reconnectToken);
    const response = await responseKind(resumed, 'send-chat', { ...payload, message: 'new admission message' }, ['chat-message', 'chat-result']);
    assert.equal(response.event, 'chat-message', 'Fresh admission inherited the previous seat receipt');
    assert.equal(response.payload.message, 'new admission message');
  });

  await t.test('state and receipt queries explicitly naming another room are rejected', async () => {
    const [a, b, outsider] = await Promise.all(Array.from({ length: 3 }, connect));
    const table = await request(a, 'create-room', identity('a'), 'room-created');
    const other = await request(outsider, 'create-room', identity('outsider'), 'room-created');
    await request(b, 'join-room', { ...identity('b'), roomCode: table.roomCode }, 'room-joined');
    await request(a, 'start-game', { roomCode: table.roomCode }, 'game-started');
    // Compare the caller's room with the supplied room; never route a stale request into their current game.
    const rejected = await responseKind(a, 'get-game-state', { roomCode: other.roomCode, commandId: 'stale-query' }, ['game-state-update']);
    assert.equal(rejected.event, 'error', 'A stale room query was answered from the current game');
    assert.match(rejected.payload.message, /room not found/i);
    const own = await request(a, 'get-game-state', { roomCode: table.roomCode, commandId: 'own-query' }, 'game-state-update');
    assert.equal(own.gameState.roomCode, table.roomCode);
    assert.equal(own.commandReceipt.found, false);
    // Older clients can omit roomCode and still obtain their authenticated game.
    const legacy = await request(a, 'get-game-state', {}, 'game-state-update');
    assert.equal(legacy.gameState.roomCode, table.roomCode);
  });
});
