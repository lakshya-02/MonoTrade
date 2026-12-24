const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { commandSocket: io } = require('./socketCommands');

test('only a majority can remove the active player and the final pair cannot kick', { timeout: 8000 }, async t => {
  const env = process.env;
  process.env = { ...env, REDIS_URL: '', VERCEL: '1', VERCEL_ENV: 'test' };
  const { server, io: hub } = require('../server/index');
  process.env = env;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const seats = [];
  t.after(async () => {
    for (const seat of seats) seat.disconnect();
    await hub.close();
  });
  let roomCode;
  for (let i = 0; i < 3; i++) {
    const seat = io('http://127.0.0.1:' + server.address().port, {
      path: '/api/socket', addTrailingSlash: false, transports: ['websocket'], reconnection: false,
    });
    seats.push(seat);
    await once(seat, 'connect');
    seat.emit(i ? 'join-room' : 'create-room', { roomCode, playerId: 'p' + i, username: 'Seat' + i });
    const [reply] = await once(seat, i ? 'room-joined' : 'room-created');
    roomCode = reply.roomCode;
  }
  const [host, a, b] = seats;
  host.emit('start-game');
  await once(a, 'game-started');
  host.emit('kick-player', { roomCode, playerId: 'p1' });
  assert.match((await once(host, 'error'))[0].message, /vote/);
  const vote = { targetPlayerId: 'p0' };
  a.emit('vote-kick', vote);
  const [update] = await once(b, 'vote-kick-updated');
  assert.equal(update.requiredVotes, 2);
  a.emit('vote-kick', vote);
  a.emit('get-game-state');
  const [state] = await once(a, 'game-state-update');
  assert.equal(state.gameState.currentPlayerId, 'p0');
  b.emit('vote-kick', vote);
  const [{ gameState }] = await once(a, 'vote-kick-resolved');
  assert.equal(gameState.currentPlayerId, 'p1');
  assert.ok(gameState.turnExpiresAt > Date.now());
  a.emit('vote-kick', { targetPlayerId: 'p2' });
  assert.match((await once(a, 'error'))[0].message, /two eligible voters/);
  let victories = 0;
  a.on('game:over', () => victories++);
  b.emit('declare-bankruptcy');
  await once(a, 'game:over');
  a.emit('declare-bankruptcy');
  a.emit('get-game-state');
  const [final] = await once(a, 'game-state-update');
  assert.equal(final.gameState.winner, 'p1');
  assert.equal(victories, 1);
});
