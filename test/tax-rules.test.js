const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { GameEngine } = require('../server/gameEngine');
const { roomSettings } = require('../server/roomPolicy');
const { commandSocket } = require('./socketCommands');
const { BOARD } = require('../server/boardData');

test('tax rules are server-selected, backward compatible and bounded in $10 steps', () => {
  const legacy = roomSettings({taxRuleVersion: 1});
  assert.equal(legacy.taxRuleVersion, undefined);
  assert.equal(roomSettings({}, false, 1, 1).taxRuleVersion, 1);
  assert.equal(roomSettings({taxRuleVersion: 0}, true, 1, 1).taxRuleVersion, 1);
  const e = new GameEngine('TAX', [{id:'a'}], {startingMoney:5000, taxRuleVersion:1});
  const old = new GameEngine('OLD', [{id:'a'}], {startingMoney:5000});
  for (const [position, min, max, base] of [[4,150,250,200],[38,50,150,100]]) {
    const player = e.players.get('a');
    const space = e.getGameState().board[position];
    assert.deepEqual([space.taxMin,space.taxMax,space.taxStep,space.amount],[min,max,10,base]);
    assert.equal(BOARD[position].taxMin,undefined);
    for (let i=0;i<100;i++) {
      player.position=position;
      player.money=5000;
      const event=e.resolvePosition('a').find(x=>x.type==='tax');
      assert.ok(event.amount>=min && event.amount<=max);
      assert.equal((event.amount-min)%10,0);
      assert.equal(player.money,5000-event.amount);
    }
    player.money=0;
    const debt=e.resolvePosition('a').find(x=>x.type==='tax');
    assert.equal(e.pendingAction.amountNeeded,debt.amount);
    old.players.get('a').position=position;
    assert.equal(old.resolvePosition('a').find(x=>x.type==='tax').amount,base);
  }
});

const wait=(s,event)=>once(s,event,{signal:AbortSignal.timeout(8000)}).then(([data])=>data);
const request=(s,event,data,response)=>{const reply=wait(s,response);s.emit(event,data);return reply;};

test('real room tax is charged exactly once when a landing command is replayed', {timeout:20000}, async t=>{
  process.env.REDIS_URL='';
  process.env.VERCEL='1';
  process.env.VERCEL_ENV='test';
  const {server,io}=require('../server/index');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const clients=[];
  t.after(async()=>{clients.forEach(s=>s.disconnect());await new Promise(resolve=>io.close(resolve));});
  const connect=async()=>{
    const s=commandSocket('http://127.0.0.1:'+server.address().port,{path:'/api/socket',addTrailingSlash:false,transports:['websocket'],reconnection:false});
    clients.push(s);await wait(s,'connect');return s;
  };
  const [a,b]=await Promise.all([connect(),connect()]);
  const host=await request(a,'create-room',{playerId:'a',username:'A',visibility:'private',settings:{taxRuleVersion:0}},'room-created');
  const roomCode=host.roomCode;
  assert.equal(host.settings.taxRuleVersion,1);
  const updated=await request(a,'update-lobby-settings',{roomCode,settings:{startingMoney:2000,privateRoom:true,taxRuleVersion:0}},'lobby-settings-updated');
  assert.equal(updated.settings.taxRuleVersion,1);
  await request(b,'join-room',{playerId:'b',username:'B',roomCode},'room-joined');
  await request(a,'start-game',{roomCode},'game-started');
  const original=GameEngine.prototype.rollDice;
  t.mock.method(GameEngine.prototype,'rollDice',function(){
    const prev=Math.random;
    let i=0;Math.random=()=>[0,0.4][i++] ?? 0.5;
    try{return original.call(this);}finally{Math.random=prev;}
  });
  const body={roomCode,requestId:'tax-roll-request',commandId:'tax-roll-command'};
  const initialAck=wait(a,'command-ack');
  const roll=await request(a,'roll-dice',body,'dice-rolled');
  assert.equal((await initialAck).duplicate,false);
  const tax=roll.result.events.find(x=>x.type==='tax');
  assert.ok(tax.amount>=150&&tax.amount<=250);
  const ack=await request(a,'roll-dice',body,'command-ack');
  assert.equal(ack.accepted,true);
  assert.equal(ack.duplicate,true);
  const state=(await request(a,'get-game-state',{},'game-state-update')).gameState;
  const player=state.players.a;
  assert.equal(player.position,4);
  assert.equal(player.money,2000-tax.amount);
  assert.equal(state.actionLog.filter(x=>JSON.stringify(x).includes('Income Tax')).length,1);
});
