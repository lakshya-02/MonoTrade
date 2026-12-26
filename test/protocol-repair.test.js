const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { commandSocket: connectSocket } = require('./socketCommands');
const { GameEngine } = require('../server/gameEngine');
const { setTimeout: sleep } = require('node:timers/promises');

const wait = (s, event) => once(s, event, { signal: AbortSignal.timeout(8000) }).then(([value]) => value);
const request = (socket, command, data, response) => {
  const reply = wait(socket, response);
  socket.emit(command, data);
  return reply;
};

test('new auctions use five seconds; only valid bids move deadline; invalid trade stays resolved', () => {
  const engine = new GameEngine('TEST', [{id:'a'}, {id:'b'}, {id:'c'}]);
  assert.equal(engine.auctionDurationMs, 5000);
  engine.startAuction(5);
  const start = engine.auction.endsAt;
  assert.ok(engine.placeBid('a', 100).success);
  const extended = engine.auction.endsAt;
  assert.ok(extended >= start);
  assert.ok(engine.placeBid('b', 100).error);
  assert.equal(engine.auction.endsAt, extended);
  assert.ok(engine.passAuction('c').success);
  assert.equal(engine.auction.endsAt, extended);
  engine.resolveAuctionByTimeout();
  assert.deepEqual(engine.players.get('a').properties, [5]);
  assert.equal(engine.resolveAuctionByTimeout().error, 'No active auction');
  const offer = engine.proposeTrade('a','b',{money:50},{});
  assert.ok(offer.success);
  engine.players.get('a').money = 20;
  assert.match(engine.respondTrade('b',offer.tradeId,true).error,/not enough money/i);
  assert.equal(engine.trades.get(offer.tradeId).status,'invalid');
  assert.match(engine.respondTrade('b',offer.tradeId,true).error,/no longer pending/i);
});

