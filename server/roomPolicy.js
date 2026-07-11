const crypto = require('crypto');

const PLAYER_AVATARS = [
  '\u{1F680}',
  '\u{1F6F8}',
  '\u{1F47E}',
  '\u{1F48E}',
  '\u{1F451}',
];

function ensurePolicyState(room) {
  if (!room.kickedPlayerIds) room.kickedPlayerIds = new Set();
  if (!room.reconnectTokens) room.reconnectTokens = new Map();
}

function createReconnectToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function assignReconnectToken(room, playerId) {
  ensurePolicyState(room);
  const token = createReconnectToken();
  room.reconnectTokens.set(playerId, token);
  return token;
}

function canReconnect(room, playerId, token) {
  ensurePolicyState(room);
  if (room.kickedPlayerIds.has(playerId)) return false;
  if (!room.players.some(player => player.id === playerId)) return false;

  const expectedToken = room.reconnectTokens.get(playerId);
  return Boolean(expectedToken && token && expectedToken === token);
}

function removePlayerFromRoom(room, playerId) {
  ensurePolicyState(room);
  const index = room.players.findIndex(player => player.id === playerId);
  if (index === -1) {
    return { error: 'Player not found in this room.' };
  }

  const [removedPlayer] = room.players.splice(index, 1);
  room.reconnectTokens.delete(playerId);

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

  player.avatar = avatar;
  return { success: true, player };
}

function getAvailablePlayerAvatar(room, requestedAvatar) {
  const used = new Set((room?.players || []).map(player => player.avatar));
  if (PLAYER_AVATARS.includes(requestedAvatar) && !used.has(requestedAvatar)) {
    return requestedAvatar;
  }

  return PLAYER_AVATARS.find(avatar => !used.has(avatar)) || PLAYER_AVATARS[0];
}

function getPublicRoomSummaries(rooms) {
  return Array.from(rooms.values())
    .filter(room => {
      const maxPlayers = Number(room.settings?.maxPlayers || 5);
      return !room.gameStarted
        && !room.settings?.privateRoom
        && room.players.length < maxPlayers;
    })
    .map(room => ({
      code: room.code,
      hostName: room.players.find(player => player.isHost)?.username || room.players[0]?.username || 'Host',
      playerCount: room.players.length,
      maxPlayers: Number(room.settings?.maxPlayers || 5),
    }));
}

module.exports = {
  assignReconnectToken,
  canReconnect,
  getAvailablePlayerAvatar,
  getPublicRoomSummaries,
  kickPlayerFromRoom,
  removePlayerFromRoom,
  updatePlayerAvatar,
  PLAYER_AVATARS,
};
