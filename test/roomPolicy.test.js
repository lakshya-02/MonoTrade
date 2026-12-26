const assert = require('node:assert/strict');
const test = require('node:test');
const { serialize } = require('node:v8');
const { createHash } = require('node:crypto');
const { decodeRoomSnapshot } = require('../server/roomRuntime');

const {
  assignReconnectToken,
  rotateReconnectToken,
  confirmReconnectToken,
  canReconnect,
  getAvailablePlayerAvatar,
  createPlayerIdentity,
  getPublicRoomSummaries,
  kickPlayerFromRoom,
  removePlayerFromRoom,
  updatePlayerAvatar,
} = require('../server/roomPolicy');

function createRoom(players) {
  return {
    code: 'ABC123',
    players: players.map((player, index) => ({
      id: player.id,
      username: player.username || player.id,
      avatar: player.avatar,
      isHost: index === 0,
      connected: true,
    })),
    kickedPlayerIds: new Set(),
    reconnectTokens: new Map(),
  };
}

test('reconnect requires the room-scoped token for an existing player', () => {
  const room = createRoom([{ id: 'host' }, { id: 'guest' }]);
  const token = assignReconnectToken(room, 'guest');

  assert.equal(canReconnect(room, 'guest', token), true);
  assert.equal(canReconnect(room, 'guest', 'wrong-token'), false);
  assert.equal(canReconnect(room, 'missing', token), false);
});

test('kicking removes a player and prevents immediate rejoin', () => {
  const room = createRoom([{ id: 'host' }, { id: 'guest' }]);

  const result = kickPlayerFromRoom(room, 'host', 'guest');

  assert.equal(result.success, true);
  assert.deepEqual(room.players.map(player => player.id), ['host']);
  assert.equal(room.kickedPlayerIds.has('guest'), true);
  assert.equal(canReconnect(room, 'guest', result.reconnectToken || ''), false);
});

test('host cannot kick themselves', () => {
  const room = createRoom([{ id: 'host' }, { id: 'guest' }]);

  const result = kickPlayerFromRoom(room, 'host', 'host');

  assert.equal(result.error, 'Host cannot kick themselves');
  assert.deepEqual(room.players.map(player => player.id), ['host', 'guest']);
});

test('removing the host transfers host to the next connected player', () => {
  const room = createRoom([{ id: 'host' }, { id: 'guest' }, { id: 'third' }]);

  const result = removePlayerFromRoom(room, 'host');

  assert.equal(result.removedPlayer.id, 'host');
  assert.equal(result.newHostId, 'guest');
  assert.equal(room.players.find(player => player.id === 'guest').isHost, true);
  assert.equal(room.players.find(player => player.id === 'third').isHost, false);
});

test('avatar changes only affect the mapped player', () => {
  const room = createRoom([
    { id: 'host', avatar: '\u{1F680}' },
    { id: 'guest', avatar: '\u{1F6F8}' },
  ]);

  const result = updatePlayerAvatar(room, 'guest', '\u{1F48E}');

  assert.equal(result.success, true);
  assert.equal(room.players.find(player => player.id === 'guest').avatar, '\u{1F48E}');
  assert.equal(room.players.find(player => player.id === 'host').avatar, '\u{1F680}');
});

test('active players cannot select the same token', () => {
  const room = createRoom([
    { id: 'host', avatar: '\u{1F680}' },
    { id: 'guest', avatar: '\u{1F6F8}' },
  ]);

  const result = updatePlayerAvatar(room, 'guest', '\u{1F680}');

  assert.equal(result.error, 'That token is already taken.');
  assert.equal(room.players.find(player => player.id === 'guest').avatar, '\u{1F6F8}');
  assert.equal(getAvailablePlayerAvatar(room, '\u{1F680}'), '\u{1F47E}');
});

test('token colors follow the chosen identity, including repeat selections and collisions', () => {
  const host = { id: 'host', ...createPlayerIdentity(null, 'violet') };
  const room = { players: [host] };
  assert.equal(host.color, '#a981ff');
  assert.notEqual(createPlayerIdentity(room, 'violet').color, host.color);
  assert.ok(updatePlayerAvatar(room, 'host', 'violet').success);
  assert.equal(host.color, '#a981ff');
  assert.ok(updatePlayerAvatar(room, 'host', 'lime').success);
  assert.equal(host.color, '#a8dc3d');
});

