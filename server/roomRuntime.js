const { randomInt, randomUUID } = require('node:crypto');
const { serialize, deserialize } = require('node:v8');
const { GameEngine } = require('./gameEngine');
const { getPublicRoomSummaries, canReconnect } = require('./roomPolicy');
const { DistributedAbuseGate } = require('./distributedAbuseGate');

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
  redis.call('zremrangebyscore', KEYS[4], '-inf', ARGV[8])
  if ARGV[1] == '' and ARGV[3] ~= '' and redis.call('zcard', KEYS[4]) >= tonumber(ARGV[9]) then return 2 end
  if ARGV[3] == '' then
    redis.call('del', KEYS[1])
    redis.call('zrem', KEYS[4], KEYS[1])
  else
    redis.call('hset', KEYS[1], 'version', ARGV[2], 'room', ARGV[3])
    redis.call('expire', KEYS[1], ARGV[4])
    redis.call('zadd', KEYS[4], tonumber(ARGV[8]) + tonumber(ARGV[4]) * 1000, KEYS[1])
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
  const registry = prefix + 'room-capacity';
  const maxRooms = 500;
  const maxListedRooms = 100;
  const maxConnections = 500;
  let globalBudget = { tokens: 500, updated: Date.now() };
  const discoveryBudget = { tokens: 240, updated: Date.now() };
  let discoveryCache = null;
  let discoveryInFlight = null;
  const roomBudgets = new Map();
  const local = new Map();
  const timers = new Map();
  const url = process.env.REDIS_URL;
  if (!url && process.env.VERCEL_ENV === 'production') throw Error('Production rooms require Redis');
  const redis = url ? new (require('ioredis'))(url, { maxRetriesPerRequest: 2, connectTimeout: 5000 }) : null;
  const distributedGate = new DistributedAbuseGate(redis, prefix);
  const subscriber = redis && redis.duplicate();
  const ready = subscriber?.subscribe(channel);
  ready?.catch(() => console.error('Room subscription unavailable'));
  subscriber?.on('message', (_, message) => deliver(JSON.parse(message)));
  // Recover a missed notification by having each client reauthenticate and fetch state.
  subscriber?.on('close', () => {
    for (const socket of io.sockets.sockets.values()) socket.conn.close();
  });

  function deliver({ code, clients, events, deadline, transient }) {
    for (const [ids, event, payload] of events) {
      for (const id of ids) io.sockets.sockets.get(id)?.emit(event, payload);
    }
    if (transient) return;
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
    if (!redis) return new Map([...local].filter(([,room]) => room.visibility === 'public' && !room.gameStarted).slice(0, maxListedRooms));
    await redis.zremrangebyscore(directory, '-inf', Date.now() - 86400000);
    const keys = await redis.zrange(directory, 0, maxListedRooms - 1);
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

  function cachedDiscovery(maxAge = 10000) {
    return discoveryCache && Date.now() - discoveryCache.at <= maxAge ? discoveryCache.rows : [];
  }

  async function discover(raw, callback) {
    if (typeof callback !== 'function') return;
    try {
      await ready;
      if (!await distributedGate.allow(raw, 'list-public-rooms', null)) return callback(cachedDiscovery());
      if (discoveryCache && Date.now() - discoveryCache.at <= 2000) return callback(discoveryCache.rows);
      if (!discoveryInFlight) {
        discoveryInFlight = list().then(rooms => {
          const rows = getPublicRoomSummaries(rooms).map(
            ({code,playerCount,maxPlayers}) => ({code,count:playerCount,capacity:maxPlayers})
          );
          discoveryCache = {rows, at:Date.now()};
          return rows;
        }).finally(() => { discoveryInFlight = null; });
      }
      return callback(await discoveryInFlight);
    } catch {
      // A listing outage must not cause unbounded retries or false room joins.
      return callback(cachedDiscovery());
    }
  }

  async function run(raw, action, data) {
    if (action === 'list-public-rooms') return discover(raw, data);
    await ready;
    // Deadlines/disconnects must settle even while client traffic is throttled.
    const budgeted = raw && action !== 'disconnect' && action !== 'deadline';
    const reconnectProbe = Boolean(budgeted && action === 'join-room' &&
      typeof data?.reconnectToken === 'string' && /^[A-Za-z0-9_-]{32}$/.test(data.reconnectToken));
    const admission = budgeted && !reconnectProbe &&
      (!raw.data.roomCode || ['create-room','join-room','quick-play'].includes(action));
    if ((admission || reconnectProbe) && !await distributedGate.allow(raw, reconnectProbe ? 'reconnect-probe' : action, null)) {
      return raw.emit('error', { message: 'Too many requests. Try again shortly.' });
    }
    let charged = Boolean(admission);
    let reconnectCharged = false;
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
      if (reconnectProbe) {
        // Possession of a token-shaped string is not authentication. Require
        // the current room's existing non-kicked seat and exact stored token.
        // An invalid reconnect may never become a fresh lobby join.
        if (!before || !canReconnect(before, input.playerId, input.reconnectToken)) {
          return raw.emit('room-error', { message: 'Reconnect session expired. Please rejoin from a fresh invite.' });
        }
        if (!reconnectCharged) {
          if (!await distributedGate.allow(raw,'reconnect-verified',{roomCode:code,playerId:input.playerId})) {
            return raw.emit('error', { message: 'Reconnect rate limit reached. Try again shortly.' });
          }
          reconnectCharged = true;
          charged = true;
        }
      }

      if (!redis && event === 'create-room' && local.size >= maxRooms) {
        return raw?.emit('error', { message: 'Room capacity reached. Try again later.' });
      }
      if (before && event !== 'deadline' && event !== 'disconnect' && [...before.deadlines.values()].some(due => due <= Date.now())) {
        await run(null, 'deadline', { code });
        continue;
      }
      if (action === 'quick-play' && event === 'join-room' &&
          (!before || before.visibility !== 'public' || before.gameStarted || before.players.length >= before.settings.maxPlayers)) continue;
      if (current && !before?.players.some(p => p.socketId === id)) {
        delete raw.data.roomCode;
        if (event !== 'disconnect') raw.emit('room-error', { message: 'This seat is no longer active here.' });
        return;
      }
      if (event === 'join-room' && !current) {
        const existing = before?.players.find(player => player.id === input.playerId);
        if (existing?.connected && existing.socketId !== id && io.sockets.sockets.has(existing.socketId)) {
          return raw.emit('room-error', { message: 'Reconnect denied: this seat is still connected.' });
        }
      }
      // Never charge a target room merely because a stranger supplied its code.
      // Validate the stored socket membership first; charge once, even on CAS retry.
      if (budgeted && !charged) {
        const player = before?.players.find(p => p.socketId === id && p.connected !== false);
        if (!player) return raw.emit('room-error', { message: 'This seat is no longer active here.' });
        if (!await distributedGate.allow(raw, action, { roomCode: code, playerId: player.id })) {
          return raw.emit('error', { message: 'Too many requests. Try again shortly.' });
        }
        charged = true;
      }
      const version = before?.version || '';
      const rooms = new Map();
      if (before) rooms.set(code, redis ? before : decode(serialize(before).toString('base64')));
      const events = [];
      const clients = () => rooms.get(code)?.players.filter(p => p.connected !== false).map(p => p.socketId) || [];
      const sanitizePlayer = player => {
        if (!player || typeof player !== 'object') return player;
        const { socketId, reconnectToken, ...publicPlayer } = player;
        return publicPlayer;
      };
      const sanitize = payload => {
        if (!payload || typeof payload !== 'object') return payload;
        const safe = { ...payload };
        if (safe.player) safe.player = sanitizePlayer(safe.player);
        if (Array.isArray(safe.players)) safe.players = safe.players.map(sanitizePlayer);
        return safe;
      };
      const to = (target, except) => ({
        emit(name, payload) {
          const ids = target === code ? clients().filter(i => i !== except) : [target];
          events.push([ids, name, sanitize(payload)]);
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
      if (event === 'get-game-state') {
        for (const [,name,payload] of events) raw?.emit(name,payload);
        return;
      }
      if (event === 'send-chat') {
        if (redis) {
          const published = await redis.eval("if (redis.call('hget', KEYS[1], 'version') or '') ~= ARGV[1] then return 0 end redis.call('publish', KEYS[2], ARGV[2]) return 1", 2, prefix + code, channel, version, JSON.stringify({ code, clients: clients(), events, deadline: null, transient: true }));
          if (!published) continue;
        } else {
          if (local.get(code)?.version !== before?.version) continue;
          deliver({ code, clients: clients(), events, deadline: null, transient: true });
        }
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
        const saved = await redis.eval(commit, 4, prefix + code, directory, channel, registry, version,
          room?.version || '', room ? serialize(room).toString('base64') : '', room?.gameStarted ? 604800 : 86400,
          room?.visibility === 'public' && !room.gameStarted ? 1 : 0, room?.createdAt || 0, JSON.stringify(packet), Date.now(), maxRooms);
        if (saved === 2) return raw?.emit('error', { message: 'Room capacity reached. Try again later.' });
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

  const actions = new Set([...requiresObject, 'list-public-rooms', 'start-game', 'roll-dice', 'buy-property',
    'decline-property', 'pass-auction', 'end-turn', 'pay-jail-fee', 'use-jail-card', 'disconnect',
    'get-game-state', 'auction-pass', 'declare-bankruptcy']);
  const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && !(id in Object.prototype) && id !== 'everyone';
  const charge = (bucket, rate, max, cost = 1) => {
    const now = Date.now();
    bucket.tokens = Math.min(max, bucket.tokens + Math.max(0, now - bucket.updated) * rate / 1000);
    bucket.updated = now;
    if (bucket.tokens < cost) return false;
    bucket.tokens -= cost;
    return true;
  };
  io.on('connection', socket => {
    if (io.sockets.sockets.size > maxConnections) { socket.disconnect(true); return; }
    const budget = { tokens: 24, updated: Date.now() };
    const listBudget = { tokens: 4, updated: Date.now() };
    const joinBudget = { tokens: 8, updated: Date.now() };
    const chatBudget = { tokens: 6, updated: Date.now() };
    let violations = 0;
    let queued = 0;
    socket.use(([event, data], next) => {
      if (!actions.has(event) || event === 'disconnect') return;
      const listing = event === 'list-public-rooms';
      if (listing && typeof data !== 'function') return;
      const cost = 1;
      let roomBudget = null;
      const roomCode = socket.data.roomCode;
      if (roomCode && !listing) {
        if (!roomBudgets.has(roomCode)) {
          if (roomBudgets.size >= maxRooms * 2) {
            for (const [code, bucket] of roomBudgets) if (Date.now() - bucket.updated > 60000) roomBudgets.delete(code);
          }
          if (roomBudgets.size >= maxRooms * 2) roomBudgets.delete(roomBudgets.keys().next().value);
          roomBudgets.set(roomCode, { tokens: 50, updated: Date.now() });
        }
        roomBudget = roomBudgets.get(roomCode);
      }
      const joins = ['create-room','join-room','quick-play'].includes(event);
      const budgetExceeded = listing
        ? !charge(listBudget,1,4) || !charge(discoveryBudget,60,240)
        : !charge(budget,8,24,cost) || !charge(globalBudget,300,500,cost)
          || (roomBudget && !charge(roomBudget,25,50,cost)) || (joins && !charge(joinBudget,1,8))
          || (event === 'send-chat' && !charge(chatBudget,1,6));
      if (queued >= 16 || budgetExceeded) {
        if (listing) data(cachedDiscovery());
        if (++violations <= 2 && !listing) socket.emit('error', { message: 'Too many requests. Try again shortly.' });
        if (violations >= 12) socket.disconnect(true);
        return;
      }
      violations = Math.max(0, violations - 1);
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
              || !validId(data.playerId)))) {
          return socket.emit('error', { message: 'Invalid player name or ID.' });
        }
      }
      if (event === 'roll-dice' && data?.requestId !== undefined && !validId(data.requestId)) return socket.emit('error', { message: 'Invalid roll request.' });
      if (event === 'join-room' && data.reconnectToken !== undefined && data.reconnectToken !== null && (typeof data.reconnectToken !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(data.reconnectToken))) return socket.emit('room-error', { message: 'Invalid session token.' });
      if (event === 'send-chat' && (typeof data.message !== 'string' || (data.targetPlayerId !== undefined && data.targetPlayerId !== null && data.targetPlayerId !== 'everyone' && !validId(data.targetPlayerId)))) return socket.emit('error', { message: 'Invalid chat request.' });
      if (['build-house','sell-house','mortgage-property','unmortgage-property'].includes(event) && (!Number.isSafeInteger(data.position) || data.position < 0 || data.position >= 40)) return socket.emit('error', { message: 'Invalid property.' });
      next();
    });
    let queue = Promise.resolve();
    const enqueue = (event, data) => {
      if (event !== 'disconnect' && !socket.connected && socket.connected !== undefined) return;
      queued++;
      queue = queue.then(() => run(socket, event, data)).catch(error => {
        console.error('Room command failed', event, error.name, error.message.slice(0,100));
        socket.emit('error', { message: 'Room temporarily unavailable. Please retry.' });
      }).finally(() => { queued--; });
    };
    for (const event of actions) {
      socket.on(event, data => enqueue(event, data));
    }
  });
}

module.exports = { installRoomRuntime };
