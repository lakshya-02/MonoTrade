const { syncEndTurnDeadline } = require('./endTurnPolicy');
const { generateKeySync, randomInt, randomUUID } = require('node:crypto');
const { serialize, deserialize } = require('node:v8');
const { GameEngine } = require('./gameEngine');
const { getPublicRoomSummaries, canReconnect, SEAT_RECOVERY_MS } = require('./roomPolicy');
const { validToken, upgradeCredentials, wrapToken, unwrapToken } = require('./seatCredentials');
const { DistributedAbuseGate } = require('./distributedAbuseGate');
const { RoomPresence } = require('./roomPresence');
const { MUTATING_COMMANDS: idempotentActions, validSequence, fingerprintCommandPayload } = require('./commandProtocol');

// v8 preserves the engine's Maps, Sets, deck order and shared references.
function decode(value) {
  if (!value) return;
  const room = deserialize(Buffer.from(value, 'base64'));
  upgradeCredentials(room);
  if (room.engine) Object.setPrototypeOf(room.engine, GameEngine.prototype);
  if (!room.seatRecoveryVersion) {
    for (const [key, due] of room.deadlines || []) {
      if (!key.startsWith('away:') && !key.startsWith('lobby:')) continue;
      const inMatch = key.startsWith('away:');
      const extended = due + SEAT_RECOVERY_MS - (inMatch ? 60000 : 30000);
      room.deadlines.set(key, extended);
      const player = inMatch && room.engine?.players.get(key.slice(5));
      if (player) player.disconnectExpiresAt = extended;
    }
    room.seatRecoveryVersion = 1;
  }
  return room;
}

