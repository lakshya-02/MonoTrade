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
