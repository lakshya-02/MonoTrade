class RollRequestGate {
  constructor(minimumIntervalMs = 600) {
    this.minimumIntervalMs = minimumIntervalMs;
    this.requests = new Map();
  }

  accept(roomCode, playerId, requestId, now = Date.now()) {
    const key = `${roomCode}:${playerId}`;
    const previous = this.requests.get(key);

    if (previous?.requestId && requestId && previous.requestId === requestId) {
      return { accepted: false, reason: 'This roll request was already processed.' };
    }

    if (previous && now - previous.acceptedAt < this.minimumIntervalMs) {
      return { accepted: false, reason: 'A roll is already being processed.' };
    }

    this.requests.set(key, { requestId: requestId || null, acceptedAt: now });
    return { accepted: true };
  }

  clear(roomCode, playerId) {
    this.requests.delete(`${roomCode}:${playerId}`);
  }
}

module.exports = { RollRequestGate };