// Compare the version, save and fan out together. A concurrent command retries
// on the winning snapshot without leaking a speculative dice roll to clients.
const commit = `
  if (redis.call('hget', KEYS[1], 'version') or '') ~= ARGV[1] then return 0 end
  if ARGV[10] ~= '' and (redis.call('get', KEYS[5]) or '0') ~= ARGV[10] then return 0 end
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
    if not redis.call('zscore', KEYS[2], KEYS[1]) then redis.call('incr', KEYS[5]) end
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
  const publicGeneration = prefix + 'public-generation';
  let localPublicGeneration = 0;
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
  // Only the worker holding the admitting socket can open its reply. Redis
  // notifications and room snapshots never carry usable seat credentials.
  const admissions = new WeakMap();
  const timers = new Map();
  // The delivery receipt stores a hash, not chat text, and is never part of room state.
  const chatReceipts = new Map();
  const CHAT_RECEIPT_MS = 120000;
  const MAX_LOCAL_CHAT_RECEIPTS = 40000;
  const url = process.env.REDIS_URL;
  if (!url && process.env.VERCEL_ENV === 'production') throw Error('Production rooms require Redis');
  const redis = url ? new (require('ioredis'))(url, { maxRetriesPerRequest: 2, connectTimeout: 5000 }) : null;
  const distributedGate = new DistributedAbuseGate(redis, prefix);
  const presence = new RoomPresence(redis, prefix, io.sockets.sockets);
  const subscriber = redis && redis.duplicate();
  const ready = subscriber?.subscribe(channel);
  ready?.catch(() => console.error('Room subscription unavailable'));
  subscriber?.on('message', (_, message) => deliver(JSON.parse(message)));
  // Recover a missed notification by having each client reauthenticate and fetch state.
  subscriber?.on('close', () => {
    for (const socket of io.sockets.sockets.values()) socket.conn.close();
  });

  function deliver({ code, clients, events, deadline, transient }) {
    for (const [ids, event, payload, wrappedToken] of events) {
      for (const id of ids) {
        const recipient = io.sockets.sockets.get(id);
        if (!recipient) continue;
        // This packet follows a committed removal. Release only the precise old
        // local binding; a delayed notification must not evict a newly joined seat.
        if (event === 'kicked' && payload?.playerId && recipient.data.roomCode === code
            && recipient.data.playerId === payload.playerId && !clients.includes(id)) {
          clearSocketBinding(recipient);
        }
        const admission = admissions.get(recipient);
        if (wrappedToken || (event === 'game-started' && admission?.code === code)) {
          // Older clients expect the same lobby bearer again at match start.
          // Preserve that contract without reading a token from room state.
          let reconnectToken;
          try {
            reconnectToken = unwrapToken(wrappedToken || admission.wrapped, admission.key);
          } catch {
            recipient.conn.close();
            continue;
          }
          if (payload.gameState) admissions.delete(recipient);
          else Object.assign(admission, { code, wrapped: wrappedToken });
          recipient.emit(event, { ...payload, reconnectToken });
        } else {
          recipient.emit(event, payload);
        }
      }
    }
    if (transient) return;
    clearTimeout(timers.get(code));
    timers.delete(code);
    if (!redis && local.has(code) && !clients.some(id => io.sockets.sockets.has(id))) {
      const ttl = local.get(code).gameStarted ? 604800000 : SEAT_RECOVERY_MS;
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

  function seatError(socket, event, message) {
    return socket?.emit(event, {
      message, roomCode: socket.data?.roomCode || null, serverTime: Date.now(), audience: 'seat'
    });
  }

  function chatResult(socket, chatId, accepted, message, duplicate = false) {
    return socket?.emit('chat-result', {
      chatId, accepted, message, duplicate, roomCode: socket.data?.roomCode || null,
      serverTime: Date.now(), audience: 'seat'
    });
  }

  function rejectRequest(socket, action, data, event, message) {
    // Correlate chat-specific failures without consuming unrelated errors.
    if (action === 'send-chat' && validId(data?.chatId)) return chatResult(socket, data.chatId, false, message);
    return seatError(socket, event, message);
  }

  function clearSocketBinding(socket) {
    admissions.delete(socket);
    delete socket.data.roomCode;
    delete socket.data.playerId;
  }

  async function run(raw, action, data) {
    if (action === 'list-public-rooms') return discover(raw, data);
    await ready;
    await presence.ensureLease();
    // Deadlines/disconnects must settle even while client traffic is throttled.
    const budgeted = raw && action !== 'disconnect' && action !== 'deadline';
    const reconnectProbe = budgeted && action === 'join-room' && validToken(data?.reconnectToken);
    const admission = budgeted && !reconnectProbe &&
      (!raw.data.roomCode || ['create-room','join-room','quick-play'].includes(action));
    if ((admission || reconnectProbe) && !await distributedGate.allow(raw, reconnectProbe ? 'reconnect-probe' : action, null)) {
      return rejectRequest(raw, action, data, 'error', 'Too many requests. Try again shortly.');
    }
    let charged = Boolean(admission);
    let reconnectCharged = false;
    const id = raw?.id;
    let current = raw?.data.roomCode;
    // A kick (host or vote) revokes the stored seat but does not disconnect the
    // transport. Check the authoritative room before enforcing a local binding
    // for new admissions; a removed client may immediately enter another room.
    // Never clear a valid binding based on a potentially delayed kick packet.
    if (current && ['create-room','join-room','quick-play'].includes(action)) {
      const bound = await read(current);
      if (!bound?.players.some(player => player.socketId === id && player.connected !== false)) {
        clearSocketBinding(raw);
        current = undefined;
      }
    }
    if (current && (idempotentActions.has(action) || action === 'send-chat' || action === 'confirm-reconnect-token' || action === 'leave-room' || action === 'get-game-state') && data?.roomCode != null && data.roomCode !== current) {
      return rejectRequest(raw, action, data, 'error', 'Room not found.');
    }
    if (current && ['create-room', 'quick-play', 'join-room'].includes(action)
        && (action !== 'join-room' || (data.code || data.roomCode) !== current)) {
      return seatError(raw, 'error', 'Leave your current room first.');
    }
    for (let attempt = 0; attempt < 10; attempt++) {
      let event = action;
      let code = current;
      let input = data;
      let creationGeneration = null;
      if (event === 'quick-play') {
        // Two simultaneous first entrants must not create separate empty rooms.
        // Compare the public-directory generation only on creation; joins use room CAS.
        const generation = redis ? (await redis.get(publicGeneration) || '0') : String(localPublicGeneration);
        const rooms = await list();
        const name = String(data.username || data.playerName || 'Player').trim().slice(0, 32).toLowerCase();
        const match = getPublicRoomSummaries(rooms).find(({ code }) =>
          !rooms.get(code).players.some(p => p.id === data.playerId || p.username.toLowerCase() === name));
        event = match ? 'join-room' : 'create-room';
        if (!match) creationGeneration = generation;
        input = { ...data, visibility: 'public', code: match?.code };
      }
      if (event === 'create-room') code = randomInt(36 ** 6).toString(36).padStart(6, '0').toUpperCase();
      if (event === 'join-room' || event === 'deadline' || event === 'presence-check') code = input.code || input.roomCode;
      if (typeof code !== 'string' || !/^[A-Z0-9]{6}$/.test(code)) {
        if (event !== 'disconnect') rejectRequest(raw, action, data, 'error', 'Room not found.');
        return;
      }
      const before = await read(code);
      if (event === 'create-room' && before) continue;
      let handoff = false;
      if (reconnectProbe) {
        // Possession of a token-shaped string is not authentication. Require
        // the current room's existing non-kicked seat and exact stored token.
        // An invalid reconnect may never become a fresh lobby join.
        if (!before || !canReconnect(before, input.playerId, input.reconnectToken)) {
          return seatError(raw, 'room-error', 'Reconnect session expired. Please rejoin from a fresh invite.');
        }
        const existing = before.players.find(player => player.id === input.playerId);
        const live = await presence.isConnected(existing);
        if (input.previousSocketId !== undefined) {
          handoff = !current && before.gameStarted && live && existing.socketId === input.previousSocketId;
          if (!handoff) return seatError(raw, 'room-error', 'Connection handoff expired.');
        }
        if (!handoff && !current && existing?.socketId !== id && live) {
          return seatError(raw, 'room-error', 'Reconnect denied: this seat is still connected.');
        }
        if (!reconnectCharged) {
          if (!await distributedGate.allow(raw,'reconnect-verified',{roomCode:code,playerId:input.playerId})) {
            return seatError(raw, 'error', 'Reconnect rate limit reached. Try again shortly.');
          }
          reconnectCharged = true;
          charged = true;
        }
      }

      if (!redis && event === 'create-room' && local.size >= maxRooms) {
        return seatError(raw, 'error', 'Room capacity reached. Try again later.');
      }
      // Reconcile only seats with an explicit expired worker lease before
      // interpreting overdue timers. This prevents a killed, entirely offline
      // match from being adjudicated as if its old sockets were still present.
      const checkPresence = before && (event === 'deadline' || event === 'presence-check' || reconnectProbe);
      const expired = checkPresence ? await presence.expiredSeats(before) : [];
      if (event === 'presence-check' && !expired.length) return;
      if (expired.length && event !== 'presence-check') {
        await run(null, 'presence-check', { code });
        continue;
      }
      // Old deployments did not record leases. Their connection flags are
      // ambiguous, so do not erase them or impose accumulated missed turns.
      // On the first valid reconnect only, give an overdue turn fresh time
      // if there are no positively identified live new-protocol seats.
      const existingSeat = reconnectProbe && before?.players.find(p => p.id === input.playerId);
      const legacyGrace = Boolean(redis && existingSeat && !existingSeat.connectionWorkerId &&
        before.gameStarted && before.settings?.endTurnRuleVersion !== 1 && !before.legacyReconnectGraceUsed &&
        before.deadlines.get('turn') <= Date.now() &&
        !before.players.some(p => p.connected && p.connectionWorkerId));
      if (before && !legacyGrace && !['deadline','disconnect','presence-check'].includes(event) && [...before.deadlines.values()].some(due => due <= Date.now())) {
        await run(null, 'deadline', { code });
        continue;
      }
      if (action === 'quick-play' && event === 'join-room' &&
          (!before || before.visibility !== 'public' || before.gameStarted || before.players.length >= before.settings.maxPlayers)) continue;
      if (current && !before?.players.some(p => p.socketId === id)) {
        clearSocketBinding(raw);
        if (event !== 'disconnect') rejectRequest(raw, action, data, 'room-error', 'This seat is no longer active here.');
        return;
      }
      if (event === 'join-room' && !current && !handoff) {
        const existing = before?.players.find(player => player.id === input.playerId);
        if (existing?.connected && existing.socketId !== id && io.sockets.sockets.has(existing.socketId)) {
          return seatError(raw, 'room-error', 'Reconnect denied: this seat is still connected.');
        }
      }
      // Never charge a target room merely because a stranger supplied its code.
      // Validate the stored socket membership first; charge once, even on CAS retry.
      if (budgeted && !charged) {
        const player = before?.players.find(p => p.socketId === id && p.connected !== false);
        if (!player) return rejectRequest(raw, action, data, 'room-error', 'This seat is no longer active here.');
        if (!await distributedGate.allow(raw, action, { roomCode: code, playerId: player.id })) {
          return rejectRequest(raw, action, data, 'error', 'Too many requests. Try again shortly.');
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
        const { socketId, reconnectToken, connectionWorkerId, ...publicPlayer } = player;
        return publicPlayer;
      };
      const commandId = idempotentActions.has(event) && typeof input?.commandId === 'string' ? input.commandId : null;
      const fingerprint = commandId ? fingerprintCommandPayload(input) : null;
      const receiptSeat = commandId && before?.players.find(p => p.socketId === id && p.connected !== false)?.id;
      const previousReceipt = receiptSeat && before.commandReceipts?.get(receiptSeat)?.get(commandId);
      const lastSequence = receiptSeat ? (before.commandSequences?.get(receiptSeat) || 0) : 0;
      if (previousReceipt) {
        if ((previousReceipt.action || previousReceipt) !== event || previousReceipt.sequence !== input.commandSeq) return seatError(raw, 'error', 'Command ID already used.');
        const samePayload = previousReceipt.fingerprint === fingerprint;
        return raw.emit('command-ack', { roomCode: code, action: event, commandId, commandSeq: input.commandSeq,
          accepted: samePayload && previousReceipt.accepted !== false,
          reason: samePayload ? previousReceipt.reason || null : 'Command payload does not match its original receipt.',
          duplicate: true, serverTime: Date.now(), audience: 'seat' });
      }
      if (receiptSeat && input.commandSeq <= lastSequence) {
        return raw.emit('command-ack', {
          roomCode: code, action: event, commandId, commandSeq: input.commandSeq, accepted: false, duplicate: true,
          reason: 'Command sequence is stale. Refresh the game before retrying.', serverTime: Date.now(), audience: 'seat'
        });
      }
      // A handler may modify its speculative room before returning an error.
      // Preserve the pre-command snapshot only when we need a receipt on rejection.
      const beforeReceiptBackup = receiptSeat ? serialize(before).toString('base64') : null;
      const sanitize = (payload, audience) => {
        if (!payload || typeof payload !== 'object') return payload;
        const safe = { ...payload };
        if (safe.player) safe.player = sanitizePlayer(safe.player);
        if (Array.isArray(safe.players)) safe.players = safe.players.map(sanitizePlayer);
        delete safe.reconnectToken;
        if (audience !== 'seat') delete safe.lastCommandSequence;
        return safe;
      };
      const to = (target, except) => ({
        emit(name, payload) {
          const ids = target === code ? clients().filter(i => i !== except) : [target];
          const audience = target === code ? 'room'
            : (name.startsWith('trade-') || (name === 'chat-message' && payload?.isPrivate)) ? 'participants' : 'seat';
          const safe = sanitize(payload, audience);
          let wrappedToken;
          if (audience === 'seat' && target === id && ['room-created','room-joined'].includes(name) && payload?.reconnectToken) {
            if (!admissions.has(raw)) admissions.set(raw, { key: generateKeySync('aes', { length: 192 }) });
            wrappedToken = wrapToken(payload.reconnectToken, admissions.get(raw).key);
          }
          if (audience === 'seat' && ['room-created','room-joined','game-started'].includes(name) && safe) {
            const currentRoom = rooms.get(code);
            const destination = currentRoom?.players.find(player => player.socketId === target);
            safe.lastCommandSequence = destination ? (currentRoom.commandSequences?.get(destination.id) || 0) : 0;
            if (destination) {
              safe.chatReceiptProtocol = 1;
              if (currentRoom.gameStarted && process.env.VERCEL === '1') safe.connectionLifetimeMs = 300000;
            }
          }
          events.push([ids, name, safe && typeof safe === 'object'
            ? { ...safe, roomCode: code, serverTime: safe.serverTime ?? safe.gameState?.serverTime ?? Date.now(), audience }
            : safe, wrappedToken]);
        }
      });
      if (event === 'deadline') {
        const due = [...(before?.deadlines || [])].sort((a,b) => a[1] - b[1])[0];
        if (!due) return;
        // A timeout can wake before the wall clock reaches the stored deadline.
        if (due[1] > Date.now()) return deliver({ code, clients: clients(), events, deadline: due[1] });
        input = due[0];
      }
      if (legacyGrace) {
        const inherited = rooms.get(code);
        inherited.legacyReconnectGraceUsed = true;
        inherited.deadlines.delete('turn');
        if (inherited.engine) inherited.engine.turnExpiresAt = null;
      }
      if (event === 'presence-check') {
        for (const lost of expired) {
          const lostId = lost.socketId;
          apply(rooms, { id: lostId, emit: to(lostId).emit, to: target => to(target, lostId) }, { to }, 'disconnect', [undefined], code);
        }
      } else {
        apply(rooms, { id, emit: to(id).emit, to: target => to(target, id) }, { to }, event, [event === 'join-room' ? { ...input, handoff } : input], code);
      }
      let room = rooms.get(code);
      if (['create-room','join-room'].includes(event) && raw && room) presence.markConnected(room,id);
      const errorEvents = events.filter(([,name]) => ['error', 'room-error', 'roll-rejected', 'avatar-change-rejected'].includes(name));
      const rejected = events.length > 0 && errorEvents.length === events.length;
      if ((!before && !room) || (rejected && !beforeReceiptBackup)) {
        for (const [,name,payload] of events) raw?.emit(name, payload);
        return;
      }
      if (rejected && beforeReceiptBackup) {
        // Commit only the rejection receipt, never the speculative mutation.
        // This also prevents replaying a previously rejected command later,
        // when a new turn or balance would make it accidentally legal.
        room = decode(beforeReceiptBackup);
        rooms.set(code, room);
        for (const event of events) {
          const payload = event[2];
          if (payload?.gameState && room.engine) event[2] = { ...payload, gameState: room.engine.getState() };
        }
      }
      // Synchronize the authoritative ready-phase deadline once per committed
      // mutation, and include it in every corresponding final-state event.
      if (!rejected && room?.engine && room.settings?.endTurnRuleVersion === 1 && !['get-game-state', 'send-chat'].includes(event)) {
        syncEndTurnDeadline(room);
        const state = room.engine.getState();
        for (const entry of events) {
          const payload = entry[2];
          if (payload?.gameState && payload.gameState.currentPlayerId === state.currentPlayerId
              && payload.gameState.turnPhase === state.turnPhase) {
            entry[2] = { ...payload, gameState: { ...payload.gameState,
              turnExpiresAt: state.turnExpiresAt, turnTimer: state.turnTimer,
              endTurnReadyAt: state.endTurnReadyAt } };
          }
        }
      }
      if (receiptSeat && room) {
        const accepted = events.length > 0 && !errorEvents.length;
        const reason = accepted ? null : String(errorEvents[0]?.[2]?.message || 'The command was not applied.').slice(0, 200);
        room.commandReceipts ||= new Map();
        room.commandSequences ||= new Map();
        if (room.players.some(p => p.id === receiptSeat)) {
          const receipts = room.commandReceipts.get(receiptSeat) || new Map();
          receipts.set(commandId, { action: event, sequence: input.commandSeq, fingerprint, accepted, reason });
          room.commandSequences.set(receiptSeat, input.commandSeq);
          while (receipts.size > 128) receipts.delete(receipts.keys().next().value);
          room.commandReceipts.set(receiptSeat, receipts);
        }
        events.push([[id], 'command-ack', { roomCode: code, action: event, commandId, commandSeq: input.commandSeq, accepted, reason, duplicate: false, serverTime: Date.now(), audience: 'seat' }]);
      }
      if (event === 'get-game-state') {
        // Send the snapshot through the same ordered channel as game updates.
        // A concurrent commit invalidates the read and the next attempt reloads.
        if (redis) {
          const packet = { code, events, transient: true };
          const published = await redis.eval("if (redis.call('hget', KEYS[1], 'version') or '') ~= ARGV[1] then return 0 end redis.call('publish', KEYS[2], ARGV[2]) return 1",
            2, prefix + code, channel, version, JSON.stringify(packet));
          if (!published) continue;
        } else {
          if (local.get(code)?.version !== before?.version) continue;
          deliver({ code, events, transient: true });
        }
        return;
      }
      if (event === 'send-chat') {
        const chatId = validId(input?.chatId) ? input.chatId : null;
        const sender = chatId && before?.players.find(player => player.socketId === id && player.connected !== false);
        // Bind chat receipts to one admission, not just a client-chosen player ID.
        // Rotation/reconnect keeps the same epoch; leave/kick and a fresh join
        // create a new one. Older snapshots retain the original key format.
        const receiptEpoch = sender && before.chatReceiptEpochs?.get(sender.id);
        const receiptKey = sender && `${prefix}chat:${code}:${sender.id}:${receiptEpoch ? receiptEpoch + ':' : ''}${chatId}`;
        const receiptHash = receiptKey && fingerprintCommandPayload({ message: input.message, targetPlayerId: input.targetPlayerId ?? null });
        const accepted = events.some(([, name]) => name === 'chat-message');
        const packet = { code, clients: clients(), events, deadline: null, transient: true };
        // Reserve the same receipt and broadcast in one atomic Redis operation.
        // An identical retry returns a seat-only confirmation, never a second broadcast.
        // Failed validations/recipients do not create receipts. Legacy clients keep their transient path.
        if (redis) {
          const published = receiptKey ? await redis.eval(`
            if (redis.call('hget', KEYS[1], 'version') or '') ~= ARGV[1] then return 0 end
            local previous = redis.call('get', KEYS[3])
            if previous then if previous == ARGV[3] then return 2 else return 3 end end
            if ARGV[4] == '1' then redis.call('set', KEYS[3], ARGV[3], 'PX', ARGV[5]) end
            redis.call('publish', KEYS[2], ARGV[2])
            return 1`, 3, prefix + code, channel, receiptKey, version, JSON.stringify(packet), receiptHash, accepted ? '1' : '0', CHAT_RECEIPT_MS)
            : await redis.eval("if (redis.call('hget', KEYS[1], 'version') or '') ~= ARGV[1] then return 0 end redis.call('publish', KEYS[2], ARGV[2]) return 1", 2, prefix + code, channel, version, JSON.stringify(packet));
          if (!published) continue;
          if (published === 2) return chatResult(raw, chatId, true, 'Accepted earlier by the server.', true);
          if (published === 3) return chatResult(raw, chatId, false, 'Chat ID does not match the original message.');
        } else {
          if (local.get(code)?.version !== before?.version) continue;
          if (receiptKey) {
            const now = Date.now();
            for (const [key, receipt] of chatReceipts) {
              if (receipt.expiresAt > now) break;
              chatReceipts.delete(key);
            }
            const previous = chatReceipts.get(receiptKey);
            if (previous) return chatResult(raw, chatId, previous.hash === receiptHash,
              previous.hash === receiptHash ? 'Accepted earlier by the server.' : 'Chat ID does not match the original message.', previous.hash === receiptHash);
            if (accepted) {
              if (chatReceipts.size >= MAX_LOCAL_CHAT_RECEIPTS) return chatResult(raw, chatId, false, 'Chat is busy. Try again shortly.');
              chatReceipts.set(receiptKey, { hash: receiptHash, expiresAt: now + CHAT_RECEIPT_MS });
            }
          }
          deliver(packet);
        }
        return;
      }
      if (room?.commandReceipts) {
        for (const seat of room.commandReceipts.keys()) {
          if (!room.players.some(p => p.id === seat)) { room.commandReceipts.delete(seat); room.commandSequences?.delete(seat); }
        }
      }
      if (room?.engine?.gameOver) room.deadlines.clear();
      const deadline = room?.deadlines.size ? Math.min(...room.deadlines.values()) : null;
      const packet = { code, clients: clients(), events, deadline };
      if (room) {
        room.version = randomUUID();
        room.seatRecoveryVersion = 1;
        room.createdAt ??= Date.now();
      }
      if (redis) {
        const saved = await redis.eval(commit, 5, prefix + code, directory, channel, registry, publicGeneration, version,
          room?.version || '', room ? serialize(room).toString('base64') : '', room?.gameStarted ? 604800 : 86400,
          room?.visibility === 'public' && !room.gameStarted ? 1 : 0, room?.createdAt || 0, JSON.stringify(packet), Date.now(), maxRooms, creationGeneration ?? '');
        if (saved === 2) return seatError(raw, 'error', 'Room capacity reached. Try again later.');
        if (!saved) continue;
      } else {
        if (local.get(code)?.version !== before?.version) continue;
        if (creationGeneration !== null && String(localPublicGeneration) !== creationGeneration) continue;
        if (room?.visibility === 'public' && !room.gameStarted && before?.visibility !== 'public') localPublicGeneration++;
        if (room) local.set(code, room);
        else local.delete(code);
        deliver(packet);
      }
      const admitted = raw && ['create-room','join-room'].includes(event)
        && room?.players.find(player => player.socketId === id && player.connected !== false);
      if (admitted) {
        raw.data.roomCode = code;
        raw.data.playerId = admitted.id;
      } else if (raw && event === 'leave-room' && events.some(([,name]) => name === 'room-left')) clearSocketBinding(raw);
      return;
    }
    throw Error('Busy room');
  }
  const requiresObject = new Set([
    'quick-play', 'create-room', 'join-room', 'change-avatar', 'kick-player', 'vote-kick',
    'update-lobby-settings', 'leave-room', 'place-bid', 'build-house', 'sell-house', 'mortgage-property',
    'unmortgage-property', 'propose-trade', 'respond-trade', 'auction-bid', 'send-chat', 'confirm-reconnect-token'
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
        if (++violations <= 2 && !listing) rejectRequest(socket, event, data, 'error', 'Too many requests. Try again shortly.');
        if (violations >= 12) socket.disconnect(true);
        return;
      }
      violations = Math.max(0, violations - 1);
      if (idempotentActions.has(event)) {
        if (data?.commandId === undefined || data?.commandSeq === undefined) return seatError(socket, 'error', 'Client update required. Refresh the page before playing.');
        if (!validId(data.commandId) || !validSequence(data.commandSeq)) return seatError(socket, 'error', 'Invalid command ID or sequence.');
      }
      if (requiresObject.has(event) || (data !== undefined && ['start-game', 'roll-dice'].includes(event))) {
        if (!data || typeof data !== 'object' || Array.isArray(data)
            || (data.settings !== undefined && (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)))) {
          return rejectRequest(socket, event, data, 'error', 'Invalid request.');
        }
      }
      if (['create-room', 'quick-play', 'join-room'].includes(event)) {
        const name = data.username || data.playerName || 'Player';
        if (typeof name !== 'string' || /[<>]/.test(name)
            || (data.playerId !== undefined && (typeof data.playerId !== 'string'
              || !validId(data.playerId)))) {
          return seatError(socket, 'error', 'Invalid player name or ID.');
        }
      }
      if (event === 'roll-dice' && data?.requestId !== undefined && !validId(data.requestId)) return seatError(socket, 'error', 'Invalid roll request.');
      if (event === 'join-room' && data.reconnectToken != null && !validToken(data.reconnectToken)) return seatError(socket, 'room-error', 'Invalid session token.');
      if (event === 'join-room' && data.previousSocketId !== undefined && (!validId(data.previousSocketId) || !validToken(data.reconnectToken))) return seatError(socket, 'room-error', 'Invalid connection handoff.');
      if (event === 'confirm-reconnect-token' && !validToken(data.token)) return seatError(socket, 'error', 'Invalid reconnect confirmation.');
      if (event === 'send-chat' && (typeof data.message !== 'string' || (data.chatId !== undefined && !validId(data.chatId)) || (data.targetPlayerId !== undefined && data.targetPlayerId !== null && data.targetPlayerId !== 'everyone' && !validId(data.targetPlayerId)))) return rejectRequest(socket, event, data, 'error', 'Invalid chat request.');
      if (['build-house','sell-house','mortgage-property','unmortgage-property'].includes(event) && (!Number.isSafeInteger(data.position) || data.position < 0 || data.position >= 40)) return seatError(socket, 'error', 'Invalid property.');
      next();
    });
    let queue = Promise.resolve();
    async function retryDisconnect(until) {
      try {
        await run(socket, 'disconnect');
      } catch {
        if (Date.now() < until) setTimeout(() => retryDisconnect(until), 2000).unref();
        else console.error('Room disconnect could not be persisted');
      }
    }
    const enqueue = (event, data) => {
      if (event !== 'disconnect' && !socket.connected && socket.connected !== undefined) return;
      queued++;
      queue = queue.then(() => event === 'disconnect' && redis
        ? retryDisconnect(Date.now() + 90000) : run(socket, event, data)).catch(error => {
        console.error('Room command failed', event, error.name);
        if (event === 'send-chat' && validId(data?.chatId)) chatResult(socket, data.chatId, null, 'Delivery not confirmed. Your draft is kept.');
        else seatError(socket, 'error', 'Room temporarily unavailable. Please retry.');
      }).finally(() => { queued--; });
    };
    for (const event of actions) {
      socket.on(event, data => enqueue(event, data));
    }
  });
}

module.exports = { installRoomRuntime, decodeRoomSnapshot: decode };
