const END_TURN_READY_MS = 15000;

function isEndTurnReady(engine) {
  return Boolean(engine && !engine.gameOver && engine.turnPhase === 'end-turn'
    && !engine.pendingAction && !engine.auction && engine.getCurrentPlayer()
    && !engine.getCurrentPlayer().isBankrupt);
}

// This timestamp lives in the committed engine snapshot, including while an
// empty room is paused. A reconnect or unrelated command cannot refresh it.
function syncEndTurnDeadline(room, now = Date.now()) {
  const engine = room?.engine;
  if (!engine || room.settings?.endTurnRuleVersion !== 1) return;
  if (!isEndTurnReady(engine)) {
    // Defensive fallback if a future action leaves readiness without invoking
    // the normal turn timer lifecycle: never carry a ready-only deadline into
    // an unresolved action or a different turn.
    if (Number.isFinite(engine.endTurnReadyAt) && engine.turnExpiresAt === engine.endTurnReadyAt) {
      const seconds = Number(room.settings.turnTimer ?? 90);
      room.deadlines.delete('turn');
      engine.turnExpiresAt = null;
      if (!engine.gameOver && !engine.auction && !room.paused && seconds < 3600) {
        engine.turnExpiresAt = now + seconds * 1000;
        room.deadlines.set('turn', engine.turnExpiresAt);
      }
    }
    delete engine.endTurnReadyAt;
    delete engine.endTurnReadyFor;
    return;
  }
  const seat = engine.getCurrentPlayer().id;
  if (engine.endTurnReadyFor !== seat || !Number.isFinite(engine.endTurnReadyAt)) {
    engine.endTurnReadyFor = seat;
    engine.endTurnReadyAt = now + END_TURN_READY_MS;
  }
  engine.turnExpiresAt = engine.endTurnReadyAt;
  if (!room.paused) room.deadlines.set('turn', engine.endTurnReadyAt);
}

module.exports = { END_TURN_READY_MS, isEndTurnReady, syncEndTurnDeadline };
