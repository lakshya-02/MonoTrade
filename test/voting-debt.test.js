'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { commandSocket } = require('./socketCommands');
const { GameEngine } = require('../server/gameEngine');

const wait = (socket, event) => once(socket, event, { signal: AbortSignal.timeout(5000) }).then(([data]) => data);
const request = (socket, action, data, response) => {
  const pending = wait(socket, response);
  socket.emit(action, data);
  return pending;
};
const stateOf = async socket => (await request(socket, 'get-game-state', {}, 'game-state-update')).gameState;

// Use normal private-room commands throughout. Only the two dice are fixed,
// so a penniless player reliably lands on Income Tax instead of needing luck.
test('debt spectators and reconnects never let the last two vote-kick each other', { timeout: 30000 }, async t => {
  process.env.REDIS_URL = '';
  process.env.VERCEL = '1';
  process.env.VERCEL_ENV = 'test';
  const { server, io } = require('../server/index');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => io.close(resolve)));
  const roll = GameEngine.prototype.rollDice;
  t.mock.method(GameEngine.prototype, 'rollDice', function () {
    const random = Math.random;
    let index = 0;
    Math.random = () => [0, 0.4][index++] ?? random();
    try { return roll.call(this); } finally { Math.random = random; }
  });
  for (const count of [4, 5, 6]) {
    await t.test(count + ' players down to two through real tax debts', async t => {
      const clients = [], seats = [], tokens = [], ids = [];
      const connect = async () => {
        const socket = commandSocket('http://127.0.0.1:' + server.address().port, {
          path: '/api/socket', addTrailingSlash: false, transports: ['websocket'], reconnection: false,
        });
        clients.push(socket);
        await wait(socket, 'connect');
        return socket;
      };
      t.after(() => clients.forEach(s => s.disconnect()));
      let roomCode;
      for (let i = 0; i < count; i++) {
        const s = await connect();
        ids[i] = 's' + count + 'p' + i;
        const payload = { playerId: ids[i], username: 'Player' + i, visibility: 'private', roomCode };
        const reply = await request(s, i ? 'join-room' : 'create-room', payload, i ? 'room-joined' : 'room-created');
        roomCode = reply.roomCode; seats[i] = s; tokens[i] = reply.reconnectToken;
      }
      const start = (await request(seats[0], 'start-game', {}, 'game-started')).gameState;
      const f = count - 2, g = count - 1;
      const vote = { targetPlayerId: ids[g] };
      const eliminated = [];
      let kicks = 0;
      seats.forEach(s => s.on('kicked', () => kicks++));
      if (count === 4) {
        // A player who never voted still belongs to the original electorate.
        // Removing them or adding them back must discard the pending count.
        const open = await request(seats[f], 'vote-kick', vote, 'vote-kick-updated');
        assert.equal(open.yesVotes, 1);
        const changed = wait(seats[f], 'vote-kick-resolved');
        const away = wait(seats[f], 'player-disconnected');
        seats[0].disconnect();
        assert.equal((await changed).passed, false);
        await away;
        const reopened = await request(seats[f], 'vote-kick', vote, 'vote-kick-updated');
        assert.equal(reopened.yesVotes, 1);
        const returned = wait(seats[f], 'vote-kick-resolved');
        seats[0] = await connect();
        const back = await request(seats[0], 'join-room', {
          roomCode, playerId: ids[0], username: 'Player0', reconnectToken: tokens[0],
        }, 'room-joined');
        tokens[0] = back.reconnectToken;
        assert.equal((await returned).passed, false);
        seats[0].on('kicked', () => kicks++);
      }
      for (let i = 0; i < f; i++) {
        const open = await request(seats[f], 'vote-kick', vote, 'vote-kick-updated');
        assert.equal(open.yesVotes, 1, 'no votes carry over after an eligibility change');
        assert.equal(open.requiredVotes, Math.max(2, Math.floor((count - i - 1) / 2) + 1));
        const transfer = await request(seats[i], 'propose-trade', {
          toPlayerId: ids[g], offer: { money: start.players[ids[i]].money }, request: {},
        }, 'trade-sent');
        assert.ok((await request(seats[g], 'respond-trade', { tradeId: transfer.trade.id, accepted: true }, 'trade-resolved')).accepted);
        const cancelled = wait(seats[f], 'vote-kick-resolved');
        const landed = await request(seats[i], 'roll-dice', { requestId: 'tax-roll-' + count + '-' + i }, 'dice-rolled');
        assert.equal(landed.gameState.pendingAction.type, 'must-liquidate');
        assert.equal(landed.gameState.players[ids[i]].position, 4);
        assert.ok(landed.gameState.players[ids[i]].money < 0);
        assert.equal((await cancelled).passed, false);
        if (i === f - 1) {
          // The third person is still connected and not yet bankrupt, but is in debt.
          assert.match((await request(seats[f], 'vote-kick', vote, 'error')).message, /three connected solvent/);
        }
        const changed = wait(seats[f], 'turn-changed');
        const bankrupt = await request(seats[i], 'declare-bankruptcy', {}, 'player-bankrupt');
        assert.equal(bankrupt.reason, 'bankruptcy');
        assert.equal(bankrupt.playerId, ids[i]);
        eliminated.push(ids[i]);
        assert.equal((await changed).gameState.currentPlayerId, ids[i + 1]);
      }
      const checkPair = async () => {
        const before = await stateOf(seats[f]);
        assert.deepEqual(Object.values(before.players).filter(p => !p.isBankrupt).map(p => p.id), [ids[f], ids[g]]);
        for (const [voter, target] of [[f,g], [g,f]]) {
          assert.match((await request(seats[voter], 'vote-kick', { targetPlayerId: ids[target] }, 'error')).message, /three connected solvent/);
        }
        assert.match((await request(seats[0], 'vote-kick', vote, 'error')).message, /cannot take game actions/);
        const after = await stateOf(seats[g]);
        for (const key of ['players','currentPlayerId','turnPhase','pendingAction','turnExpiresAt','winner','gameOver','actionLog']) {
          assert.deepEqual(after[key], before[key], 'rejected votes must not change ' + key);
        }
        assert.equal(after.gameOver, false);
        assert.equal(kicks, 0);
      };
      await checkPair();
      const away = wait(seats[f], 'player-disconnected');
      seats[g].disconnect(); await away;
      assert.match((await request(seats[f], 'vote-kick', vote, 'error')).message, /three connected solvent/);
      seats[g] = await connect();
      const back = await request(seats[g], 'join-room', { roomCode, playerId: ids[g], username: 'Player' + g, reconnectToken: tokens[g] }, 'room-joined');
      assert.equal(back.player.id, ids[g]); seats[g].on('kicked', () => kicks++);
      await checkPair();
      // A genuine final debt, not a kick, ends the game for both seats and all spectators.
      const offer = await request(seats[f], 'propose-trade', { toPlayerId: ids[g], offer: { money: start.players[ids[f]].money }, request: {} }, 'trade-sent');
      await request(seats[g], 'respond-trade', { tradeId: offer.trade.id, accepted: true }, 'trade-resolved');
      const debt = await request(seats[f], 'roll-dice', { requestId: 'final-tax-' + count }, 'dice-rolled');
      assert.equal(debt.gameState.pendingAction.type, 'must-liquidate');
      const finals = seats.map(s => wait(s, 'game:over'));
      seats[f].emit('declare-bankruptcy');
      for (const result of await Promise.all(finals)) {
        assert.equal(result.gameState.winner, ids[g]);
        assert.equal(result.gameState.rankings.length, count);
        assert.deepEqual(Object.values(result.gameState.players).filter(p => !p.isBankrupt).map(p => p.id), [ids[g]]);
      }
      assert.equal(eliminated.length, count - 2);
    });
  }
});