test('real sockets: five seats, reconnect rotation, room boundaries, repeat commands, concurrent auction, vote eligibility', { timeout: 30000 }, async t => {
  // Deterministic server dice for the test process ONLY: 2+3 lands on position 5.
  // All socket commands, authorization, CAS, deadline and result delivery are real.
  const originalRoll = GameEngine.prototype.rollDice;
  t.mock.method(GameEngine.prototype, 'rollDice', function() {
    const old = Math.random;
    let i = 0;
    Math.random = () => [0.2,0.4][i++] ?? 0.5;
    try { return originalRoll.call(this); } finally { Math.random = old; }
  });
  process.env.REDIS_URL = '';
  process.env.VERCEL = '1';
  process.env.VERCEL_ENV = 'test';
  const { server, io } = require('../server/index');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const clients = [];
  t.after(async () => {
    clients.forEach(s => s.disconnect());
    await new Promise(resolve => io.close(resolve));
  });
  const connect = async () => {
    const s = connectSocket('http://127.0.0.1:' + server.address().port,
      {path:'/api/socket',addTrailingSlash:false,transports:['websocket'],reconnection:false});
    clients.push(s);
    await wait(s,'connect');
    return s;
  };
  const ident = playerId => ({playerId, username:playerId});
  const [a,b,c,d,e,outsider,attacker] = await Promise.all(Array.from({length:7},connect));
  const host = await request(a,'create-room',{...ident('a'),visibility:'private'},'room-created');
  const roomCode = host.roomCode;
  const credentials = new Map([['a',host.reconnectToken]]);
  for (const [seat,id] of [[b,'b'],[c,'c'],[d,'d'],[e,'e']]) {
    const joined = await request(seat,'join-room',{...ident(id),roomCode},'room-joined');
    credentials.set(id, joined.reconnectToken);
    assert.equal(joined.audience,'seat');
    assert.ok(joined.players.every(p => !p.socketId && !p.reconnectToken));
  }
  const otherRoom = await request(outsider,'create-room',ident('outside'),'room-created');
  assert.notEqual(roomCode,otherRoom.roomCode);
  assert.match((await request(attacker,'join-room',{...ident('a'),roomCode},'room-error')).message,/reconnect/i);
  const settingsResult = await request(b, 'update-lobby-settings', {
    roomCode, settings: { startingMoney: 5000 }, commandId: 'guest-settings'
  }, 'command-ack');
  assert.equal(settingsResult.accepted, false);
  const gameStart = Promise.all([a,b,c,d,e].map(s=>wait(s,'game-started')));
  a.emit('start-game',{roomCode,commandId:'start-123'});
  const starts = await gameStart;
  assert.equal(starts[0].gameState.playerOrder.length,5);
  assert.equal(starts[0].gameState.players.b.money,1500);
  assert.equal(starts[0].reconnectToken,credentials.get('a'));
  assert.ok(starts.every((reply,index)=>reply.reconnectToken === credentials.get(['a','b','c','d','e'][index])));
  // The room code does not authorize acting for its members.
  assert.match((await request(attacker,'join-room',{...ident('intruder'),roomCode},'error')).message,/already started/);
  assert.match((await request(outsider,'build-house',{roomCode,position:5,commandId:'wrong-room'},'error')).message,/Room not found/);
  let leaked = 0;
  for (const s of [c,d,e,outsider]) s.on('trade-proposed',()=>leaked++).on('trade-resolved',()=>leaked++).on('chat-message',()=>leaked++);
  const privateMsg = wait(b,'chat-message');
  const sent = await request(a,'send-chat',{message:'private-text',targetPlayerId:'b'},'chat-message');
  assert.equal((await privateMsg).message,'private-text');
  assert.equal(sent.audience,'participants');
  const safeUnicode = wait(b,'chat-message');
  const unicode = await request(a,'send-chat',{message:'  hello\u0001\u007f नमस्ते 👩‍💻  ',targetPlayerId:'b'},'chat-message');
  assert.equal(unicode.message,'hello नमस्ते 👩‍💻');
  assert.equal((await safeUnicode).message,unicode.message);
  await sleep(20);
  assert.equal(leaked,0);
  assert.match((await request(a,'send-chat',{roomCode:otherRoom.roomCode,message:'stale room message'},'error')).message,/Room not found/);
  assert.equal(leaked,0);
  const rejectedAck = new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(Error('Rejected command receipt missing')), 5000);
    a.once('command-ack', ack => { clearTimeout(timer); resolve(ack); });
  });
  const invalidOffer = await request(a,'propose-trade',{roomCode,toPlayerId:'b',offer:{money:-1},request:{},commandId:'invalid-offer'},'error');
  assert.match(invalidOffer.message,/Invalid money amount/);
  assert.equal((await rejectedAck).accepted,false);
  const rejectedRetry = await request(a,'propose-trade',{roomCode,toPlayerId:'b',offer:{money:1},request:{},commandId:'invalid-offer'},'command-ack');
  assert.equal(rejectedRetry.duplicate,true);
  assert.equal(rejectedRetry.accepted,false);
  assert.match(rejectedRetry.reason,/payload does not match/);
  const missingId = wait(a,'error');
  a.emitRaw('end-turn',{roomCode});
  assert.match((await missingId).message,/Client update required/);
  // Simultaneous proposals involving the same two seats cannot both remain pending.
  const outcome = socket => new Promise(resolve => {
    const finish = (kind, value) => {
      socket.off('trade-sent', success); socket.off('error', failure);
      resolve({kind,value});
    };
    const success = value => finish('sent',value);
    const failure = value => finish('error',value);
    socket.once('trade-sent',success); socket.once('error', failure);
  });
  const simultaneous = Promise.all([outcome(a),outcome(b)]);
  a.emit('propose-trade',{roomCode,toPlayerId:'b',offer:{money:3},request:{},commandId:'sim-a'});
  b.emit('propose-trade',{roomCode,toPlayerId:'a',offer:{money:4},request:{},commandId:'sim-b'});
  const outcomes = await simultaneous;
  assert.equal(outcomes.filter(x=>x.kind==='sent').length,1);
  assert.equal(outcomes.filter(x=>x.kind==='error').length,1);
  const winnerProposal = outcomes.find(x=>x.kind==='sent').value.trade;
  const recipient = winnerProposal.toId === 'a' ? a : b;
  const declined = await request(recipient,'respond-trade',{roomCode,tradeId:winnerProposal.id,accepted:false,commandId:'sim-decline'},'trade-resolved');
  assert.equal(declined.accepted,false);
  // Wait for the earlier receipt to be delivered before listening for a retry.
  await sleep(20);
  const incoming = wait(b,'trade-proposed');
  const trade = await request(a,'propose-trade',{roomCode,toPlayerId:'b',offer:{money:40},request:{},commandId:'offer-123'},'trade-sent');
  assert.equal((await incoming).trade.id,trade.trade.id);
  assert.equal(trade.audience,'participants');
  const spectator = await request(c, 'get-game-state', {}, 'game-state-update');
  const visible = JSON.stringify(spectator);
  assert.ok(!/"(?:tradeId|offer|request|trades|pendingTrades|reconnectToken|socketId)":/.test(visible));
  assert.ok(!visible.includes('private-text'));
  assert.ok([...credentials.values()].every(value => !visible.includes(value)));
  assert.equal(spectator.commandReceipt, undefined);
  const duplicate = await request(a,'propose-trade',{roomCode,toPlayerId:'b',offer:{money:999},request:{},commandId:'offer-123'},'command-ack');
  assert.equal(duplicate.duplicate,true);
  assert.equal(duplicate.accepted,false);
  assert.match(duplicate.reason,/payload does not match/);
  assert.match((await request(a,'end-turn',{roomCode,commandId:'offer-123'},'error')).message,/already used/i);
  const accepted = wait(a,'trade-resolved');
  const receipt = wait(b,'command-ack');
  b.emit('respond-trade',{roomCode,tradeId:trade.trade.id,accepted:true,commandId:'accept-123'});
  assert.equal((await accepted).accepted,true);
  assert.equal((await receipt).duplicate,false);
  const duplicateAcceptance = await request(b,'respond-trade',{roomCode,tradeId:trade.trade.id,accepted:true,commandId:'accept-123'},'command-ack');
  assert.equal(duplicateAcceptance.duplicate,true);
  const balance = (await request(a,'get-game-state',{},'game-state-update')).gameState.players;
  assert.equal(balance.a.money,1460);
  assert.equal(balance.b.money,1540);
  const bReceipt = await request(b,'get-game-state',{commandId:'accept-123'},'game-state-update');
  assert.equal(bReceipt.commandReceipt.found,true);
  assert.equal(bReceipt.commandReceipt.accepted,true);
  const wrongSeatReceipt = await request(a,'get-game-state',{commandId:'accept-123'},'game-state-update');
  assert.equal(wrongSeatReceipt.commandReceipt.found,false);

  assert.equal(leaked,0);

  // Simultaneous equivalent bids are serialized; invalid/replayed requests don't reset the clock.
  const roll = await request(a,'roll-dice',{
    roomCode,requestId:'roll-123',commandId:'roll-command',
    dice:[6,6],money:50000,position:39,playerId:'b'
  },'dice-rolled');
  assert.deepEqual(roll.dice,[2,3]);
  assert.equal(roll.gameState.players.a.position,5);
  assert.equal(roll.gameState.players.a.money,1460);
  assert.equal(roll.gameState.players.b.position,0);
  assert.ok(roll.rollReadyAt > roll.serverTime && roll.rollReadyAt - roll.serverTime <= 600);
  assert.equal(roll.gameState.pendingAction.type,'buy-decision');
  const auction = await request(a,'decline-property',{roomCode,commandId:'auction-start'},'auction-started');
  assert.equal(auction.gameState.auction.durationMs,5000);
  const acceptedBid = wait(a,'bid-placed');
  const failure = Promise.race([wait(b,'error'),wait(c,'error')]);
  b.emit('place-bid',{roomCode,amount:100,commandId:'bid-b'});
  c.emit('place-bid',{roomCode,amount:100,commandId:'bid-c'});
  const firstBid = await acceptedBid;
  assert.equal(firstBid.amount,100);
  assert.match((await failure).message,/higher than/i);
  // Wait for receipt of the successful commit before testing reconnect.
  const deadline = firstBid.gameState.auction.endsAt;
  const offline = wait(a,'player-disconnected');
  d.disconnect();
  await offline;
  let replacement = await connect();
  const restored = await request(replacement,'join-room',{...ident('d'),roomCode,reconnectToken:credentials.get('d')},'room-joined');
  assert.notEqual(restored.reconnectToken,credentials.get('d'));
  assert.equal(restored.gameState.auction.endsAt,deadline);
  assert.match((await request(attacker,'join-room',{...ident('d'),roomCode,reconnectToken:credentials.get('d')},'room-error')).message,/connected|active|expired/i);
  const lostResponse = wait(a,'player-disconnected');
  replacement.disconnect();
  await lostResponse;
  replacement = await connect();
  const retried = await request(replacement,'join-room',{...ident('d'),roomCode,reconnectToken:credentials.get('d')},'room-joined');
  assert.equal(retried.reconnectToken,restored.reconnectToken);
  assert.equal(retried.gameState.auction.endsAt,deadline);
  replacement.emit('confirm-reconnect-token',{roomCode,token:retried.reconnectToken});
  await sleep(80);
  const confirmedDisconnect = wait(a,'player-disconnected');
  replacement.disconnect();
  await confirmedDisconnect;
  assert.match((await request(attacker,'join-room',{...ident('d'),roomCode,reconnectToken:credentials.get('d')},'room-error')).message,/expired/i);
  replacement = await connect();
  const confirmedRejoin = await request(replacement,'join-room',{...ident('d'),roomCode,reconnectToken:retried.reconnectToken},'room-joined');
  assert.notEqual(confirmedRejoin.reconnectToken,retried.reconnectToken);
  const settled = await wait(a,'auction-ended');
  const winner = settled.result.winnerId;
  assert.equal(winner,firstBid.playerId);
  assert.equal(settled.gameState.players[winner].money,balance[winner].money-100);
  assert.equal(settled.gameState.auction,null);
  assert.equal(settled.gameState.players[winner].properties.filter(pos=>pos===5).length,1);

  // A non-voter leaving must cancel the election, rather than reduce its quorum.
  const vote = await request(a,'vote-kick',{roomCode,targetPlayerId:'e',commandId:'vote-first'},'vote-kick-updated');
  assert.equal(vote.requiredVotes,3);
  const cancelled = wait(a,'vote-kick-resolved');
  c.disconnect();
  assert.equal((await cancelled).passed,false);
  const second = await request(a,'vote-kick',{roomCode,targetPlayerId:'e',commandId:'vote-second'},'vote-kick-updated');
  assert.equal(second.requiredVotes,2);
  assert.equal(second.yesVotes,1);
  const cancelledSecond = wait(a,'vote-kick-resolved');
  replacement.disconnect();
  assert.equal((await cancelledSecond).passed,false);
  const next = await request(a,'vote-kick',{roomCode,targetPlayerId:'e',commandId:'vote-third'},'vote-kick-updated');
  assert.equal(next.requiredVotes,2);
  const cancelledThird = wait(a,'vote-kick-resolved');
  b.disconnect();
  assert.equal((await cancelledThird).passed,false);
  assert.match((await request(a,'vote-kick',{roomCode,targetPlayerId:'e',commandId:'vote-final'},'error')).message,/three connected solvent/i);
});
