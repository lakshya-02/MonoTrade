const {test} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {setTimeout:sleep} = require('node:timers/promises');
const {commandSocket:connectSocket} = require('./socketCommands');

const wait=(s,event)=>once(s,event,{signal:AbortSignal.timeout(3000)}).then(([value])=>value);
const request=(s,command,data,event)=>{const result=wait(s,event);s.emit(command,data);return result};

test('chat IDs are seat/room bound, retries do not rebroadcast, and rejects are correlated', {timeout:15000}, async t=>{
  process.env.REDIS_URL=''; process.env.VERCEL='1'; process.env.VERCEL_ENV='test';
  const {server,io} = require('../server/index');
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const sockets=[];
  t.after(async()=>{sockets.forEach(s=>s.disconnect());await new Promise(r=>io.close(r))});
  async function connect(){const s=connectSocket('http://127.0.0.1:'+server.address().port,{path:'/api/socket',addTrailingSlash:false,transports:['websocket'],reconnection:false});sockets.push(s);await wait(s,'connect');return s;}
  const [a,b,c,outsider]=await Promise.all(Array.from({length:4},connect));
  const ident=id=>({playerId:id,username:id});
  const room=await request(a,'create-room',{...ident('chat-a'),visibility:'private'},'room-created');
  const roomCode=room.roomCode;
  assert.equal(room.chatReceiptProtocol,1);
  await request(b,'join-room',{...ident('chat-b'),roomCode},'room-joined');
  await request(c,'join-room',{...ident('chat-c'),roomCode},'room-joined');
  const other=await request(outsider,'create-room',{...ident('chat-outside'),visibility:'private'},'room-created');
  const logs=new Map([[a,[]],[b,[]],[c,[]],[outsider,[]]]);
  for(const [s,log] of logs)s.on('chat-message',data=>log.push(data));
  const payload={roomCode,chatId:'qa-public-id',message:'broadcast',targetPlayerId:null};
  const bEcho=wait(b,'chat-message'), cEcho=wait(c,'chat-message');
  const aEcho=await request(a,'send-chat',payload,'chat-message');
  assert.equal(aEcho.chatId,payload.chatId);
  assert.equal((await bEcho).chatId,payload.chatId); assert.equal((await cEcho).chatId,payload.chatId);
  const dup=await request(a,'send-chat',payload,'chat-result');
  assert.equal(dup.chatId,payload.chatId); assert.equal(dup.accepted,true); assert.equal(dup.duplicate,true);
  const changed=await request(a,'send-chat',{...payload,message:'changed'},'chat-result');
  assert.equal(changed.accepted,false); assert.equal(changed.chatId,payload.chatId);
  await sleep(30);
  for(const s of [a,b,c])assert.equal(logs.get(s).length,1);
  assert.equal(logs.get(outsider).length,0);
  const privatePayload={...payload,chatId:'qa-private-id',message:'private',targetPlayerId:'chat-b'};
  const privateEcho=wait(b,'chat-message');
  assert.equal((await request(a,'send-chat',privatePayload,'chat-message')).chatId,privatePayload.chatId);
  assert.equal((await privateEcho).isPrivate,true);
  const invalid=await request(a,'send-chat',{...privatePayload,chatId:'qa-invalid-id',targetPlayerId:'chat-outside'},'chat-result');
  assert.equal(invalid.accepted,false);assert.equal(invalid.chatId,'qa-invalid-id');assert.match(invalid.message,/not available/);
  const wrong=await request(a,'send-chat',{...payload,chatId:'qa-wrong-id',roomCode:other.roomCode},'chat-result');
  assert.equal(wrong.accepted,false);assert.equal(wrong.chatId,'qa-wrong-id');assert.match(wrong.message,/Room not found/);
  // A different seat can reuse a client-generated chat ID without conflict.
  await request(b,'send-chat',{...payload,message:'different sender'},'chat-message');
  await sleep(30);
  assert.equal(logs.get(c).filter(x=>x.isPrivate).length,0);
  assert.equal(logs.get(outsider).length,0);
});
