export const DICE_FACE_ROTATIONS = Object.freeze({
  1: Object.freeze({ x: 0, y: 0, z: 0 }),
  2: Object.freeze({ x: 0, y: -90, z: 0 }),
  3: Object.freeze({ x: 90, y: 0, z: 0 }),
  4: Object.freeze({ x: -90, y: 0, z: 0 }),
  5: Object.freeze({ x: 0, y: 90, z: 0 }),
  6: Object.freeze({ x: 0, y: 180, z: 0 }),
});

export function getDiceFaceRotation(value) {
  const rotation = DICE_FACE_ROTATIONS[Number(value)];

  if (!rotation) {
    throw new RangeError(`Dice value must be between 1 and 6. Received: ${value}`);
  }

  return rotation;
}

export function toDiceTransform(value, extraTurns = {}) {
  const rotation = getDiceFaceRotation(value);
  const x = rotation.x + (extraTurns.x || 0) * 360;
  const y = rotation.y + (extraTurns.y || 0) * 360;
  const z = rotation.z + (extraTurns.z || 0) * 360;

  return `rotateX(${x}deg) rotateY(${y}deg) rotateZ(${z}deg)`;
}
