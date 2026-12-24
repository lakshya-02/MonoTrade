class RollRequestGate {
  constructor(minimumIntervalMs = 600) {
    this.minimumIntervalMs = minimumIntervalMs;
    this.requests = new Map();
  }

  accept(roomCode, playerId, requestId, now = Date.now()) {
    const key = `${roomCode}:${playerId}`;
    const previous = this.requests.get(key);

    const seen = previous?.seen || (previous?.requestId ? [previous.requestId] : []);
    if (requestId && seen.includes(requestId)) {
      return { accepted: false, reason: 'This roll request was already processed.' };
    }

    if (previous && now - previous.acceptedAt < this.minimumIntervalMs) {
      return { accepted: false, reason: 'A roll is already being processed.', readyAt: previous.acceptedAt + this.minimumIntervalMs };
    }

    this.requests.set(key, { requestId: requestId || null, acceptedAt: now, seen: requestId ? [...seen, requestId].slice(-128) : seen });
    return { accepted: true, readyAt: now + this.minimumIntervalMs };
  }

  readyAt(roomCode, playerId) {
    const previous = this.requests.get(`${roomCode}:${playerId}`);
    return Number.isFinite(previous?.acceptedAt) ? previous.acceptedAt + this.minimumIntervalMs : null;
  }

  finishTurn(roomCode, playerId) {
    // A new turn may start immediately with reduced motion. Keep the last ID for retries.
    const previous = this.requests.get(`${roomCode}:${playerId}`);
    if (previous) previous.acceptedAt = -Infinity;
  }

  clear(roomCode, playerId) {
    this.requests.delete(`${roomCode}:${playerId}`);
  }
}

module.exports = { RollRequestGate };
