// Opt-in private match. Only normal Socket.IO commands, including debt declarations.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { commandSocket: io } = require('./socketCommands');

const url = process.argv[2] || 'http://localhost:3000';
const ids = Array.from({ length: 5 }, () => randomUUID());
const [host, guest] = ids;
const seats = new Map();
const identity = playerId => ({ playerId, username: 'Test' + ids.indexOf(playerId) });
const wait = async (socket, event) => {
  try {
    return (await once(socket, event, { signal: AbortSignal.timeout(45000) }))[0];
  } catch (error) {
    throw Error('Waiting for ' + event + ': ' + (error.message || error), { cause: error });
  }
};
async function connect(id) {
  const socket = io(url, { path: '/api/socket', addTrailingSlash: false,
    transports: ['websocket'], reconnection: false });
  seats.set(id, socket);
  await wait(socket, 'connect');
  return socket;
}

let state;
async function broadcast(event, id, command, data = {}) {
  const pending = [...seats.values()].map(socket => wait(socket, event));
  if (command) seats.get(id).emit(command, data);
  const results = await Promise.all(pending);
  state = results[0].gameState;
  for (const message of results.slice(1)) assert.deepEqual(message.gameState, state);
  return results;
}

async function trade(from, to, offer, request = {}) {
  const observers = [...seats].filter(([id]) => id !== from && id !== to).map(([, socket]) => socket);
  const leaks = [];
  const watch = event => payload => leaks.push({ event, payload });
  const handlers = ['trade-proposed', 'trade-sent', 'trade-resolved'].map(event => [event, watch(event)]);
  observers.forEach(socket => handlers.forEach(([event, handler]) => socket.on(event, handler)));
  try {
    const proposed = wait(seats.get(to), 'trade-proposed');
    const sent = wait(seats.get(from), 'trade-sent');
    seats.get(from).emit('propose-trade', { toPlayerId: to, offer, request });
    const [{ trade }, confirmation] = await Promise.all([proposed, sent]);
    assert.equal(confirmation.trade.id, trade.id);
    const privateResult = Promise.all([from, to].map(id => wait(seats.get(id), 'trade-resolved')));
    const publicUpdate = broadcast('game-state-update', to, 'respond-trade', { tradeId: trade.id, accepted: true });
    const [results, updates] = await Promise.all([privateResult, publicUpdate]);
    assert.ok(results.every(result => result.accepted === true));
    assert.ok(updates.every(update => !('trade' in update) && !('tradeId' in update)));
    assert.ok(updates.every(update => !('trades' in update.gameState)));
    await sleep(25);
    assert.deepEqual(leaks, [], 'Uninvolved players must not receive private trade events');
  } finally {
    observers.forEach(socket => handlers.forEach(([event, handler]) => socket.off(event, handler)));
  }
}

async function play() {
  const first = await connect(host);
  first.emit('create-room', { ...identity(host), visibility: 'private', settings: { turnTimer: 30, auctionSeconds: 6 } });
  const { roomCode } = await wait(first, 'room-created');
  for (const id of ids.slice(1)) {
    const socket = await connect(id);
    socket.emit('join-room', { ...identity(id), roomCode });
    await wait(socket, 'room-joined');
  }
  const started = await broadcast('game-started', host, 'start-game');
  const expiry = state.turnExpiresAt;
  assert.equal(state.playerOrder.length, 5);
  console.log('Five seats started. Waiting for turn expiry.');
  await broadcast('turn-changed');
  assert.equal(state.currentPlayerId, guest);
  assert.ok(state.serverTime >= expiry);
  const disconnected = wait(first, 'player-disconnected');
  seats.get(guest).disconnect();
  await disconnected;
  const replacement = await connect(guest);
  replacement.emit('join-room', { ...identity(guest), roomCode, reconnectToken: started[1].reconnectToken });
  const restored = await wait(replacement, 'room-joined');
  assert.ok(restored.reconnectToken && restored.reconnectToken !== started[1].reconnectToken);
  assert.equal(restored.gameState.turnExpiresAt, state.turnExpiresAt);
  assert.equal(restored.gameState.currentPlayerId, guest);
  assert.equal(restored.gameState.players[guest].money, state.players[guest].money);
  assert.equal(restored.gameState.players[guest].position, state.players[guest].position);
  console.log('Timed turn and active seat reconnect passed.');

  let auctions = 0, rolls = 0, debts = 0;
  while (!state.gameOver) {
    const id = state.currentPlayerId;
    const action = state.pendingAction;
    if (action?.type === 'must-liquidate') {
      assert.ok(state.players[action.playerId].money < 0);
      const next = broadcast(debts === 3 ? 'game:over' : 'turn-changed');
      seats.get(action.playerId).emit('declare-bankruptcy');
      await next;
      assert.ok(state.players[action.playerId].isBankrupt);
      console.log('Debt bankruptcy', ++debts, 'after', rolls, 'rolls');
    } else if (action?.type === 'buy-decision') {
      if (auctions && id === host) {
        await broadcast('property-bought', id, 'buy-property');
        continue;
      }
      await broadcast('auction-started', id, 'decline-property');
      if (!auctions++) {
        await broadcast('bid-placed', host, 'place-bid', { amount: 10 });
        const original = state.auction.endsAt;
        await sleep(1100);
        await broadcast('bid-placed', guest, 'place-bid', { amount: 20 });
        const deadline = state.auction.endsAt;
        assert.ok(deadline > original);
        const [{ result }] = await broadcast('auction-ended');
        assert.equal(result.winnerId, guest);
        assert.equal(result.price, 20);
        assert.ok(state.serverTime >= deadline);
        const cash = state.players[guest].money;
        await trade(guest, host, { properties: [action.position] }, { money: 25 });
        assert.equal(state.players[guest].money, cash + 25);
        assert.ok(state.players[host].properties.includes(action.position));
        console.log('Competitive bidding, deadline reset, settlement and property trade passed.');
        // Accelerate insolvency through accepted cash trades, never edit balances.
        for (const player of ids.slice(1)) {
          await trade(player, host, { money: state.players[player].money });
          assert.equal(state.players[player].money, 0);
        }
      } else {
        await broadcast('bid-placed', host, 'place-bid', { amount: 1 });
        const others = state.auction.participants.filter(p => p.id !== host);
        for (const p of others) {
          await broadcast(p === others.at(-1) ? 'auction-ended' : 'auction-update', p.id, 'pass-auction');
        }
        assert.ok(state.players[host].properties.includes(action.position));
      }
    } else if (state.turnPhase === 'end-turn') {
      if (auctions && id !== host && state.players[id].money > 0) {
        await trade(id, host, { money: state.players[id].money });
      }
      await broadcast('turn-changed', id, 'end-turn');
    } else {
      assert.ok(++rolls <= 150, 'Match exceeded test budget');
      await sleep(650);
      await broadcast('dice-rolled', id, 'roll-dice', { requestId: randomUUID() });
      if (rolls % 10 === 0) console.log('Progress', { rolls, auctions, debts });
    }
  }
  assert.equal(debts, 4);
  assert.equal(state.winner, host);
  assert.equal(state.rankings.length, 5);
  assert.deepEqual(Object.values(state.players).filter(p => !p.isBankrupt).map(p => p.id), [host]);
  console.log('PASS five clients agreed on winner', { rolls, auctions, debts });
}
play().finally(() => { for (const socket of seats.values()) socket.disconnect(); });
