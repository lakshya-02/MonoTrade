const { createHash, timingSafeEqual, createCipheriv, createDecipheriv } = require('node:crypto');

// Each bearer is 24 random bytes encoded as 32 base64url characters. Only
// its SHA-256 digest is used for authentication, including during a handoff.
function validToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{32}$/.test(token);
}

function tokenDigest(token) {
  return createHash('sha256').update(token).digest();
}

function matchesToken(digest, token) {
  return Buffer.isBuffer(digest) && digest.length === 32 && validToken(token)
    && timingSafeEqual(digest, tokenDigest(token));
}

// OpenSSL's RFC 3394 AES Key Wrap, including the standard §2.2.3.1 IV.
// This is only for re-delivery of random key material, never authentication.
const WRAP_IV = Buffer.alloc(8, 0xa6);
function wrapToken(token, key) {
  const cipher = createCipheriv('id-aes192-wrap', key, WRAP_IV);
  return Buffer.concat([cipher.update(Buffer.from(token, 'base64url')), cipher.final()]).toString('base64url');
}

function unwrapToken(wrapped, key) {
  const cipher = createDecipheriv('id-aes192-wrap', key, WRAP_IV);
  return Buffer.concat([cipher.update(Buffer.from(wrapped, 'base64url')), cipher.final()]).toString('base64url');
}

// A lost join reply may be requested again only with the previous bearer.
// Keep neither bearer in the room, even before the browser confirms receipt.
function makeHandoff(previous, replacement, expiresAt) {
  return {
    previous: tokenDigest(previous),
    wrapped: wrapToken(replacement, Buffer.from(previous, 'base64url')),
    expiresAt,
  };
}

// Older v8 snapshots contained strings. Upgrade them on read so the next
// successful room commit also migrates any in-progress reconnect handoff.
function upgradeCredentials(room, now = Date.now()) {
  for (const [id, handoff] of room.reconnectHandoffs || []) {
    if (handoff.expiresAt <= now) {
      room.reconnectHandoffs.delete(id);
    } else if (typeof handoff.previous === 'string') {
      const current = room.reconnectTokens?.get(id);
      if (validToken(handoff.previous) && validToken(current)) {
        room.reconnectHandoffs.set(id, makeHandoff(handoff.previous, current, handoff.expiresAt));
      } else {
        room.reconnectHandoffs.delete(id);
      }
    }
  }
  for (const [id, token] of room.reconnectTokens || []) {
    if (typeof token === 'string') room.reconnectTokens.set(id, tokenDigest(token));
  }
}

module.exports = { validToken, tokenDigest, matchesToken, makeHandoff, upgradeCredentials, wrapToken, unwrapToken };
