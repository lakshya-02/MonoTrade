const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { serialize, deserialize } = require('node:v8');
const { GameEngine } = require('../server/gameEngine');
const { roomSettings } = require('../server/roomPolicy');
const { syncEndTurnDeadline } = require('../server/endTurnPolicy');
const { commandSocket } = require('./socketCommands');

test('only versioned ready phases get a persistent 15 second deadline', () => {
  const settings=roomSettings({turnTimer:99999,auctionSeconds:4},false,1,1,1);
  const e=new GameEngine('READY',[{id:'a'},{id:'b'}],settings);
  let room={settings,engine:e,deadlines:new Map()};
  assert.equal(e.auctionDurationMs,4000);
  for (const seconds of [6,10,15]) {
    assert.equal(roomSettings({auctionSeconds:seconds},false,1,1,1).auctionSeconds,5);
    assert.equal(new GameEngine('BAD',[{id:'a'}],{...settings,auctionSeconds:seconds}).auctionDurationMs,5000);
  }
  for (const phase of ['waiting','rolling','pending-action','auction']) {
    e.turnPhase=phase;
    syncEndTurnDeadline(room,1000);
    assert.equal(room.deadlines.size,0);
  }
  e.turnPhase='end-turn';
  e.pendingAction={type:'must-liquidate'};
  syncEndTurnDeadline(room,1000);
  assert.equal(room.deadlines.size,0);
  e.pendingAction=null;
  syncEndTurnDeadline(room,1000);
  assert.equal(e.turnExpiresAt,16000);
  syncEndTurnDeadline(room,5000);
  assert.equal(e.turnExpiresAt,16000);
  room=deserialize(serialize(room));
  Object.setPrototypeOf(room.engine,GameEngine.prototype);
  room.paused=true;room.deadlines.clear();
  syncEndTurnDeadline(room,9000);
  assert.equal(room.deadlines.size,0);
  room.paused=false;
  syncEndTurnDeadline(room,17000);
  assert.equal(room.deadlines.get('turn'),16000);
  room.engine.endTurn();
  syncEndTurnDeadline(room,18000);
  assert.equal(room.engine.endTurnReadyAt,undefined);
  const legacy=roomSettings({auctionSeconds:6,endTurnRuleVersion:1});
  assert.equal(legacy.endTurnRuleVersion,undefined);
  assert.equal(legacy.auctionSeconds,6);
  assert.equal(roomSettings({auctionSeconds:4}).auctionSeconds,5);
  const old=new GameEngine('LEGACY',[{id:'a'},{id:'b'}],legacy);
  old.turnPhase='end-turn'; old.turnExpiresAt=90000;
  syncEndTurnDeadline({settings:legacy,engine:old,deadlines:new Map([['turn',90000]])},1000);
  assert.equal(old.turnExpiresAt,90000);
});

test('doubles and auction resolution do not start the clock until the player can end', t => {
  const settings=roomSettings({auctionSeconds:4},false,1,1,1);
  const e=new GameEngine('MORE',[{id:'a'},{id:'b'}],settings);
  const room={settings,engine:e,deadlines:new Map([['turn',90000]])};
  // Doubles land at an unowned railroad after starting from position 3.
  e.players.get('a').position=3;
  const random=t.mock.method(Math,'random',()=>0);
  const roll=e.rollDice();
  random.mock.restore();
  assert.equal(roll.isDoubles,true);
  assert.equal(e.turnPhase,'pending-action');
  syncEndTurnDeadline(room,1000);
  assert.equal(room.deadlines.get('turn'),90000);
  assert.ok(e.buyProperty('a',5).success);
  assert.equal(e.turnPhase,'rolling');
  syncEndTurnDeadline(room,2000);
  assert.equal(room.deadlines.get('turn'),90000);
  // A subsequent normal roll gets a fresh auction; only its settlement is ready.
  e.doublesCount=0;
  e.turnPhase='pending-action';
  e.pendingAction={type:'buy-decision',playerId:'a',position:6,price:100};
  e.startAuction(6);
  syncEndTurnDeadline(room,3000);
  assert.equal(e.endTurnReadyAt,undefined);
  e.resolveAuctionByTimeout();
  assert.equal(e.turnPhase,'end-turn');
  syncEndTurnDeadline(room,7000);
  assert.equal(room.deadlines.get('turn'),22000);
});

