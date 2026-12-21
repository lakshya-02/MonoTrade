const { randomInt, randomUUID } = require('node:crypto');
const { serialize, deserialize } = require('node:v8');
const { GameEngine } = require('./gameEngine');
const { getPublicRoomSummaries } = require('./roomPolicy');

// v8 preserves the engine's Maps, Sets, deck order and shared references.
function decode(value) {
  if (!value) return;
  const room = deserialize(Buffer.from(value, 'base64'));
  if (room.engine) Object.setPrototypeOf(room.engine, GameEngine.prototype);
  return room;
}

// Compare the version, save and fan out together. A concurrent command retries
// on the winning snapshot without leaking a speculative dice roll to clients.
const commit = `
  if (redis.call('hget', KEYS[1], 'version') or '') ~= ARGV[1] then return 0 end
  if ARGV[3] == '' then
    redis.call('del', KEYS[1])
  else
    redis.call('hset', KEYS[1], 'version', ARGV[2], 'room', ARGV[3])
    redis.call('expire', KEYS[1], ARGV[4])
  end
  if ARGV[5] == '1' then
    redis.call('zadd', KEYS[2], ARGV[6], KEYS[1])
  else
    redis.call('zrem', KEYS[2], KEYS[1])
  end
  redis.call('publish', KEYS[3], ARGV[7])
  return 1
`;

