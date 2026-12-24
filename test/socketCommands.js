// Exercise the same explicit command identity contract as the browser.
const { io } = require('socket.io-client');
const { randomUUID } = require('node:crypto');
const { MUTATING_COMMANDS } = require('../server/commandProtocol');

function commandSocket(...args) {
  const socket = io(...args);
  const emit = socket.emit.bind(socket);
  const sequences = new Map();
  let room = '';
  let sequence = 0;
  for (const event of ['room-created','room-joined','game-started']) {
    socket.on(event, data => {
      if (!data?.roomCode) return;
      room = data.roomCode;
      sequence = Math.max(sequences.get(room) || 0, data.lastCommandSequence || 0);
    });
  }
  // Tests may send exact protocol payloads without the helper for rejection tests.
  socket.emitRaw = emit;
  socket.emit = function(event, data, ...rest) {
    if (!MUTATING_COMMANDS.has(event)) return emit(event, data, ...rest);
    if (data != null && (typeof data !== 'object' || Array.isArray(data))) return emit(event,data,...rest);
    const body = {...(data || {})};
    body.commandId ||= randomUUID();
    const existing = sequences.get(room + ':' + body.commandId);
    body.commandSeq ??= existing ?? ++sequence;
    sequence = Math.max(sequence, body.commandSeq);
    sequences.set(room, sequence);
    sequences.set(room + ':' + body.commandId, body.commandSeq);
    return emit(event, body, ...rest);
  };
  return socket;
}
module.exports = { commandSocket };