const wait=(s,event)=>once(s,event,{signal:AbortSignal.timeout(8000)}).then(([data])=>data);
const request=(s,event,data,response)=>{const reply=wait(s,response);s.emit(event,data);return reply;};
test('real sockets: purchase opens ready clock, reconnect preserves it, deadline advances once with no missed turn', {timeout:20000},async t=>{
  process.env.REDIS_URL='';process.env.VERCEL='1';process.env.VERCEL_ENV='test';
  const {server,io}=require('../server/index');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const clients=[];
  t.after(async()=>{clients.forEach(s=>s.disconnect());await new Promise(resolve=>io.close(resolve));});
  const connect=async()=>{
    const s=commandSocket('http://127.0.0.1:'+server.address().port,{path:'/api/socket',addTrailingSlash:false,transports:['websocket'],reconnection:false});
    clients.push(s);await wait(s,'connect');return s;
  };
  const [a,b]=await Promise.all([connect(),connect()]);
  const host=await request(a,'create-room',{playerId:'a',username:'A',visibility:'private',settings:{turnTimer:99999,auctionSeconds:4}},'room-created');
  const roomCode=host.roomCode;
  assert.equal(host.settings.endTurnRuleVersion,1);
  assert.equal(host.settings.auctionSeconds,4);
  const updated=await request(a,'update-lobby-settings',{roomCode,settings:{privateRoom:true,turnTimer:99999,auctionSeconds:4,endTurnRuleVersion:0}},'lobby-settings-updated');
  assert.equal(updated.settings.endTurnRuleVersion,1);
  await request(b,'join-room',{roomCode,playerId:'b',username:'B'},'room-joined');
  const started=await request(a,'start-game',{roomCode},'game-started');
  assert.equal(started.gameState.turnExpiresAt,null);
  const original=GameEngine.prototype.rollDice;
  t.mock.method(GameEngine.prototype,'rollDice',function(){
    const prev=Math.random;let i=0;Math.random=()=>[0.2,0.4][i++] ?? 0.5;
    try{return original.call(this);}finally{Math.random=prev;}
  });
  const rolled=await request(a,'roll-dice',{roomCode,requestId:'ready-roll'},'dice-rolled');
  assert.equal(rolled.gameState.turnPhase,'pending-action');
  assert.equal(rolled.gameState.endTurnReadyAt,null);
  assert.equal(rolled.gameState.turnExpiresAt,null);
  const bought=await request(a,'buy-property',{roomCode},'property-bought');
  const deadline=bought.gameState.turnExpiresAt;
  assert.equal(bought.gameState.turnPhase,'end-turn');
  assert.equal(deadline,bought.gameState.endTurnReadyAt);
  assert.ok(deadline-bought.serverTime>=14990&&deadline-bought.serverTime<=15000);
  const offline=wait(b,'player-disconnected');a.disconnect();await offline;
  const resumed=await connect();
  const rejoin=await request(resumed,'join-room',{roomCode,playerId:'a',username:'A',reconnectToken:host.reconnectToken},'room-joined');
  assert.equal(rejoin.gameState.turnExpiresAt,deadline);
  const changed=wait(b,'turn-changed');
  const now=Date.now;
  t.mock.method(Date,'now',()=>Math.max(now(),deadline+1));
  // An authoritative state request runs any overdue deadline before serving.
  const next=await request(resumed,'get-game-state',{roomCode},'game-state-update');
  const automatic=await changed;
  assert.equal(automatic.autoEnded,true);
  assert.equal(next.gameState.currentPlayerId,'b');
  assert.equal(next.gameState.players.a.missedTurns,0);
  assert.equal(next.gameState.endTurnReadyAt,null);
  assert.equal(next.gameState.turnExpiresAt,null);
});


test('auction after doubles resumes extra roll rather than a 15-second end-turn clock, with or without a buyer', t => {
  const settings=roomSettings({auctionSeconds:4},false,1,1,1);
  for (const hasBuyer of [false,true]) {
    const e=new GameEngine('DOUBLE',[{id:'a'},{id:'b'}],settings);
    const room={settings,engine:e,deadlines:new Map()};
    e.players.get('a').position=3;
    const rng=t.mock.method(Math,'random',()=>0);
    const rolled=e.rollDice();
    rng.mock.restore();
    assert.equal(rolled.isDoubles,true);
    assert.equal(e.pendingAction.position,5);
    e.startAuction(5);
    if (hasBuyer) assert.equal(e.placeBid('b',50).success,true);
    assert.equal(e.resolveAuctionByTimeout().result,hasBuyer?'sold':'no-buyer');
    assert.equal(e.getCurrentPlayer().id,'a');
    assert.equal(e.turnPhase,'rolling');
    syncEndTurnDeadline(room,1000);
    assert.equal(e.endTurnReadyAt,undefined);
    assert.equal(room.deadlines.has('turn'),false);
  }
});
