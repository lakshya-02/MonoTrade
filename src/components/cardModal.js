// ─── 3D Card Flip Modal Component ─────────────────────────────────────────────
// Renders a fully styled classic Monopoly Chance / Community Chest card
// with responsive 3D transitions and micro-animations.
// ─────────────────────────────────────────────────────────────────────────────

// No spritesheet import needed

let cardModalOverlay = null;

function injectStyles() {
  if (document.getElementById('card-modal-styles')) return;
  const s = document.createElement('style');
  s.id = 'card-modal-styles';
  s.textContent = `
    .card-modal-overlay {
      position: fixed;
      inset: 0;
      background: rgba(10, 12, 22, 0.85);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 999999;
      opacity: 0;
      transition: opacity 0.4s cubic-bezier(0.25, 1, 0.5, 1);
      font-family: 'Outfit', 'Inter', sans-serif;
    }
    .card-modal-overlay.visible {
      opacity: 1;
    }

    .card-3d-container {
      width: 280px;
      height: 400px;
      perspective: 1200px;
      cursor: pointer;
    }

    .card-inner {
      width: 100%;
      height: 100%;
      position: relative;
      transform-style: preserve-3d;
      transition: transform 0.8s cubic-bezier(0.34, 1.56, 0.64, 1);
      box-shadow: 0 20px 50px rgba(0,0,0,0.6);
      border-radius: 16px;
    }
    .card-inner.flipped {
      transform: rotateY(180deg);
    }

    .card-face {
      position: absolute;
      width: 100%;
      height: 100%;
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
      border-radius: 16px;
      border: 2px solid rgba(255,255,255,0.12);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-sizing: border-box;
    }

    /* Face Down Card Design (Card Back) */
    .card-back {
      border-radius: 16px;
      width: 100%;
      height: 100%;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      position: relative;
    }

    .card-back.chance {
      background: linear-gradient(135deg, #ea580c 0%, #f97316 100%);
      border-color: rgba(249, 115, 22, 0.4);
      box-shadow: 0 0 30px rgba(249, 115, 22, 0.25);
    }

    .card-back.community-chest {
      background: linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%);
      border-color: rgba(59, 130, 246, 0.4);
      box-shadow: 0 0 30px rgba(59, 130, 246, 0.25);
    }

    /* Face Up Card Design (Card Front) */
    .card-front {
      background: #faf9f6; /* Premium off-white matte */
      color: #0d0b14;
      transform: rotateY(180deg);
      border: 6px solid #fff;
    }

    .card-front-header {
      padding: 18px;
      text-align: center;
      color: #fff;
      font-weight: 800;
      text-transform: uppercase;
      font-size: 16px;
      letter-spacing: 1.5px;
      box-shadow: inset 0 -2px 6px rgba(0,0,0,0.1);
      border-bottom: 2px solid #000;
    }

    .card-front-header.chance {
      background: linear-gradient(135deg, #f97316, #ea580c);
    }

    .card-front-header.community-chest {
      background: linear-gradient(135deg, #2563eb, #1d4ed8);
    }

    .card-front-body {
      flex: 1;
      padding: 24px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      position: relative;
    }

    .card-front-decor {
      font-size: 54px;
      margin-bottom: 16px;
      filter: grayscale(0.2);
    }

    .card-front-text {
      font-size: 15px;
      font-weight: 600;
      line-height: 1.5;
      color: #1e1b29;
      font-family: 'Inter', sans-serif;
    }

    .card-front-footer {
      font-size: 9px;
      font-weight: 700;
      color: rgba(0, 0, 0, 0.35);
      text-transform: uppercase;
      letter-spacing: 1px;
      padding: 14px;
      text-align: center;
      border-top: 1px dashed rgba(0, 0, 0, 0.1);
      width: 100%;
    }

    .card-dismiss-hint {
      position: absolute;
      bottom: -40px;
      left: 50%;
      transform: translateX(-50%);
      font-size: 12px;
      color: rgba(255,255,255,0.45);
      white-space: nowrap;
      font-weight: 500;
      letter-spacing: 1px;
      animation: pulseHint 1.2s ease-in-out infinite alternate;
    }

    @keyframes pulseHint {
      from { opacity: 0.4; }
      to   { opacity: 0.9; }
    }
    .card-modal-overlay {
      background: rgba(3, 6, 15, 0.78);
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
      padding: 16px;
      transition: opacity 0.2s ease;
    }
    .card-3d-container {
      width: min(300px, calc(100vw - 32px));
      height: auto;
      max-height: calc(100dvh - 32px);
      display: flex;
      flex-direction: column;
      align-items: stretch;
      justify-content: center;
      gap: 10px;
      cursor: default;
    }
    .card-3d-container .card-inner {
      height: min(380px, calc(100dvh - 92px));
      min-height: 280px;
      flex: 0 1 auto;
    }
    .card-inner,
    .card-face,
    .card-back {
      border-radius: 12px;
    }
    .card-3d-container .card-face,
    .card-3d-container .card-back {
      position: absolute;
      inset: 0;
    }
    .card-front-header {
      padding: 14px;
      font-size: 14px;
    }
    .card-front-body {
      padding: 18px;
      overflow: auto;
    }
    .card-front-decor {
      font-size: 38px;
      margin-bottom: 12px;
    }
    .card-dismiss-hint {
      position: static;
      transform: none;
      margin-top: 10px;
      width: 100%;
      height: 38px;
      border: 1px solid rgba(255,255,255,.14);
      border-radius: 8px;
      background: #38bdf8;
      color: #04111d;
      font: inherit;
      font-size: 13px;
      font-weight: 850;
      letter-spacing: 0;
      animation: none;
      cursor: pointer;
    }
    @media (prefers-reduced-motion: reduce) {
      .card-inner,
      .card-modal-overlay {
        transition: none;
      }
    }
  `;
  document.head.appendChild(s);
}

