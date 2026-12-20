const assert = require('node:assert/strict');
const test = require('node:test');
const { getPublicRoomSummaries } = require('../server/roomPolicy');
const { GameEngine } = require('../server/gameEngine');

test('only explicitly public rooms with a connected player are discoverable', () => {
  const players = [{ id: 'a', connected: true }, { id: 'b', connected: false }];
  const rooms = new Map([
    ['A', { code: 'A', players }],
    ['B', { code: 'B', players, visibility: 'private', settings: { privateRoom: false } }],
    ['C', { code: 'C', players: players.slice(1), visibility: 'public' }],
    ['D', { code: 'D', players, visibility: 'public' }],
  ]);
  const summaries = getPublicRoomSummaries(rooms);
  assert.deepEqual(summaries.map(({ code, playerCount }) => [code, playerCount]), [['D', 1]]);
});

test('trades reject duplicate properties and invalid cash before recording offers', () => {
  const engine = new GameEngine('TEST', [{ id: 'a' }, { id: 'b' }]);
  engine.players.get('a').properties.push(1);
  for (const offer of [{ properties: [1, 1] }, { money: NaN }, { money: 0.5 }, { money: 'abc' }]) {
    assert.ok(engine.proposeTrade('a', 'b', offer, {}).error);
  }
  assert.equal(engine.trades.size, 0);
  assert.ok(engine.proposeTrade('a', 'b', { properties: [1] }, { money: 50 }).success);
});
