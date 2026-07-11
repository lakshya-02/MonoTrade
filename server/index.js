const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const { GameEngine } = require('./gameEngine');
const { RollRequestGate } = require('./rollPolicy');
const {
  assignReconnectToken,
  canReconnect,
  getAvailablePlayerAvatar,
  kickPlayerFromRoom,
  removePlayerFromRoom,
  updatePlayerAvatar,
} = require('./roomPolicy');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*', methods: ['GET', 'POST'] } });

// ---------------------------------------------------------------------------
// Constants & State
// ---------------------------------------------------------------------------
const rooms = new Map();
const playerSocketMap = new Map(); // socketId -> { roomCode, playerId }
const turnTimers = new Map();
const auctionTimers = new Map();
const voteKickTimers = new Map();
const lobbyDisconnectTimers = new Map(); // roomCode_playerId -> timeoutId
const gameDisconnectTimers = new Map(); // roomCode_playerId -> timeoutId
const rollRequestGate = new RollRequestGate();
const MAX_PLAYERS = 5;
const TURN_TIMEOUT = 90000;
const playerColors = ['#3b82f6', '#f97316', '#22c55e', '#ec4899', '#eab308', '#06b6d4'];

function nextPlayerColor(room) {
  const used = new Set((room?.players || []).map(player => String(player.color || '').toLowerCase()));
  return playerColors.find(color => !used.has(color.toLowerCase()))
    || playerColors[(room?.players?.length || 0) % playerColors.length];
}

// ---------------------------------------------------------------------------
// Helper Functions
// ---------------------------------------------------------------------------

/**
 * Generate a random 6-character uppercase alphanumeric room code that does not
 * collide with any existing room.
 */
function generateRoomCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code;
  do {
    code = '';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
  } while (rooms.has(code));
  return code;
}

/**
 * Retrieve the room context for a given socket. Emits an error and returns
 * null if the mapping, room, or engine cannot be found.
 */
function getContext(socket) {
  const mapping = playerSocketMap.get(socket.id);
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

  return { mapping, room, engine, roomCode: mapping.roomCode, playerId: mapping.playerId };
}

/**
 * Start (or restart) the turn timer for a room. If a timer is already running
 * it is cleared first. On timeout the current player's missedTurns counter is
 * incremented; two consecutive misses result in bankruptcy. The turn is then
 * ended automatically and the timer restarted for the next player.
 */
function startTurnTimer(roomCode) {
  // Clear any existing timer first
  clearTurnTimer(roomCode);

  const room = rooms.get(roomCode);
  if (!room || !room.engine) return;

  const turnTimerSetting = room.settings?.turnTimer !== undefined ? Number(room.settings.turnTimer) : 90;

  // If Unlimited (>= 3600), we don't start the auto-end timer
  if (turnTimerSetting >= 3600) {
    room.engine.turnExpiresAt = null;
    return;
  }

  const timeoutMs = turnTimerSetting * 1000;
  room.engine.turnExpiresAt = Date.now() + timeoutMs;

  const timer = setTimeout(() => {
    const currentRoom = rooms.get(roomCode);
    if (!currentRoom || !currentRoom.engine) return;

    const engine = currentRoom.engine;
    const state = engine.getState();
    const currentPlayer = state.players[state.currentPlayerId];

    if (!currentPlayer || currentPlayer.bankrupt) return;

    // Track missed turns
    if (typeof currentPlayer.missedTurns !== 'number') {
      currentPlayer.missedTurns = 0;
    }
    currentPlayer.missedTurns++;

    if (currentPlayer.missedTurns >= 2) {
      // Bankrupt the player after 2 consecutive missed turns
      engine.bankruptPlayer(currentPlayer.id);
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
    engine.endTurn();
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

    // Restart the timer for the new player's turn
    startTurnTimer(roomCode);
  }, timeoutMs);

  turnTimers.set(roomCode, timer);
}

/**
 * Reset the turn timer (convenience wrapper).
 */
function resetTurnTimer(roomCode) {
  startTurnTimer(roomCode);
}

/**
 * Clear and delete the turn timer for a room.
 */
function clearTurnTimer(roomCode) {
  const timer = turnTimers.get(roomCode);
  if (timer) {
    clearTimeout(timer);
    turnTimers.delete(roomCode);
  }
}

function clearAuctionTimer(roomCode) {
  const timer = auctionTimers.get(roomCode);
  if (timer) {
    clearTimeout(timer);
    auctionTimers.delete(roomCode);
  }
}

function clearVoteKickTimer(roomCode, targetPlayerId) {
  const key = `${roomCode}:${targetPlayerId}`;
  const timer = voteKickTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    voteKickTimers.delete(key);
  }
}