test('public room summaries exclude private, started, and full rooms', () => {
  const openRoom = createRoom([{ id: 'host' }]);
  openRoom.code = 'OPEN1';
  openRoom.settings = { privateRoom: false, maxPlayers: 4 };

  const privateRoom = createRoom([{ id: 'host' }]);
  privateRoom.code = 'PRIV1';
  privateRoom.settings = { privateRoom: true, maxPlayers: 4 };

  const startedRoom = createRoom([{ id: 'host' }]);
  startedRoom.code = 'PLAY1';
  startedRoom.gameStarted = true;
  startedRoom.settings = { privateRoom: false, maxPlayers: 4 };

  const fullRoom = createRoom([{ id: 'a' }, { id: 'b' }]);
  fullRoom.code = 'FULL1';
  fullRoom.settings = { privateRoom: false, maxPlayers: 2 };

  const summaries = getPublicRoomSummaries(new Map([
    ['OPEN1', openRoom],
    ['PRIV1', privateRoom],
    ['PLAY1', startedRoom],
    ['FULL1', fullRoom],
  ]));

  assert.deepEqual(summaries.map(room => room.code), ['OPEN1']);
  assert.deepEqual(summaries[0], {
    code: 'OPEN1',
    hostName: 'host',
    playerCount: 1,
    maxPlayers: 4,
  });
});

test('matchmaking prefers the fullest open room, then the oldest', () => {
  const rooms = new Map();
  for (const [code, count] of [['first', 1], ['second', 3], ['third', 3]]) {
    const room = createRoom(Array.from({ length: count }, (_, id) => ({ id })));
    rooms.set(code, { ...room, code, visibility: 'public' });
  }
  assert.deepEqual(getPublicRoomSummaries(rooms).map(room => room.code), ['second', 'third', 'first']);
});

test('unconfirmed reconnect retries return the same replacement only during the bounded handoff', () => {
  const room = createRoom([{id:'host'}]);
  const old = assignReconnectToken(room, 'host');
  const replacement = rotateReconnectToken(room,'host',old,1000);
  assert.notEqual(old,replacement);
  assert.ok(canReconnect(room,'host',old,1001));
  assert.equal(rotateReconnectToken(room,'host',old,1001),replacement);
  assert.ok(canReconnect(room,'host',old,301000));
  assert.equal(canReconnect(room,'host',old,601000),false);
  assert.ok(canReconnect(room,'host',replacement,601000));
  assert.ok(confirmReconnectToken(room,'host',replacement));
  assert.equal(canReconnect(room,'host',old,1001),false);
});

test('snapshots use digests and preserve a lost reconnect response across migration', () => {
  const room = createRoom([{id:'host'}]);
  const first = assignReconnectToken(room, 'host');
  const second = rotateReconnectToken(room, 'host', first);
  function restore(value) {
    return decodeRoomSnapshot(serialize(value).toString('base64'));
  }
  function checkStored(value) {
    const bytes = serialize(value);
    for (const token of [first, second]) {
      assert.ok(!bytes.includes(token) && !bytes.includes(Buffer.from(token, 'base64url')));
    }
    const expected = createHash('sha256').update(second).digest();
    assert.ok(expected.equals(value.reconnectTokens.get('host')));
    assert.ok(rotateReconnectToken(value, 'host', first) === second);
    assert.equal(confirmReconnectToken(value, 'host', first), false);
    assert.equal(confirmReconnectToken(value, 'host', second), true);
    assert.equal(canReconnect(value, 'host', first), false);
    assert.equal(canReconnect(value, 'host', second), true);
    assert.equal(value.reconnectHandoffs.size, 0);
  }
  checkStored(restore(room));
  // A pre-upgrade room may be mid-handoff when a worker restarts.
  room.reconnectTokens.set('host', second);
  room.reconnectHandoffs.set('host', { previous: first, expiresAt: Date.now() + 120000 });
  checkStored(restore(room));
  room.reconnectHandoffs.get('host').expiresAt = Date.now() - 1;
  const expired = restore(room);
  assert.equal(expired.reconnectHandoffs.size, 0);
  assert.equal(canReconnect(expired, 'host', first), false);
  assert.equal(canReconnect(expired, 'host', second), true);
});
