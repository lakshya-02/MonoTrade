const {test} = require('node:test');
const assert = require('node:assert/strict');
const {RoomPresence} = require('../server/roomPresence');
const {fingerprintCommandPayload} = require('../server/commandProtocol');

test('only known expired worker seats are reconciled; live and legacy seats remain intact', async () => {
  const live='12345678-1234-1234-1234-123456789012';
  const dead='87654321-4321-4321-4321-210987654321';
  const sockets=new Map([['localAlive',{}]]);
  const values = new Map();
  const redis={set:async (k,v,mode,ttl)=>{assert.equal(mode,'PX');assert.equal(ttl,45000);values.set(k,v);},mget:async (...keys)=>keys.map(k=>values.get(k)||null)};
  const presence=new RoomPresence(redis,'test:',sockets);
  await presence.ensureLease();
  values.set(presence.prefix+live,'1');
  const room={players:[
    {id:'localAlive',socketId:'localAlive',connected:true,connectionWorkerId:presence.workerId},
    {id:'localDead',socketId:'localDead',connected:true,connectionWorkerId:presence.workerId},
    {id:'remoteLive',socketId:'remoteLive',connected:true,connectionWorkerId:live},
    {id:'remoteDead',socketId:'remoteDead',connected:true,connectionWorkerId:dead},
    {id:'legacy',socketId:'legacy',connected:true}
  ]};
  assert.deepEqual((await presence.expiredSeats(room)).map(p=>p.id),['localDead','remoteDead']);
  assert.equal(await presence.isConnected(room.players[2]),true);
  assert.equal(await presence.isConnected(room.players[3]),false);
  assert.equal(await presence.isConnected(room.players[4]),false);
  redis.mget=async()=>{throw Error('unavailable')};
  await assert.rejects(presence.expiredSeats(room),/unavailable/);
});

test('command receipt payload fingerprint is stable across object key order but binds all action fields', () => {
  assert.equal(fingerprintCommandPayload({commandId:'x',commandSeq:1,roomCode:'AAAAAA',offer:{money:5,properties:[2,3]}}),
    fingerprintCommandPayload({roomCode:'BBBBBB',commandSeq:2,commandId:'y',offer:{properties:[2,3],money:5}}));
  assert.notEqual(fingerprintCommandPayload({amount:100}),fingerprintCommandPayload({amount:200}));
  assert.notEqual(fingerprintCommandPayload({offer:{properties:[2,3]}}),fingerprintCommandPayload({offer:{properties:[3,2]}}));
});
test('expired tracked sockets are reconciled before an overdue turn is charged on reconnect', { timeout: 20000 }, async t => {
  const {once}=require('node:events');
  const {commandSocket}=require('./socketCommands');
  const wait=(s,e)=>once(s,e,{signal:AbortSignal.timeout(7000)}).then(([r])=>r);
  const request=(s,e,d,r)=>{const result=wait(s,r);s.emit(e,d);return result;};
  const stale=new Set();
  t.mock.method(RoomPresence.prototype,'expiredSeats',async function(room){return room.players.filter(p=>p.connected && stale.has(p.socketId));});
  const original=RoomPresence.prototype.isConnected;
  t.mock.method(RoomPresence.prototype,'isConnected', async function(p){return stale.has(p?.socketId)?false:original.call(this,p);});
  process.env.REDIS_URL='';
  process.env.VERCEL='1';
  process.env.VERCEL_ENV='test';
  const {server,io}=require('../server/index');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const clients=[];
  t.after(async()=>{clients.forEach(s=>s.disconnect());await new Promise(resolve=>io.close(resolve));});
  const connect=async()=>{
    const s=commandSocket('http://127.0.0.1:'+server.address().port,{path:'/api/socket',addTrailingSlash:false,transports:['websocket'],reconnection:false});
    clients.push(s); await wait(s,'connect'); return s;
  };
  const a=await connect(),b=await connect();
  const host=await request(a,'create-room',{playerId:'host',username:'host',visibility:'private'},'room-created');
  await request(b,'join-room',{playerId:'guest',username:'guest',roomCode:host.roomCode},'room-joined');
  const started=await request(a,'start-game',{roomCode:host.roomCode},'game-started');
  assert.ok(started.gameState.turnExpiresAt>Date.now());
  stale.add(a.id); stale.add(b.id);
  t.mock.method(Date,'now',()=>started.gameState.turnExpiresAt+1000);
  const replacement=await connect();
  const restored=await request(replacement,'join-room',{playerId:'host',username:'host',roomCode:host.roomCode,reconnectToken:host.reconnectToken},'room-joined');
  assert.equal(restored.gameState.currentPlayerId,started.gameState.currentPlayerId);
  assert.equal(restored.gameState.players.guest.missedTurns,started.gameState.players.guest.missedTurns);
  assert.equal(restored.gameState.players.host.isBankrupt,false);
  assert.equal(restored.gameState.players.guest.isConnected,false);
  assert.ok(restored.gameState.turnExpiresAt>Date.now());
});
