const { createHash } = require('node:crypto');
const MUTATING_COMMANDS = new Set([
  'start-game', 'change-avatar', 'kick-player', 'vote-kick', 'update-lobby-settings',
  'roll-dice', 'buy-property', 'decline-property', 'place-bid', 'auction-bid',
  'pass-auction', 'auction-pass', 'build-house', 'sell-house', 'mortgage-property',
  'unmortgage-property', 'propose-trade', 'respond-trade', 'end-turn',
  'pay-jail-fee', 'use-jail-card', 'declare-bankruptcy'
]);
const MAX_COMMAND_SEQUENCE = 0x7fffffff;
const validSequence = n => Number.isSafeInteger(n) && n > 0 && n <= MAX_COMMAND_SEQUENCE;
// Stable JSON representation prevents property order from changing a retry.
// Exclude routing and receipt metadata; the room and sequence are checked separately.
function fingerprintCommandPayload(payload) {
  function canonical(value, depth = 0) {
    if (depth > 16) throw Error('Command payload nesting is too deep');
    if (Array.isArray(value)) return '[' + value.map(item => canonical(item, depth + 1)).join(',') + ']';
    if (value && typeof value === 'object') {
      return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key], depth + 1)).join(',') + '}';
    }
    return JSON.stringify(value) ?? 'null';
  }
  const { commandId, commandSeq, roomCode, ...body } = payload;
  return createHash('sha256').update(canonical(body)).digest('hex');
}
module.exports = { MUTATING_COMMANDS, MAX_COMMAND_SEQUENCE, validSequence, fingerprintCommandPayload };
