const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { installRoomRuntime } = require('../server/roomRuntime');

test('an early wake keeps the room deadline and settles it exactly once', async t => {
  const env = process.env;
  process.env = { ...env, REDIS_URL: '', VERCEL_ENV: 'test' };
  t.after(() => { process.env = env; });
  const socket = Object.assign(new EventEmitter(), { id: 'seat', data: {}, use() {} });
  const io = Object.assign(new EventEmitter(), { sockets: { sockets: new Map([[socket.id, socket]]) } });
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const timers = t.mock.method(global, 'setTimeout', () => undefined);
  const fired = [];
  installRoomRuntime(io, (rooms, player, channel, event, [key], code) => {
    if (event === 'create-room') {
      rooms.set(code, { players: [{ socketId: player.id }], deadlines: new Map([['bot', 2000]]) });
    } else {
      fired.push(key);
      rooms.get(code).deadlines.delete(key);
    }
  });
  io.emit('connection', socket);
  socket.emit('create-room', {});
  await new Promise(resolve => setImmediate(resolve));
  now = 1999;
  await timers.mock.calls[0].arguments[0]();
  assert.deepEqual(fired, []);
  assert.equal(timers.mock.calls[1].arguments[1], 1);
  now = 2000;
  await timers.mock.calls[1].arguments[0]();
  assert.deepEqual(fired, ['bot']);
  assert.equal(timers.mock.callCount(), 2);
});

test('legacy serialized room reload keeps engine, six-second setting and deadline, initializes receipts lazily', async t => {
  const { GameEngine } = require('../server/gameEngine');
  const { serialize } = require('node:v8');
  const { decodeRoomSnapshot } = require('../server/roomRuntime');
  const { once } = require('node:events');
  const env = process.env;
  process.env = { ...env, REDIS_URL: '', VERCEL_ENV:'test' };
  t.after(() => { process.env = env; });
  const socket = Object.assign(new EventEmitter(), { id:'seat', data:{}, use() {} });
  const io = Object.assign(new EventEmitter(), { sockets:{sockets:new Map([[socket.id,socket]])} });
  let savedRoom;
  const engine = new GameEngine('TEST', [{id:'human',username:'Human'}], {auctionSeconds:6,startingMoney:2000});
  engine.startAuction(5);
  const legacyDeadline = engine.auction.endsAt;
  const fixture = { code:'TEST',players:[{id:'human',socketId:socket.id,connected:true}],gameStarted:true,
    settings:{auctionSeconds:6,startingMoney:2000},engine,deadlines:new Map(),reconnectTokens:new Map() };
  const directlyReloaded = decodeRoomSnapshot(serialize(fixture).toString('base64'));
  assert.ok(directlyReloaded.engine instanceof GameEngine);
  assert.equal(directlyReloaded.commandReceipts,undefined);
  assert.equal(directlyReloaded.commandSequences,undefined);
  assert.equal(directlyReloaded.engine.auctionDurationMs,6000);
  assert.equal(directlyReloaded.engine.auction.endsAt,legacyDeadline);
  assert.equal(directlyReloaded.engine.players.get('human').money,2000);

  // The memory runtime uses the production v8 decoder for each versioned room
  // command. Seed the actual legacy representation (no receipt/high-water fields)
  // and prove the capped receipt window survives repeated serialize/reload cycles.
  installRoomRuntime(io, (rooms, player, output, event, [data], code) => {
    if (event === 'create-room') {
      const inherited = decodeRoomSnapshot(serialize(fixture).toString('base64'));
      inherited.code = inherited.engine.roomCode = code;
      rooms.set(code, inherited);
      player.emit('room-created',{roomCode:code});
    } else if (event === 'build-house') {
      savedRoom = rooms.get(code);
      savedRoom.engine.players.get('human').money -= 1;
      player.emit('house-built',{gameState:savedRoom.engine.getState()});
    }
  });
  io.emit('connection',socket);
  let reply = once(socket,'room-created');
  socket.emit('create-room',{});
  const [{roomCode}] = await reply;
  for (let sequence=1; sequence<=130; sequence++) {
    reply = once(socket,'command-ack');
    socket.emit('build-house',{roomCode,position:1,commandId:'build-'+sequence,commandSeq:sequence});
    const [ack] = await reply;
    assert.equal(ack.accepted,true);
    assert.equal(ack.duplicate,false);
  }
  assert.equal(savedRoom.engine.players.get('human').money,1870);
  assert.equal(savedRoom.commandReceipts.get('human').size,128);
  const oldReplay = once(socket,'command-ack');
  socket.emit('build-house',{roomCode,position:1,commandId:'build-1',commandSeq:1});
  const [stale] = await oldReplay;
  assert.equal(stale.accepted,false);
  assert.equal(stale.duplicate,true);
  assert.match(stale.reason,/stale/);
  assert.equal(savedRoom.engine.players.get('human').money,1870);
  const retained = once(socket,'command-ack');
  socket.emit('build-house',{roomCode,position:1,commandId:'build-130',commandSeq:130});
  const [dup] = await retained;
  assert.equal(dup.accepted,true);
  assert.equal(dup.duplicate,true);
  assert.equal(savedRoom.engine.players.get('human').money,1870);
  assert.equal(savedRoom.engine.auctionDurationMs,6000);
  assert.equal(savedRoom.engine.auction.endsAt,legacyDeadline);
});
