const assert = require('node:assert/strict');
const test = require('node:test');

test('board positions map to the four edges and movement wraps at Start', async () => {
  const {
    getMarkerOffset,
    getMovementPath,
    positionToGrid,
    sortPlayersForMarkers,
  } = await import('../src/utils/boardPositionMap.js');

  assert.deepEqual(positionToGrid(0), { row: 10, col: 10, edge: 'bottom' });
  assert.deepEqual(positionToGrid(10), { row: 10, col: 0, edge: 'left' });
  assert.deepEqual(positionToGrid(20), { row: 0, col: 0, edge: 'top' });
  assert.deepEqual(positionToGrid(30), { row: 0, col: 10, edge: 'right' });
  assert.deepEqual(getMovementPath(38, 2), [39, 0, 1, 2]);

  const sorted = sortPlayersForMarkers([{ id: 'z' }, { id: 'a' }, { id: 'm' }]);
  assert.deepEqual(sorted.map(player => player.id), ['a', 'm', 'z']);
  assert.notDeepEqual(getMarkerOffset(0, 3), getMarkerOffset(1, 3));
});
