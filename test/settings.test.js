const test = require('node:test');
const assert = require('node:assert/strict');
const { roomSettings } = require('../server/roomPolicy');
const { GameEngine } = require('../server/gameEngine');

test('private settings respect occupied seats and the auction hard deadline', t => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const settings = roomSettings({ maxPlayers: 2, startingMoney: 2000, auctionSeconds: 15, turnTimer: 60 }, false, 3);
  assert.equal(settings.maxPlayers, 3);
  assert.equal(settings.turnTimer, 60);
  const engine = new GameEngine('TEST', [{ id: 'a' }, { id: 'b' }, { id: 'c' }], settings);
  assert.equal(engine.players.get('a').money, 2000);
  engine.startAuction(1);
  assert.equal(engine.auction.durationMs, 15000);
  const hardEndsAt = engine.auction.endsAt;
  now += 300;
  engine.placeBid('a', 100);
  assert.equal(engine.auction.currentBid, 100);
  assert.equal(engine.auction.endsAt, hardEndsAt);
  assert.equal(hardEndsAt, 16000);
});

test('public matchmaking accepts a seat limit and always uses standard rules', () => {
  assert.deepEqual(roomSettings({ maxPlayers: 3, startingMoney: 5000, auctionSeconds: 10, soloMode: true, turnTimer: 99999 }, true),
    { privateRoom: false, maxPlayers: 3, startingMoney: 1500, turnTimer: 90, auctionSeconds: 5, soloMode: false });
});

test('unrecognized settings revert to private room defaults', () => {
  assert.deepEqual(roomSettings({ maxPlayers: 10, startingMoney: -1, turnTimer: '60', soloMode: 'false', auctionSeconds: -4 }), roomSettings());
});
