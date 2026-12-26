const crypto = require('node:crypto');
const { tokenDigest, matchesToken, makeHandoff, unwrapToken } = require('./seatCredentials');

const tokens = require('./tokens.json');
const PLAYER_AVATARS = tokens.map(token => token.id);
const SEAT_RECOVERY_MS = 10 * 60 * 1000;

function ensurePolicyState(room) {
  if (!room.kickedPlayerIds) room.kickedPlayerIds = new Set();
  if (!room.reconnectTokens) room.reconnectTokens = new Map();
  if (!room.reconnectHandoffs) room.reconnectHandoffs = new Map();
}

function createReconnectToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function assignReconnectToken(room, playerId) {
  ensurePolicyState(room);
  const token = createReconnectToken();
  room.reconnectTokens.set(playerId, tokenDigest(token));
  room.reconnectHandoffs.delete(playerId);
  room.chatReceiptEpochs ||= new Map();
  if (!room.chatReceiptEpochs.has(playerId)) room.chatReceiptEpochs.set(playerId, crypto.randomUUID());
  return token;
}

function canReconnect(room, playerId, token, now = Date.now()) {
  ensurePolicyState(room);
  if (room.kickedPlayerIds.has(playerId)) return false;
  if (!room.players.some(player => player.id === playerId)) return false;

  const current = room.reconnectTokens.get(playerId);
  const handoff = room.reconnectHandoffs.get(playerId);
  return matchesToken(current, token) || Boolean(current && handoff?.expiresAt > now && matchesToken(handoff.previous, token));
}

// A lost join response must not strand the legitimate reconnecting tab.
// Retry the prior token only inside the unconfirmed recovery window and never
// replace the replacement token. Runtime verifies any active socket first.
function rotateReconnectToken(room, playerId, presentedToken, now = Date.now()) {
  ensurePolicyState(room);
  const current = room.reconnectTokens.get(playerId);
  const handoff = room.reconnectHandoffs.get(playerId);
  if (handoff?.expiresAt > now && matchesToken(handoff.previous, presentedToken)) {
    const retry = unwrapToken(handoff.wrapped, Buffer.from(presentedToken, 'base64url'));
    return matchesToken(current, retry) ? retry : null;
  }
  if (!matchesToken(current, presentedToken)) return null;
  const token = createReconnectToken();
  room.reconnectTokens.set(playerId, tokenDigest(token));
  room.reconnectHandoffs.set(playerId, makeHandoff(presentedToken, token, now + SEAT_RECOVERY_MS));
  return token;
}

function confirmReconnectToken(room, playerId, token) {
  ensurePolicyState(room);
  if (!matchesToken(room.reconnectTokens.get(playerId), token)) return false;
  room.reconnectHandoffs.delete(playerId);
  return true;
}

function removePlayerFromRoom(room, playerId) {
  ensurePolicyState(room);
  const index = room.players.findIndex(player => player.id === playerId);
  if (index === -1) {
    return { error: 'Player not found in this room.' };
  }

  const [removedPlayer] = room.players.splice(index, 1);
  room.reconnectTokens.delete(playerId);
  room.chatReceiptEpochs?.delete(playerId);
  room.reconnectHandoffs.delete(playerId);

  let newHostId = null;
  if (removedPlayer.isHost && room.players.length > 0) {
    const nextHost = room.players.find(player => player.connected !== false) || room.players[0];
    room.players.forEach(player => {
      player.isHost = player.id === nextHost.id;
    });
    newHostId = nextHost.id;
  }

  return { success: true, removedPlayer, newHostId };
}

function kickPlayerFromRoom(room, hostPlayerId, targetPlayerId) {
  ensurePolicyState(room);
  const hostPlayer = room.players.find(player => player.isHost);
  if (!hostPlayer || hostPlayer.id !== hostPlayerId) {
    return { error: 'Only the host can kick players.' };
  }
  if (hostPlayerId === targetPlayerId) {
    return { error: 'Host cannot kick themselves' };
  }

  const result = removePlayerFromRoom(room, targetPlayerId);
  if (result.error) return result;

  room.kickedPlayerIds.add(targetPlayerId);
  return result;
}

