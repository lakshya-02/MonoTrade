const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { commandSocket: connectSocket } = require('./socketCommands');
const { GameEngine } = require('../server/gameEngine');

const wait = (socket, event) => once(socket, event, { signal: AbortSignal.timeout(5000) }).then(([payload]) => payload);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const request = (socket, command, data, event) => {
  const result = wait(socket,event);
  socket.emit(command,data);
  return result;
};

test('auction hard deadline survives repeated late bids', t => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const e = new GameEngine('ABC123', ['a','b','c'].map(id => ({id,username:id})), { auctionSeconds: 6 });
  e.startAuction(1);
  assert.equal(e.auction.endsAt, 7000);
  now = 6500;
  assert.ok(e.placeBid('a',50).success);
  assert.equal(e.auction.endsAt,12500);
  now = 12000;
  assert.ok(e.placeBid('b',60).success);
  assert.equal(e.auction.endsAt,16000);
  now = 15999;
  assert.ok(e.placeBid('a',70).success);
  assert.equal(e.auction.endsAt,16000);
  now = 16001;
  assert.ok(e.placeBid('b',80).error);
  assert.equal(e.resolveAuctionByTimeout().winnerId,'a');
});

test('real loopback sockets enforce lobby clock, membership, quorum, private chat/trades and limits', {timeout: 110000}, async t => {
  // This process never opens Redis or the deployed environment.
  process.env.REDIS_URL = '';
  process.env.VERCEL = '1';
  process.env.VERCEL_ENV = 'test';
  const {server,io} = require('../server/index');
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const clients = [];
  t.after(async () => {
    clients.forEach(socket => socket.disconnect());
    await new Promise(resolve => io.close(resolve));
  });
  const connect = async () => {
    const socket = connectSocket('http://127.0.0.1:' + server.address().port, {
      path:'/api/socket',addTrailingSlash:false,transports:['websocket'],reconnection:false
    });
    clients.push(socket);
    await wait(socket,'connect');
    return socket;
  };
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const origin of ['https://unrelated.invalid', base + '/unexpected-path', 'null']) {
    const badOrigin = connectSocket(base, {
      path:'/api/socket',addTrailingSlash:false,transports:['websocket'],reconnection:false,
      extraHeaders:{Origin: origin}
    });
    clients.push(badOrigin);
    assert.ok(await wait(badOrigin,'connect_error'));
  }
  // A single oversized frame must close just its own disposable connection.
  const large = await connect();
  const anonymous = await request(large, 'create-room', {username:'Guest'}, 'room-created');
  assert.ok(anonymous.player.id && anonymous.player.id !== large.id);
  assert.equal(anonymous.player.socketId, undefined);
  const closed = wait(large, 'disconnect');
  large.emit('send-chat', {message: 'x'.repeat(16385)});
  await closed;
  assert.equal(large.connected, false);
  const [a,b,c,d,other,attacker] = await Promise.all(Array.from({length:6},connect));
  const ident = id => ({ playerId:id, username:id });
  const [lobbyHost,lobbyGuest] = await Promise.all([connect(),connect()]);
  const temporary = await request(lobbyHost,'create-room',{...ident('lobbyHost'),visibility:'public'},'room-created');
  const tempJoin = await request(lobbyGuest,'join-room',{...ident('lobbyGuest'),roomCode:temporary.roomCode},'room-joined');
  assert.ok(tempJoin.startsAt);
  const cancelled=wait(lobbyHost,'public-countdown');
  lobbyGuest.disconnect();
  assert.equal((await cancelled).startsAt,null);
  await sleep(25);
  const rejoin=await connect();
  const rejoined=await request(rejoin,'join-room',{...ident('lobbyGuest'),roomCode:temporary.roomCode,reconnectToken:tempJoin.reconnectToken},'room-joined');
  assert.ok(rejoined.startsAt > tempJoin.startsAt);
  lobbyHost.disconnect();
  rejoin.disconnect();

  const created = await request(a,'create-room',{...ident('a'),visibility:'public'},'room-created');
  assert.equal(created.startsAt,null);
  assert.equal(created.player.socketId,undefined);
  assert.ok(created.reconnectToken);
  const code = created.roomCode;
  const joinedB = await request(b,'join-room',{...ident('b'),roomCode:code},'room-joined');
  assert.ok(joinedB.startsAt > joinedB.serverTime);
  assert.ok(joinedB.startsAt-joinedB.serverTime<=60000 && joinedB.startsAt-joinedB.serverTime>=59000);
  assert.ok(joinedB.players.every(player => !('socketId' in player) && !('reconnectToken' in player)));
  const joinedC = await request(c,'join-room',{...ident('c'),roomCode:code},'room-joined');
  assert.equal(joinedC.startsAt,joinedB.startsAt);
  const joinedD = await request(d,'join-room',{...ident('d'),roomCode:code},'room-joined');
  assert.equal(joinedD.startsAt,joinedB.startsAt);
  const unrelated = await request(other,'create-room',ident('outside'),'room-created');
  // No room code grants the right to claim another seat.
  const rejected = await request(attacker,'join-room',{...ident('a'),roomCode: code},'room-error');
  assert.match(rejected.message,/reconnect/i);
  const copied = await request(attacker,'join-room',{...ident('a'),roomCode:code,reconnectToken:created.reconnectToken},'room-error');
  assert.match(copied.message,/reconnect/i);
  let leaked=0;
  const countLeak=()=>leaked++;
  c.on('chat-message',countLeak);
  d.on('chat-message',countLeak);
  other.on('chat-message',countLeak);
  const msg = await request(a,'send-chat',{message:'only B',targetPlayerId:'b'},'chat-message');
  assert.equal(msg.isPrivate,true);
  assert.equal(msg.fromPlayerId,'a');
  await sleep(50);
  assert.equal(leaked,0);
  const invalid = await request(a,'send-chat',{message:'bad target',targetPlayerId:'outside'},'error');
  assert.match(invalid.message,/available/i);
  await sleep(25);
  assert.equal(leaked,0);
  c.off('chat-message',countLeak);
  d.off('chat-message',countLeak);
  let roomLeak=0;
  other.on('game-started',()=>roomLeak++);
  const start = Promise.all([a,b,c,d].map(s=>once(s,'game-started',{signal:AbortSignal.timeout(75000)}).then(([x])=>x)));
  const states = await start;
  assert.equal(roomLeak,0);
  assert.ok(states.every(s=>s.gameState.roomCode===code));
  const token=states[0].reconnectToken;
  const hostKick=await request(a,'kick-player',{roomCode:code,playerId:'b'},'error');
  assert.match(hostKick.message,/before a match/i);
  const vote = await request(a,'vote-kick',{targetPlayerId:'d'},'vote-kick-updated');
  assert.equal(vote.requiredVotes,2);
  assert.equal(vote.yesVotes,1);
  assert.equal((await request(a,'vote-kick',{targetPlayerId:'d'},'vote-kick-updated')).yesVotes,1);
  const kicked=wait(d,'kicked');
  const resolved=wait(a,'vote-kick-resolved');
  b.emit('vote-kick',{targetPlayerId:'d'});
  await kicked;
  assert.equal((await resolved).passed,true);
  // Private trade terms/resolution stay between participants.
  let tradeLeak=0;
  c.on('trade-proposed',()=>tradeLeak++);
  c.on('trade-resolved',()=>tradeLeak++);
  other.on('trade-proposed',()=>tradeLeak++);
  const received=wait(b,'trade-proposed');
  const sent=await request(a,'propose-trade',{toPlayerId:'b',offer:{money:10},request:{}},'trade-sent');
  assert.equal((await received).trade.id,sent.trade.id);
  assert.ok(sent.trade.endsAt > sent.serverTime);
  const reject=await request(b,'respond-trade',{tradeId:sent.trade.id,accepted:false},'trade-resolved');
  assert.equal(reject.accepted,false);
  await sleep(50);
  assert.equal(tradeLeak,0);
  const quit = wait(a,'player-bankrupt');
  c.emit('declare-bankruptcy');
  await quit;
  const twoPlayers=await request(a,'vote-kick',{targetPlayerId:'b'},'error');
  assert.match(twoPlayers.message,/at least three/i);
  // Proper session disconnect/rejoin rotates the token; copied old request fails thereafter.
  const offline=wait(b,'player-disconnected');
  a.disconnect();
  await offline;
  const replacement=await connect();
  const restored=await request(replacement,'join-room',{...ident('a'),roomCode:code,reconnectToken:token},'room-joined');
  assert.notEqual(restored.reconnectToken,token);
  const stale=await request(attacker,'join-room',{...ident('a'),roomCode:code,reconnectToken:token},'room-error');
  assert.match(stale.message,/reconnect/i);
  // Wrong-room action and invalid payload fail.
  assert.match((await request(other,'kick-player',{roomCode:code,playerId:'b'},'error')).message,/Room not found/i);
  const malformed=await request(replacement,'build-house',{position:[1]},'error');
  assert.match(malformed.message,/Invalid property/i);
  // Flood a disposable unjoined socket and require bounded replies/disconnection.
  const flood=await connect();
  const dropped = new Promise((resolve,reject) => { const timeout=setTimeout(() => reject(Error('Flood connection was not closed')),5000); flood.once('disconnect',() => { clearTimeout(timeout); resolve(); }); });
  for(let i=0;i<50;i++) flood.emit('create-room',{...ident('flood'+i)});
  await dropped;
  assert.ok(unrelated.roomCode!==code);
});
