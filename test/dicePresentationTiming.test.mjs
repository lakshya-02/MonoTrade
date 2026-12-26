import test from 'node:test';
import assert from 'node:assert/strict';
import { ROLL_DURATION_MS, SECOND_DIE_DELAY_MS, diceImpactTimes } from '../src/utils/dicePresentationTiming.js';

test('dice sound contacts stay inside the visual presentation window', () => {
  const impacts = diceImpactTimes();
  assert.ok(impacts.every(({ at }) => at >= 0 && at <= (ROLL_DURATION_MS + SECOND_DIE_DELAY_MS) / 1000));
  assert.ok(impacts.some(({ at, main }) => main && at === ROLL_DURATION_MS / 1000));
  assert.ok(impacts.some(({ at, main }) => main && at === (ROLL_DURATION_MS + SECOND_DIE_DELAY_MS) / 1000));
  assert.deepEqual(diceImpactTimes(true), [{ at: 0, main: true }, { at: SECOND_DIE_DELAY_MS / 1000, main: true }]);
});