function updatePlayerAvatar(room, playerId, avatar) {
  ensurePolicyState(room);
  const player = room.players.find(candidate => candidate.id === playerId);
  if (!player) {
    return { error: 'Player not found in this room.' };
  }

  if (!PLAYER_AVATARS.includes(avatar)) {
    return { error: 'That token is not available.' };
  }

  const tokenOwner = room.players.find(candidate =>
    candidate.id !== playerId && candidate.avatar === avatar,
  );
  if (tokenOwner) {
    return { error: 'That token is already taken.' };
  }

  Object.assign(player, createPlayerIdentity(null, avatar));
  return { success: true, player };
}

function getAvailablePlayerAvatar(room, requestedAvatar) {
  const used = new Set((room?.players || []).map(player => player.avatar));
  if (PLAYER_AVATARS.includes(requestedAvatar) && !used.has(requestedAvatar)) {
    return requestedAvatar;
  }

  return PLAYER_AVATARS.find(avatar => !used.has(avatar)) || PLAYER_AVATARS[0];
}

function createPlayerIdentity(room, requestedAvatar) {
  const avatar = getAvailablePlayerAvatar(room, requestedAvatar);
  return { avatar, color: tokens.find(token => token.id === avatar).color };
}

function getPublicRoomSummaries(rooms) {
  return Array.from(rooms.values())
    .filter(room => {
      const maxPlayers = Number(room.settings?.maxPlayers || 5);
      return !room.gameStarted
        && (room.visibility === 'public' || (!room.visibility && room.settings?.privateRoom === false))
        && room.players.some(player => player.connected !== false)
        && room.players.length < maxPlayers;
    })
    .map(room => ({
      code: room.code,
      hostName: room.players.find(player => player.isHost)?.username || room.players[0]?.username || 'Host',
      playerCount: room.players.filter(player => player.connected !== false).length,
      maxPlayers: Number(room.settings?.maxPlayers || 5),
    }))
    // Stable sort preserves creation order from the rooms Map for ties.
    .sort((a, b) => b.playerCount - a.playerCount);
}

function roomSettings(input = {}, isPublic = false, occupied = 1, taxRuleVersion = 0, endTurnRuleVersion = 0) {
  const maxPlayers = [2, 3, 4, 5, 6].includes(input.maxPlayers) ? input.maxPlayers : 6;
  const rules = isPublic ? {} : input;
  return {
    privateRoom: !isPublic,
    maxPlayers: Math.max(occupied, maxPlayers),
    startingMoney: [1000, 1500, 2000, 2500, 5000].includes(rules.startingMoney) ? rules.startingMoney : 1500,
    turnTimer: [30, 60, 90, 120, 99999].includes(rules.turnTimer) ? rules.turnTimer : 90,
    auctionSeconds: (endTurnRuleVersion === 1 ? [4, 5] : [5, 6, 10, 15]).includes(rules.auctionSeconds) ? rules.auctionSeconds : 5,
    soloMode: rules.soloMode === true,
    ...(taxRuleVersion === 1 ? { taxRuleVersion: 1 } : {}),
    ...(endTurnRuleVersion === 1 ? { endTurnRuleVersion: 1 } : {}),
  };
}

module.exports = {
  SEAT_RECOVERY_MS,
  roomSettings,
  createPlayerIdentity,
  assignReconnectToken,
  rotateReconnectToken,
  confirmReconnectToken,
  canReconnect,
  getAvailablePlayerAvatar,
  getPublicRoomSummaries,
  kickPlayerFromRoom,
  removePlayerFromRoom,
  updatePlayerAvatar,
  PLAYER_AVATARS,
};
