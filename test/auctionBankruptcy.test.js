const test = require('node:test');
const assert = require('node:assert/strict');
const { GameEngine } = require('../server/gameEngine');

function game() {
  return new GameEngine('TEST', [...'abcde'].map(id => ({ id, name: id })));
}

test('surrender during bidding preserves the auction and the next player’s roll', () => {
  for (const sold of [true, false]) {
    const engine = game();
    engine.startAuction(1);
    if (sold) engine.placeBid('c', 70);
    engine.bankruptPlayer('a');
    engine.endTurn();
    assert.ok(engine.rollDice().error);
    assert.equal(engine.resolveAuctionByTimeout().result, sold ? 'sold' : 'no-buyer');
    assert.equal(engine.getCurrentPlayer().id, 'b');
    assert.equal(engine.turnPhase, 'waiting');
  }
});

test('a pending trade cannot spend the highest bid', () => {
  const engine = game();
  const { tradeId } = engine.proposeTrade('b', 'c', { money: 1450 }, {});
  engine.startAuction(1);
  engine.placeBid('b', 70);
  assert.ok(engine.respondTrade('c', tradeId, true).error);
  assert.equal(engine.resolveAuctionByTimeout().winnerId, 'b');
  assert.equal(engine.players.get('b').money, 1430);
});

test('a bankrupt creditor cannot inherit deeds or collect rent', () => {
  const engine = game();
  engine.players.get('a').properties.push(1);
  engine.payRentTo('a', 'b', 1600);
  engine.bankruptPlayer('b');
  assert.equal(engine.pendingAction.creditorId, null);
  engine.bankruptPlayer('a', 'b');
  assert.equal(engine.getPropertyOwner(1), null);
  assert.equal(engine.players.get('b').money, 0);
});

test('a completed game does not accept new or pending trades', () => {
  const engine = game();
  const { tradeId } = engine.proposeTrade('b', 'c', { money: 10 }, {});
  engine.gameOver = true;
  assert.ok(engine.respondTrade('c', tradeId, true).error);
  assert.ok(engine.proposeTrade('d', 'e', { money: 10 }, {}).error);
});
