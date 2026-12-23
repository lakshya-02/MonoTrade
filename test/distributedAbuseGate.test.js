const test = require('node:test');
const assert = require('node:assert/strict');
const { DistributedAbuseGate, trustedSource } = require('../server/distributedAbuseGate');
const socket = (address, forwarded) => ({handshake:{address,headers:{'x-vercel-forwarded-for':forwarded}}});
test('do not trust forwarding headers except on managed ingress; reject chains', () => {
  assert.equal(trustedSource(socket('127.0.0.1','8.8.8.8'),{}),'127.0.0.1');
  assert.equal(trustedSource(socket('127.0.0.1','8.8.8.8'),{VERCEL:'1',VERCEL_ENV:'production'}),'8.8.8.8');
  assert.equal(trustedSource(socket('127.0.0.1','8.8.8.8, 1.1.1.1'),{VERCEL:'1',VERCEL_ENV:'production'}),'127.0.0.1');
});
test('same seat hits same buckets even on different sockets; admission has separate global category', () => {
  const gate = new DistributedAbuseGate(null,'test:');
  const seat = {roomCode:'ABC123',playerId:'p1'};
  const a=gate.buckets(socket('127.0.0.1'),'send-chat',seat);
  const b=gate.buckets(socket('127.0.0.2'),'send-chat',seat);
  assert.equal(a[3].key,b[3].key);
  assert.equal(a[2].key,b[2].key);
  assert.notEqual(a[0].key,gate.buckets(socket('127.0.0.1'),'join-room',undefined)[0].key);
  assert.equal(a[3].capacity,6);
});
test('untrusted player ids cannot expand Redis key space beyond fixed slots', () => {
  const gate = new DistributedAbuseGate(null,'test:');
  const keys=new Set();
  for(let i=0;i<20000;i++) keys.add(gate.buckets(socket('127.0.0.1'),'roll-dice',{roomCode:'ABC123',playerId:'p'+i})[3].key);
  assert.ok(keys.size<=8192);
});
test('shared Redis result controls admission; failures reject rather than silently allow', async () => {
  const calls=[];
  const redis={eval:async(...args)=>{calls.push(args); return 0;}};
  const gate=new DistributedAbuseGate(redis,'test:');
  assert.equal(await gate.allow(socket('127.0.0.1'),'join-room'),false);
  assert.equal(calls[0][1],2);
  redis.eval=async()=>{throw Error('redis unavailable')};
  await assert.rejects(gate.allow(socket('127.0.0.1'),'join-room'),/unavailable/);
  assert.equal(await new DistributedAbuseGate(null,'x:').allow(socket('127.0.0.1'),'join-room'),true);
});




test('discovery, admission, reconnect and match have separate bounded quotas; missing source falls back safely', () => {
  const gate=new DistributedAbuseGate(null,'test:');
  const source=socket('127.0.0.1');
  const seat={roomCode:'ABC123',playerId:'p1'};
  const pools=['list-public-rooms','join-room','reconnect-probe','reconnect-verified','roll-dice'].map(a=>gate.buckets(source,a,seat));
  assert.equal(new Set(pools.map(x=>x[0].key)).size,5);
  assert.equal(pools[0][0].refill,60);
  assert.equal(pools[0][1].refill,25);
  assert.equal(trustedSource(socket('127.0.0.1'),{VERCEL:'1',VERCEL_ENV:'production'}),'127.0.0.1');
  assert.equal(trustedSource({handshake:{address:'invalid'},conn:{remoteAddress:'127.0.0.1'}},{}),'127.0.0.1');
  assert.equal(trustedSource({},{}),'unknown');
});
