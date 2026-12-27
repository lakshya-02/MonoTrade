const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const { randomUUID } = require('node:crypto');
const { GameEngine } = require('./gameEngine');
const { practiceStep, answerPracticeTrade } = require('./practice');
const { RollRequestGate } = require('./rollPolicy');
const { isEndTurnReady } = require('./endTurnPolicy');
const {
  SEAT_RECOVERY_MS,
  assignReconnectToken,
  rotateReconnectToken,
  confirmReconnectToken,
  canReconnect,
  createPlayerIdentity,
  roomSettings,
  kickPlayerFromRoom,
  removePlayerFromRoom,
  updatePlayerAvatar,
} = require('./roomPolicy');

const app = express();
const server = http.createServer(app);
// Browser clients must originate from this app. Non-browser API/test clients still
// authenticate every room action; Origin is not treated as player identity.
function allowSocketRequest(req, callback) {
  const origin = req.headers.origin;
  if (!origin) return callback(null, true);
  try {
    const parsed = new URL(origin);
    const configured = (process.env.ALLOWED_SOCKET_ORIGINS || '').split(',').map(item => item.trim()).filter(Boolean);
    const secureOnly = process.env.VERCEL_ENV === 'production' || req.socket.encrypted;
    const validScheme = parsed.protocol === 'https:' || (!secureOnly && parsed.protocol === 'http:');
    return callback(null, validScheme && origin === parsed.origin
      && (parsed.host === req.headers.host || configured.includes(origin)));
  } catch {
    return callback(null, false);
  }
}
const io = new Server(server, {
  path: '/api/socket', addTrailingSlash: false, serveClient: false,
  // Leave more time for delayed pongs while keeping the 45s heartbeat budget.
  pingInterval: 15000, pingTimeout: 30000,
  transports: ['websocket'], maxHttpBufferSize: 16384, allowRequest: allowSocketRequest,
});
app.use(express.static(path.join(__dirname, '..', 'dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'dist', 'index.html'));
});

const { installRoomRuntime } = require('./roomRuntime');
const OFFLINE_TURN_MS = 15000;

// Commands run synchronously on one snapshot. Only a successful commit sends events.
function applyCommand(rooms, socket, io, event, args, codeForCreation) {
  const initial = rooms.values().next().value;
  // Late game commands must not award victory twice or eliminate the winner.
  if (initial?.engine?.gameOver && !['join-room', 'get-game-state', 'send-chat', 'disconnect', 'confirm-reconnect-token'].includes(event)) return;
  const member = socket.id && initial?.players.find(p => p.socketId === socket.id && (p.connected !== false || event === 'disconnect'));
  const membership = member && { roomCode: initial.code, playerId: member.id };
  const rollRequestGate = new RollRequestGate();
  if (initial) rollRequestGate.requests = (initial.rolls ||= new Map());
  const on = (name, handler) => { if (event === name) handler(...args); };

  /**
   * Retrieve the room context for a given socket. Emits an error and returns
   * null if the mapping, room, or engine cannot be found.
   */
  function getContext(socket) {
    const mapping = membership;
    if (!mapping) {
      socket.emit('error', { message: 'You are not in a room.' });
      return null;
    }

    const room = rooms.get(mapping.roomCode);
    if (!room) {
      socket.emit('error', { message: 'Room not found.' });
      return null;
    }

    const engine = room.engine || null;
    if (engine && (engine.gameOver || engine.players.get(mapping.playerId)?.isBankrupt) && !['get-game-state','declare-bankruptcy','send-chat'].includes(event)) {
      socket.emit('error', { message: 'This player cannot take game actions.' });
      return null;
    }

    return { mapping, room, engine, roomCode: mapping.roomCode, playerId: mapping.playerId };
  }

  /**
   * Start (or restart) the turn timer for a room. If a timer is already running
   * it is cleared first. A missed turn advances play without forfeiting a
   * solvent player's seat. Unresolved debt is settled separately.
   */
  function startTurnTimer(roomCode) {
    // Clear any existing timer first
    clearTurnTimer(roomCode);

    const room = rooms.get(roomCode);
    if (!room || !room.engine || room.paused || room.engine.gameOver || room.engine.auction) return;
    schedulePractice(room);

    const turnTimerSetting = room.settings?.turnTimer !== undefined ? Number(room.settings.turnTimer) : 90;

    // If Unlimited (>= 3600), we don't start the auto-end timer
    const current = room.engine.getCurrentPlayer();
    const offline = current && !current.isConnected;
    if (offline && room.engine.pendingAction?.type === 'must-liquidate') return;
    if (turnTimerSetting >= 3600) {
      if (!offline) return;
      room.offlineTurnFor = current.id;
    }

    const timeoutMs = room.offlineTurnFor ? OFFLINE_TURN_MS : turnTimerSetting * 1000;
    room.engine.turnExpiresAt = Date.now() + timeoutMs;

    room.deadlines.set('turn', room.engine.turnExpiresAt);
  }

  function expireTurn(roomCode) {
    const currentRoom = rooms.get(roomCode);
    if (!currentRoom || !currentRoom.engine) return;

    const engine = currentRoom.engine;
    if (engine.gameOver) return;
    if (![...engine.players.values()].some(p => !p.isBankrupt && p.isConnected)) {
      clearTurnTimer(roomCode);
      return;
    }
    if (engine.auction) {
      startTurnTimer(roomCode);
      io.to(roomCode).emit('game-state-update', { gameState: engine.getState() });
      return;
    }
    const currentPlayer = engine.getCurrentPlayer();
    if (!currentPlayer) return;
    if (currentPlayer.isBankrupt) {
      engine.endTurn();
      startTurnTimer(roomCode);
      io.to(roomCode).emit('turn-changed', { gameState: engine.getState() });
      return;
    }

    if (currentRoom.settings?.endTurnRuleVersion === 1 && isEndTurnReady(engine)
        && engine.endTurnReadyFor === currentPlayer.id && engine.endTurnReadyAt <= Date.now()) {
      currentPlayer.missedTurns = 0;
      rollRequestGate.finishTurn(roomCode, currentPlayer.id);
      engine.endTurn();
      startTurnTimer(roomCode);
      io.to(roomCode).emit('turn-changed', { gameState: engine.getState(), autoEnded: true });
      if (engine.gameOver) {
        clearTurnTimer(roomCode);
        io.to(roomCode).emit('game:over', { winner: engine.winner, gameState: engine.getState() });
      }
      return;
    }

    // Track missed turns
    if (typeof currentPlayer.missedTurns !== 'number') {
      currentPlayer.missedTurns = 0;
    }
    currentPlayer.missedTurns++;

    const debt = engine.pendingAction?.type === 'must-liquidate' ? engine.pendingAction : null;
    if (debt) {
      if (!currentPlayer.isConnected || !debt.missedDeadlines) {
        if (currentPlayer.isConnected) debt.missedDeadlines = 1;
        startTurnTimer(roomCode);
        io.to(roomCode).emit('game-state-update', { gameState: engine.getState() });
        return;
      }
      engine.bankruptPlayer(currentPlayer.id, debt?.creditorId ?? null);
      cancelVotesForMembershipChange(currentRoom, currentPlayer.id);
      cancelPendingTradesForPlayer(currentRoom, currentPlayer.id, io);
      io.to(roomCode).emit('player-bankrupt', {
        playerId: currentPlayer.id,
        reason: 'inactivity',
        gameState: engine.getState(),
      });

      // Check game over
      const updatedState = engine.getState();
      if (updatedState.gameOver) {
        clearTurnTimer(roomCode);
        io.to(roomCode).emit('game:over', {
          winner: updatedState.winner,
          gameState: updatedState,
        });
        return;
      }
    }

    // End the current turn and move on
    engine.doublesCount = 0;
    rollRequestGate.finishTurn(roomCode, currentPlayer.id);
    engine.endTurn();
    startTurnTimer(roomCode);
    const newState = engine.getState();

    io.to(roomCode).emit('turn-changed', { gameState: newState });

    // Check game over after turn change
    if (newState.gameOver) {
      clearTurnTimer(roomCode);
      io.to(roomCode).emit('game:over', {
        winner: newState.winner,
        gameState: newState,
      });
      return;
    }
  }

  function clearTurnTimer(code) {
    const room = rooms.get(code);
    room?.deadlines.delete('turn');
    if (room) delete room.offlineTurnFor;
    if (room?.engine) room.engine.turnExpiresAt = null;
  }

  function clearAuctionTimer(code) {
    rooms.get(code)?.deadlines.delete('auction');
  }

  function scheduleAuctionTimer(roomCode) {
    clearTurnTimer(roomCode);

    const room = rooms.get(roomCode);
    if (!room || !room.engine || !room.engine.auction) return;
    schedulePractice(room);

    room.deadlines.set('auction', room.engine.auction.endsAt);
  }

  function expireAuction(roomCode) {
    const activeRoom = rooms.get(roomCode);
    if (!activeRoom || !activeRoom.engine || !activeRoom.engine.auction) return;

    const result = activeRoom.engine.resolveAuctionByTimeout();
    finishAuction(roomCode, result);
  }

  function finishAuction(roomCode, result) {
    const activeRoom = rooms.get(roomCode);
    clearAuctionTimer(roomCode);
    if (activeRoom.engine.getCurrentPlayer()?.isBankrupt && !activeRoom.engine.gameOver) activeRoom.engine.endTurn();
    startTurnTimer(roomCode);

    io.to(roomCode).emit('auction-ended', {
      result,
      gameState: activeRoom.engine.getState(),
    });
  }

  /**
   * Finalize a seat only after its in-match recovery window has elapsed.
   */
  function handleGameDisconnectTimeout(roomCode, playerId) {
    const room = rooms.get(roomCode);
    if (!room || !room.engine) return;

    const engine = room.engine;
    const player = engine.players.get(playerId);
    if (player && !player.isConnected && !player.isBankrupt) {
      const preBankruptcyState = engine.getState();
      const pendingDebt = preBankruptcyState.pendingAction?.type === 'must-liquidate'
        && preBankruptcyState.pendingAction.playerId === playerId
        ? preBankruptcyState.pendingAction
        : null;

      engine.bankruptPlayer(playerId, pendingDebt?.creditorId || null);
      cancelVotesForMembershipChange(room, playerId);
      cancelPendingTradesForPlayer(room, playerId, io);
      engine.addLog(`${player.name} was removed from the game due to disconnect timeout.`);

      io.to(roomCode).emit('player-bankrupt', {
        playerId,
        reason: 'disconnect-timeout',
        gameState: engine.getState(),
      });

      // If it was the disconnected player's turn, end it
      const state = engine.getState();
      if (state.currentPlayerId === playerId && !state.gameOver) {
        engine.endTurn();
        startTurnTimer(roomCode);
        io.to(roomCode).emit('turn-changed', { gameState: engine.getState() });
      }

      // Check game over
      const newState = engine.getState();
      if (newState.gameOver) {
        clearTurnTimer(roomCode);
        io.to(roomCode).emit('game:over', {
          winner: newState.winner,
          gameState: newState,
        });
      }
    }
  }

  /**
   * Cancel any pending trades involving a player who has disconnected or been eliminated.
   */
  function emitTradeResolution(room, trade, payload) {
    for (const player of room.players) {
      if (player.connected && (player.id === trade.fromId || player.id === trade.toId)) {
        io.to(player.socketId).emit('trade-resolved', payload);
      }
    }
    if (payload.accepted) io.to(room.code).emit('game-state-update', { gameState: room.engine.getState() });
  }

  function pendingTradesFor(room, playerId) {
    if (room.engine.gameOver) return {};
    const pendingTrades = [...room.engine.trades.values()].filter(trade => trade.status === 'pending'
      && trade.endsAt > Date.now() && (trade.fromId === playerId || trade.toId === playerId));
    return pendingTrades.length ? { pendingTrades } : {};
  }

  function cancelPendingTradesForPlayer(room, playerId, io) {
    if (!room || !room.engine) return;
    const engine = room.engine;
    for (const [tradeId, trade] of engine.trades) {
      if (room.deadlines.has('trade:' + tradeId) && ['pending', 'invalid'].includes(trade.status) && (trade.fromId === playerId || trade.toId === playerId)) {
        trade.status = 'rejected';
        room.deadlines.delete('trade:' + tradeId);
        emitTradeResolution(room, trade, {
          tradeId,
          accepted: false,
          gameState: engine.getState(),
        });
      }
    }
  }

  function getPlayerLabel(player) {
    return player?.username || player?.name || 'Player';
  }

  function voteEligiblePlayers(room) {
    if (!room?.engine) return [];
    return room.players.filter(player => {
      const seat = room.engine.players.get(player.id);
      return player.connected !== false && seat && seat.isConnected !== false
        && !seat.isBankrupt && !seat.isBot && seat.money >= 0;
    });
  }
  function getActiveVoteKickVoters(room, targetPlayerId) {
    return voteEligiblePlayers(room).filter(player => player.id !== targetPlayerId);
  }

  function cancelVotesForMembershipChange(room, playerId) {
    for (const [targetId, vote] of room.voteKicks || []) {
      // Any eligibility change cancels open votes; do not lower quorum when a
      // non-voter disconnects or becomes bankrupt.
      if (targetId !== playerId && vote.eligibleVoterIds && !vote.eligibleVoterIds.includes(playerId)) continue;
      room.voteKicks.delete(targetId);
      room.deadlines.delete('vote:' + targetId);
      io.to(room.code).emit('vote-kick-resolved', {
        passed: false, targetPlayerId: targetId,
        targetName: getPlayerLabel(room.players.find(p => p.id === targetId)),
      });
    }
  }

  function emitVoteKickUpdate(roomCode, vote, room) {
    const target = room.players.find((p) => p.id === vote.targetPlayerId)
      || (room.engine && room.engine.players.get(vote.targetPlayerId));
    const starter = room.players.find((p) => p.id === vote.startedBy);
    io.to(roomCode).emit('vote-kick-updated', {
      targetPlayerId: vote.targetPlayerId,
      targetName: getPlayerLabel(target),
      startedBy: vote.startedBy,
      startedByName: getPlayerLabel(starter),
      yesVotes: vote.yesVotes.size,
      requiredVotes: vote.requiredVotes,
      expiresAt: vote.expiresAt,
      serverTime: Date.now(),
    });
  }

  function schedulePractice(room, delay = 1000) {
    const { engine, botId, code } = room;
    if (!botId) return;
    room.deadlines.delete('bot');
    if (engine.gameOver || (!engine.auction && engine.getCurrentPlayer().id !== botId)) return;
    room.deadlines.set('bot', Date.now() + delay);
  }

  function runPractice(room) {
    const { engine, botId, code } = room;
    if (rooms.get(code) !== room || !engine.players.get(room.players[0].id)?.isConnected) return;
    const step = practiceStep(engine, botId);
    if (!step) return;
    const [event, payload] = step;
    if (event === 'auction-ended') return finishAuction(code, payload.result);
    if (engine.gameOver) clearTurnTimer(code);
    else if (engine.auction) scheduleAuctionTimer(code);
    else if (event === 'turn-changed') startTurnTimer(code);
    else schedulePractice(room, event === 'dice-rolled' ? 2850 : 1000);
    const gameState = engine.getState();
    io.to(code).emit(event, { ...payload, gameState });
    if (engine.gameOver) io.to(code).emit('game:over', { winner: engine.winner, gameState });
  }

  function startGame(room) {
    const { code: roomCode, settings } = room;
    const participants = [...room.players];
    // A practice opponent has no socket, host privileges or reconnect credentials.
    if (room.botId) participants.push({
      id: room.botId, isBot: true, name: 'Pip (bot)',
      ...createPlayerIdentity(room, '👾'),
    });
    const engine = new GameEngine(roomCode, participants, settings);
    room.engine = engine;
    room.gameStarted = true;

    engine.gameStarted = true;
    startTurnTimer(roomCode);
    room.startsAt = null;
    room.deadlines.delete('start');
    const gameState = engine.getState();
    room.players.forEach((player) => {
      io.to(player.socketId).emit('game-started', {
        roomCode,
        gameState,
      });
    });
  }

  function updatePublicCountdown(room) {
    if (room.gameStarted) return;
    if (room.visibility !== 'public' || room.players.filter(p => p.connected).length < 2) {
      room.deadlines.delete('start');
      room.startsAt = null;
    } else if (!room.startsAt || !room.deadlines.has('start')) {
      room.startsAt = Date.now() + 60000;
      room.deadlines.set('start', room.startsAt);
    }
    io.to(room.code).emit('public-countdown', { startsAt: room.startsAt, serverTime: Date.now() });
  }

  function playerName(data) {
    return String(data?.username || data?.playerName || 'Player').trim().slice(0, 32) || 'Player';
  }

  // -----------------------------------------------------------------------
  // 1. create-room
  // -----------------------------------------------------------------------
  on('create-room', createRoom);
  function createRoom(data = {}) {
    if (membership) return socket.emit('error', { message: 'Leave your current room first.' });
    const isPublic = data.visibility === 'public';
    const username = playerName(data);
    const avatar = data.avatar || data.playerEmoji || '🚗';
    const playerId = data.playerId || randomUUID();
    const roomCode = codeForCreation;

    const player = {
      id: playerId,
      socketId: socket.id,
      username,
      ...createPlayerIdentity(null, avatar),
      isHost: true,
      connected: true,
    };

    const room = {
      code: roomCode,
      players: [player],
      gameStarted: false,
      engine: null,
      visibility: isPublic ? 'public' : 'private',
      startsAt: null,
      settings: roomSettings(data.settings, isPublic, 1, 1, 1),
      deadlines: new Map(),
      rolls: new Map(),
      kickedPlayerIds: new Set(),
      reconnectTokens: new Map(),
      voteKicks: new Map(),
    };
    rooms.set(roomCode, room);
    const reconnectToken = assignReconnectToken(room, playerId);

    socket.emit('room-created', {
      roomCode,
      player,
      players: [player],
      settings: room.settings,
      visibility: room.visibility,
      startsAt: room.startsAt,
      serverTime: Date.now(),
      reconnectToken,
    });
    updatePublicCountdown(room);
  }

  // -----------------------------------------------------------------------
  // 2. join-room
  // -----------------------------------------------------------------------
  on('join-room', joinRoom);
  function joinRoom(data = {}) {
    const code = data.code || data.roomCode;
    const username = playerName(data);
    const avatar = data.avatar || data.playerEmoji || '🚗';
    const playerId = data.playerId || membership?.playerId || randomUUID();
    const reconnectToken = data.reconnectToken || null;
    const current = membership;
    if (current && (current.roomCode !== code || current.playerId !== playerId)) {
      return socket.emit('error', { message: 'Leave your current room first.' });
    }

    const room = rooms.get(code);

    if (!room) {
      socket.emit('error', { message: 'Room not found.' });
      return;
    }

    if (room.kickedPlayerIds?.has(playerId)) {
      socket.emit('room-error', { message: 'You were removed from this room by the host.' });
      return;
    }

    // 1. Check if the player is re-connecting to an active game
    if (room.gameStarted) {
      if (room.engine && room.engine.players.has(playerId)) {
        if (!canReconnect(room, playerId, reconnectToken)) {
          socket.emit('room-error', { message: 'Reconnect session expired. Please ask the host for a fresh invite.' });
          return;
        }

        const nextReconnectToken = rotateReconnectToken(room, playerId, reconnectToken);
        if (!nextReconnectToken) return socket.emit('room-error', { message: 'Reconnect session expired.' });
        room.deadlines.delete('away:' + playerId);
        const playerObj = room.players.find((p) => p.id === playerId);
        if (playerObj) {
          playerObj.socketId = socket.id;
          playerObj.connected = true;
        }

        const enginePlayer = room.engine.players.get(playerId);
        if (enginePlayer) {
          enginePlayer.disconnectExpiresAt = null;
          delete enginePlayer.recoveryRemainingMs;
        }

        if (!current && !data.handoff) room.engine.handleReconnect(playerId);
        // A previously disconnected voter can change quorum; compare at command end.
        if (!data.handoff) schedulePractice(room);
        if (room.paused) {
          room.paused = false;
          for (const p of room.players) {
            const seat = room.engine.players.get(p.id);
            if (!p.connected && seat && !seat.isBankrupt) {
              const due = Date.now() + (seat.recoveryRemainingMs ?? SEAT_RECOVERY_MS);
              room.deadlines.set('away:' + p.id, due);
              seat.disconnectExpiresAt = due;
              delete seat.recoveryRemainingMs;
            }
          }
          for (const trade of room.engine.trades.values()) {
            if (trade.status === 'pending') room.deadlines.set('trade:' + trade.id, trade.endsAt);
          }
          if (room.engine.auction) {
            room.engine.auction.hardEndsAt ??= room.engine.auction.endsAt;
            // A refresh/reconnect never grants new auction time. Settle the
            // same stored absolute deadline, even if it elapsed while paused.
            scheduleAuctionTimer(code);
          }
        }
        if (!data.handoff && (!room.deadlines.has('turn') || room.offlineTurnFor === playerId)) startTurnTimer(code);
        if (Number.isFinite(room.pausedTurnRemainingMs) && room.deadlines.has('turn')) {
          const due = Date.now() + room.pausedTurnRemainingMs;
          room.deadlines.set('turn', due);
          room.engine.turnExpiresAt = due;
        }
        delete room.pausedTurnRemainingMs;

        updatePublicCountdown(room);
        socket.emit('room-joined', {
          settings: room.settings,
          visibility: room.visibility,
          startsAt: room.startsAt,
          serverTime: Date.now(),
          roomCode: code,
          player: playerObj || { id: playerId, username, avatar },
          players: room.players,
          gameState: room.engine.getState(),
          rollReadyAt: rollRequestGate.readyAt(code, playerId),
          reconnectToken: nextReconnectToken,
          handoff: data.handoff || undefined,
          ...pendingTradesFor(room, playerId),
        });

        if (!current && !data.handoff) socket.to(code).emit('player-reconnected', {
          playerId,
          gameState: room.engine.getState(),
        });
        return;
      } else {
        socket.emit('error', { message: 'Game has already started.' });
        return;
      }
    }

    // 2. Check if the player is re-connecting to a lobby waiting room
    const existingPlayer = room.players.find((p) => p.id === playerId);
    if (existingPlayer) {
      if (!canReconnect(room, playerId, reconnectToken)) {
        socket.emit('room-error', { message: 'Reconnect session expired. Please join again from the invite.' });
        return;
      }

      const nextReconnectToken = rotateReconnectToken(room, playerId, reconnectToken);
      if (!nextReconnectToken) return socket.emit('room-error', { message: 'Reconnect session expired.' });
      room.deadlines.delete('lobby:' + playerId);
      existingPlayer.socketId = socket.id;
      existingPlayer.connected = true;

      updatePublicCountdown(room);
      socket.emit('room-joined', {
        settings: room.settings,
        visibility: room.visibility,
        startsAt: room.startsAt,
        serverTime: Date.now(),
        roomCode: code,
        player: existingPlayer,
        players: room.players,
        reconnectToken: nextReconnectToken,
      });

      io.to(code).emit('player-status-changed', {
        playerId,
        connected: true,
        players: room.players,
      });
      return;
    }

    // 3. New player join checks
    if (room.players.length >= room.settings.maxPlayers) {
      socket.emit('error', { message: 'Room is full.' });
      return;
    }
    if (room.players.some((p) => p.username.trim().toLowerCase() === username.trim().toLowerCase())) {
      socket.emit('error', { message: 'Username is already taken in this room.' });
      return;
    }

    const player = {
      id: playerId,
      socketId: socket.id,
      username,
      ...createPlayerIdentity(room, avatar),
      isHost: false,
      connected: true,
    };

    room.players.push(player);
    const nextReconnectToken = assignReconnectToken(room, playerId);

    updatePublicCountdown(room);
    socket.emit('room-joined', {
      settings: room.settings,
      visibility: room.visibility,
      startsAt: room.startsAt,
      serverTime: Date.now(),
      roomCode: code,
      player,
      players: room.players,
      reconnectToken: nextReconnectToken,
    });

    socket.to(code).emit('player-joined', {
      player,
      players: room.players,
    });
  }

  // -----------------------------------------------------------------------
  // change-avatar
  // -----------------------------------------------------------------------
  on('confirm-reconnect-token', (data = {}) => {
    if (!membership) return socket.emit('error', { message: 'You are not in a room.' });
    const room = rooms.get(membership.roomCode);
    if (!room || !confirmReconnectToken(room, membership.playerId, data.token)) {
      socket.emit('error', { message: 'Invalid reconnect confirmation.' });
    }
  });

  on('change-avatar', (data) => {
    const avatar = data.avatar || data.playerEmoji;
    const mapping = membership;
    if (!mapping) return;

    const room = rooms.get(mapping.roomCode);
    if (!room) return;

    const result = updatePlayerAvatar(room, mapping.playerId, avatar);
    if (result.success) {
      io.to(mapping.roomCode).emit('player-status-changed', {
        playerId: mapping.playerId,
        players: room.players
      });
    } else {
      socket.emit('avatar-change-rejected', {
        message: result.error,
        players: room.players,
      });
    }
  });

  // -----------------------------------------------------------------------
  // kick-player
  // -----------------------------------------------------------------------
  on('kick-player', (data) => {
    const code = data.roomCode;
    const targetPlayerId = data.playerId;

    const room = rooms.get(code);
    if (!room) {
      socket.emit('error', { message: 'Room not found.' });
      return;
    }

    const hostPlayer = room.players.find((p) => p.isHost);
    const mapping = membership;
    if (room.gameStarted || room.visibility === 'public' || !hostPlayer || !mapping || mapping.roomCode !== code || hostPlayer.id !== mapping.playerId) {
      socket.emit('error', { message: 'Only the private lobby host can remove players before a match; use vote kick during play.' });
      return;
    }

    if (room.gameStarted) return socket.emit('error', { message: 'Use a player vote during a game.' });

    const targetPlayerObj = room.players.find((p) => p.id === targetPlayerId);
    if (!targetPlayerObj) {
      socket.emit('error', { message: 'Player not found in this room.' });
      return;
    }
    const targetSocketId = targetPlayerObj.socketId;

    const result = kickPlayerFromRoom(room, mapping.playerId, targetPlayerId);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    // Send the removal notice to the previous socket only.
    const targetSocket = io.to(targetSocketId);
    if (targetSocket) {
      targetSocket.emit('kicked', { playerId: targetPlayerId, message: 'You have been kicked by the host.' });
    }

    // Inform other players in the lobby
    io.to(code).emit('player-left', {
      playerId: targetPlayerId,
      players: room.players,
      newHostId: result.newHostId || null,
    });

    if (result.newHostId) {
      io.to(code).emit('host-transferred', {
        newHostId: result.newHostId,
        players: room.players,
      });
    }
  });

  // -----------------------------------------------------------------------
  // vote-kick
  // -----------------------------------------------------------------------
  on('vote-kick', (data) => {
    const ctx = getContext(socket);
    if (!ctx) return;

    const { room, roomCode, playerId } = ctx;
    const targetPlayerId = data?.targetPlayerId || data?.playerId;

    if (!targetPlayerId) {
      socket.emit('error', { message: 'Choose a player to vote kick.' });
      return;
    }
    if (targetPlayerId === playerId) {
      socket.emit('error', { message: 'You cannot vote kick yourself.' });
      return;
    }

    room.voteKicks ||= new Map();

    const targetPlayerObj = room.players.find((p) => p.id === targetPlayerId);
    const targetEnginePlayer = room.engine?.players?.get(targetPlayerId);
    if (!room.gameStarted || !targetPlayerObj || !targetEnginePlayer) {
      socket.emit('error', { message: 'Player not found in this room.' });
      return;
    }
    if (targetEnginePlayer?.isBankrupt) {
      socket.emit('error', { message: 'That player is already eliminated.' });
      return;
    }

    if (!room.gameStarted || !targetPlayerObj || targetEnginePlayer?.isBot) {
      return socket.emit('error', { message: 'Vote kick is only available for human players in an active match.' });
    }
    const remaining = voteEligiblePlayers(room);
    const voters = getActiveVoteKickVoters(room, targetPlayerId);
    if (remaining.length < 3 || voters.length < 2 || !remaining.some(p => p.id === targetPlayerId)) {
      return socket.emit('error', { message: 'Vote kick requires at least three connected solvent human players and two eligible voters.' });
    }
    if (!voters.some((player) => player.id === playerId)) {
      socket.emit('error', { message: 'You cannot vote in this kick.' });
      return;
    }

    const requiredVotes = Math.max(2, Math.floor(voters.length / 2) + 1);
    let vote = room.voteKicks.get(targetPlayerId);
    if (!vote || vote.expiresAt <= Date.now()) {
      vote = {
        targetPlayerId,
        startedBy: playerId,
        yesVotes: new Set(),
        eligibleVoterIds: voters.map(p => p.id).sort(),
        requiredVotes,
        expiresAt: Date.now() + 30000,
      };
      room.voteKicks.set(targetPlayerId, vote);

      room.deadlines.set('vote:' + targetPlayerId, vote.expiresAt);
    } else {
      // Cancel rather than changing an in-flight electorate or majority.
      const ids = voters.map(p => p.id).sort();
      if (!vote.eligibleVoterIds || JSON.stringify(ids) !== JSON.stringify(vote.eligibleVoterIds)) {
        room.voteKicks.delete(targetPlayerId);
        room.deadlines.delete('vote:' + targetPlayerId);
        io.to(roomCode).emit('vote-kick-resolved', { passed: false, targetPlayerId, targetName: getPlayerLabel(targetPlayerObj) });
        return socket.emit('error', { message: 'Vote eligibility changed. Start a new vote.' });
      }
    }

    const eligible = new Set(voters.map(p => p.id));
    vote.yesVotes = new Set([...vote.yesVotes].filter(id => eligible.has(id)));
    // Safe idempotent retry: acknowledge the unchanged count only to this voter.
    if (vote.yesVotes.has(playerId)) {
      return socket.emit('vote-kick-updated', { targetPlayerId, targetName: getPlayerLabel(targetPlayerObj), startedBy: vote.startedBy, yesVotes: vote.yesVotes.size, requiredVotes: vote.requiredVotes, expiresAt: vote.expiresAt, serverTime: Date.now() });
    }
    vote.yesVotes.add(playerId);
    emitVoteKickUpdate(roomCode, vote, room);

    if (vote.yesVotes.size < vote.requiredVotes) return;

    room.deadlines.delete('vote:' + targetPlayerId);
    room.voteKicks.delete(targetPlayerId);

    const targetSocketId = targetPlayerObj?.socketId;
    let removalResult = { success: true, newHostId: null };
    if (targetPlayerObj) {
      removalResult = removePlayerFromRoom(room, targetPlayerId);
      if (removalResult.error) {
        socket.emit('error', { message: removalResult.error });
        return;
      }
    }
    room.kickedPlayerIds.add(targetPlayerId);
    cancelVotesForMembershipChange(room, targetPlayerId);

    if (room.gameStarted && room.engine && room.engine.players.has(targetPlayerId)) {
      const targetName = getPlayerLabel(targetPlayerObj || targetEnginePlayer);
      room.engine.bankruptPlayer(targetPlayerId, null);
      room.deadlines.delete('away:' + targetPlayerId);
      if (room.engine.getCurrentPlayer().id === targetPlayerId && !room.engine.gameOver) {
        room.engine.endTurn();
        startTurnTimer(roomCode);
      }
      cancelPendingTradesForPlayer(room, targetPlayerId, io);
      room.engine.addLog(`${targetName} was removed by vote kick.`, 'system');
    }

    const targetSocket = targetSocketId ? io.to(targetSocketId) : null;
    if (targetSocket) {
      targetSocket.emit('kicked', { playerId: targetPlayerId, message: 'You were removed by a player vote.' });
    }

    io.to(roomCode).emit('player-left', {
      playerId: targetPlayerId,
      players: room.players,
      newHostId: removalResult.newHostId || null,
    });

    if (room.gameStarted && room.engine) {
      const updatedState = room.engine.getState();
      io.to(roomCode).emit('vote-kick-resolved', {
        passed: true,
        targetPlayerId,
        targetName: getPlayerLabel(targetPlayerObj || targetEnginePlayer),
        gameState: updatedState,
      });
      io.to(roomCode).emit('player-bankrupt', {
        playerId: targetPlayerId,
        reason: 'vote-kick',
        gameState: updatedState,
      });

      if (updatedState.gameOver) {
        clearTurnTimer(roomCode);
        clearAuctionTimer(roomCode);
        io.to(roomCode).emit('game:over', {
          winner: updatedState.winner,
          gameState: updatedState,
        });
      }
    }

    if (removalResult.newHostId) {
      io.to(roomCode).emit('host-transferred', {
        newHostId: removalResult.newHostId,
        players: room.players,
      });
    }
  });

  // -----------------------------------------------------------------------
  // update-lobby-settings
  // -----------------------------------------------------------------------
  on('update-lobby-settings', (data) => {
    const code = data.roomCode;
    const settings = data.settings || {};

    const room = rooms.get(code);
    if (!room) return;

    const hostPlayer = room.players.find((p) => p.isHost);
    const mapping = membership;
    if (!hostPlayer || !mapping || mapping.roomCode !== code || hostPlayer.id !== mapping.playerId || room.gameStarted) return;
    // Keep matchmaking rules fixed once another player has joined.
    if (room.visibility === 'public' && room.players.length > 1) return;
    const isPublic = room.players.length === 1 && settings.privateRoom === false;
    room.visibility = isPublic ? 'public' : 'private';
    room.settings = roomSettings(settings, isPublic, room.players.length, room.settings?.taxRuleVersion, room.settings?.endTurnRuleVersion);
    io.to(code).emit('lobby-settings-updated', { settings: room.settings, visibility: room.visibility });
    updatePublicCountdown(room);
  });

  // -----------------------------------------------------------------------
  // 3. start-game
  // -----------------------------------------------------------------------
  on('start-game', (data) => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { room, roomCode, playerId } = ctx;

    const hostPlayer = room.players.find((p) => p.isHost);
    if (!hostPlayer || hostPlayer.id !== playerId) {
      socket.emit('error', { message: 'Only the host can start the game.' });
      return;
    }

    if (room.gameStarted) return;
    if (room.visibility === 'public') return socket.emit('error', { message: 'Public games start automatically when the countdown ends.' });
    const settings = room.settings;

    const practice = data?.practiceOpponent === true;
    if (practice && room.players.length !== 1) {
      return socket.emit('error', { message: 'Bot practice requires an empty private room.' });
    }
    const minPlayers = settings.soloMode || practice ? 1 : 2;
    if (room.players.some(p => !p.connected)) {
      socket.emit('error', { message: 'Waiting for a player to reconnect. Try again in a few seconds.' });
      return;
    }
    if (room.players.length < minPlayers) {
      socket.emit('error', { message: `Need at least ${minPlayers} player(s) to start.` });
      return;
    }

    if (practice) room.botId = randomUUID();
    if (room.players.length > 1 || practice) settings.soloMode = false;
    startGame(room);
  });

  // -----------------------------------------------------------------------
  // 4. roll-dice
  // -----------------------------------------------------------------------
  on('roll-dice', (data = {}) => {
    const requestId = typeof data?.requestId === 'string' ? data.requestId : null;
    const rejectRoll = (message, gameState = null, rollReadyAt = null) => {
      socket.emit('roll-rejected', { requestId, message, gameState, rollReadyAt });
    };
    const ctx = getContext(socket);
    if (!ctx) return;
    const { room, engine, roomCode, playerId } = ctx;

    if (!engine) {
      rejectRoll('Game has not started.');
      return;
    }

    const state = engine.getState();
    const currentPlayer = state.players[state.currentPlayerId];

    if (currentPlayer.id !== playerId) {
      rejectRoll('It is not your turn.', state);
      return;
    }
    if (state.pendingAction || state.auction || (state.turnPhase !== 'waiting' && state.turnPhase !== 'rolling')) {
      rejectRoll('You cannot roll dice right now.', state);
      return;
    }

    const gateResult = rollRequestGate.accept(roomCode, playerId, requestId);
    if (!gateResult.accepted) {
      rejectRoll(gateResult.reason, state, gateResult.readyAt ?? rollRequestGate.readyAt(roomCode, playerId));
      return;
    }

    let result;
    try {
      result = engine.rollDice();
    } catch (error) {
      rollRequestGate.clear(roomCode, playerId);
      rejectRoll(error.message || 'The roll could not be completed.', engine.getState());
      return;
    }
    if (result.error) return rejectRoll(result.error, engine.getState());
    io.to(roomCode).emit('dice-rolled', {
      dice: result.dice,
      playerId,
      requestId,
      result,
      rollReadyAt: gateResult.readyAt,
      gameState: engine.getState(),
    });

    // Check game over
    const updatedState = engine.getState();
    if (updatedState.gameOver) {
      clearTurnTimer(roomCode);
      io.to(roomCode).emit('game:over', {
        winner: updatedState.winner,
        gameState: updatedState,
      });
    }
  });

  // -----------------------------------------------------------------------
  // 5. buy-property
  // -----------------------------------------------------------------------
  on('buy-property', () => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const state = engine.getState();
    if (state.gameOver || state.currentPlayerId !== playerId || state.pendingAction?.playerId !== playerId || state.pendingAction.type !== 'buy-decision') {
      socket.emit('error', { message: 'No pending buy action.' });
      return;
    }

    const result = engine.buyProperty(playerId, state.pendingAction.position);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    io.to(roomCode).emit('property-bought', {
      playerId,
      result,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 6. decline-property
  // -----------------------------------------------------------------------
  on('decline-property', () => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const state = engine.getState();
    if (state.gameOver || state.currentPlayerId !== playerId || state.pendingAction?.playerId !== playerId || state.pendingAction.type !== 'buy-decision') {
      socket.emit('error', { message: 'No pending buy action.' });
      return;
    }

    const auctionResult = engine.startAuction(state.pendingAction.position);
    scheduleAuctionTimer(roomCode);

    io.to(roomCode).emit('auction-started', {
      playerId,
      auction: auctionResult,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 7. place-bid
  // -----------------------------------------------------------------------
  on('place-bid', ({ amount }) => bid(amount));
  on('auction-bid', ({ bid: amount }) => bid(amount));
  function bid(amount) {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.placeBid(playerId, amount);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }
    if (!engine.auction) return finishAuction(roomCode, result);
    scheduleAuctionTimer(roomCode);

    io.to(roomCode).emit('bid-placed', {
      bidder: engine.players.get(playerId).name,
      playerId,
      amount,
      result,
      gameState: engine.getState(),
    });
  }

  // -----------------------------------------------------------------------
  // 8. pass-auction
  // -----------------------------------------------------------------------
  on('pass-auction', passAuction);
  on('auction-pass', passAuction);
  function passAuction() {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.passAuction(playerId);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    if (!engine.auction) {
      finishAuction(roomCode, result);
    } else {
      scheduleAuctionTimer(roomCode);
      io.to(roomCode).emit('auction-update', {
        playerId,
        result,
        gameState: engine.getState(),
      });
    }
  }

  // -----------------------------------------------------------------------
  // 9. build-house
  // -----------------------------------------------------------------------
  on('build-house', ({ position }) => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.buildHouse(playerId, position);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    io.to(roomCode).emit('house-built', {
      playerId,
      position,
      result,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 10. sell-house
  // -----------------------------------------------------------------------
  on('sell-house', ({ position }) => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.sellHouse(playerId, position);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    io.to(roomCode).emit('house-sold', {
      playerId,
      position,
      result,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 11. mortgage-property
  // -----------------------------------------------------------------------
  on('mortgage-property', ({ position }) => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.mortgageProperty(playerId, position);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    io.to(roomCode).emit('property-mortgaged', {
      playerId,
      position,
      result,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 12. unmortgage-property
  // -----------------------------------------------------------------------
  on('unmortgage-property', ({ position }) => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.unmortgageProperty(playerId, position);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    io.to(roomCode).emit('property-unmortgaged', {
      playerId,
      position,
      result,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 13. propose-trade
  // -----------------------------------------------------------------------
  on('propose-trade', ({ toPlayerId, offer, request }) => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId, room } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    if (!engine.players.get(toPlayerId)?.isConnected) {
      socket.emit('error', { message: 'That player is offline.' });
      return;
    }
    const result = engine.proposeTrade(playerId, toPlayerId, offer, request);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    result.trade.endsAt = Date.now() + 30000;
    if (room.botId && toPlayerId === room.botId) {
      socket.emit('trade-sent', { trade: result.trade, serverTime: Date.now(), gameState: engine.getState() });
      const response = answerPracticeTrade(engine, result.trade);
      emitTradeResolution(room, result.trade, { ...response, gameState: engine.getState() });
      return;
    }
    // Send to the target player's current socket ID
    const targetPlayer = room.players.find((p) => p.id === toPlayerId);
    const targetSocketId = targetPlayer ? targetPlayer.socketId : toPlayerId;

    io.to(targetSocketId).emit('trade-proposed', {
      trade: result.trade,
      serverTime: Date.now(),
      gameState: engine.getState(),
    });

    // Confirm to the sender
    socket.emit('trade-sent', {
      trade: result.trade,
      serverTime: Date.now(),
      gameState: engine.getState(),
    });

    // Authority auto-reject trade timeout after 30 seconds
    room.deadlines.set('trade:' + result.tradeId, result.trade.endsAt);
  });

  // -----------------------------------------------------------------------
  // 14. respond-trade
  // -----------------------------------------------------------------------
  on('respond-trade', ({ tradeId, accepted }) => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.respondTrade(playerId, tradeId, accepted);
    if (result.error) {
      const failed = engine.trades.get(tradeId);
      if (failed?.status === 'invalid' && ctx.room.deadlines.has('trade:' + tradeId)) {
        ctx.room.deadlines.delete('trade:' + tradeId);
        emitTradeResolution(ctx.room, failed, {
          tradeId, accepted: false, result, gameState: engine.getState()
        });
      }
      socket.emit('error', { message: result.error });
      return;
    }

    ctx.room.deadlines.delete('trade:' + tradeId);
    emitTradeResolution(ctx.room, engine.trades.get(tradeId), {
      tradeId,
      accepted,
      result,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 15. end-turn
  // -----------------------------------------------------------------------
  on('end-turn', () => {
    const ctx = getContext(socket);
    if (!ctx) {
      return;
    }
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const state = engine.getState();
    const currentPlayer = state.players[state.currentPlayerId];

    if (currentPlayer.id !== playerId) {
      socket.emit('error', { message: 'It is not your turn.' });
      return;
    }
    if (state.turnPhase !== 'end-turn') {
      socket.emit('error', { message: 'You cannot end your turn right now.' });
      return;
    }

    engine.getCurrentPlayer().missedTurns = 0;
    rollRequestGate.finishTurn(roomCode, playerId);

    engine.endTurn();
    startTurnTimer(roomCode);

    const newState = engine.getState();
    io.to(roomCode).emit('turn-changed', { gameState: newState });

    // Check game over
    if (newState.gameOver) {
      clearTurnTimer(roomCode);
      io.to(roomCode).emit('game:over', {
        winner: newState.winner,
        gameState: newState,
      });
    }
  });

  // Note: duplicate send-chat listener #16 removed in favor of more robust send-chat listener #23 at the end of the file.

  // -----------------------------------------------------------------------
  // 17. pay-jail-fee
  // -----------------------------------------------------------------------
  on('pay-jail-fee', () => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.tryLeaveJail(playerId, 'pay');
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    io.to(roomCode).emit('jail-left', {
      playerId,
      method: 'pay',
      result,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 18. use-jail-card
  // -----------------------------------------------------------------------
  on('use-jail-card', () => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.tryLeaveJail(playerId, 'card');
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    io.to(roomCode).emit('jail-left', {
      playerId,
      method: 'card',
      result,
      gameState: engine.getState(),
    });
  });

  // Explicit lobby departure differs from a network drop: release the
  // waiting seat and its credential immediately. Active match Back is still
  // a disconnect with limited reconnect grace, not surrender.
  on('leave-room', () => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { room, roomCode, playerId } = ctx;
    if (room.gameStarted) {
      socket.emit('error', { message: 'An active match must be disconnected or surrendered.' });
      return;
    }
    const result = removePlayerFromRoom(room, playerId);
    if (result.error) { socket.emit('error', { message: result.error }); return; }
    room.deadlines.delete('lobby:' + playerId);
    updatePublicCountdown(room);
    socket.emit('room-left', { playerId });
    io.to(roomCode).emit('player-left', { playerId, players: room.players, newHostId: result.newHostId || null });
    if (result.newHostId) io.to(roomCode).emit('host-transferred', { newHostId: result.newHostId, players: room.players });
    if (!room.players.length) rooms.delete(roomCode);
  });

  // -----------------------------------------------------------------------
  // 19. disconnect
  // -----------------------------------------------------------------------
  on('disconnect', () => {
    const mapping = membership;
    if (!mapping) return;

    const { roomCode, playerId } = mapping;
    const room = rooms.get(roomCode);

    if (!room) {
      return;
    }

    if (!room.players.some(player => player.id === playerId && player.socketId === socket.id && player.connected !== false)) {
      return;
    }
    if (room.gameStarted && room.engine) {
      // Handle in-game disconnection
      const engine = room.engine;
      engine.handleDisconnect(playerId);
      cancelVotesForMembershipChange(room, playerId);
      const enginePlayer = engine.players.get(playerId);
      const now = Date.now();
      if (enginePlayer && !enginePlayer.isBankrupt) enginePlayer.disconnectExpiresAt = now + SEAT_RECOVERY_MS;
      room.players.find(p => p.id === playerId).connected = false;
      if (room.players.every(p => !p.connected || engine.players.get(p.id)?.isBankrupt)) {
        room.paused = true;
        const remaining = room.deadlines.get('turn') - now;
        if (remaining > 0 && !room.offlineTurnFor) room.pausedTurnRemainingMs = remaining;
        for (const seat of engine.players.values()) {
          if (Number.isFinite(seat.disconnectExpiresAt)) {
            seat.recoveryRemainingMs = Math.max(0, seat.disconnectExpiresAt - now);
            seat.disconnectExpiresAt = null;
          }
        }
        room.deadlines.clear();
        room.voteKicks.clear();
        clearTurnTimer(roomCode);
      } else {
        if (enginePlayer?.disconnectExpiresAt) room.deadlines.set('away:' + playerId, enginePlayer.disconnectExpiresAt);
        if (engine.getCurrentPlayer()?.id === playerId && !engine.auction && !isEndTurnReady(engine)) {
          if (engine.pendingAction?.type === 'must-liquidate') clearTurnTimer(roomCode);
          else if (!room.deadlines.has('turn')) startTurnTimer(roomCode);
        }
      }
      io.to(roomCode).emit('player-disconnected', { playerId, gameState: engine.getState() });
    } else {
      // Public matches can start without seats that are still offline.
      const playerIndex = room.players.findIndex((p) => p.id === playerId);
      if (playerIndex !== -1) {
        const player = room.players[playerIndex];
        player.connected = false;
        updatePublicCountdown(room);

        io.to(roomCode).emit('player-status-changed', {
          playerId,
          connected: false,
          players: room.players,
        });

        room.deadlines.set('lobby:' + playerId, Date.now() + SEAT_RECOVERY_MS);
      }
    }

  });

  // -----------------------------------------------------------------------
  // 20. get-game-state
  // -----------------------------------------------------------------------
  on('get-game-state', (data = {}) => {
    const ctx = getContext(socket);
    if (!ctx || !ctx.engine) return;
    const commandId = data?.commandId;
    const valid = typeof commandId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(commandId);
    const receipt = valid && ctx.room.commandReceipts?.get(ctx.playerId)?.get(commandId);
    // Only this authenticated seat can ask whether its own command was committed.
    socket.emit('game-state-update', {
      gameState: ctx.engine.getGameState(),
      rollReadyAt: rollRequestGate.readyAt(ctx.roomCode, ctx.playerId),
      ...pendingTradesFor(ctx.room, ctx.playerId),
      ...(valid ? { commandReceipt: { commandId, found: Boolean(receipt),
        ...(receipt ? { commandSeq: receipt.sequence, accepted: receipt.accepted, reason: receipt.reason } : {})
      }} : {})
    });
  });

  // -----------------------------------------------------------------------
  // 23. send-chat  — relay a player's chat message to the whole room
  // -----------------------------------------------------------------------
  on('send-chat', ({ message, targetPlayerId, chatId }) => {
    const reject = message => chatId
      ? socket.emit('chat-result', { chatId, accepted: false, message })
      : socket.emit('error', { message });
    const identifying = chatId ? { chatId } : {};
    const mapping = membership;
    if (!mapping) return reject('Your seat is not connected to this room.');

    const room = rooms.get(mapping.roomCode);
    if (!room) return reject('Room not found.');

    // Sanitise: trim whitespace, cap at 200 chars, reject empty
    const text = typeof message === 'string' ? message.replace(/[\u0000-\u001f\u007f-\u009f]/gu, '').trim().slice(0, 200) : '';
    if (!text) return reject('Enter a message first.');

    // Resolve the player's display name and colour from either lobby or engine
    let username = 'Player';
    let color = '#4ECDC4';

    if (room.engine) {
      const player = room.engine.players?.get(mapping.playerId);
      if (player) {
        username = player.name || username;
        color    = player.color || color;
      }
    } else {
      const lobbyPlayer = room.players?.find(p => p.id === mapping.playerId);
      if (lobbyPlayer) {
        username = lobbyPlayer.username || lobbyPlayer.name || username;
        color    = lobbyPlayer.color || color;
      }
    }

    if (targetPlayerId && targetPlayerId !== 'everyone') {
      const targetPlayerObj = room.players?.find(p => p.id === targetPlayerId);
      if (targetPlayerObj?.connected && targetPlayerObj.socketId && !room.engine?.players?.get(targetPlayerId)?.isBot) {
        const msgPayload = {
          ...identifying,
          username,
          color,
          message: text,
          isPrivate: true,
          fromPlayerId: mapping.playerId,
          toPlayerId: targetPlayerId,
        };
        io.to(targetPlayerObj.socketId).emit('chat-message', msgPayload);
        if (targetPlayerObj.socketId !== socket.id) {
          socket.emit('chat-message', msgPayload);
        }
      } else {
        reject('That player is not available.');
      }
    } else {
      io.to(mapping.roomCode).emit('chat-message', {
        ...identifying,
        username,
        color,
        message: text,
        fromPlayerId: mapping.playerId,
        isPrivate: false,
      });
    }
  });

  // -----------------------------------------------------------------------
  // 24. declare-bankruptcy / quit-game
  // -----------------------------------------------------------------------
  on('declare-bankruptcy', () => {
    const ctx = getContext(socket);
    if (!ctx || !ctx.engine) return;
    const { engine, roomCode, playerId } = ctx;

    const player = engine.players.get(playerId);
    if (!player || player.isBankrupt) return;

    const state = engine.getState();
    let creditorId = null;
    const debtBankruptcy = (state.pendingAction?.type === 'must-liquidate' && state.pendingAction.playerId === playerId) || player.money < 0;
    if (state.pendingAction && state.pendingAction.type === 'must-liquidate' && state.pendingAction.playerId === playerId) {
      creditorId = state.pendingAction.creditorId || null;
    }

    engine.bankruptPlayer(playerId, creditorId);
    cancelVotesForMembershipChange(ctx.room, playerId);
    cancelPendingTradesForPlayer(ctx.room, playerId, io);

    if (debtBankruptcy) {
      const creditor = creditorId ? engine.players.get(creditorId) : null;
      const creditorName = creditor ? creditor.name : 'the bank';
      engine.addLog(`${player.name} declared bankruptcy to ${creditorName}.`);
    } else {
      engine.addLog(`${player.name} surrendered and left the game.`);
    }

    io.to(roomCode).emit('player-bankrupt', {
      playerId,
      reason: debtBankruptcy ? 'bankruptcy' : 'quit',
      gameState: engine.getState(),
    });

    // If it was their turn, advance it
    const postQuitState = engine.getState();
    if (postQuitState.currentPlayerId === playerId && !postQuitState.gameOver) {
      engine.endTurn();
      startTurnTimer(roomCode);
      io.to(roomCode).emit('turn-changed', { gameState: engine.getState() });
    }

    // Check if game over
    const newState = engine.getState();
    if (newState.gameOver) {
      clearTurnTimer(roomCode);
      io.to(roomCode).emit('game:over', {
        winner: newState.winner,
        gameState: newState,
      });
    }
  });

  on('deadline', key => {
    const room = initial;
    const roomCode = room.code;
    const [kind, playerId] = key.split(':');
    room.deadlines.delete(key);
    switch (kind) {
      case 'turn': return expireTurn(roomCode);
      case 'auction': return expireAuction(roomCode);
      case 'bot': return runPractice(room);
      case 'away': return handleGameDisconnectTimeout(roomCode, playerId);
      case 'start': {
        room.startsAt = null;
        if (room.visibility !== 'public' || room.gameStarted) return;
        if (room.players.filter(p => p.connected).length < 2) return updatePublicCountdown(room);
        for (const player of [...room.players]) {
          if (!player.connected) removePlayerFromRoom(room, player.id);
        }
        if (room.players.length >= 2 && !room.gameStarted) startGame(room);

        break;
      }
      case 'vote': {
        const targetPlayerId = playerId;
        const activeRoom = rooms.get(roomCode);
        const activeVote = activeRoom?.voteKicks?.get(targetPlayerId);
        if (!activeRoom || !activeVote) return;
        activeRoom.voteKicks.delete(targetPlayerId);
        const expiredTarget = activeRoom.players.find((p) => p.id === targetPlayerId)
          || activeRoom.engine?.players?.get(targetPlayerId);
        io.to(roomCode).emit('vote-kick-resolved', {
          passed: false,
          targetPlayerId,
          targetName: getPlayerLabel(expiredTarget),
        });

        break;
      }
      case 'trade': {
        const tradeId = Number(playerId);
        const activeRoom = rooms.get(roomCode);
        if (!activeRoom || !activeRoom.engine) return;
        const tradeObj = activeRoom.engine.trades.get(tradeId);
        if (tradeObj && tradeObj.status === 'pending') {
          const resolveResult = activeRoom.engine.respondTrade(tradeObj.toId, tradeId, false);
          if (!resolveResult.error) {
            emitTradeResolution(activeRoom, tradeObj, {
              tradeId,
              accepted: false,
              result: resolveResult,
              gameState: activeRoom.engine.getState(),
            });
          }
        }

        break;
      }
      case 'lobby': {
        const currentRoom = rooms.get(roomCode);
        if (!currentRoom) return;

        const idx = currentRoom.players.findIndex((p) => p.id === playerId);
        if (idx !== -1 && !currentRoom.players[idx].connected) {
          const result = removePlayerFromRoom(currentRoom, playerId);
          updatePublicCountdown(currentRoom);

          io.to(roomCode).emit('player-left', {
            playerId,
            players: currentRoom.players,
            newHostId: result.newHostId || null,
          });

          if (result.newHostId) {
            io.to(roomCode).emit('host-transferred', {
              newHostId: result.newHostId,
              players: currentRoom.players,
            });
          }

          // Clean up empty rooms
          if (currentRoom.players.length === 0) {
            clearTurnTimer(roomCode);
            rooms.delete(roomCode);
          }
        }

        break;
      }
    }
  });
  // Debt, a reconnect, a new bankruptcy, or a membership change invalidates the
  // electorate before any subsequent vote, even if a non-voter changed status.
  const room = rooms.get(codeForCreation);
  if (room?.voteKicks?.size) {
    const eligible = voteEligiblePlayers(room);
    for (const [targetId, vote] of room.voteKicks) {
      const ids = eligible.filter(p => p.id !== targetId).map(p => p.id).sort();
      if (eligible.length >= 3 && eligible.some(p => p.id === targetId)
          && vote.eligibleVoterIds && JSON.stringify(ids) === JSON.stringify(vote.eligibleVoterIds)) continue;
      room.voteKicks.delete(targetId);
      room.deadlines.delete('vote:' + targetId);
      io.to(room.code).emit('vote-kick-resolved', {
        passed: false, targetPlayerId: targetId, targetName: getPlayerLabel(room.players.find(p => p.id === targetId))
      });
    }
  }
}

installRoomRuntime(io, applyCommand);

// ---------------------------------------------------------------------------
// Server Start
// ---------------------------------------------------------------------------
const PORT = process.env.PORT || 3000;
if (!process.env.VERCEL) server.listen(PORT, () => console.log(`MonoTrade server running on port ${PORT}`));

module.exports = { app, server, io };
