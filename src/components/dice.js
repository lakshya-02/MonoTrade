import { ROLL_DURATION_MS as ROLL_DURATION, SECOND_DIE_DELAY_MS as SECOND_DIE_DELAY } from '../utils/dicePresentationTiming.js';

let rollCallback = null;
let die1El = null;
let die2El = null;
let rollBtnEl = null;
let resultEl = null;
let availabilityEl = null;
let statusEl = null;
let styleInjected = false;
let rollGeneration = 0;
const activeDieAnimations = new Set();

export function cancelDiceAnimation() {
  rollGeneration += 1;
  for (const animation of activeDieAnimations) animation.cancel();
  activeDieAnimations.clear();
  const dice = [die1El, die2El];
  const wasRolling = dice.some(die => die?.dataset.pendingFace);
  for (const die of dice) {
    if (die?.dataset.pendingFace) settleDie(die, Number(die.dataset.pendingFace));
  }
  if (wasRolling && dice.every(die => die?.dataset.settledFace)) {
    renderResult(...dice.map(die => Number(die.dataset.settledFace)));
  }
}


const DOT_MAP = {
  1: ['mc'],
  2: ['tr', 'bl'],
  3: ['tr', 'mc', 'bl'],
  4: ['tl', 'tr', 'bl', 'br'],
  5: ['tl', 'tr', 'mc', 'bl', 'br'],
  6: ['tl', 'tr', 'ml', 'mr', 'bl', 'br'],
};

function injectStyles() {
  if (styleInjected) return;
  styleInjected = true;

  const style = document.createElement('style');
  style.textContent = `
    .dice-area {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      min-width: 190px;
      user-select: none;
    }

    .dice-row {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 20px;
      min-height: 70px;
    }

    .die-perspective {
      /* One material for every face, whether it is rolling or settled. */
      --die-face-fill: radial-gradient(ellipse at 26% 18%, #fffefa 0%, #f7f3e9 62%, #dedbd0 100%);
      --die-rim: #c9c5b8;
      --die-pip: #15313a;
      --die-pip-shadow: inset 0 1px 1px #071c22, 0 1px 0 #ffffffbd;
      width: 60px;
      height: 60px;
      perspective: 600px;
      filter: none;
    }

    .die-cube {
      position: relative;
      width: 60px;
      height: 60px;
      transform-style: flat;
    }

    .die-cube[data-pending-face] {
      will-change: transform;
    }

    .die-face {
      position: absolute;
      width: 60px;
      height: 60px;
      box-sizing: border-box;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      grid-template-rows: repeat(3, 1fr);
      padding: 8px;
      border: 1px solid var(--die-rim);
      border-radius: 8px;
      background: var(--die-face-fill);
      box-shadow: inset 0 1px 2px #fff, inset 0 -1px 2px #bbb7aa;
      -webkit-backface-visibility: hidden;
      backface-visibility: hidden;
    }

    /* A single visible physical face throughout the toss avoids Safari's
       nested 3D compositor collapsing the cube to a flat sliver. The bevel,
       pips and material remain identical while the visible face changes. */
    .die-cube .die-face:not(.display-face) { display: none; }
    .die-cube .die-face.display-face { display: grid; }

    .die-dot {
      display: none;
      width: 10px;
      height: 10px;
      align-self: center;
      justify-self: center;
      border-radius: 50%;
      background: var(--die-pip);
      box-shadow: var(--die-pip-shadow);
    }

    .die-dot.visible { display: block; }
    .die-dot.pos-tl { grid-area: 1 / 1; }
    .die-dot.pos-tc { grid-area: 1 / 2; }
    .die-dot.pos-tr { grid-area: 1 / 3; }
    .die-dot.pos-ml { grid-area: 2 / 1; }
    .die-dot.pos-mc { grid-area: 2 / 2; }
    .die-dot.pos-mr { grid-area: 2 / 3; }
    .die-dot.pos-bl { grid-area: 3 / 1; }
    .die-dot.pos-bc { grid-area: 3 / 2; }
    .die-dot.pos-br { grid-area: 3 / 3; }

    .dice-result {
      min-height: 22px;
      color: #e7e5ef;
      font-size: 14px;
      font-weight: 700;
      text-align: center;
    }

    .dice-result .doubles {
      margin-left: 8px;
      color: #f3c969;
    }

    .dice-roll-btn {
      min-width: 142px;
      min-height: 44px;
      padding: 0 22px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 10px;
      background: #7467e8;
      color: #fff;
      box-shadow: 0 8px 20px rgba(58, 49, 144, 0.3);
      font: 750 15px/1 'Inter', 'Segoe UI', sans-serif;
      cursor: pointer;
      transition: transform 160ms ease, background-color 160ms ease, box-shadow 160ms ease;
    }

    .dice-roll-btn:hover:not(:disabled) {
      background: #8578f1;
      box-shadow: 0 10px 24px rgba(58, 49, 144, 0.38);
      transform: translateY(-1px);
    }

    .dice-roll-btn:active:not(:disabled) { transform: translateY(0); }
    .dice-roll-btn:focus-visible {
      outline: 3px solid rgba(92, 196, 255, 0.45);
      outline-offset: 3px;
    }

    .dice-roll-btn:disabled {
      border-color: rgba(255, 255, 255, 0.06);
      background: #242332;
      color: #77758a;
      box-shadow: none;
      cursor: not-allowed;
    }

    .dice-availability {
      max-width: 230px;
      min-height: 16px;
      color: #8f8da0;
      font-size: 11px;
      line-height: 1.35;
      text-align: center;
    }

    .dice-status-sr {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    @media (prefers-reduced-motion: reduce) {
      .dice-roll-btn { transition: none; }
    }
  `;
  document.head.appendChild(style);
}

