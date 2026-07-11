const BOARD_LAST_POSITION = 39;

export function normalizeBoardPosition(position) {
  const numericPosition = Number(position) || 0;
  return ((numericPosition % 40) + 40) % 40;
}

export function positionToGrid(position) {
  const normalized = normalizeBoardPosition(position);

  if (normalized === 0) return { row: 10, col: 10, edge: 'bottom' };
  if (normalized < 10) return { row: 10, col: 10 - normalized, edge: 'bottom' };
  if (normalized === 10) return { row: 10, col: 0, edge: 'left' };
  if (normalized < 20) return { row: 20 - normalized, col: 0, edge: 'left' };
  if (normalized === 20) return { row: 0, col: 0, edge: 'top' };
  if (normalized < 30) return { row: 0, col: normalized - 20, edge: 'top' };
  if (normalized === 30) return { row: 0, col: 10, edge: 'right' };
  return { row: normalized - 30, col: 10, edge: 'right' };
}

export function getMarkerOffset(index, total, radius = 13) {
  if (total <= 1) {
    return { x: 0, y: 0 };
  }

  const safeTotal = Math.max(2, total);
  const angle = -Math.PI / 2 + (Math.PI * 2 * index) / safeTotal;
  const compactRadius = total > 4 ? radius * 0.72 : radius;

  return {
    x: Math.round(Math.cos(angle) * compactRadius * 10) / 10,
    y: Math.round(Math.sin(angle) * compactRadius * 10) / 10,
  };
}

export function sortPlayersForMarkers(players = []) {
  return [...players].sort((first, second) =>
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
