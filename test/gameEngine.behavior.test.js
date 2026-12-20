const assert = require('node:assert/strict');
const test = require('node:test');
const { GameEngine } = require('../server/gameEngine');

function createEngine() {
  return new GameEngine('TEST', [
    { id: 'a', name: 'A', avatar: 'A', color: '#f00' },
    { id: 'b', name: 'B', avatar: 'B', color: '#0f0' },
    { id: 'c', name: 'C', avatar: 'C', color: '#00f' },
  ]);
}

test('auction starts with a short shared countdown', () => {
  const engine = createEngine();
  engine.startAuction(1);

  assert.equal(engine.auction.mode, 'open');
  assert.equal(engine.auction.durationMs, 6000);
  assert.ok(engine.auction.endsAt > Date.now());
});

test('any active bidder can raise and each bid resets the countdown', () => {
  const engine = createEngine();
  engine.startAuction(1);
  const firstEndsAt = engine.auction.endsAt;

  const result = engine.placeBid('c', 80);

  assert.equal(result.success, true);
  assert.equal(result.bidderId, 'c');
  assert.ok(engine.auction.endsAt >= firstEndsAt);
});

test('auction can be resolved by countdown without turn state', () => {
  const engine = createEngine();
  engine.startAuction(1);
  engine.placeBid('b', 90);

  const result = engine.resolveAuctionByTimeout();

  assert.equal(result.result, 'sold');
  assert.equal(result.winnerId, 'b');
  assert.equal(engine.turnPhase, 'end-turn');
});

test('bankruptcy clears pending liquidation and resolves winner', () => {
  const engine = new GameEngine('TEST', [
    { id: 'a', name: 'A', avatar: 'A', color: '#f00' },
    { id: 'b', name: 'B', avatar: 'B', color: '#0f0' },
  ]);

  engine.pendingAction = {
    type: 'must-liquidate',
    playerId: 'a',
    amountNeeded: 100,
    amountOwed: 100,
    creditorId: 'b',
  };
  engine.turnPhase = 'pending-action';

  engine.bankruptPlayer('a', 'b');

  assert.equal(engine.pendingAction, null);
  assert.equal(engine.gameOver, true);
  assert.equal(engine.winner, 'b');
});

test('only the recipient accepts, and cash moves exactly once', () => {
  const engine = createEngine();
  const { tradeId } = engine.proposeTrade('a', 'b', { money: 25 }, {});
  assert.ok(engine.respondTrade('a', tradeId, true).error);
  assert.ok(engine.respondTrade('b', tradeId, 'false').error);
  assert.ok(engine.respondTrade('b', tradeId, true).success);
  assert.ok(engine.respondTrade('b', tradeId, true).error);
  assert.equal(engine.players.get('a').money, 1475);
  assert.equal(engine.players.get('b').money, 1525);
});

test('a pass before the first bid leaves the last bidder time to act', () => {
  const engine = createEngine();
  engine.startAuction(1);
  engine.passAuction('a');
  engine.passAuction('b');
  assert.ok(engine.placeBid('c', 50).success);
  assert.equal(engine.resolveAuctionByTimeout().winnerId, 'c');
});

test('a refresh of every player does not recursively bankrupt the room', () => {
  const engine = createEngine();
  for (const id of engine.playerOrder) engine.handleDisconnect(id);
  engine.endTurn();
  assert.equal(engine.gameOver, false);
  assert.ok([...engine.players.values()].every(player => !player.isBankrupt));
});
