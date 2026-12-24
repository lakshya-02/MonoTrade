const assert = require('node:assert/strict');
const test = require('node:test');

test('roll controller submits once and recovers after a rejection', async () => {
  const { DiceRollController, DICE_ROLL_STATES } = await import('../src/controllers/diceRollController.js');
  const emitted = [];
  const states = [];
  let errorMessage = '';
  const controller = new DiceRollController({
    emitRoll: payload => {
      emitted.push(payload);
      return true;
    },
    getAvailability: () => ({ allowed: true }),
    isConnected: () => true,
    createRequestId: () => 'request-1',
    onStateChange: state => states.push(state),
    onError: message => { errorMessage = message; },
  });

  assert.equal(controller.request(), true);
  assert.equal(controller.request(), false);
  assert.equal(emitted.length, 1);
  assert.equal(controller.state, DICE_ROLL_STATES.ROLL_REQUESTED);

  controller.reject({ requestId: 'request-1', message: 'Try again.' });
  assert.equal(errorMessage, 'Try again.');
  assert.equal(controller.state, DICE_ROLL_STATES.IDLE);
  assert.ok(states.includes(DICE_ROLL_STATES.ERROR));
  controller.destroy();
});

test('roll controller recovers when the server does not answer', async () => {
  const { DiceRollController, DICE_ROLL_STATES } = await import('../src/controllers/diceRollController.js');
  let errorMessage = '';
  const controller = new DiceRollController({
    emitRoll: () => true,
    getAvailability: () => ({ allowed: true }),
    isConnected: () => true,
    requestTimeoutMs: 10,
    onError: message => { errorMessage = message; },
  });

  controller.request();
  await new Promise(resolve => setTimeout(resolve, 25));

  assert.match(errorMessage, /did not answer/);
  assert.equal(controller.state, DICE_ROLL_STATES.IDLE);
  controller.destroy();
});
test('late duplicate results cannot override a new presentation or unlock another request', async () => {
  const { DiceRollController, DICE_ROLL_STATES } = await import('../src/controllers/diceRollController.js');
  const requests = ['first', 'second'];
  const controller = new DiceRollController({
    emitRoll: () => true,
    getAvailability: () => ({ allowed: true }),
    createRequestId: () => requests.shift(),
  });
  assert.equal(controller.request(), true);
  assert.equal(controller.receiveResult('first'), true);
  assert.equal(controller.receiveResult('first'), false);
  controller.complete({ requestId: 'first' });
  assert.equal(controller.request(), true);
  assert.equal(controller.receiveResult('first'), false);
  assert.equal(controller.complete({ requestId: 'first' }), false);
  assert.equal(controller.state, DICE_ROLL_STATES.ROLL_REQUESTED);
  assert.equal(controller.receiveResult('second'), true);
  assert.equal(controller.reject({ requestId: 'second', message: 'late rejection' }), false);
  assert.equal(controller.state, DICE_ROLL_STATES.RESULT_RECEIVED);
  controller.complete({ requestId: 'second' });
  assert.equal(controller.beginRemoteResult('remote'), true);
  controller.reset();
  assert.equal(controller.beginRemoteResult('remote'), false);
  controller.destroy();
});
