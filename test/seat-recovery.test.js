const {test} = require('node:test');
const assert = require('node:assert/strict');

test('a connected idle seat survives three skipped turns and an absent seat can recover after 60 seconds', { timeout: 20000 }, async t => {
  const {once} = require('node:events');
  const {commandSocket} = require('./socketCommands');
  const wait = (s, event) => once(s, event, {signal: AbortSignal.timeout(5000)}).then(([data]) => data);
  const request = (s, event, data, reply) => {
    const result = wait(s, reply);
    s.emit(event, data);
    return result;
  };
  process.env.REDIS_URL = '';
  process.env.VERCEL = '1';
  process.env.VERCEL_ENV = 'test';
  const {server, io} = require('../server/index');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const clients = [];
  t.after(async () => {
    clients.forEach(s => s.disconnect());
    await new Promise(resolve => io.close(resolve));
  });
  const connect = async () => {
    const socket = commandSocket('http://127.0.0.1:' + server.address().port,
      {path: '/api/socket', addTrailingSlash: false, transports: ['websocket'], reconnection: false});
    clients.push(socket);
    socket.on('error', data => t.diagnostic(data.message));
    socket.on('room-error', data => t.diagnostic(data.message));
    await wait(socket, 'connect');
    return socket;
  };
  const a = await connect();
  const b = await connect();
  const host = await request(a, 'create-room', {playerId: 'a', username: 'Host', visibility: 'private'}, 'room-created');
  const roomCode = host.roomCode;
  await request(b, 'join-room', {roomCode, playerId: 'b', username: 'Guest'}, 'room-joined');
  let {gameState} = await request(a, 'start-game', {roomCode}, 'game-started');
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  for (let i = 0; i < 5; i++) {
    now = gameState.turnExpiresAt + 1;
    // The fake server clock also reaches the in-process client's heartbeat.
    a.io.engine._pingTimeoutTime = Infinity;
    ({gameState} = await request(a, 'get-game-state', {roomCode}, 'game-state-update'));
    assert.equal(gameState.gameOver, false);
    assert.equal(gameState.players.a.isConnected, true);
  }
  assert.equal(gameState.players.a.missedTurns, 3);
  const lost = wait(b, 'player-disconnected');
  b.io.engine._pingTimeoutTime = Infinity;
  a.disconnect();
  ({gameState} = await lost);
  const original = gameState.players.a;
  assert.ok(original.disconnectExpiresAt >= now + 600000);
  // The other player can keep playing and the disconnected seat is skipped.
  for (let i = 0; i < 3; i++) {
    now = gameState.turnExpiresAt + 1;
    b.io.engine._pingTimeoutTime = Infinity;
    ({gameState} = await request(b, 'get-game-state', {roomCode}, 'game-state-update'));
    assert.equal(gameState.currentPlayerId, 'b');
    assert.equal(gameState.players.a.isBankrupt, false);
  }
  assert.equal(gameState.players.a.missedTurns, original.missedTurns + 3);
  now += 65000;
  const replacement = await connect();
  const restored = await request(replacement, 'join-room',
    {roomCode, playerId: 'a', username: 'Host', reconnectToken: host.reconnectToken}, 'room-joined');
  assert.equal(restored.gameState.players.a.isConnected, true);
  assert.equal(restored.gameState.players.a.isBankrupt, false);
  assert.equal(restored.gameState.players.a.money, original.money);
  assert.equal(restored.gameState.players.a.position, original.position);
  assert.deepEqual(restored.gameState.players.a.properties, original.properties);
  assert.deepEqual(Object.keys(restored.gameState.players), ['a', 'b']);

  const unlimitedHost = await connect();
  const unlimitedGuest = await connect();
  const unlimited = await request(unlimitedHost, 'create-room', {
    playerId: 'x', username: 'Unlimited Host', visibility: 'private', settings: {turnTimer: 99999},
  }, 'room-created');
  const unlimitedCode = unlimited.roomCode;
  await request(unlimitedGuest, 'join-room', {roomCode: unlimitedCode, playerId: 'y', username: 'Unlimited Guest'}, 'room-joined');
  const unlimitedStart = await request(unlimitedHost, 'start-game', {roomCode: unlimitedCode}, 'game-started');
  assert.equal(unlimitedStart.gameState.turnExpiresAt, null);
  const unlimitedOffline = wait(unlimitedGuest, 'player-disconnected');
  unlimitedHost.disconnect();
  assert.equal((await unlimitedOffline).gameState.turnExpiresAt, now + 15000);
  const unlimitedReplacement = await connect();
  const unlimitedRestored = await request(unlimitedReplacement, 'join-room', {
    roomCode: unlimitedCode, playerId: 'x', username: 'Unlimited Host', reconnectToken: unlimited.reconnectToken,
  }, 'room-joined');
  assert.equal(unlimitedRestored.gameState.turnExpiresAt, null);
});
