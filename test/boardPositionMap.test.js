const assert = require('node:assert/strict');
const test = require('node:test');

test('board positions map to the four edges and movement wraps at Start', async () => {
  const {
    getMarkerOffset,
    getMovementPath,
    positionToGrid,
    sortPlayersForMarkers,
  } = await import('../src/utils/boardPositionMap.js');

  assert.deepEqual(positionToGrid(0), { row: 0, col: 0, edge: 'top' });
  assert.deepEqual(positionToGrid(1), { row: 0, col: 1, edge: 'top' });
  assert.deepEqual(positionToGrid(10), { row: 0, col: 10, edge: 'right' });
  assert.deepEqual(positionToGrid(20), { row: 10, col: 10, edge: 'bottom' });
  assert.deepEqual(positionToGrid(30), { row: 10, col: 0, edge: 'left' });
  assert.equal(positionToGrid(11).edge, 'right'); // Brazil
  assert.equal(positionToGrid(37).edge, 'left'); // Japan
  const cells = new Set(Array.from({length:40}, (_,i)=>{const p=positionToGrid(i); return p.row+','+p.col;}));
  assert.equal(cells.size, 40);
  for (let i = 0; i < 40; i++) {
    const a = positionToGrid(i);
    const b = positionToGrid(i + 1);
    assert.equal(Math.abs(a.row - b.row) + Math.abs(a.col - b.col), 1);
  }
  assert.deepEqual(getMovementPath(38, 2), [39, 0, 1, 2]);

  const sorted = sortPlayersForMarkers([{ id: 'z' }, { id: 'a' }, { id: 'm' }]);
  assert.deepEqual(sorted.map(player => player.id), ['a', 'm', 'z']);
  const withSeats = sortPlayersForMarkers([{ id: 'a', matchSeat: 2 }, { id: 'z', matchSeat: 1 }]);
  assert.deepEqual(withSeats.map(player => player.id), ['z', 'a']);
  const rect = { width: 100, height: 80 };
  for (const [pos, x, y] of [[0,68,58], [1,0,58], [11,-68,0], [21,0,-58], [31,68,0]]) {
    const marker = getMarkerOffset(0, 1, rect, pos);
    assert.ok(Math.hypot(marker.x - x, marker.y - y) < 0.01);
  }
  assert.equal(getMarkerOffset(0, 2, rect, 11).x, getMarkerOffset(1, 2, rect, 11).x);
  assert.ok(getMarkerOffset(0, 2, rect, 11).y < getMarkerOffset(1, 2, rect, 11).y);
  for (let count = 1; count <= 6; count++) {
    const offsets = Array.from({ length: count }, (_, i) => getMarkerOffset(i, count, rect, 0));
    assert.equal(new Set(offsets.map(({ x, y }) => [x, y].join(','))).size, count);
    for (const { x, y } of offsets) assert.ok(x >= rect.width / 2 && y > rect.height / 2);
  }
});
test('roll movement follows dice steps but obeys forced-jail and card destinations', async () => {
  const { getRollMovement } = await import('../src/utils/boardPositionMap.js');
  assert.deepEqual(getRollMovement(38, [2, 2], 2), { toPosition: 2, teleportPosition: undefined });
  assert.deepEqual(getRollMovement(24, [3, 3], 10, [{ type: 'go-to-jail', reason: 'three-doubles' }]), { toPosition: 24, teleportPosition: 10 });
  assert.deepEqual(getRollMovement(10, [2, 3], 10, [{ type: 'still-in-jail' }]), { toPosition: 10, teleportPosition: undefined });
  assert.deepEqual(getRollMovement(33, [2, 3], 0, [{ type: 'card-drawn' }]), { toPosition: 38, teleportPosition: 0 });
  assert.deepEqual(getRollMovement(20, [5, 5], 10, [{ type: 'go-to-jail' }]), { toPosition: 30, teleportPosition: 10 });
});