function createFace(value) {
  const face = document.createElement('div');
  face.className = 'die-face';
  face.dataset.val = String(value);

  ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'].forEach((position) => {
    const dot = document.createElement('span');
    dot.className = `die-dot pos-${position}`;
    if (DOT_MAP[value].includes(position)) dot.classList.add('visible');
    face.appendChild(dot);
  });

  return face;
}

function paintDieFace(element, value, settled) {
  for (const face of element.querySelectorAll('.die-face')) {
    const active = face.dataset.val === String(value);
    face.classList.toggle('display-face', active);
    face.classList.toggle('settled-face', active && settled);
    // Animation pips are illustrative, not a result announced to AT.
    face.setAttribute('aria-hidden', String(!active || !settled));
  }
}

function settleDie(element, value) {
  element.style.transform = 'none';
  element.dataset.settledFace = String(value);
  delete element.dataset.pendingFace;
  paintDieFace(element, value, true);
  const wrapper = element.parentElement;
  wrapper.setAttribute('aria-label', `${wrapper.dataset.dieLabel}: ${value}`);
}

function createSingleDie(label) {
  const wrapper = document.createElement('div');
  wrapper.className = 'die-perspective';
  wrapper.setAttribute('role', 'img');
  wrapper.dataset.dieLabel = label;

  const cube = document.createElement('div');
  cube.className = 'die-cube';
  cube.style.transform = 'none';
  for (let value = 1; value <= 6; value += 1) {
    cube.appendChild(createFace(value));
  }

  wrapper.appendChild(cube);
  settleDie(cube, 1);
  return { wrapper, cube };
}

export function createDiceRow() {
  injectStyles();
  const row = document.createElement('div');
  row.className = 'dice-row';
  const firstDie = createSingleDie('First die');
  const secondDie = createSingleDie('Second die');
  row.append(firstDie.wrapper, secondDie.wrapper);

  return { row, firstDie, secondDie };
}

export function createDice(container) {
  cancelDiceAnimation();

  const area = document.createElement('div');
  area.className = 'dice-area';

  const { row, firstDie, secondDie } = createDiceRow();
  die1El = firstDie.cube;
  die2El = secondDie.cube;

  resultEl = document.createElement('div');
  resultEl.className = 'dice-result';
  resultEl.setAttribute('aria-live', 'polite');

  rollBtnEl = document.createElement('button');
  rollBtnEl.type = 'button';
  rollBtnEl.className = 'dice-roll-btn';
  rollBtnEl.textContent = 'Roll';
  rollBtnEl.setAttribute('aria-describedby', 'dice-availability');
  rollBtnEl.addEventListener('click', () => {
    if (!rollBtnEl.disabled && rollCallback) rollCallback();
  });

  availabilityEl = document.createElement('div');
  availabilityEl.id = 'dice-availability';
  availabilityEl.className = 'dice-availability';

  statusEl = document.createElement('div');
  statusEl.className = 'dice-status-sr';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'assertive');

  area.append(row, resultEl, rollBtnEl, availabilityEl, statusEl);
  container.appendChild(area);
  return area;
}

function renderResult(v1, v2) {
  if (!resultEl) return;
  const total = v1 + v2;
  resultEl.replaceChildren();
  const value = document.createElement('strong');
  value.className = 'dice-total';
  value.textContent = total;
  resultEl.append('Total: ', value);

  if (v1 === v2) {
    const doubles = document.createElement('span');
    doubles.className = 'doubles';
    doubles.textContent = 'Doubles';
    resultEl.appendChild(doubles);
  }

  if (statusEl) {
    statusEl.textContent = `Dice result: ${v1} and ${v2}, total ${total}${v1 === v2 ? ', doubles' : ''}.`;
  }
}

