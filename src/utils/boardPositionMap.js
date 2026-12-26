const BOARD_LAST_POSITION = 39;

export function normalizeBoardPosition(position) {
  const numericPosition = Number(position) || 0;
  return ((numericPosition % 40) + 40) % 40;
}

export function positionToGrid(position) {
  // Start at the upper-left corner and move clockwise. The authoritative tile ID,
  // movement path, ownership and server board order are not transformed.
  const normalized = normalizeBoardPosition(position);

  if (normalized < 10) return { row: 0, col: normalized, edge: 'top' };
  if (normalized < 20) return { row: normalized - 10, col: 10, edge: 'right' };
  if (normalized < 30) return { row: 10, col: 30 - normalized, edge: 'bottom' };
  return { row: 40 - normalized, col: 0, edge: 'left' };
}

// Corners and larger groups use a compact centered stack.
const stacks = [
  [],
  [[0, 0]],
  [[-1, 0], [1, 0]],
  [[0, -1], [-1, 1], [1, 1]],
  [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
];

export function getMarkerOffset(index, total, { width, height }, position) {
  const [x, y] = stacks[total][index];
  const tileSize = Math.min(width, height);
  const crowded = total >= 5;
  const radius = crowded ? Math.max(16, tileSize * .34) : Math.min(18, Math.max(8, tileSize * .31));
  const clearance = crowded ? radius + 10 : (total <= 2 ? Math.min(18, tileSize * .45) : tileSize * .45);
  const { row, col } = positionToGrid(position);
  const inwardX = Number(col === 0) - Number(col === 10);
  const inwardY = Number(row === 0) - Number(row === 10);
  // Keep the pawns inside the playfield. A pair on a side runs parallel to its edge.
  const [stackX, stackY] = total === 2 && inwardX && !inwardY ? [y, x] : [x, y];
  return {
    x: stackX * radius * (crowded ? .5 : 1) + inwardX * (width / 2 + clearance),
    y: stackY * radius + inwardY * (height / 2 + clearance),
  };
}

export function sortPlayersForMarkers(players = []) {
  return players.toSorted((first, second) => {
    const firstSeat = first.matchSeat ?? Number.MAX_SAFE_INTEGER;
    const secondSeat = second.matchSeat ?? Number.MAX_SAFE_INTEGER;
    return firstSeat - secondSeat || String(first.id).localeCompare(String(second.id));
  });
}

export function getMovementPath(fromPosition, toPosition) {
  const from = normalizeBoardPosition(fromPosition);
  const to = normalizeBoardPosition(toPosition);
  const steps = (to - from + BOARD_LAST_POSITION + 1) % (BOARD_LAST_POSITION + 1);

  return Array.from({ length: steps }, (_, index) =>
    normalizeBoardPosition(from + index + 1),
  );
}

// Final state always wins; dice travel is presentation only. Forced jail/still-in-jail
// outcomes do not perform the normal dice steps. Card teleports follow normal travel.
export function getRollMovement(from, dice, finalPosition, events = []) {
  const start = normalizeBoardPosition(from);
  const final = normalizeBoardPosition(finalPosition);
  const noRollMovement = events.some(event =>
    event.type === 'still-in-jail' || (event.type === 'go-to-jail' && event.reason === 'three-doubles'));
  const expected = noRollMovement ? start : normalizeBoardPosition(start + dice[0] + dice[1]);
  return { toPosition: expected, teleportPosition: expected === final ? undefined : final };
}