/**
 * Show card draw modal with a 3D flip animation.
 * @param {string} type – 'chance' or 'community-chest'
 * @param {string} text – descriptive text inside the card
 * @param {Function} [onCloseCallback] - callback on closing modal
 */
export function showCardDrawModal(type, text, onCloseCallback) {
  injectStyles();
  if (cardModalOverlay) {
    cardModalOverlay.remove();
  }

  const isChance = type === 'chance';
  const label = isChance ? 'Chance' : 'Community Chest';
  const displayGraphic = isChance
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9.5 9a3 3 0 1 1 4.8 2.4c-1.5 1.1-2.3 1.6-2.3 3.1"/><path d="M12 18h.01"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 9h16v11H4zM3 5h18v4H3zM12 5v15M7.5 5C5 2.5 9 1.5 12 5M16.5 5C19 2.5 15 1.5 12 5"/></svg>';
  const icon = isChance ? '❓' : '📦';
  const displayIcon = isChance ? '🎲' : '🎁';

  cardModalOverlay = document.createElement('div');
  cardModalOverlay.className = 'card-modal-overlay';

  const container = document.createElement('div');
  container.className = 'card-3d-container';

  const inner = document.createElement('div');
  inner.className = 'card-inner';

  // Face Down (Back)
  const back = document.createElement('div');
  back.className = `card-face card-back ${isChance ? 'chance' : 'community-chest'}`;
  back.innerHTML = isChance
    ? `<div style="font-size: 80px; font-weight: 950; color: #ffffff; text-shadow: 0 4px 10px rgba(0,0,0,0.3); font-family: 'Outfit', sans-serif;">?</div>`
    : `<div style="font-size: 80px; font-weight: 950; color: #ffffff; text-shadow: 0 4px 10px rgba(0,0,0,0.3); font-family: 'Outfit', sans-serif;">🎁</div>`;
  inner.appendChild(back);
  back.innerHTML = `<div class="card-back-symbol">${displayGraphic}</div>`;

  // Face Up (Front)
  const front = document.createElement('div');
  front.className = 'card-face card-front';
  front.innerHTML = `
    <div class="card-front-header ${isChance ? 'chance' : 'community-chest'}">${label}</div>
    <div class="card-front-body">
      <div class="card-front-decor">${displayGraphic}</div>
      <div class="card-front-text">"${text}"</div>
    </div>
    <div class="card-front-footer">Keep this card until needed</div>
  `;
  inner.appendChild(front);

  container.appendChild(inner);

  // Add click to dismiss hint
  const hint = document.createElement('button');
  hint.className = 'card-dismiss-hint';
  hint.type = 'button';
  hint.textContent = 'Continue';
  hint.textContent = '👆 Click card to close';
  hint.textContent = 'Continue';
  container.appendChild(hint);

  cardModalOverlay.appendChild(container);
  document.body.appendChild(cardModalOverlay);

  // Trigger smooth entry transitions
  requestAnimationFrame(() => {
    cardModalOverlay.classList.add('visible');
    
    // Reveal quickly after mounting while keeping the result readable.
    setTimeout(() => {
      inner.classList.add('flipped');
    }, 140);
  });

  // Wire dismiss handler
  const dismiss = () => {
    cardModalOverlay.classList.remove('visible');
    setTimeout(() => {
      cardModalOverlay.remove();
      cardModalOverlay = null;
      if (onCloseCallback) onCloseCallback();
    }, 200);
  };

  cardModalOverlay.setAttribute('role', 'dialog');
  cardModalOverlay.setAttribute('aria-modal', 'true');
  hint.addEventListener('click', dismiss);
  cardModalOverlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') dismiss();
  });
  hint.focus({ preventScroll: true });
}
