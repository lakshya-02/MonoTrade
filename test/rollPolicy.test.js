const assert = require('node:assert/strict');
const test = require('node:test');

const { RollRequestGate } = require('../server/rollPolicy');

test('server roll gate rejects duplicate and overlapping requests', () => {
  const gate = new RollRequestGate(600);

  assert.equal(gate.accept('ROOM', 'player', 'one', 1000).accepted, true);
  assert.equal(gate.accept('ROOM', 'player', 'one', 1100).accepted, false);
  assert.equal(gate.accept('ROOM', 'player', 'two', 1200).accepted, false);
  assert.equal(gate.accept('ROOM', 'player', 'two', 1700).accepted, true);
});

test('a new turn allows an immediate roll but rejects the previous request ID', () => {
  const gate = new RollRequestGate();
  gate.accept('ROOM', 'player', 'one', 1000);
  gate.finishTurn('ROOM', 'player');
  assert.equal(gate.accept('ROOM', 'player', 'one', 1100).accepted, false);
  assert.equal(gate.accept('ROOM', 'player', 'two', 1100).accepted, true);
});


test('a copied older roll request stays rejected after later successful turns', () => {
  const gate = new RollRequestGate();
  gate.accept('ROOM', 'player', 'one', 1000);
  gate.finishTurn('ROOM', 'player');
  assert.equal(gate.accept('ROOM', 'player', 'two', 1100).accepted, true);
  gate.finishTurn('ROOM', 'player');
  assert.equal(gate.accept('ROOM', 'player', 'one', 1200).accepted, false);
  assert.equal(gate.accept('ROOM', 'player', 'three', 1200).accepted, true);
});
