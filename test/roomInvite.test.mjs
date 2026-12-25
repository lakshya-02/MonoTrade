import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRoomInvite } from '../src/utils/roomInvite.js';

const origin = 'https://monotrade-pink.vercel.app';

test('room invites preserve exact six-character code with case and outer whitespace normalization', () => {
  assert.equal(parseRoomInvite(' o9prb6 ', origin), 'O9PRB6');
  assert.equal(parseRoomInvite('O9PBR6', origin), 'O9PBR6');
  assert.equal(parseRoomInvite('09PRB6', origin), '09PRB6');
});
test('same-origin generated invite links and exact lobby hashes resolve to code', () => {
  for (const input of [origin + '/#lobby/o9prb6', '/#lobby/O9PRB6', '#lobby/O9PRB6']) {
    assert.equal(parseRoomInvite(input, origin), 'O9PRB6');
  }
});
test('malformed, foreign and ambiguous invitations are rejected rather than truncated', () => {
  for (const input of ['', 'ABCDE', 'ABCDEFG', 'ABC-123', 'A B C 1 2 3', 'O9PRB6!', 'https://other.example/#lobby/O9PRB6', 'https://user@monotrade-pink.vercel.app/#lobby/O9PRB6', origin + '/x#lobby/O9PRB6', origin + '/?x=1#lobby/O9PRB6', origin + '/#lobby/O9PRB6/extra', origin + '/#game/O9PRB6']) {
    assert.equal(parseRoomInvite(input, origin), null, input);
  }
});
