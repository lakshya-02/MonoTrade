// Run explicitly against a disposable Redis instance: REDIS_URL=... node test/redis-recovery.js
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const net = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const Redis = require('ioredis');
const { commandSocket: io } = require('./socketCommands');

assert.ok(process.env.REDIS_URL, 'Set REDIS_URL to a test Redis instance');
const namespace = 'monotrade-test-' + randomUUID();
const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 2 });
const observer = redis.duplicate();
let publications = 0;
let credentialPublished = false;
observer.on('message', (_, message) => {
  publications++;
  credentialPublished ||= message.includes('"reconnectToken"');
});
const servers = new Set();
const clients = new Set();

async function startServer() {
  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.execPath, [require.resolve('../server/index.js')], {
    env: { ...process.env, VERCEL: '', PORT: String(port), ROOM_NAMESPACE: namespace },
    windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'],
  });
  servers.add(child);
  return 'http://127.0.0.1:' + port;
}

async function crashServers() {
  await Promise.all([...servers].map(async child => {
    servers.delete(child);
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exit = once(child, 'exit');
    child.kill('SIGKILL');
    await exit;
  }));
}

function wait(socket, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for ' + event)), 12000);
    socket.once(event, payload => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function connect(url) {
  const socket = io(url, {
    path: '/api/socket', addTrailingSlash: false, transports: ['websocket'],
    autoConnect: false, forceNew: true, reconnectionDelay: 100, reconnectionDelayMax: 300,
  });
  clients.add(socket);
  const ready = wait(socket, 'connect');
  socket.connect();
  await ready;
  socket.io.reconnection(false);
  return socket;
}

function request(socket, event, data, response) {
  const pending = wait(socket, response);
  socket.emit(event, data);
  return pending;
}

// Reconnects change the connection flags, activity log and clocks.
function snapshot(state) {
  const { roomCode, playerOrder, currentPlayerId, turnPhase, lastDiceRoll,
    doublesCount, pendingAction, settings, mortgagedProperties, players } = state;
  return { roomCode, playerOrder, currentPlayerId, turnPhase, lastDiceRoll,
    doublesCount, pendingAction, settings, mortgagedProperties,
    players: playerOrder.map(id => {
      const { isConnected, disconnectExpiresAt, ...player } = players[id];
      return player;
    }) };
}

async function testRecovery() {
  await observer.subscribe(namespace + ':events');
  const host = { playerId: 'host', username: 'River' };
  const guest = { playerId: 'guest', username: 'Pine' };
  let [a, b] = await Promise.all([startServer(), startServer()]);
  let [one, two] = await Promise.all([connect(a), connect(b)]);
  const created = await request(one, 'create-room', {
    ...host, settings: { startingMoney: 2000, turnTimer: 99999 },
  }, 'room-created');
  const { roomCode } = created;
  const joined = wait(one, 'player-joined');
  await request(two, 'join-room', { ...guest, roomCode }, 'room-joined');
  assert.equal((await joined).players.length, 2);
  const started = Promise.all([wait(one, 'game-started'), wait(two, 'game-started')]);
  one.emit('start-game', { roomCode });
  const [hostGame, guestGame] = await started;
  async function assertPrivateStorage(secrets) {
    const snapshot = Buffer.from(await redis.hget(namespace + ':' + roomCode, 'room'), 'base64');
    assert.ok(snapshot.length > 0);
    assert.ok(secrets.every(token => token && !snapshot.includes(token)
      && !snapshot.includes(Buffer.from(token, 'base64url'))));
    assert.ok(publications > 0);
    assert.equal(credentialPublished, false);
  }
  await assertPrivateStorage([hostGame.reconnectToken, guestGame.reconnectToken]);
  assert.deepEqual(snapshot(hostGame.gameState), snapshot(guestGame.gameState));
  assert.equal(hostGame.gameState.currentPlayerId, host.playerId);
  assert.equal(hostGame.gameState.players.host.money, 2000);
  const intruder = await connect(b);
  async function rejectToken(reconnectToken) {
    const error = await request(intruder, 'join-room', { ...host, roomCode, reconnectToken }, 'room-error');
    assert.match(error.message, /reconnect|expired|session|token/i);
  }
  await rejectToken('invalid');
  assert.ok(hostGame.reconnectToken === created.reconnectToken, "Starting the match must not invalidate the existing tab credential.");
  intruder.disconnect();

  const rolls = Promise.all([wait(one, 'dice-rolled'), wait(two, 'dice-rolled'), wait(two, 'roll-rejected')]);
  one.emit('roll-dice', { requestId: 'host-roll' });
  two.emit('roll-dice', { requestId: 'guest-roll' });
  const [rolled, observed, rejected] = await rolls;
  assert.equal(rejected.requestId, 'guest-roll');
  assert.equal(rolled.playerId, host.playerId);
  assert.deepEqual(observed.dice, rolled.dice);
  let expected = snapshot(rolled.gameState);
  assert.deepEqual(snapshot(observed.gameState), expected);
  assert.deepEqual(expected.lastDiceRoll, rolled.dice);
  if (expected.turnPhase === 'end-turn') {
    // A ready end-turn has its own absolute deadline, even in an unlimited
    // room. Finish it before waiting on worker leases so the recovery check
    // compares a stable turn while retaining the authoritative dice result.
    const changed = Promise.all([wait(one, 'turn-changed'), wait(two, 'turn-changed')]);
    one.emit('end-turn', { roomCode });
    const [first, second] = await changed;
    expected = snapshot(first.gameState);
    assert.deepEqual(snapshot(second.gameState), expected);
    assert.deepEqual(expected.lastDiceRoll, rolled.dice);
  }

  let tokens = [hostGame.reconnectToken, guestGame.reconnectToken];
  async function rejoinBoth() {
    [one, two] = await Promise.all([connect(b), connect(a)]);
    const restored = await Promise.all([one, two].map((socket, i) =>
      request(socket, 'join-room', {
        ...[host, guest][i], roomCode, reconnectToken: tokens[i],
      }, 'room-joined')));
    await assertPrivateStorage([...tokens, ...restored.map(reply => reply.reconnectToken)]);
    tokens = restored.map(({ gameState, reconnectToken }, i) => {
      assert.deepEqual(snapshot(gameState), expected);
      assert.ok(reconnectToken && reconnectToken !== tokens[i], 'Reconnect token must rotate');
      return reconnectToken;
    });
    for (const [index, socket] of [one, two].entries()) {
      socket.emit('confirm-reconnect-token', { roomCode, token: tokens[index] });
    }
    for (const socket of [one, two]) {
      const { gameState } = await request(socket, 'get-game-state', {}, 'game-state-update');
      assert.ok(Object.values(gameState.players).every(p => p.isConnected));
      assert.deepEqual(snapshot(gameState), expected);
    }
  }

  // Kill both processes without disconnect callbacks or a graceful persistence pass.
  const leases = [];
  let cursor = '0';
  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', `${namespace}:{presence}:*`);
    leases.push(...keys);
    cursor = nextCursor;
  } while (cursor !== '0');
  assert.equal(leases.length, 2, 'Both room workers must hold a lease before the crash');
  await crashServers();
  // The test must allow the real leases to expire. A live lease deliberately
  // prevents another worker from reassigning the authenticated seat.
  const expiryTimeout = Date.now() + 55000;
  while ((await redis.mget(...leases)).some(value => value !== null)) {
    assert.ok(Date.now() < expiryTimeout, 'Crashed worker leases did not expire');
    await delay(250);
  }
  [a, b] = await Promise.all([startServer(), startServer()]);
  await rejoinBoth();
  const replay = await connect(a);
  const stale = await request(replay, 'join-room', { ...host, roomCode, reconnectToken: hostGame.reconnectToken }, 'room-error');
  assert.match(stale.message, /reconnect|expired|session/i);
  replay.disconnect();
  const offline = wait(two, 'player-disconnected');
  one.disconnect();
  assert.equal((await offline).playerId, host.playerId);
  two.disconnect();
  // No observer is left to acknowledge the last disconnect.
  await delay(500);
  await rejoinBoth();
  console.log('Cross-server play, stale token rejection, crash recovery and full disconnect recovery passed');
}

testRecovery().finally(async () => {
  for (const client of clients) client.disconnect();
  await crashServers();
  observer.disconnect();
  redis.disconnect();
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