// A lightweight 2.5D toss. Safari can flatten/intersect CSS 3D faces, so
// only one rounded, shaded face is painted throughout the roll. The compositor
// moves the same visible die using transforms only; four discrete face changes
// suggest turnover without any per-frame JS or fake authoritative result.
const FACE_PHASES = [.15, .32, .49, .68]; // Reveal the result just before first contact.
function rollTransform(x, lift, angle, sx = 1, sy = sx) {
  return `translate3d(${x}px, ${-lift}px, 0px) rotateZ(${angle}deg) scale(${sx}, ${sy})`;
}

function animateDie(element, value, delay, reverse = false, generation) {
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion || typeof element.animate !== 'function') {
    settleDie(element, value);
    return Promise.resolve();
  }

  const previous = Number(element.dataset.settledFace || 1);
  const direction = reverse ? -1 : 1;
  element.style.transform = rollTransform(0, 0, 0);
  element.dataset.pendingFace = String(value);
  delete element.dataset.settledFace;
  paintDieFace(element, previous, false);

  const animation = element.animate(
    [
      { transform: rollTransform(0, 0, 0), offset: 0, easing: 'cubic-bezier(.2,.7,.3,1)' },
      { transform: rollTransform(4*direction, 19, 110*direction, .92, .96), offset: .23, easing: 'linear' },
      { transform: rollTransform(-3*direction, 10, 235*direction, .96, .87), offset: .49, easing: 'cubic-bezier(.25,.45,.5,1)' },
      { transform: rollTransform(0, 0, 328*direction, 1.01, .94), offset: .73, easing: 'ease-out' },
      { transform: rollTransform(0, 4, 353*direction, 1), offset: .86, easing: 'ease-in' },
      { transform: rollTransform(0, 0, 360*direction), offset: 1 },
    ],
    { duration: ROLL_DURATION, delay, fill: 'both' },
  );

  const stepValues = [1, 3, 5, 2, 4, 6].filter(v => v !== previous);
  if (reverse) stepValues.reverse();
  const offsets = FACE_PHASES.map(phase => Math.round(phase * ROLL_DURATION));
  const faceTimers = offsets.map((offset, index) => setTimeout(() => {
    if (generation !== rollGeneration || !element.dataset.pendingFace) return;
    const face = index === offsets.length - 1 ? value : stepValues[index];
    paintDieFace(element, face, false);
  }, delay + offset));

  activeDieAnimations.add(animation);
  let timeout;
  return Promise.race([
    animation.finished.catch(() => undefined),
    new Promise((resolve) => { timeout = setTimeout(resolve, ROLL_DURATION + delay + 80); }),
  ]).finally(() => {
    clearTimeout(timeout);
    faceTimers.forEach(clearTimeout);
    activeDieAnimations.delete(animation);
    // Paint the authoritative face before removing the completed effect,
    // avoiding a transient previous-value frame on compositor fallback.
    if (generation === rollGeneration) settleDie(element, value);
    animation.cancel();
  });
}

export async function rollDice(v1, v2) {
  const first = Number(v1);
  const second = Number(v2);
  const result = {
    v1: first,
    v2: second,
    total: first + second,
    isDoubles: first === second,
  };

  cancelDiceAnimation();
  const generation = rollGeneration;
  if (!die1El || !die2El) return result;
  if (resultEl) resultEl.textContent = '';
  if (statusEl) statusEl.textContent = 'Dice rolling.';

  await Promise.all([
    animateDie(die1El, first, 0, false, generation),
    animateDie(die2El, second, SECOND_DIE_DELAY, true, generation),
  ]);
  if (generation === rollGeneration) renderResult(first, second);
  return result;
}

export function showDiceResult(v1, v2) {
  cancelDiceAnimation();
  if (!die1El || !die2El) return;
  settleDie(die1El, v1);
  settleDie(die2El, v2);
  renderResult(Number(v1), Number(v2));
}

export function setRollCallback(callback) {
  rollCallback = callback;
}

export function setRollButtonState({ enabled, pending = false, reason = '', label, hidden = false } = {}) {
  if (!rollBtnEl) return;
  rollBtnEl.classList.toggle('hidden', hidden);
  rollBtnEl.disabled = !enabled || pending;
  rollBtnEl.textContent = label || (pending ? 'Rolling...' : 'Roll');
  rollBtnEl.setAttribute('aria-busy', pending ? 'true' : 'false');
  rollBtnEl.title = reason || '';
  if (availabilityEl) availabilityEl.textContent = reason;
}

export function enableRollButton(enabled) {
  setRollButtonState({ enabled });
}

export function setDiceStatus(message) {
  if (statusEl) statusEl.textContent = message || '';
}
