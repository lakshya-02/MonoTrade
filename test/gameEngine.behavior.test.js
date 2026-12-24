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
  assert.equal(engine.auction.durationMs, 5000);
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
  assert.equal(engine.placeBid('c', 50).winnerId, 'c');
  assert.ok(engine.resolveAuctionByTimeout().error);
});

test('a refresh of every player does not recursively bankrupt the room', () => {
  const engine = createEngine();
  for (const id of engine.playerOrder) engine.handleDisconnect(id);
  engine.endTurn();
  assert.equal(engine.gameOver, false);
  assert.ok([...engine.players.values()].every(player => !player.isBankrupt));
});
test('forced jail release preserves the rent creditor through liquidation', () => {
  const engine = createEngine();
  const player = engine.players.get('a');
  const owner = engine.players.get('b');
  engine.goToJail('a');
  player.jailTurns = 2;
  player.money = 40;
  player.properties = [1];
  owner.properties = [13];
  const oldRandom = Math.random;
  const rolls = [0, .2]; // dice 1 + 2, from jail at 10 to Manaus at 13
  let result;
  try {
    Math.random = () => rolls.shift();
    result = engine.rollDice();
  } finally {
    Math.random = oldRandom;
  }
  assert.equal(result.position, 13);
  assert.equal(player.money, -20);
  assert.equal(engine.pendingAction.type, 'must-liquidate');
  assert.equal(engine.pendingAction.creditorId, 'b');
  assert.equal(engine.pendingAction.amountOwed, 10);
  assert.equal(engine.pendingAction.amountNeeded, 20);
  const before = owner.money;
  assert.equal(engine.mortgageProperty('a', 1).success, true);
  assert.equal(player.money, 10);
  assert.equal(owner.money, before + 10);
  assert.equal(engine.pendingAction, null);
});
test('nearest utility card uses the current dice total at 10x and says so', () => {
  const { CHANCE_CARDS } = require('../server/cardData');
  const engine = createEngine();
  const player = engine.players.get('a');
  const owner = engine.players.get('b');
  player.position = 7;
  owner.properties = [12];
  engine.lastDiceRoll = [3, 4];
  const card = CHANCE_CARDS.find(candidate => candidate.action.type === 'nearest-utility');
  assert.match(card.text, /10 times the dice total from this roll/);
  engine.chanceDeck = [card];
  engine.chanceDeckIndex = 0;
  const events = engine.drawCard('chance', 'a');
  assert.equal(player.position, 12);
  assert.equal(player.money, 1430);
  assert.equal(owner.money, 1570);
  assert.equal(events.find(event => event.type === 'pay-rent').amount, 70);
});
test('partial liquidation updates the displayed amount still needed, preserving full rent owed', () => {
  const engine = createEngine();
  const payer = engine.players.get('a');
  const owner = engine.players.get('b');
  payer.money = 20;
  payer.properties = [1, 3, 6];
  engine.payRentTo('a', 'b', 100);
  assert.equal(engine.pendingAction.amountNeeded, 80);
  assert.equal(engine.mortgageProperty('a', 1).success, true);
  assert.equal(payer.money, -50);
  assert.equal(engine.pendingAction.amountNeeded, 50);
  assert.equal(engine.pendingAction.amountOwed, 100);
  assert.equal(engine.mortgageProperty('a', 6).success, true);
  assert.equal(payer.money, 0);
  assert.equal(engine.pendingAction, null);
  assert.equal(owner.money, 1600);
});
test('birthday card debt is settled before the payer can roll and never credited twice', () => {
  const { COMMUNITY_CHEST_CARDS } = require('../server/cardData');
  const engine = createEngine();
  const payer = engine.players.get('b');
  payer.money = 4;
  payer.properties = [1];
  engine.communityChestDeck = [COMMUNITY_CHEST_CARDS.find(card => card.action.type === 'collect-each')];
  engine.communityChestDeckIndex = 0;
  engine.drawCard('community-chest', 'a');
  assert.equal(payer.money, -6);
  assert.equal(engine.players.get('a').money, 1520);
  engine.turnPhase = 'end-turn';
  engine.endTurn();
  assert.equal(engine.getCurrentPlayer().id, 'b');
  assert.equal(engine.turnPhase, 'pending-action');
  assert.equal(engine.pendingAction.amountNeeded, 6);
  assert.equal(engine.pendingAction.creditorId, null);
  assert.equal(engine.pendingAction.amountOwed, 0);
  assert.ok(engine.rollDice().error);
  assert.equal(engine.mortgageProperty('b', 1).success, true);
  assert.equal(payer.money, 24);
  assert.equal(engine.players.get('a').money, 1520);
  assert.equal(engine.pendingAction, null);
  assert.equal(engine.turnPhase, 'waiting');
});

test('a negative player with no assets can declare bankruptcy before rolling', () => {
  const engine = createEngine();
  engine.players.get('b').money = -7;
  engine.turnPhase = 'end-turn';
  engine.endTurn();
  assert.equal(engine.pendingAction.playerId, 'b');
  assert.equal(engine.checkBankruptcy('b'), false);
  engine.bankruptPlayer('b', engine.pendingAction.creditorId);
  assert.equal(engine.players.get('b').money, 0);
  assert.equal(engine.pendingAction, null);
  engine.endTurn();
  assert.equal(engine.getCurrentPlayer().id, 'c');
  assert.equal(engine.turnPhase, 'waiting');
});

test('auction ending after original player quits still checks the next player debt before roll', () => {
  const engine = createEngine();
  engine.players.get('b').money = -5;
  engine.startAuction(1);
  engine.bankruptPlayer('a');
  engine.endTurn();
  assert.equal(engine.getCurrentPlayer().id, 'b');
  assert.equal(engine.turnPhase, 'auction');
  assert.equal(engine.pendingAction, null);
  assert.equal(engine.resolveAuctionByTimeout().result, 'no-buyer');
  assert.equal(engine.turnPhase, 'pending-action');
  assert.equal(engine.pendingAction.playerId, 'b');
  assert.equal(engine.pendingAction.amountNeeded, 5);
});
