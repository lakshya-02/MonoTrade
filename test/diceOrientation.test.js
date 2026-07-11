const assert = require('node:assert/strict');
const test = require('node:test');

test('dice values 1 through 6 have stable unique final orientations', async () => {
  const { getDiceFaceRotation, toDiceTransform } = await import('../src/utils/diceOrientationMap.js');
  const rotations = Array.from({ length: 6 }, (_, index) => getDiceFaceRotation(index + 1));

  assert.equal(new Set(rotations.map(rotation => JSON.stringify(rotation))).size, 6);
  assert.deepEqual(rotations[0], { x: 0, y: 0, z: 0 });
  assert.deepEqual(rotations[2], { x: 90, y: 0, z: 0 });
  assert.match(toDiceTransform(6), /rotateY\(180deg\)/);
  assert.throws(() => getDiceFaceRotation(0), RangeError);
  assert.throws(() => getDiceFaceRotation(7), RangeError);
});
