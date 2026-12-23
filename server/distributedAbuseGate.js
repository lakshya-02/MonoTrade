const { createHash } = require('node:crypto');
const { isIP } = require('node:net');

// Bounded indices: no arbitrary room/player/header can create arbitrary Redis keys.
// Each hash collision shares a budget and may delay requests, but cannot increase capacity.
const slot = (value, count) => createHash('sha256').update(value).digest().readUInt32BE(0) % count;

function trustedSource(socket, env = process.env) {
  const handshakeAddress = socket.handshake?.address;
  const direct = typeof handshakeAddress === 'string' && isIP(handshakeAddress) ? handshakeAddress : socket.conn?.remoteAddress || '';
  // Only enable platform headers when actually deployed behind Vercel-managed ingress.
  // Do not accept comma-separated forwarding chains or arbitrary forwarded headers.
  const forwarded = env.VERCEL === '1' && ['production','preview'].includes(env.VERCEL_ENV) ? socket.handshake?.headers?.['x-vercel-forwarded-for'] : null;
  const ip = typeof forwarded === 'string' && isIP(forwarded) ? forwarded : direct;
  return typeof ip === 'string' && isIP(ip) ? ip : 'unknown';
}

// Redis TIME makes workers agree, and script checks every bucket before charging any.
// One key per bucket, with bounded per-category slot count and 2-minute idle lifetime.
const SCRIPT = [
  "local time = redis.call('TIME')",
  "local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)",
  "local values = {}",
  "for i = 1, #KEYS do",
  "  local arg = (i - 1) * 3",
  "  local capacity = tonumber(ARGV[arg+1])",
  "  local refill = tonumber(ARGV[arg+2])",
  "  local cost = tonumber(ARGV[arg+3])",
  "  local value = redis.call('HMGET', KEYS[i], 'tokens', 'updated')",
  "  local tokens = tonumber(value[1]) or capacity",
  "  local updated = tonumber(value[2]) or now",
  "  tokens = math.min(capacity, tokens + math.max(0, now - updated) * refill / 1000)",
  "  if tokens < cost then return 0 end",
  "  values[i] = tokens - cost",
  "end",
  "for i = 1, #KEYS do",
  "  redis.call('HSET', KEYS[i], 'tokens', values[i], 'updated', now)",
  "  redis.call('PEXPIRE', KEYS[i], 120000)",
  "end",
  "return 1"
].join('\n');

class DistributedAbuseGate {
  constructor(redis, namespace) {
    this.redis = redis;
    // Hash tag means multi-key scripts also work on clustered Redis.
    this.prefix = namespace + '{abuse}:';
  }
  bucket(category, value, slots, capacity, refill, cost) {
    return { key: this.prefix + category + ':' + (slots === 1 ? 0 : slot(value, slots)), capacity, refill, cost };
  }
  buckets(socket, action, seat) {
    const source = trustedSource(socket);
    // A syntactically plausible bearer token permits only a bounded probe,
    // never authorization or the verified reconnect reservation.
    if (action === 'reconnect-probe') return [
      this.bucket('reconnect-probe-global','',1,240,35,1),
      this.bucket('reconnect-probe-source',source,4096,80,10,1),
    ];
    if (action === 'reconnect-verified') {
      if (!seat) throw Error('Authenticated seat required for reconnect budget');
      return [
        this.bucket('reconnect-global','',1,160,25,1),
        this.bucket('reconnect-source',source,4096,80,10,1),
        this.bucket('reconnect-room',seat.roomCode,1024,15,3,1),
        this.bucket('reconnect-seat',seat.roomCode + ':' + seat.playerId,8192,3,0.5,1),
      ];
    }
    if (action === 'list-public-rooms') return [
      this.bucket('discovery-global','',1,240,60,1),
      this.bucket('discovery-source',source,4096,120,25,1),
    ];
    const admission = ['create-room','join-room','quick-play'].includes(action);
    if (admission || !seat) {
      // A campus NAT can accommodate a class joining in one burst. The global
      // category is separate, so admissions cannot exhaust active match actions.
      return [
        this.bucket('admission-global','',1,240,35,1),
        this.bucket('admission-source',source,4096,120,15,1),
      ];
    }
    const chat = action === 'send-chat';
    return [
      this.bucket('match-global','',1,1200,400,1),
      this.bucket('match-source',source,4096,400,80,1),
      this.bucket('room',seat.roomCode,1024,60,25,1),
      this.bucket(chat ? 'seat-chat' : 'seat-action',seat.roomCode + ':' + seat.playerId,8192,chat ? 6 : 24,chat ? 1 : 8,1),
    ];
  }
  async allow(socket, action, seat) {
    if (!this.redis) return true; // existing local worker gate still runs
    const buckets = this.buckets(socket, action, seat);
    const result = await this.redis.eval(SCRIPT, buckets.length, ...buckets.map(b => b.key),
      ...buckets.flatMap(b => [b.capacity,b.refill,b.cost]));
    return result === 1;
  }
}
module.exports = { DistributedAbuseGate, trustedSource, SCRIPT };
