// Use the regular engine actions. Only the choice of action is automated.
function practiceStep(engine, playerId) {
  const bot = engine.players.get(playerId);
  if (!bot || bot.isBankrupt || engine.gameOver) return;
  const { auction, pendingAction, board } = engine;
  if (auction) {
    if (auction.currentBidder === playerId) return;
    const ceiling = Math.min(bot.money - 50, board[auction.position].price);
    const amount = Math.min(ceiling, Math.max(Math.floor(ceiling / 2), auction.currentBid + 25));
    const pass = amount <= auction.currentBid;
    const result = pass ? engine.passAuction(playerId) : engine.placeBid(playerId, amount);
    if (!engine.auction) return ['auction-ended', { result }];
    if (pass && !result.error) return ['auction-update', { playerId, result }];
    if (!result.error) return ['bid-placed', { playerId, amount, result }];
    return;
  }
  if (engine.getCurrentPlayer() !== bot) return;
  if (pendingAction?.type === 'must-liquidate' && pendingAction.playerId === playerId) {
    for (const pos of bot.properties) {
      if (bot.money >= 0) break;
      engine.mortgageProperty(playerId, pos);
    }
    if (bot.money < 0) {
      engine.bankruptPlayer(playerId, pendingAction.creditorId);
      return ['player-bankrupt', { playerId, reason: 'debt' }];
    }
    return ['game-state-update', {}];
  }
  if (pendingAction?.type === 'buy-decision' && pendingAction.playerId === playerId) {
    const { position } = pendingAction;
    if (bot.money >= board[position].price + 50) {
      const result = engine.buyProperty(playerId, position);
      if (!result.error) return ['property-bought', { playerId, result }];
    }
    return ['auction-started', { playerId, auction: engine.startAuction(position) }];
  }
  if (engine.turnPhase === 'end-turn') {
    engine.endTurn();
    return ['turn-changed', {}];
  }
  if (['waiting', 'rolling'].includes(engine.turnPhase)) {
    const result = engine.rollDice();
    return ['dice-rolled', { playerId, dice: result.dice, result }];
  }
}

function answerPracticeTrade(engine, trade) {
  const value = side => side.properties.reduce((sum, pos) =>
    sum + engine.board[pos].price * (engine.mortgagedProperties.has(pos) ? 0.5 : 1), side.money);
  const accepted = value(trade.offer) >= value(trade.request);
  const result = engine.respondTrade(trade.toId, trade.id, accepted);
  return { tradeId: trade.id, accepted: accepted && !result.error, result };
}

module.exports = { practiceStep, answerPracticeTrade };
