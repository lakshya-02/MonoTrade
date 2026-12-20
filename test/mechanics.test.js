const assert = require('node:assert/strict');
const test = require('node:test');
const { GameEngine } = require('../server/gameEngine');

function game() {
  return new GameEngine('TEST', ['a', 'b', 'c'].map(id => ({ id, name: id })));
}

test('a purchase requires the pending buyer, correct space and sufficient funds', () => {
  const engine = game();
  const buyer = engine.getCurrentPlayer();
  buyer.position = 3;
  engine.resolvePosition('a');
  assert.ok(engine.buyProperty('b', 3).error);
  assert.ok(engine.buyProperty('a', 1).error);
  buyer.money = 59;
  assert.ok(engine.buyProperty('a', 3).error);
  assert.equal(engine.pendingAction.position, 3);
  buyer.money = 60;
  assert.equal(engine.buyProperty('a', 3).success, true);
  assert.ok(engine.buyProperty('a', 3).error);
  assert.deepEqual(buyer.properties, [3]);
  assert.equal(buyer.money, 0);
  assert.equal(engine.stats.get('a').moneySpent, 60);
  assert.equal(engine.pendingAction, null);
});

test('auction enforces bid eligibility and settles once at the last valid price', () => {
  const engine = game();
  engine.startAuction(5);
  engine.placeBid('a', 180);
  assert.ok(engine.passAuction('a').error);
  assert.ok(engine.placeBid('a', 181).error);
  for (const bid of [180, 180.5, 1501, NaN]) assert.ok(engine.placeBid('b', bid).error);
  engine.passAuction('c');
  assert.ok(engine.placeBid('c', 190).error);
  assert.equal(engine.passAuction('b').result, 'sold');
  assert.ok(engine.resolveAuctionByTimeout().error);
  assert.equal(engine.players.get('a').money, 1320);
  assert.deepEqual(engine.players.get('a').properties, [5]);
});

test('an expired auction cannot restart on a late bid', () => {
  const engine = game();
  engine.startAuction(5);
  engine.auction.endsAt = Date.now() - 1;
  assert.ok(engine.placeBid('a', 180).error);
  assert.equal(engine.resolveAuctionByTimeout().result, 'no-buyer');
});

test('an eliminated bidder cannot win the property or collect an outstanding trade', () => {
  const engine = game();
  const { tradeId } = engine.proposeTrade('a', 'b', { money: 75 }, {});
  engine.startAuction(5);
  engine.placeBid('b', 180);
  engine.bankruptPlayer('b');
  assert.ok(engine.respondTrade('b', tradeId, true).error);
  assert.ok(engine.placeBid('b', 200).error);
  assert.equal(engine.resolveAuctionByTimeout().result, 'no-buyer');
  assert.equal(engine.getPropertyOwner(5), null);
  assert.equal(engine.players.get('b').money, 0);
  assert.equal(engine.players.get('a').money, 1500);
  assert.ok(engine.proposeTrade('a', 'c', { money: 1 }, {}).success);
});

test('a mortgaged deed keeps its mortgage through a cash and property swap', () => {
  const engine = game();
  const a = engine.players.get('a');
  const b = engine.players.get('b');
  a.properties.push(1);
  b.properties.push(9);
  engine.mortgagedProperties.add(9);
  const { tradeId } = engine.proposeTrade('a', 'b', { money: 50, properties: [1] }, { properties: [9] });
  assert.equal(engine.respondTrade('b', tradeId, true).result, 'accepted');
  assert.deepEqual(a.properties, [9]);
  assert.deepEqual(b.properties, [1]);
  assert.equal(a.money, 1450);
  assert.equal(b.money, 1550);
  assert.equal(engine.calculateRent(engine.board[9], 7, 'a'), 0);
});

test('bankruptcy pays the creditor only the available cash and transfers assets once', () => {
  const engine = game();
  const debtor = engine.players.get('a');
  const owner = engine.players.get('b');
  debtor.money = 20;
  debtor.properties.push(1);
  debtor.hasJailFreeCard = true;
  engine.payRentTo('a', 'b', 150);
  engine.bankruptPlayer('a', 'b');
  engine.bankruptPlayer('a', 'b');
  assert.deepEqual(owner.properties, [1]);
  assert.deepEqual(debtor.properties, []);
  assert.equal(owner.hasJailFreeCard, true);
  assert.equal(owner.money, 1520);
  assert.equal(engine.pendingAction, null);
  assert.equal(engine.gameOver, false);
  engine.endTurn();
  assert.equal(engine.getCurrentPlayer().id, 'b');
});

test('rolling doubles onto Go to Jail ends the turn', t => {
  const engine = game();
  engine.getCurrentPlayer().position = 28;
  t.mock.method(Math, 'random', () => 0);
  engine.rollDice();
  assert.equal(engine.getCurrentPlayer().inJail, true);
  assert.equal(engine.turnPhase, 'end-turn');
});
