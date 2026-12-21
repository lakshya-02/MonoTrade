const test = require('node:test');
const assert = require('node:assert/strict');
const { GameEngine } = require('../server/gameEngine');
const { practiceStep, answerPracticeTrade } = require('../server/practice');

function game() {
  return new GameEngine('TEST', [{ id: 'host' }, { id: 'bot', isBot: true }]);
}

test('practice bot respects turn ownership and auction limits', t => {
  const engine = game();
  assert.equal(practiceStep(engine, 'bot'), undefined);
  engine.endTurn();
  const rolls = [0, .2];
  t.mock.method(Math, 'random', () => rolls.shift());
  assert.equal(practiceStep(engine, 'bot')[0], 'dice-rolled');
  const bot = engine.players.get('bot');
  assert.equal(practiceStep(engine, 'bot')[0], 'property-bought');
  assert.deepEqual(bot.properties, [3]);
  assert.equal(practiceStep(engine, 'bot')[0], 'turn-changed');
  assert.equal(engine.getCurrentPlayer().id, 'host');
  engine.startAuction(1);
  assert.equal(practiceStep(engine, 'bot')[0], 'bid-placed');
  assert.equal(practiceStep(engine, 'bot'), undefined);
  engine.placeBid('host', engine.board[1].price);
  assert.equal(practiceStep(engine, 'bot')[0], 'auction-ended');
  assert.deepEqual(engine.getCurrentPlayer().properties, [1]);
});

test('solo bids settle once without waiting for a nonexistent opponent', () => {
  const engine = new GameEngine('TEST', [{ id: 'host' }], { soloMode: true });
  engine.startAuction(1);
  assert.equal(engine.placeBid('host', 25).winnerId, 'host');
  assert.equal(engine.turnPhase, 'end-turn');
  assert.equal(engine.auction, null);
  assert.ok(engine.resolveAuctionByTimeout().error);
  assert.equal(engine.getCurrentPlayer().money, 1475);
});

test('Pip can win when the host passes before the first bid', () => {
  const engine = game();
  engine.startAuction(1);
  engine.passAuction('host');
  const [event, { result }] = practiceStep(engine, 'bot');
  assert.equal(event, 'auction-ended');
  assert.equal(result.winnerId, 'bot');
});

test('practice bot rejects low offers and transfers property for fair value', () => {
  const engine = game();
  const bot = engine.players.get('bot');
  bot.properties.push(1);
  const offer = money => engine.proposeTrade('host', 'bot', { money }, { properties: [1] }).trade;
  assert.equal(answerPracticeTrade(engine, offer(1)).accepted, false);
  assert.equal(answerPracticeTrade(engine, offer(60)).accepted, true);
  assert.deepEqual(engine.getCurrentPlayer().properties, [1]);
});

test('practice bot can recover from debt or lose to the player', () => {
  const engine = game();
  engine.endTurn();
  const bot = engine.getCurrentPlayer();
  bot.properties.push(1);
  for (const expected of ['game-state-update', 'player-bankrupt']) {
    bot.money = -10;
    engine.pendingAction = { type: 'must-liquidate', playerId: bot.id };
    assert.equal(practiceStep(engine, bot.id)[0], expected);
  }
  assert.equal(engine.winner, 'host');
});
