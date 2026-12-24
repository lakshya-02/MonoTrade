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

export function getMarkerOffset(index, total, tileSize, position) {
  const [x, y] = stacks[total][index];
  const radius = tileSize * (total >= 5 ? .30 : .23);
  // Straddle the inner border so the price and city remain readable.
  if (position % 10 !== 0 && total <= 2) {
    const inset = tileSize * .58;
    switch (positionToGrid(position).edge) {
      case 'top': return { x: x * radius, y: inset };
      case 'bottom': return { x: x * radius, y: -inset };
      case 'left': return { x: inset, y: x * radius };
      case 'right': return { x: -inset, y: x * radius };
    }
  }
  return { x: x * radius, y: y * radius };
}

export function sortPlayersForMarkers(players = []) {
  return players.toSorted((first, second) =>
    String(first.id).localeCompare(String(second.id)),
  );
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
