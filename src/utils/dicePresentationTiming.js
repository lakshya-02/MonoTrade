// Shared by the dice presentation and original tabletop sound effects.
export const ROLL_DURATION_MS = 500;
export const SECOND_DIE_DELAY_MS = 24;
export function diceImpactTimes(reducedMotion = false) {
  const duration = ROLL_DURATION_MS / 1000;
  const second = SECOND_DIE_DELAY_MS / 1000;
  if (reducedMotion) return [{ at: 0, main: true }, { at: second, main: true }];
  return [0, .2, .49, .73, .86, 1].flatMap(phase => [
    { at: phase * duration, main: phase === .73 || phase === 1 },
    { at: phase * duration + second, main: phase === .73 || phase === 1 },
  ]);
}