function installRoomRuntime(io, apply) {
  const prefix = (process.env.ROOM_NAMESPACE || 'monotrade:v1') + ':';
  const directory = prefix + 'public';
  const channel = prefix + 'events';
  const local = new Map();
  const timers = new Map();
  const url = process.env.REDIS_URL;
  if (!url && process.env.VERCEL_ENV === 'production') throw Error('Production rooms require Redis');
  const redis = url ? new (require('ioredis'))(url, { maxRetriesPerRequest: 2, connectTimeout: 5000 }) : null;
  const subscriber = redis && redis.duplicate();
  const ready = subscriber?.subscribe(channel);
  ready?.catch(() => console.error('Room subscription unavailable'));
  subscriber?.on('message', (_, message) => deliver(JSON.parse(message)));
  // Recover a missed notification by having each client reauthenticate and fetch state.
  subscriber?.on('close', () => {
    for (const socket of io.sockets.sockets.values()) socket.conn.close();
  });

  function deliver({ code, clients, events, deadline }) {
    for (const [ids, event, payload] of events) {
      for (const id of ids) io.sockets.sockets.get(id)?.emit(event, payload);
    }
    clearTimeout(timers.get(code));
    timers.delete(code);
    if (!redis && local.has(code) && !clients.some(id => io.sockets.sockets.has(id))) {
      const ttl = local.get(code).gameStarted ? 604800000 : 30000;
      timers.set(code, setTimeout(() => {
        local.delete(code);
        timers.delete(code);
      }, ttl).unref());
      return;
    }
    if (!deadline || !clients.some(id => io.sockets.sockets.has(id))) return;
    const wake = () => run(null, 'deadline', { code }).catch(() => {
      console.error('Retrying room deadline');
      timers.set(code, setTimeout(wake, 1500));
    });
    timers.set(code, setTimeout(wake, Math.max(0, deadline - Date.now())));
  }

  async function read(code) {
    if (!redis) return local.get(code);
    return decode(await redis.hget(prefix + code, 'room'));
  }

  async function list() {
    if (!redis) return local;
    await redis.zremrangebyscore(directory, '-inf', Date.now() - 86400000);
    const keys = await redis.zrange(directory, 0, -1);
    const rooms = new Map();
    if (keys.length) {
      const pipeline = redis.pipeline();
      for (const key of keys) pipeline.hget(key, 'room');
      const rows = await pipeline.exec();
      for (const [err, value] of rows) {
        if (err) throw err;
        const room = decode(value);
        if (room) rooms.set(room.code, room);
      }
    }
    return rooms;
  }

  async function run(raw, action, data) {
    await ready;
    if (action === 'list-public-rooms') {
      if (typeof data === 'function') data(getPublicRoomSummaries(await list()).map(
        ({ code, playerCount, maxPlayers }) => ({ code, count: playerCount, capacity: maxPlayers })
      ));
      return;
    }
    const id = raw?.id;
    const current = raw?.data.roomCode;
    if (current && ['create-room', 'quick-play', 'join-room'].includes(action)
        && (action !== 'join-room' || (data.code || data.roomCode) !== current)) {
      return raw.emit('error', { message: 'Leave your current room first.' });
    }
    for (let attempt = 0; attempt < 10; attempt++) {
      let event = action;
      let code = current;
      let input = data;
      if (event === 'quick-play') {
        const rooms = await list();
        const name = String(data.username || data.playerName || 'Player').trim().slice(0, 32).toLowerCase();
        const match = getPublicRoomSummaries(rooms).find(({ code }) =>
          !rooms.get(code).players.some(p => p.id === data.playerId || p.username.toLowerCase() === name));
        event = match ? 'join-room' : 'create-room';
        input = { ...data, visibility: 'public', code: match?.code };
      }
      if (event === 'create-room') code = randomInt(36 ** 6).toString(36).padStart(6, '0').toUpperCase();
      if (event === 'join-room' || event === 'deadline') code = input.code || input.roomCode;
      if (typeof code !== 'string' || !/^[A-Z0-9]{6}$/.test(code)) {
        if (event !== 'disconnect') raw?.emit('error', { message: 'Room not found.' });
        return;
      }
      const before = await read(code);
      if (event === 'create-room' && before) continue;
      if (action === 'quick-play' && event === 'join-room' &&
          (!before || before.visibility !== 'public' || before.gameStarted || before.players.length >= before.settings.maxPlayers)) continue;
      if (current && !before?.players.some(p => p.socketId === id)) {
        delete raw.data.roomCode;
        if (event !== 'disconnect') raw.emit('room-error', { message: 'This seat is no longer active here.' });
        return;
      }
      const version = before?.version || '';
      const rooms = new Map();
      if (before) rooms.set(code, redis ? before : decode(serialize(before).toString('base64')));
      const events = [];
      const clients = () => rooms.get(code)?.players.map(p => p.socketId) || [];
      const to = (target, except) => ({
        emit(name, payload) {
          const ids = target === code ? clients().filter(i => i !== except) : [target];
          events.push([ids, name, payload]);
        }
      });
      if (event === 'deadline') {
        const due = [...(before?.deadlines || [])].sort((a,b) => a[1] - b[1])[0];
        if (!due) return;
        // A timeout can wake before the wall clock reaches the stored deadline.
        if (due[1] > Date.now()) return deliver({ code, clients: clients(), events, deadline: due[1] });
        input = due[0];
      }
      apply(rooms, { id, emit: to(id).emit, to: target => to(target, id) }, { to }, event, [input], code);
      const room = rooms.get(code);
      if ((!before && !room) || events.length && events.every(([,name]) => ['error', 'room-error', 'roll-rejected'].includes(name))) {
        for (const [,name,payload] of events) raw?.emit(name, payload);
        return;
      }
      if (room?.engine?.gameOver) room.deadlines.clear();
      const deadline = room?.deadlines.size ? Math.min(...room.deadlines.values()) : null;
      const packet = { code, clients: clients(), events, deadline };
      if (room) {
        room.version = randomUUID();
        room.createdAt ??= Date.now();
      }
      if (redis) {
        const saved = await redis.eval(commit, 3, prefix + code, directory, channel, version,
          room?.version || '', room ? serialize(room).toString('base64') : '', room?.gameStarted ? 604800 : 86400,
          room?.visibility === 'public' && !room.gameStarted ? 1 : 0, room?.createdAt || 0, JSON.stringify(packet));
        if (!saved) continue;
      } else {
        if (local.get(code)?.version !== before?.version) continue;
        if (room) local.set(code, room);
        else local.delete(code);
        deliver(packet);
      }
      if (raw && clients().includes(id)) raw.data.roomCode = code;
      return;
    }
    throw Error('Busy room');
  }
  const requiresObject = new Set([
    'quick-play', 'create-room', 'join-room', 'change-avatar', 'kick-player', 'vote-kick',
    'update-lobby-settings', 'place-bid', 'build-house', 'sell-house', 'mortgage-property',
    'unmortgage-property', 'propose-trade', 'respond-trade', 'auction-bid', 'send-chat'
  ]);

  io.on('connection', socket => {
    socket.use(([event, data], next) => {
      if (requiresObject.has(event) || (data !== undefined && ['start-game', 'roll-dice'].includes(event))) {
        if (!data || typeof data !== 'object' || Array.isArray(data)
            || (data.settings !== undefined && (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)))) {
          return socket.emit('error', { message: 'Invalid request.' });
        }
      }
      if (['create-room', 'quick-play', 'join-room'].includes(event)) {
        const name = data.username || data.playerName || 'Player';
        if (typeof name !== 'string' || /[<>]/.test(name)
            || (data.playerId !== undefined && (typeof data.playerId !== 'string'
              || !/^[a-zA-Z0-9_-]{1,128}$/.test(data.playerId) || data.playerId in Object.prototype))) {
          return socket.emit('error', { message: 'Invalid player name or ID.' });
        }
      }
      next();
    });
    let queue = Promise.resolve();
    const enqueue = (event, data) => {
      queue = queue.then(() => run(socket, event, data)).catch(error => {
        console.error('Room command failed', event, error.name, error.message.slice(0,100));
        socket.emit('error', { message: 'Room temporarily unavailable. Please retry.' });
      });
    };
    for (const event of [...requiresObject, 'list-public-rooms', 'start-game', 'roll-dice', 'buy-property',
      'decline-property', 'pass-auction', 'end-turn', 'pay-jail-fee', 'use-jail-card', 'disconnect',
      'get-game-state', 'auction-pass', 'declare-bankruptcy']) {
      socket.on(event, data => enqueue(event, data));
    }
  });
}

module.exports = { installRoomRuntime };
