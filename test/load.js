// Run with node test/load.js. Always bind to loopback with a fresh in-memory store.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { fork } = require('node:child_process');
const { commandSocket: io } = require('./socketCommands');

if (process.send) {
  const { server } = require('../server/index.js');
  server.listen(0, '127.0.0.1', () => process.send(server.address().port));
} else {
  const child = fork(__filename, [], {
    env: { ...process.env, VERCEL: '1', VERCEL_ENV: 'test', REDIS_URL: '' },
    silent: true, windowsHide: true,
  });
  child.stdout.resume();
  child.on('exit', code => { if (code) process.exitCode = code; });
  child.stderr.pipe(process.stderr);
  const clients = new Set();
  const wait = async (socket, event) =>
    (await once(socket, event, { signal: AbortSignal.timeout(15000) }))[0];

  async function play(port, index) {
    const connect = async () => {
      const socket = io('http://127.0.0.1:' + port, {
        path: '/api/socket', addTrailingSlash: false, transports: ['websocket'], reconnection: false,
      });
      clients.add(socket);
      await wait(socket, 'connect');
      return socket;
    };
    const seats = await Promise.all(Array.from({ length: 5 }, connect));
    const [host, guest] = seats;
    const identity = i => ({ username: 'Seat' + i, playerId: index + '-' + i });
    host.emit('create-room', identity(0));
    const { roomCode } = await wait(host, 'room-created');
    await Promise.all(seats.slice(1).map((socket, i) => {
      socket.emit('join-room', { roomCode, ...identity(i + 1) });
      return wait(socket, 'room-joined');
    }));
    const broadcast = async (command, event) => {
      const pending = seats.map(socket => wait(socket, event));
      host.emit(command, { roomCode, requestId: 'roll-' + index });
      const results = await Promise.all(pending);
      for (const { gameState } of results) {
        assert.equal(gameState.roomCode, roomCode);
        assert.deepEqual(gameState.players, results[0].gameState.players);
      }
      return results;
    };
    const [{ reconnectToken }] = await broadcast('start-game', 'game-started');
    let [{ gameState }] = await broadcast('roll-dice', 'dice-rolled');
    if (gameState.pendingAction?.type === 'buy-decision') {
      [{ gameState }] = await broadcast('buy-property', 'property-bought');
    }
    const offline = wait(guest, 'player-disconnected');
    host.disconnect();
    assert.equal((await offline).playerId, identity(0).playerId);
    const replacement = await connect();
    replacement.emit('join-room', { roomCode, ...identity(0), reconnectToken });
    const restored = await wait(replacement, 'room-joined');
    assert.ok(restored.reconnectToken && restored.reconnectToken !== reconnectToken);
    gameState.players[identity(0).playerId].disconnectExpiresAt = null;
    for (const key of ['roomCode', 'currentPlayerId', 'turnPhase', 'lastDiceRoll', 'players']) {
      assert.deepEqual(restored.gameState[key], gameState[key]);
    }
  }

  wait(child, 'message').then(async port => {
    const start = performance.now();
    await Promise.all(Array.from({ length: 20 }, (_, index) => play(port, index)));
    console.log('20 rooms, 100 players, 20 host reconnects passed in', Math.round(performance.now() - start), 'ms');
  }).finally(() => {
    for (const socket of clients) socket.disconnect();
    child.kill();
  });
}