function scheduleAuctionTimer(roomCode) {
  clearAuctionTimer(roomCode);

  const room = rooms.get(roomCode);
  if (!room || !room.engine || !room.engine.auction) return;

  const delay = Math.max(0, room.engine.auction.endsAt - Date.now());
  const timer = setTimeout(() => {
    const activeRoom = rooms.get(roomCode);
    if (!activeRoom || !activeRoom.engine || !activeRoom.engine.auction) return;

    const result = activeRoom.engine.resolveAuctionByTimeout();
    auctionTimers.delete(roomCode);

    io.to(roomCode).emit('auction-ended', {
      result,
      gameState: activeRoom.engine.getState(),
    });
  }, delay);

  auctionTimers.set(roomCode, timer);
}

/**
 * Handle in-game disconnect timeouts (60 seconds).
 * Declares player bankrupt, returns their properties to the bank,
 * advances the turn if it was their turn, and alerts clients.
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
      resetTurnTimer(roomCode);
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
function cancelPendingTradesForPlayer(room, playerId, io) {
  if (!room || !room.engine) return;
  const engine = room.engine;
  for (const [tradeId, trade] of engine.trades) {
    if (trade.status === 'pending' && (trade.fromId === playerId || trade.toId === playerId)) {
      trade.status = 'rejected';
      io.to(room.code).emit('trade-resolved', {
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

function getActiveVoteKickVoters(room, targetPlayerId) {
  if (!room) return [];
  return room.players.filter((player) => {
    if (player.id === targetPlayerId || player.connected === false) return false;
    if (room.engine && room.engine.players.has(player.id)) {
      const enginePlayer = room.engine.players.get(player.id);
      return !enginePlayer?.isBankrupt;
    }
    return true;
  });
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
  });
}

// ---------------------------------------------------------------------------
// Static File Serving
// ---------------------------------------------------------------------------
app.use(express.static(path.join(__dirname, '..', 'dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'dist', 'index.html'));
});

// ---------------------------------------------------------------------------
// Socket.IO Connection Handler
// ---------------------------------------------------------------------------
io.on('connection', (socket) => {
  // -----------------------------------------------------------------------
  // 1. create-room
  // -----------------------------------------------------------------------
  socket.on('create-room', (data) => {
    const username = (data.username || data.playerName || 'Player').trim();
    const avatar = data.avatar || data.playerEmoji || '🚗';
    const playerId = data.playerId || socket.id;
    const roomCode = generateRoomCode();

    const player = {
      id: playerId,
      socketId: socket.id,
      username,
      avatar: getAvailablePlayerAvatar({ players: [] }, avatar),
      color: playerColors[0],
      isHost: true,
      connected: true,
    };

    const room = {
      code: roomCode,
      players: [player],
      gameStarted: false,
      engine: null,
      settings: data.settings || {},
      kickedPlayerIds: new Set(),
      reconnectTokens: new Map(),
      voteKicks: new Map(),
    };
    rooms.set(roomCode, room);
    const reconnectToken = assignReconnectToken(room, playerId);

    playerSocketMap.set(socket.id, { roomCode, playerId });
    socket.join(roomCode);

    socket.emit('room-created', {
      roomCode,
      player,
      players: [player],
      reconnectToken,
    });
  });

  // -----------------------------------------------------------------------
  // 2. join-room
  // -----------------------------------------------------------------------
  socket.on('join-room', (data) => {
    const code = data.code || data.roomCode;
    const username = (data.username || data.playerName || 'Player').trim();
    const avatar = data.avatar || data.playerEmoji || '🚗';
    const playerId = data.playerId || socket.id;
    const reconnectToken = data.reconnectToken || null;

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

        // Clear game disconnect timer
        const timerKey = `${code}_${playerId}`;
        if (gameDisconnectTimers.has(timerKey)) {
          clearTimeout(gameDisconnectTimers.get(timerKey));
          gameDisconnectTimers.delete(timerKey);
        }

        // Map new socket.id to this room and player
        playerSocketMap.set(socket.id, { roomCode: code, playerId });
        socket.join(code);

        const playerObj = room.players.find((p) => p.id === playerId);
        if (playerObj) {
          playerObj.socketId = socket.id;
          playerObj.connected = true;
        }

        const enginePlayer = room.engine.players.get(playerId);
        if (enginePlayer) {
          enginePlayer.disconnectExpiresAt = null;
        }

        room.engine.handleReconnect(playerId);
        const nextReconnectToken = assignReconnectToken(room, playerId);

        socket.emit('room-joined', {
          roomCode: code,
          player: playerObj || { id: playerId, username, avatar },
          players: room.players,
          gameState: room.engine.getState(),
          reconnectToken: nextReconnectToken,
        });

        socket.to(code).emit('player-reconnected', {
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

      const timerKey = `${code}_${playerId}`;
      if (lobbyDisconnectTimers.has(timerKey)) {
        clearTimeout(lobbyDisconnectTimers.get(timerKey));
        lobbyDisconnectTimers.delete(timerKey);
      }
      existingPlayer.socketId = socket.id;
      existingPlayer.connected = true;

      playerSocketMap.set(socket.id, { roomCode: code, playerId });
      socket.join(code);

      socket.emit('room-joined', {
        roomCode: code,
        player: existingPlayer,
        players: room.players,
        reconnectToken: assignReconnectToken(room, playerId),
      });

      io.to(code).emit('player-status-changed', {
        playerId,
        connected: true,
        players: room.players,
      });
      return;
    }

    // 3. New player join checks
    if (room.players.length >= MAX_PLAYERS) {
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
      avatar: getAvailablePlayerAvatar(room, avatar),
      color: nextPlayerColor(room),
      isHost: false,
      connected: true,
    };

    room.players.push(player);
    const nextReconnectToken = assignReconnectToken(room, playerId);
    playerSocketMap.set(socket.id, { roomCode: code, playerId });
    socket.join(code);

    socket.emit('room-joined', {
      roomCode: code,
      player,
      players: room.players,
      reconnectToken: nextReconnectToken,
    });

    socket.to(code).emit('player-joined', {
      player,
      players: room.players,
    });
  });

  // -----------------------------------------------------------------------
  // change-avatar
  // -----------------------------------------------------------------------
  socket.on('change-avatar', (data) => {
    const avatar = data.avatar || data.playerEmoji;
    const mapping = playerSocketMap.get(socket.id);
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
  socket.on('kick-player', (data) => {
    const code = data.roomCode;
    const targetPlayerId = data.playerId;

    const room = rooms.get(code);
    if (!room) {
      socket.emit('error', { message: 'Room not found.' });
      return;
    }

    const hostPlayer = room.players.find((p) => p.isHost);
    const mapping = playerSocketMap.get(socket.id);
    if (!hostPlayer || !mapping || hostPlayer.id !== mapping.playerId) {
      socket.emit('error', { message: 'Only the host can kick players.' });
      return;
    }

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

    if (room.gameStarted && room.engine && room.engine.players.has(targetPlayerId)) {
      room.engine.bankruptPlayer(targetPlayerId, null);
      cancelPendingTradesForPlayer(room, targetPlayerId, io);
      room.engine.addLog(`${targetPlayerObj.username || targetPlayerObj.name || 'Player'} was removed by the host.`, 'system');
    }

    // If target has an active socket, notify and disconnect them
    const targetSocket = io.sockets.sockets.get(targetSocketId);
    if (targetSocket) {
      targetSocket.emit('kicked', { message: 'You have been kicked by the host.' });
      targetSocket.leave(code);
      playerSocketMap.delete(targetSocketId);
    }

    // Inform other players in the lobby
    io.to(code).emit('player-left', {
      playerId: targetPlayerId,
      players: room.players,
      newHostId: result.newHostId || null,
    });

    if (room.gameStarted && room.engine) {
      const updatedState = room.engine.getState();
      io.to(code).emit('player-bankrupt', {
        playerId: targetPlayerId,
        reason: 'host-kick',
        gameState: updatedState,
      });
      if (updatedState.gameOver) {
        clearTurnTimer(code);
        clearAuctionTimer(code);
        io.to(code).emit('game:over', {
          winner: updatedState.winner,
          gameState: updatedState,
        });
      }
    }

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
  socket.on('vote-kick', (data) => {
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
    if (!targetPlayerObj && !targetEnginePlayer) {
      socket.emit('error', { message: 'Player not found in this room.' });
      return;
    }
    if (targetEnginePlayer?.isBankrupt) {
      socket.emit('error', { message: 'That player is already eliminated.' });
      return;
    }

    const voters = getActiveVoteKickVoters(room, targetPlayerId);
    if (!voters.some((player) => player.id === playerId)) {
      socket.emit('error', { message: 'You cannot vote in this kick.' });
      return;
    }

    const requiredVotes = Math.max(1, Math.ceil(voters.length / 2));
    let vote = room.voteKicks.get(targetPlayerId);
    if (!vote) {
      vote = {
        targetPlayerId,
        startedBy: playerId,
        yesVotes: new Set(),
        requiredVotes,
        expiresAt: Date.now() + 30000,
      };
      room.voteKicks.set(targetPlayerId, vote);

      const key = `${roomCode}:${targetPlayerId}`;
      const timer = setTimeout(() => {
        const activeRoom = rooms.get(roomCode);
        const activeVote = activeRoom?.voteKicks?.get(targetPlayerId);
        if (!activeRoom || !activeVote) return;
        activeRoom.voteKicks.delete(targetPlayerId);
        voteKickTimers.delete(key);
        const expiredTarget = activeRoom.players.find((p) => p.id === targetPlayerId)
          || activeRoom.engine?.players?.get(targetPlayerId);
        io.to(roomCode).emit('vote-kick-resolved', {
          passed: false,
          targetPlayerId,
          targetName: getPlayerLabel(expiredTarget),
        });
      }, 30000);
      voteKickTimers.set(key, timer);
    } else {
      vote.requiredVotes = requiredVotes;
    }

    vote.yesVotes.add(playerId);
    emitVoteKickUpdate(roomCode, vote, room);

    if (vote.yesVotes.size < vote.requiredVotes) return;

    clearVoteKickTimer(roomCode, targetPlayerId);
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

    if (room.gameStarted && room.engine && room.engine.players.has(targetPlayerId)) {
      const targetName = getPlayerLabel(targetPlayerObj || targetEnginePlayer);
      room.engine.bankruptPlayer(targetPlayerId, null);
      cancelPendingTradesForPlayer(room, targetPlayerId, io);
      room.engine.addLog(`${targetName} was removed by vote kick.`, 'system');
    }

    const targetSocket = targetSocketId ? io.sockets.sockets.get(targetSocketId) : null;
    if (targetSocket) {
      targetSocket.emit('kicked', { message: 'You were removed by a player vote.' });
      targetSocket.leave(roomCode);
      playerSocketMap.delete(targetSocketId);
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
  socket.on('update-lobby-settings', (data) => {
    const code = data.roomCode;
    const settings = data.settings || {};

    const room = rooms.get(code);
    if (!room) return;

    const hostPlayer = room.players.find((p) => p.isHost);
    const mapping = playerSocketMap.get(socket.id);
    if (!hostPlayer || !mapping || hostPlayer.id !== mapping.playerId) {
      return;
    }

    room.settings = settings;
    
    // Broadcast settings to all other players in lobby
    socket.to(code).emit('lobby-settings-updated', { settings });
  });

  // -----------------------------------------------------------------------
  // 3. start-game
  // -----------------------------------------------------------------------
  socket.on('start-game', (data) => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { room, roomCode, playerId } = ctx;

    const hostPlayer = room.players.find((p) => p.isHost);
    if (!hostPlayer || hostPlayer.id !== playerId) {
      socket.emit('error', { message: 'Only the host can start the game.' });
      return;
    }

    // Retrieve custom starting settings
    const settings = data?.settings || room.settings || {};
    room.settings = settings;

    const minPlayers = settings.soloMode ? 1 : 2;
    if (room.players.length < minPlayers) {
      socket.emit('error', { message: `Need at least ${minPlayers} player(s) to start.` });
      return;
    }

    const engine = new GameEngine(roomCode, room.players, settings);
    room.engine = engine;
    room.gameStarted = true;

    const gameState = engine.getState();
    room.players.forEach((player) => {
      io.to(player.socketId).emit('game-started', {
        roomCode,
        gameState,
        reconnectToken: assignReconnectToken(room, player.id),
      });
    });

    startTurnTimer(roomCode);
  });

  // -----------------------------------------------------------------------
  // 4. roll-dice
  // -----------------------------------------------------------------------
  socket.on('roll-dice', (data = {}) => {
    const requestId = typeof data?.requestId === 'string' ? data.requestId : null;
    const rejectRoll = (message, gameState = null) => {
      socket.emit('roll-rejected', { requestId, message, gameState });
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
    if (state.turnPhase !== 'waiting' && state.turnPhase !== 'rolling') {
      rejectRoll('You cannot roll dice right now.', state);
      return;
    }

    const gateResult = rollRequestGate.accept(roomCode, playerId, requestId);
    if (!gateResult.accepted) {
      rejectRoll(gateResult.reason, state);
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
    resetTurnTimer(roomCode);

    io.to(roomCode).emit('dice-rolled', {
      dice: result.dice,
      playerId,
      requestId,
      result,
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
  socket.on('buy-property', () => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const state = engine.getState();
    console.log('--- SERVER DEBUG --- buy-property event received');
    console.log('Socket ID:', socket.id);
    console.log('Player ID from context:', playerId);
    console.log('Pending Action:', state.pendingAction);
    if (!state.pendingAction || state.pendingAction.type !== 'buy-decision') {
      console.log('Error: No pending buy action!');
      socket.emit('error', { message: 'No pending buy action.' });
      return;
    }

    const result = engine.buyProperty(playerId, state.pendingAction.position);
    console.log('Engine buyProperty result:', result);
    if (result.error) {
      console.log('Purchase Error:', result.error);
      socket.emit('error', { message: result.error });
      return;
    }

    console.log('Purchase Success! Emitting property-bought event');
    io.to(roomCode).emit('property-bought', {
      playerId,
      result,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 6. decline-property
  // -----------------------------------------------------------------------
  socket.on('decline-property', () => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const state = engine.getState();
    if (!state.pendingAction || state.pendingAction.type !== 'buy-decision') {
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
  socket.on('place-bid', ({ amount }) => {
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
    scheduleAuctionTimer(roomCode);

    io.to(roomCode).emit('bid-placed', {
      playerId,
      amount,
      result,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 8. pass-auction
  // -----------------------------------------------------------------------
  socket.on('pass-auction', () => {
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

    if (result.result === 'sold' || result.result === 'no-buyer') {
      clearAuctionTimer(roomCode);
      io.to(roomCode).emit('auction-ended', {
        result,
        gameState: engine.getState(),
      });
    } else {
      scheduleAuctionTimer(roomCode);
      io.to(roomCode).emit('auction-update', {
        playerId,
        result,
        gameState: engine.getState(),
      });
    }
  });

  // -----------------------------------------------------------------------
  // 9. build-house
  // -----------------------------------------------------------------------
  socket.on('build-house', ({ position }) => {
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
  socket.on('sell-house', ({ position }) => {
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
  socket.on('mortgage-property', ({ position }) => {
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
  socket.on('unmortgage-property', ({ position }) => {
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
  socket.on('propose-trade', ({ toPlayerId, offer, request }) => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId, room } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.proposeTrade(playerId, toPlayerId, offer, request);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    // Send to the target player's current socket ID
    const targetPlayer = room.players.find((p) => p.id === toPlayerId);
    const targetSocketId = targetPlayer ? targetPlayer.socketId : toPlayerId;

    io.to(targetSocketId).emit('trade-proposed', {
      trade: result.trade,
      gameState: engine.getState(),
    });

    // Confirm to the sender
    socket.emit('trade-sent', {
      trade: result.trade,
      gameState: engine.getState(),
    });

    // Authority auto-reject trade timeout after 30 seconds
    setTimeout(() => {
      const activeRoom = rooms.get(roomCode);
      if (!activeRoom || !activeRoom.engine) return;
      const tradeObj = activeRoom.engine.trades.get(result.tradeId);
      if (tradeObj && tradeObj.status === 'pending') {
        const resolveResult = activeRoom.engine.respondTrade(toPlayerId, result.tradeId, false);
        if (!resolveResult.error) {
          io.to(roomCode).emit('trade-resolved', {
            tradeId: result.tradeId,
            accepted: false,
            result: resolveResult,
            gameState: activeRoom.engine.getState(),
          });
        }
      }
    }, 30000);
  });

  // -----------------------------------------------------------------------
  // 14. respond-trade
  // -----------------------------------------------------------------------
  socket.on('respond-trade', ({ tradeId, accepted }) => {
    const ctx = getContext(socket);
    if (!ctx) return;
    const { engine, roomCode, playerId } = ctx;

    if (!engine) {
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const result = engine.respondTrade(playerId, tradeId, accepted);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }

    io.to(roomCode).emit('trade-resolved', {
      tradeId,
      accepted,
      result,
      gameState: engine.getState(),
    });
  });

  // -----------------------------------------------------------------------
  // 15. end-turn
  // -----------------------------------------------------------------------
  socket.on('end-turn', () => {
    console.log('--- SERVER DEBUG --- end-turn received');
    const ctx = getContext(socket);
    if (!ctx) {
      console.log('--- SERVER DEBUG --- end-turn: no context');
      return;
    }
    const { engine, roomCode, playerId } = ctx;
    console.log(`--- SERVER DEBUG --- end-turn: roomCode=${roomCode}, playerId=${playerId}`);

    if (!engine) {
      console.log('--- SERVER DEBUG --- end-turn: no engine');
      socket.emit('error', { message: 'Game has not started.' });
      return;
    }

    const state = engine.getState();
    const currentPlayer = state.players[state.currentPlayerId];
    console.log(`--- SERVER DEBUG --- end-turn: currentPlayerId=${state.currentPlayerId}, turnPhase=${state.turnPhase}`);

    if (currentPlayer.id !== playerId) {
      console.log(`--- SERVER DEBUG --- end-turn: not turn owner (currentPlayer.id=${currentPlayer.id}, playerId=${playerId})`);
      socket.emit('error', { message: 'It is not your turn.' });
      return;
    }
    if (state.turnPhase !== 'end-turn') {
      console.log(`--- SERVER DEBUG --- end-turn: turnPhase is not end-turn (turnPhase=${state.turnPhase})`);
      socket.emit('error', { message: 'You cannot end your turn right now.' });
      return;
    }

    // Reset missed turns on intentional action
    if (typeof currentPlayer.missedTurns === 'number') {
      currentPlayer.missedTurns = 0;
    }

    console.log('--- SERVER DEBUG --- calling engine.endTurn()');
    engine.endTurn();
    resetTurnTimer(roomCode);

    const newState = engine.getState();
    console.log(`--- SERVER DEBUG --- end-turn finished: newState.gameOver=${newState.gameOver}`);
    io.to(roomCode).emit('turn-changed', { gameState: newState });

    // Check game over
    if (newState.gameOver) {
      console.log('--- SERVER DEBUG --- game over detected, emitting game:over');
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
  socket.on('pay-jail-fee', () => {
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
  socket.on('use-jail-card', () => {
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

  // -----------------------------------------------------------------------
  // 19. disconnect
  // -----------------------------------------------------------------------
  socket.on('disconnect', () => {
    const mapping = playerSocketMap.get(socket.id);
    if (!mapping) return;

    const { roomCode, playerId } = mapping;
    const room = rooms.get(roomCode);

    if (!room) {
      playerSocketMap.delete(socket.id);
      return;
    }

    if (room.gameStarted && room.engine) {
      // Handle in-game disconnection
      const engine = room.engine;
      engine.handleDisconnect(playerId);
      cancelPendingTradesForPlayer(room, playerId, io);

      // Store countdown expiration time in engine state (60 seconds)
      const enginePlayer = engine.players.get(playerId);
      if (enginePlayer) {
        enginePlayer.disconnectExpiresAt = Date.now() + 60000;
      }

      io.to(roomCode).emit('player-disconnected', {
        playerId,
        gameState: engine.getState(),
      });

      // Set timeout to bankrupt the player if they don't reconnect
      const timerKey = `${roomCode}_${playerId}`;
      if (gameDisconnectTimers.has(timerKey)) {
        clearTimeout(gameDisconnectTimers.get(timerKey));
      }

      const disconnectTimeout = setTimeout(() => {
        handleGameDisconnectTimeout(roomCode, playerId);
        gameDisconnectTimers.delete(timerKey);
      }, 60000);
      gameDisconnectTimers.set(timerKey, disconnectTimeout);

      // Do not auto-advance on disconnect. A normal browser refresh briefly
      // disconnects the active player, especially in solo mode, and endTurn()
      // can otherwise loop back to the same disconnected player and bankrupt
      // them immediately. The disconnect timeout remains the authority.

      // Check game over after disconnect handling
      const postState = engine.getState();
      if (postState.gameOver) {
        clearTurnTimer(roomCode);
        io.to(roomCode).emit('game:over', {
          winner: postState.winner,
          gameState: postState,
        });
      }

      const pendingDebtForPlayer = postState.pendingAction?.type === 'must-liquidate'
        && postState.pendingAction.playerId === playerId;
      if (pendingDebtForPlayer) {
        clearTurnTimer(roomCode);
        io.to(roomCode).emit('game-state-update', { gameState: engine.getState() });
      }
    } else {
      // Handle lobby disconnection with a grace period of 5 seconds
      const playerIndex = room.players.findIndex((p) => p.id === playerId);
      if (playerIndex !== -1) {
        const player = room.players[playerIndex];
        player.connected = false;

        io.to(roomCode).emit('player-status-changed', {
          playerId,
          connected: false,
          players: room.players,
        });

        const timerKey = `${roomCode}_${playerId}`;
        if (lobbyDisconnectTimers.has(timerKey)) {
          clearTimeout(lobbyDisconnectTimers.get(timerKey));
        }

        const disconnectTimeout = setTimeout(() => {
          const currentRoom = rooms.get(roomCode);
          if (!currentRoom) return;

          const idx = currentRoom.players.findIndex((p) => p.id === playerId);
          if (idx !== -1 && !currentRoom.players[idx].connected) {
            const result = removePlayerFromRoom(currentRoom, playerId);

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
              console.log(`[room] deleted empty room ${roomCode}`);
            }
          }
          lobbyDisconnectTimers.delete(timerKey);
        }, 5000);

        lobbyDisconnectTimers.set(timerKey, disconnectTimeout);
      }
    }

    playerSocketMap.delete(socket.id);
  });

  // -----------------------------------------------------------------------
  // 20. get-game-state
  // -----------------------------------------------------------------------
  socket.on('get-game-state', () => {
    const ctx = getContext(socket);
    if (!ctx || !ctx.engine) return;
    socket.emit('game-state-update', {
      gameState: ctx.engine.getGameState()
    });
  });

  // -----------------------------------------------------------------------
  // 21. auction-bid (alias for place-bid)
  // -----------------------------------------------------------------------
  socket.on('auction-bid', ({ bid }) => {
    const ctx = getContext(socket);
    if (!ctx || !ctx.engine) return;
    const result = ctx.engine.placeBid(ctx.playerId, bid);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }
    scheduleAuctionTimer(ctx.roomCode);
    io.to(ctx.roomCode).emit('bid-placed', {
      bidder: ctx.engine.players.get(ctx.playerId).name,
      amount: bid,
      result,
      gameState: ctx.engine.getGameState()
    });
  });

  // -----------------------------------------------------------------------
  // 22. auction-pass (alias for pass-auction)
  // -----------------------------------------------------------------------
  socket.on('auction-pass', () => {
    const ctx = getContext(socket);
    if (!ctx || !ctx.engine) return;
    const result = ctx.engine.passAuction(ctx.playerId);
    if (result.error) {
      socket.emit('error', { message: result.error });
      return;
    }
    if (result.result === 'sold' || result.result === 'no-buyer') {
      clearAuctionTimer(ctx.roomCode);
      io.to(ctx.roomCode).emit('auction-ended', {
        result,
        gameState: ctx.engine.getGameState()
      });
    } else {
      scheduleAuctionTimer(ctx.roomCode);
      io.to(ctx.roomCode).emit('auction-update', {
        result,
        gameState: ctx.engine.getGameState()
      });
    }
  });

  // -----------------------------------------------------------------------
  // 23. send-chat  — relay a player's chat message to the whole room
  // -----------------------------------------------------------------------
  socket.on('send-chat', ({ message, targetPlayerId }) => {
    const mapping = playerSocketMap.get(socket.id);
    if (!mapping) return;

    const room = rooms.get(mapping.roomCode);
    if (!room) return;

    // Sanitise: trim whitespace, cap at 200 chars, reject empty
    const text = typeof message === 'string' ? message.trim().slice(0, 200) : '';
    if (!text) return;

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
      if (targetPlayerObj) {
        const msgPayload = {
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
      }
    } else {
      io.to(mapping.roomCode).emit('chat-message', {
        username,
        color,
        message: text,
      });
    }
  });

  // -----------------------------------------------------------------------
  // 24. declare-bankruptcy / quit-game
  // -----------------------------------------------------------------------
  socket.on('declare-bankruptcy', () => {
    const ctx = getContext(socket);
    if (!ctx || !ctx.engine) return;
    const { engine, roomCode, playerId } = ctx;

    const player = engine.players.get(playerId);
    if (!player || player.isBankrupt) return;

    const state = engine.getState();
    let creditorId = null;
    if (state.pendingAction && state.pendingAction.type === 'must-liquidate' && state.pendingAction.playerId === playerId) {
      creditorId = state.pendingAction.creditorId || null;
    }

    engine.bankruptPlayer(playerId, creditorId);
    cancelPendingTradesForPlayer(ctx.room, playerId, io);

    if (creditorId) {
      const creditor = engine.players.get(creditorId);
      const creditorName = creditor ? creditor.name : 'the bank';
      engine.addLog(`${player.name} declared bankruptcy to ${creditorName}.`);
    } else {
      engine.addLog(`${player.name} surrendered and left the game.`);
    }

    io.to(roomCode).emit('player-bankrupt', {
      playerId,
      reason: 'quit',
      gameState: engine.getState(),
    });

    // If it was their turn, advance it
    const postQuitState = engine.getState();
    if (postQuitState.currentPlayerId === playerId && !postQuitState.gameOver) {
      engine.endTurn();
      resetTurnTimer(roomCode);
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
});

// ---------------------------------------------------------------------------
// Server Start
// ---------------------------------------------------------------------------
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Monopoly server running on port ${PORT}`));

module.exports = { app, server, io };
