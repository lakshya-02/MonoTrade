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
