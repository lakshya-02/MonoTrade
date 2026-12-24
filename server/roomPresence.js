const { randomUUID } = require('node:crypto');

// One short-lived lease per runtime, not per arbitrary client input. A
// connected seat records its owner only after a successful room transaction.
// Legacy snapshots have no owner field and are deliberately not declared dead.
class RoomPresence {
  constructor(redis, prefix, sockets, leaseMs = 45000) {
    this.redis = redis;
    this.prefix = prefix + '{presence}:';
    this.workerId = randomUUID();
    this.sockets = sockets;
    this.leaseMs = leaseMs;
    this.lastRenew = 0;
    this.renewing = null;
    this.ensureLease().catch(() => console.error('Room presence unavailable'));
    if (redis) {
      const interval = setInterval(() => this.ensureLease().catch(() => console.error('Room presence unavailable')), 10000);
      interval.unref();
    }
  }

  async ensureLease() {
    if (!this.redis || (this.lastRenew && Date.now() - this.lastRenew < 10000)) return;
    if (this.renewing) return this.renewing;
    this.renewing = this.redis.set(this.prefix + this.workerId, '1', 'PX', this.leaseMs)
      .then(() => { this.lastRenew = Date.now(); })
      .finally(() => { this.renewing = null; });
    return this.renewing;
  }

  markConnected(room, socketId) {
    if (!this.redis || !socketId) return;
    const player = room?.players.find(p => p.socketId === socketId && p.connected !== false);
    if (player) player.connectionWorkerId = this.workerId;
  }

  async activeWorkers(players) {
    const workers = [...new Set(players.map(p => p.connectionWorkerId).filter(id => typeof id === 'string' &&
      /^[a-f0-9-]{36}$/.test(id) && id !== this.workerId))];
    if (!this.redis || workers.length === 0) return new Set();
    const values = await this.redis.mget(...workers.map(id => this.prefix + id));
    return new Set(workers.filter((id, i) => values[i] === '1'));
  }

  async expiredSeats(room) {
    if (!this.redis || !room) return [];
    const tracked = room.players.filter(p => p.connected && p.connectionWorkerId);
    const alive = await this.activeWorkers(tracked);
    // Missing Redis data due to an error throws above; never infer expiry on
    // unavailable Redis. Local membership is checked directly.
    return tracked.filter(player => player.connectionWorkerId === this.workerId
      ? !this.sockets.has(player.socketId) : !alive.has(player.connectionWorkerId));
  }

  async isConnected(player) {
    if (!player?.connected) return false;
    if (this.sockets.has(player.socketId)) return true;
    if (!this.redis || !player.connectionWorkerId || player.connectionWorkerId === this.workerId) return false;
    return (await this.activeWorkers([player])).has(player.connectionWorkerId);
  }
}

module.exports = { RoomPresence };
