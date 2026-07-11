// ─── Trade Modal ────────────────────────────────────────────────────────────
// Two-mode trade system:
//   1. showTradeModal()    – initiator picks a target then configures the offer
//   2. showTradeProposal() – receiver sees the offer and accepts / declines
// ─────────────────────────────────────────────────────────────────────────────

import { getSocket } from '../main.js';
import { getPlayerAvatar, getPlayerColor, getTokenSvg } from '../utils/playerIdentity.js';

/* ── state ─────────────────────────────────────────────────────────────────── */
let overlay = null;
let countdownTimer = null;

/* ── style injection ───────────────────────────────────────────────────────── */
function injectStyles() {
  if (document.getElementById('trade-modal-styles')) return;
  const s = document.createElement('style');
  s.id = 'trade-modal-styles';
  s.textContent = `
    /* ── overlay ────────────────────────────────────────────────────────── */
    .trade-overlay {
      position: fixed; inset: 0;
      background: rgba(0,0,0,0.72);
      backdrop-filter: blur(4px);
      display: flex; align-items: center; justify-content: center;
      z-index: 10000;
      opacity: 0;
      transition: opacity 0.3s ease;
      font-family: 'Inter','Segoe UI',system-ui,sans-serif;
    }
    .trade-overlay.visible { opacity: 1; }

    /* ── card ────────────────────────────────────────────────────────────── */
    .trade-card {
      width: 94vw; max-width: 700px;
      max-height: 88vh;
      overflow-y: auto;
      background: rgba(13,11,20,0.92);
      backdrop-filter: blur(16px);
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 18px;
      box-shadow: 0 24px 64px rgba(0,0,0,0.55);
      padding: 0;
      transform: scale(0.9);
      transition: transform 0.35s cubic-bezier(.4,0,.2,1);
      scrollbar-width: thin;
      scrollbar-color: rgba(255,255,255,0.1) transparent;
    }
    .trade-overlay.visible .trade-card { transform: scale(1); }
    .trade-card::-webkit-scrollbar { width:5px }
    .trade-card::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.1);border-radius:3px }

    /* ── header ──────────────────────────────────────────────────────────── */
    .trade-header {
      padding: 22px 28px 16px;
      border-bottom: 1px solid rgba(255,255,255,0.06);
      display: flex; align-items: center; gap: 12px;
    }
    .trade-header-icon { font-size: 22px; }
    .trade-header h2 {
      margin:0; font-size: 18px; font-weight: 700;
      color: rgba(255,255,255,0.92);
    }
    .trade-close-btn {
      margin-left: auto;
      width: 32px; height: 32px; border-radius: 8px;
      border: 1px solid rgba(255,255,255,0.08);
      background: rgba(255,255,255,0.04);
      color: rgba(255,255,255,0.5);
      font-size: 16px; cursor: pointer;
      display: flex; align-items: center; justify-content: center;
      transition: background 0.15s, color 0.15s;
    }
    .trade-close-btn:hover {
      background: rgba(255,255,255,0.1);
      color: #fff;
    }

    /* ── body ────────────────────────────────────────────────────────────── */
    .trade-body { padding: 20px 28px 28px; }

    /* ── step 1 – player selection ───────────────────────────────────────── */
    .trade-player-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
      gap: 12px;
      margin-top: 14px;
    }
    .trade-player-card {
      display: flex; flex-direction: column; align-items: center; gap: 10px;
      padding: 18px 12px;
      border-radius: 14px;
      border: 1px solid rgba(255,255,255,0.07);
      background: rgba(255,255,255,0.03);
      cursor: pointer;
      transition: background 0.2s, border-color 0.2s, transform 0.15s, box-shadow 0.2s;
    }
    .trade-player-card:hover {
      background: rgba(255,255,255,0.07);
      border-color: rgba(255,255,255,0.15);
      transform: translateY(-2px);
      box-shadow: 0 6px 24px rgba(0,0,0,0.3);
    }
    .trade-player-avatar {
      width: 48px; height: 48px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      font-weight: 700; font-size: 18px; color: #0d0b14;
    }
    .trade-player-name {
      font-size: 13px; font-weight: 600;
      color: rgba(255,255,255,0.85);
      text-align: center;
    }
    .trade-player-balance {
      font-size: 11px;
      color: rgba(255,255,255,0.4);
    }

    /* ── step 2 – trade config ──────────────────────────────────────────── */
    .trade-config {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      gap: 0;
      margin-top: 16px;
    }
    .trade-side {
      display: flex; flex-direction: column;
    }
    .trade-side-title {
      font-size: 13px; font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      margin-bottom: 12px;
      padding-bottom: 8px;
      border-bottom: 2px solid;
    }
    .trade-side-title.offer {
      color: #4ECDC4;
      border-color: #4ECDC4;
    }
    .trade-side-title.request {
      color: #FFE66D;
      border-color: #FFE66D;
    }
    .trade-arrow {
      display: flex; align-items: center; justify-content: center;
      font-size: 28px; color: rgba(255,255,255,0.2);
      padding: 0 16px;
      user-select: none;
    }
    .trade-prop-list {
      display: flex; flex-direction: column; gap: 6px;
      max-height: 180px; overflow-y: auto;
      margin-bottom: 14px;
      scrollbar-width: thin;
      scrollbar-color: rgba(255,255,255,0.08) transparent;
    }
    .trade-prop-list::-webkit-scrollbar { width:4px }
    .trade-prop-list::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.08);border-radius:2px }
    .trade-prop-item {
      display: flex; align-items: center; gap: 8px;
      padding: 8px 10px; border-radius: 8px;
      background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.05);
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s;
    }
    .trade-prop-item:hover {
      background: rgba(255,255,255,0.06);
    }
    .trade-prop-item.selected {
      border-color: rgba(78,205,196,0.5);
      background: rgba(78,205,196,0.08);
    }
    .trade-prop-item input[type="checkbox"] {
      appearance: none; -webkit-appearance: none;
      width: 16px; height: 16px; border-radius: 4px;
      border: 1.5px solid rgba(255,255,255,0.2);
      background: transparent;
      cursor: pointer; flex-shrink: 0;
      display: flex; align-items: center; justify-content: center;
      transition: border-color 0.15s, background 0.15s;
    }
    .trade-prop-item input[type="checkbox"]:checked {
      border-color: #4ECDC4;
      background: #4ECDC4;
    }
    .trade-prop-item input[type="checkbox"]:checked::after {
      content: '✓'; font-size: 11px; color: #0d0b14; font-weight: 700;
    }
    .trade-prop-color {
      width: 6px; height: 28px; border-radius: 3px; flex-shrink: 0;
    }
    .trade-prop-name {
      font-size: 12px; color: rgba(255,255,255,0.8); font-weight: 500;
    }
    .trade-money-input-wrap {
      display: flex; align-items: center; gap: 6px;
    }
    .trade-money-prefix {
      font-size: 16px; font-weight: 700; color: rgba(255,255,255,0.4);
    }
    .trade-money-input {
      width: 100%; height: 38px; padding: 0 14px;
      border-radius: 10px;
      border: 1px solid rgba(255,255,255,0.08);
      background: #1a1625;
      color: #fff; font-size: 14px; font-family: inherit;
      outline: none;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    .trade-money-input:focus {
      border-color: rgba(78,205,196,0.4);
      box-shadow: 0 0 0 3px rgba(78,205,196,0.1);
    }
    .trade-money-input::placeholder { color: rgba(255,255,255,0.2) }

    /* ── section label ──────────────────────────────────────────────────── */
    .trade-section-label {
      font-size: 11px; font-weight: 600;
      color: rgba(255,255,255,0.35);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 6px;
    }

    /* ── buttons ─────────────────────────────────────────────────────────── */
    .trade-actions {
      display: flex; gap: 10px; justify-content: flex-end;
      margin-top: 22px; padding-top: 18px;
      border-top: 1px solid rgba(255,255,255,0.06);
    }
    .trade-btn {
      padding: 10px 28px; border-radius: 10px;
      font-size: 13px; font-weight: 600; font-family: inherit;
      cursor: pointer; border: none;
      transition: transform 0.12s, box-shadow 0.2s, opacity 0.2s;
    }
    .trade-btn:active { transform: scale(0.96); }
    .trade-btn:disabled { opacity: 0.4; cursor: not-allowed; transform: none; }
    .trade-btn-cancel {
      background: rgba(255,255,255,0.06);
      color: rgba(255,255,255,0.65);
      border: 1px solid rgba(255,255,255,0.08);
    }
    .trade-btn-cancel:hover:not(:disabled) {
      background: rgba(255,255,255,0.1);
      color: #fff;
    }
    .trade-btn-send {
      background: #4ECDC4; color: #0d0b14;
      box-shadow: 0 4px 16px rgba(78,205,196,0.25);
    }
    .trade-btn-send:hover:not(:disabled) {
      box-shadow: 0 6px 24px rgba(78,205,196,0.4);
    }
    .trade-btn-accept {
      background: #4ECDC4; color: #0d0b14;
      box-shadow: 0 4px 16px rgba(78,205,196,0.25);
    }
    .trade-btn-accept:hover:not(:disabled) {
      box-shadow: 0 6px 24px rgba(78,205,196,0.4);
    }
    .trade-btn-decline {
      background: #FF6B6B; color: #fff;
      box-shadow: 0 4px 16px rgba(255,107,107,0.25);
    }
    .trade-btn-decline:hover:not(:disabled) {
      box-shadow: 0 6px 24px rgba(255,107,107,0.4);
    }

    /* ── proposal view ──────────────────────────────────────────────────── */
    .trade-proposal-from {
      display: flex; align-items: center; gap: 12px;
      margin-bottom: 18px;
      padding: 14px 16px; border-radius: 12px;
      background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.06);
    }
    .trade-proposal-avatar {
      width: 40px; height: 40px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      font-weight: 700; font-size: 16px; color: #0d0b14;
    }
    .trade-proposal-info {
      display: flex; flex-direction: column;
    }
    .trade-proposal-label {
      font-size: 11px; color: rgba(255,255,255,0.4);
      text-transform: uppercase; letter-spacing: 0.04em;
    }
    .trade-proposal-name {
      font-size: 15px; font-weight: 600; color: rgba(255,255,255,0.9);
    }

    /* ── countdown ──────────────────────────────────────────────────────── */
    .trade-countdown {
      display: flex; align-items: center; gap: 8px;
      margin-left: auto;
    }
    .trade-countdown-bar {
      width: 120px; height: 4px; border-radius: 2px;
      background: rgba(255,255,255,0.08);
      overflow: hidden;
    }
    .trade-countdown-fill {
      height: 100%; border-radius: 2px;
      background: #4ECDC4;
      transition: width 1s linear, background 0.3s;
    }
    .trade-countdown-fill.warn { background: #FFE66D; }
    .trade-countdown-fill.danger { background: #FF6B6B; }
    .trade-countdown-text {
      font-size: 12px; font-weight: 600; color: rgba(255,255,255,0.5);
      min-width: 28px; text-align: right;
    }

    /* ── display-only prop list (proposal view) ─────────────────────────── */
    .trade-prop-display {
      display: flex; flex-direction: column; gap: 6px;
      margin-bottom: 10px;
    }
    .trade-prop-display-item {
      display: flex; align-items: center; gap: 8px;
      padding: 8px 10px; border-radius: 8px;
      background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.05);
    }
    .trade-money-display {
      font-size: 18px; font-weight: 700;
      color: #4ECDC4; margin-top: 4px;
    }
    .trade-money-display.request-money {
      color: #FFE66D;
    }
    .trade-empty-text {
      font-size: 12px; color: rgba(255,255,255,0.25); font-style: italic;
      padding: 8px 0;
    }

    /* ── responsive ──────────────────────────────────────────────────────── */
    @media (max-width: 560px) {
      .trade-config {
        grid-template-columns: 1fr;
        gap: 16px;
      }
      .trade-arrow {
        transform: rotate(90deg);
        padding: 4px 0;
      }
    }
  `;
  document.head.appendChild(s);
}

/* ── destroy helper ────────────────────────────────────────────────────────── */
function closeModal() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  if (!overlay) return;
  overlay.classList.remove('visible');
  setTimeout(() => {
    overlay.remove();
    overlay = null;
  }, 320);
}

/* ── utility ───────────────────────────────────────────────────────────────── */
function playerInitial(name) {
  return name ? name.charAt(0).toUpperCase() : '?';
}

function buildPropertyItem(prop, selectable = false) {
  const item = document.createElement('div');
  item.className = 'trade-prop-item' + (selectable ? '' : ' trade-prop-display-item');
  item.dataset.propertyId = prop.id;

  if (selectable) {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.dataset.propertyId = prop.id;
    item.appendChild(cb);
    item.addEventListener('click', (e) => {
      if (e.target === cb) return;
      cb.checked = !cb.checked;
      item.classList.toggle('selected', cb.checked);
    });
    cb.addEventListener('change', () => {
      item.classList.toggle('selected', cb.checked);
    });
  }

  const colorBar = document.createElement('div');
  colorBar.className = 'trade-prop-color';
  colorBar.style.background = prop.color || '#888';
  item.appendChild(colorBar);

  const nameEl = document.createElement('span');
  nameEl.className = 'trade-prop-name';
  nameEl.textContent = prop.name;
  item.appendChild(nameEl);

  return item;
}

/* ══════════════════════════════════════════════════════════════════════════════
   INITIATOR MODAL
   ══════════════════════════════════════════════════════════════════════════ */

const GROUP_COLORS = {
  brown: '#8B4513', 'light-blue': '#87CEEB', lightblue: '#87CEEB', pink: '#FF69B4', orange: '#FF8C00',
  red: '#FF0000', yellow: '#FFD700', green: '#008000', blue: '#0000FF', 'dark-blue': '#0000FF',
  railroad: '#94a3b8', utility: '#94a3b8',
};

/**
 * Show the trade creation modal.
 * @param {object} currentPlayer – { id, name, color, money, properties:[] }
 * @param {object[]} players – all players
 * @param {object} gameState
 */
export function showTradeModal(currentPlayer, players, gameState) {
  injectStyles();
  if (overlay) closeModal();

  const otherPlayers = players.filter(
    (p) => p.id !== currentPlayer.id && !p.bankrupt
  );

  overlay = document.createElement('div');
  overlay.className = 'trade-overlay';
  overlay.id = 'trade-modal-overlay';

  const card = document.createElement('div');
  card.className = 'trade-card';
  overlay.appendChild(card);

  // Backdrop click closes
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal();
  });

  /* ── header ──────────────────────────────────────────────────────────── */
  const header = document.createElement('div');
  header.className = 'trade-header';
  header.innerHTML = `
    <span class="trade-header-icon">🤝</span>
    <h2>Propose a Trade</h2>
  `;
  const closeBtn = document.createElement('button');
  closeBtn.className = 'trade-close-btn';
  closeBtn.innerHTML = '✕';
  closeBtn.addEventListener('click', closeModal);
  header.appendChild(closeBtn);
  card.appendChild(header);

  const body = document.createElement('div');
  body.className = 'trade-body';
  card.appendChild(body);

  /* ── step 1 – select player ──────────────────────────────────────────── */
  renderStep1(body, otherPlayers, currentPlayer, gameState);

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('visible'));
}

function renderStep1(body, otherPlayers, currentPlayer, gameState) {
  body.innerHTML = '';

  const label = document.createElement('p');
  label.className = 'trade-section-label';
  label.textContent = 'Select a player to trade with';
  body.appendChild(label);

  const grid = document.createElement('div');
  grid.className = 'trade-player-grid';

  otherPlayers.forEach((p) => {
    const pc = document.createElement('div');
    pc.className = 'trade-player-card';
    pc.addEventListener('click', () => {
      renderStep2(body, currentPlayer, p, gameState);
    });

    const avatar = document.createElement('div');
    avatar.className = 'trade-player-avatar';
    avatar.innerHTML = getTokenSvg(
      getPlayerAvatar(p),
      getPlayerColor(p, 0),
      { label: `${p.name || 'Player'} token` },
    );

    const name = document.createElement('div');
    name.className = 'trade-player-name';
    name.textContent = p.name;

    const balance = document.createElement('div');
    balance.className = 'trade-player-balance';
    balance.textContent = `$${p.money != null ? p.money : '???'}`;

    pc.appendChild(avatar);
    pc.appendChild(name);
    pc.appendChild(balance);
    grid.appendChild(pc);
  });

  body.appendChild(grid);
}

function renderStep2(body, currentPlayer, target, gameState) {
  body.innerHTML = '';

  // Back link
  const backBtn = document.createElement('button');
  backBtn.className = 'trade-btn trade-btn-cancel';
  backBtn.style.marginBottom = '14px';
  backBtn.style.padding = '6px 14px';
  backBtn.style.fontSize = '12px';
  backBtn.textContent = '← Back';
  backBtn.addEventListener('click', () => {
    const otherPlayers = (gameState.players || []).filter(
      (p) => p.id !== currentPlayer.id && !p.bankrupt
    );
    renderStep1(body, otherPlayers, currentPlayer, gameState);
  });
  body.appendChild(backBtn);

  // Trading with
  const tradingWith = document.createElement('div');
  tradingWith.className = 'trade-proposal-from';
  tradingWith.innerHTML = `
    <div class="trade-proposal-avatar" style="background:${target.color || '#888'}">${playerInitial(target.name)}</div>
    <div class="trade-proposal-info">
      <span class="trade-proposal-label">Trading with</span>
      <span class="trade-proposal-name">${target.name}</span>
    </div>
  `;
  body.appendChild(tradingWith);

  // Config layout
  const config = document.createElement('div');
  config.className = 'trade-config';

  // ── offer side (left) ───────────────────────────────────────────────
  const offerSide = document.createElement('div');
  offerSide.className = 'trade-side';

  const offerTitle = document.createElement('div');
  offerTitle.className = 'trade-side-title offer';
  offerTitle.textContent = 'You Offer';
  offerSide.appendChild(offerTitle);

  const offerLabel = document.createElement('div');
  offerLabel.className = 'trade-section-label';
  offerLabel.textContent = 'Properties';
  offerSide.appendChild(offerLabel);

  const offerList = document.createElement('div');
  offerList.className = 'trade-prop-list';
  offerList.id = 'trade-offer-props';

  const myProps = currentPlayer.properties || [];
  if (myProps.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'trade-empty-text';
    empty.textContent = 'No properties to offer';
    offerList.appendChild(empty);
  } else {
    myProps.forEach((propId) => {
      const b = gameState?.board?.find(x => x.position === propId);
      const propObj = {
        id: propId,
        name: b ? b.name : `Property ${propId}`,
        color: b ? (GROUP_COLORS[b.group] || '#888') : '#888'
      };
      offerList.appendChild(buildPropertyItem(propObj, true));
    });
  }
  offerSide.appendChild(offerList);

  const offerMoneyLabel = document.createElement('div');
  offerMoneyLabel.className = 'trade-section-label';
  offerMoneyLabel.textContent = 'Money';
  offerSide.appendChild(offerMoneyLabel);

  const offerMoneyWrap = document.createElement('div');
  offerMoneyWrap.className = 'trade-money-input-wrap';
  offerMoneyWrap.innerHTML = `<span class="trade-money-prefix">$</span>`;
  const offerMoneyInput = document.createElement('input');
  offerMoneyInput.type = 'number';
  offerMoneyInput.className = 'trade-money-input';
  offerMoneyInput.id = 'trade-offer-money';
  offerMoneyInput.placeholder = '0';
  offerMoneyInput.min = 0;
  offerMoneyInput.max = currentPlayer.money || 99999;
  offerMoneyWrap.appendChild(offerMoneyInput);
  offerSide.appendChild(offerMoneyWrap);

  // ── arrow ────────────────-------------------------------------------
  const arrow = document.createElement('div');
  arrow.className = 'trade-arrow';
  arrow.textContent = '⇄';

  // ── request side (right) ────────────────────────────────────────────
  const requestSide = document.createElement('div');
  requestSide.className = 'trade-side';

  const reqTitle = document.createElement('div');
  reqTitle.className = 'trade-side-title request';
  reqTitle.textContent = 'You Request';
  requestSide.appendChild(reqTitle);

  const reqLabel = document.createElement('div');
  reqLabel.className = 'trade-section-label';
  reqLabel.textContent = 'Properties';
  requestSide.appendChild(reqLabel);

  const reqList = document.createElement('div');
  reqList.className = 'trade-prop-list';
  reqList.id = 'trade-request-props';

  const theirProps = target.properties || [];
  if (theirProps.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'trade-empty-text';
    empty.textContent = 'No properties to request';
    reqList.appendChild(empty);
  } else {
    theirProps.forEach((propId) => {
      const b = gameState?.board?.find(x => x.position === propId);
      const propObj = {
        id: propId,
        name: b ? b.name : `Property ${propId}`,
        color: b ? (GROUP_COLORS[b.group] || '#888') : '#888'
      };
      reqList.appendChild(buildPropertyItem(propObj, true));
    });
  }
  requestSide.appendChild(reqList);

  const reqMoneyLabel = document.createElement('div');
  reqMoneyLabel.className = 'trade-section-label';
  reqMoneyLabel.textContent = 'Money';
  requestSide.appendChild(reqMoneyLabel);

  const reqMoneyWrap = document.createElement('div');
  reqMoneyWrap.className = 'trade-money-input-wrap';
  reqMoneyWrap.innerHTML = `<span class="trade-money-prefix">$</span>`;
  const reqMoneyInput = document.createElement('input');
  reqMoneyInput.type = 'number';
  reqMoneyInput.className = 'trade-money-input';
  reqMoneyInput.id = 'trade-request-money';
  reqMoneyInput.placeholder = '0';
  reqMoneyInput.min = 0;
  reqMoneyInput.max = target.money || 99999;
  reqMoneyWrap.appendChild(reqMoneyInput);
  requestSide.appendChild(reqMoneyWrap);

  config.appendChild(offerSide);
  config.appendChild(arrow);
  config.appendChild(requestSide);
  body.appendChild(config);

  // ── action buttons ──────────────────────────────────────────────────
  const actions = document.createElement('div');
  actions.className = 'trade-actions';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'trade-btn trade-btn-cancel';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', closeModal);

  const sendBtn = document.createElement('button');
  sendBtn.className = 'trade-btn trade-btn-send';
  sendBtn.id = 'trade-send-btn';
  sendBtn.textContent = 'Send Trade';
  sendBtn.addEventListener('click', () => {
    const selectedOfferProps = [...offerList.querySelectorAll('input[type="checkbox"]:checked')]
      .map((cb) => parseInt(cb.dataset.propertyId, 10));
    const selectedReqProps = [...reqList.querySelectorAll('input[type="checkbox"]:checked')]
      .map((cb) => parseInt(cb.dataset.propertyId, 10));
    const offerMoney = parseInt(offerMoneyInput.value, 10) || 0;
    const reqMoney = parseInt(reqMoneyInput.value, 10) || 0;

    if (
      selectedOfferProps.length === 0 &&
      selectedReqProps.length === 0 &&
      offerMoney === 0 &&
      reqMoney === 0
    ) {
      // nothing selected – flash the button
      sendBtn.style.animation = 'none';
      sendBtn.offsetHeight; // reflow
      sendBtn.style.animation = '';
      return;
    }

    const socket = getSocket();
    if (socket) {
      socket.emit('propose-trade', {
        toPlayerId: target.id,
        offer: { properties: selectedOfferProps, money: offerMoney },
        request: { properties: selectedReqProps, money: reqMoney },
      });
    }
    closeModal();
  });

  actions.appendChild(cancelBtn);
  actions.appendChild(sendBtn);
  body.appendChild(actions);
}

/* ══════════════════════════════════════════════════════════════════════════════
   RECEIVER / PROPOSAL MODAL
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * Show an incoming trade proposal to the receiver.
 * @param {object} trade – { tradeId, offer:{ properties:[], money }, request:{ properties:[], money } }
 * @param {object} fromPlayer – { id, name, color }
 * @param {object} gameState
 */
export function showTradeProposal(trade, fromPlayer, gameState) {
  injectStyles();
  if (overlay) closeModal();

  overlay = document.createElement('div');
  overlay.className = 'trade-overlay';
  overlay.id = 'trade-proposal-overlay';

  const card = document.createElement('div');
  card.className = 'trade-card';
  overlay.appendChild(card);

  /* ── header ──────────────────────────────────────────────────────────── */
  const header = document.createElement('div');
  header.className = 'trade-header';
  header.innerHTML = `
    <span class="trade-header-icon">📨</span>
    <h2>Incoming Trade</h2>
  `;
  card.appendChild(header);

  const body = document.createElement('div');
  body.className = 'trade-body';
  card.appendChild(body);

  /* ── from player + countdown ─────────────────────────────────────────── */
  let timeLeft = 30;
  const fromRow = document.createElement('div');
  fromRow.className = 'trade-proposal-from';
  fromRow.innerHTML = `
    <div class="trade-proposal-avatar" style="background:${fromPlayer.color || '#888'}">${playerInitial(fromPlayer.name)}</div>
    <div class="trade-proposal-info">
      <span class="trade-proposal-label">Trade from</span>
      <span class="trade-proposal-name">${fromPlayer.name}</span>
    </div>
    <div class="trade-countdown">
      <div class="trade-countdown-bar">
        <div class="trade-countdown-fill" id="trade-countdown-fill" style="width:100%"></div>
      </div>
      <span class="trade-countdown-text" id="trade-countdown-text">${timeLeft}s</span>
    </div>
  `;
  body.appendChild(fromRow);

  // Start countdown
  const fillEl = () => document.getElementById('trade-countdown-fill');
  const textEl = () => document.getElementById('trade-countdown-text');
  countdownTimer = setInterval(() => {
    timeLeft--;
    const pct = (timeLeft / 30) * 100;
    const fe = fillEl();
    const te = textEl();
    if (fe) {
      fe.style.width = pct + '%';
      fe.className = 'trade-countdown-fill' +
        (timeLeft <= 10 ? (timeLeft <= 5 ? ' danger' : ' warn') : '');
    }
    if (te) te.textContent = timeLeft + 's';
    if (timeLeft <= 0) {
      // Auto-decline
      const socket = getSocket();
      if (socket) {
        socket.emit('respond-trade', { tradeId: trade.tradeId, accepted: false });
      }
      closeModal();
    }
  }, 1000);

  /* ── trade details ───────────────────────────────────────────────────── */
  const config = document.createElement('div');
  config.className = 'trade-config';

  // Offer side (what they give)
  const offerSide = document.createElement('div');
  offerSide.className = 'trade-side';
  const offerTitle = document.createElement('div');
  offerTitle.className = 'trade-side-title offer';
  offerTitle.textContent = 'They Offer';
  offerSide.appendChild(offerTitle);

  const offerPropsContainer = document.createElement('div');
  offerPropsContainer.className = 'trade-prop-display';
  if (trade.offer && trade.offer.properties && trade.offer.properties.length > 0) {
    trade.offer.properties.forEach((propId) => {
      const b = gameState?.board?.find(x => x.position === parseInt(propId, 10));
      const propObj = {
        id: propId,
        name: b ? b.name : `Property ${propId}`,
        color: b ? (GROUP_COLORS[b.group] || '#888') : '#888'
      };
      offerPropsContainer.appendChild(buildPropertyItem(propObj, false));
    });
  } else {
    const empty = document.createElement('div');
    empty.className = 'trade-empty-text';
    empty.textContent = 'No properties';
    offerPropsContainer.appendChild(empty);
  }
  offerSide.appendChild(offerPropsContainer);

  if (trade.offer && trade.offer.money > 0) {
    const moneyDisplay = document.createElement('div');
    moneyDisplay.className = 'trade-money-display';
    moneyDisplay.textContent = `+$${trade.offer.money.toLocaleString()}`;
    offerSide.appendChild(moneyDisplay);
  }

  // Arrow
  const arrow = document.createElement('div');
  arrow.className = 'trade-arrow';
  arrow.textContent = '⇄';

  // Request side (what they want)
  const reqSide = document.createElement('div');
  reqSide.className = 'trade-side';
  const reqTitle = document.createElement('div');
  reqTitle.className = 'trade-side-title request';
  reqTitle.textContent = 'They Want';
  reqSide.appendChild(reqTitle);

  const reqPropsContainer = document.createElement('div');
  reqPropsContainer.className = 'trade-prop-display';
  if (trade.request && trade.request.properties && trade.request.properties.length > 0) {
    trade.request.properties.forEach((propId) => {
      const b = gameState?.board?.find(x => x.position === parseInt(propId, 10));
      const propObj = {
        id: propId,
        name: b ? b.name : `Property ${propId}`,
        color: b ? (GROUP_COLORS[b.group] || '#888') : '#888'
      };
      reqPropsContainer.appendChild(buildPropertyItem(propObj, false));
    });
  } else {
    const empty = document.createElement('div');
    empty.className = 'trade-empty-text';
    empty.textContent = 'No properties';
    reqPropsContainer.appendChild(empty);
  }
  reqSide.appendChild(reqPropsContainer);

  if (trade.request && trade.request.money > 0) {
    const moneyDisplay = document.createElement('div');
    moneyDisplay.className = 'trade-money-display request-money';
    moneyDisplay.textContent = `$${trade.request.money.toLocaleString()}`;
    reqSide.appendChild(moneyDisplay);
  }

  config.appendChild(offerSide);
  config.appendChild(arrow);
  config.appendChild(reqSide);
  body.appendChild(config);

  /* ── action buttons ──────────────────────────────────────────────────── */
  const actions = document.createElement('div');
  actions.className = 'trade-actions';

  const declineBtn = document.createElement('button');
  declineBtn.className = 'trade-btn trade-btn-decline';
  declineBtn.id = 'trade-decline-btn';
  declineBtn.textContent = 'Decline';
  declineBtn.addEventListener('click', () => {
    const socket = getSocket();
    if (socket) {
      socket.emit('respond-trade', { tradeId: trade.tradeId, accepted: false });
    }
    closeModal();
  });

  const acceptBtn = document.createElement('button');
  acceptBtn.className = 'trade-btn trade-btn-accept';
  acceptBtn.id = 'trade-accept-btn';
  acceptBtn.textContent = 'Accept';
  acceptBtn.addEventListener('click', () => {
    const socket = getSocket();
    if (socket) {
      socket.emit('respond-trade', { tradeId: trade.tradeId, accepted: true });
    }
    closeModal();
  });

  actions.appendChild(declineBtn);
  actions.appendChild(acceptBtn);
  body.appendChild(actions);

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('visible'));
}

/**
 * Show a pending trade proposal modal on the proposer's client.
 * @param {object} trade
 * @param {object} targetPlayer
 * @param {object} gameState
 */
export function showPendingTradeProposal(trade, targetPlayer, gameState) {
  injectStyles();
  if (overlay) closeModal();

  overlay = document.createElement('div');
  overlay.className = 'trade-overlay';
  overlay.id = 'trade-pending-overlay';

  const card = document.createElement('div');
  card.className = 'trade-card';
  overlay.appendChild(card);

  /* ── header ──────────────────────────────────────────────────────────── */
  const header = document.createElement('div');
  header.className = 'trade-header';
  header.innerHTML = `
    <span class="trade-header-icon">🤝</span>
    <h2>Sent Trade Proposal</h2>
  `;
  card.appendChild(header);

  const body = document.createElement('div');
  body.className = 'trade-body';
  card.appendChild(body);

  /* ── target player + countdown ─────────────────────────────────────────── */
  let timeLeft = 30;
  const targetRow = document.createElement('div');
  targetRow.className = 'trade-proposal-from';
  targetRow.innerHTML = `
    <div class="trade-proposal-avatar" style="background:${targetPlayer.color || '#888'}">${playerInitial(targetPlayer.name)}</div>
    <div class="trade-proposal-info">
      <span class="trade-proposal-label">Sent to</span>
      <span class="trade-proposal-name">${targetPlayer.name}</span>
    </div>
    <div class="trade-countdown">
      <div class="trade-countdown-bar">
         <div class="trade-countdown-fill" id="trade-countdown-fill" style="width:100%"></div>
      </div>
      <span class="trade-countdown-text" id="trade-countdown-text">${timeLeft}s</span>
    </div>
  `;
  body.appendChild(targetRow);

  // Start countdown
  const fillEl = () => document.getElementById('trade-countdown-fill');
  const textEl = () => document.getElementById('trade-countdown-text');
  countdownTimer = setInterval(() => {
    timeLeft--;
    const pct = (timeLeft / 30) * 100;
    const fe = fillEl();
    const te = textEl();
    if (fe) {
      fe.style.width = pct + '%';
      fe.className = 'trade-countdown-fill' +
        (timeLeft <= 10 ? (timeLeft <= 5 ? ' danger' : ' warn') : '');
    }
    if (te) te.textContent = timeLeft + 's';
    if (timeLeft <= 0) {
      closeModal();
    }
  }, 1000);

  /* ── trade details ───────────────────────────────────────────────────── */
  const config = document.createElement('div');
  config.className = 'trade-config';

  // Offer side (what we give)
  const offerSide = document.createElement('div');
  offerSide.className = 'trade-side';
  const offerTitle = document.createElement('div');
  offerTitle.className = 'trade-side-title offer';
  offerTitle.textContent = 'You Offer';
  offerSide.appendChild(offerTitle);

  const offerPropsContainer = document.createElement('div');
  offerPropsContainer.className = 'trade-prop-display';
  if (trade.offer && trade.offer.properties && trade.offer.properties.length > 0) {
    trade.offer.properties.forEach((propId) => {
      const b = gameState?.board?.find(x => x.position === parseInt(propId, 10));
      const propObj = {
        id: propId,
        name: b ? b.name : `Property ${propId}`,
        color: b ? (GROUP_COLORS[b.group] || '#888') : '#888'
      };
      offerPropsContainer.appendChild(buildPropertyItem(propObj, false));
    });
  } else {
    const empty = document.createElement('div');
    empty.className = 'trade-empty-text';
    empty.textContent = 'No properties';
    offerPropsContainer.appendChild(empty);
  }
  offerSide.appendChild(offerPropsContainer);

  if (trade.offer && trade.offer.money > 0) {
    const moneyDisplay = document.createElement('div');
    moneyDisplay.className = 'trade-money-display';
    moneyDisplay.textContent = `+$${trade.offer.money.toLocaleString()}`;
    offerSide.appendChild(moneyDisplay);
  }

  // Arrow
  const arrow = document.createElement('div');
  arrow.className = 'trade-arrow';
  arrow.textContent = '⇄';

  // Request side (what we want)
  const reqSide = document.createElement('div');
  reqSide.className = 'trade-side';
  const reqTitle = document.createElement('div');
  reqTitle.className = 'trade-side-title request';
  reqTitle.textContent = 'You Request';
  reqSide.appendChild(reqTitle);

  const reqPropsContainer = document.createElement('div');
  reqPropsContainer.className = 'trade-prop-display';
  if (trade.request && trade.request.properties && trade.request.properties.length > 0) {
    trade.request.properties.forEach((propId) => {
      const b = gameState?.board?.find(x => x.position === parseInt(propId, 10));
      const propObj = {
        id: propId,
        name: b ? b.name : `Property ${propId}`,
        color: b ? (GROUP_COLORS[b.group] || '#888') : '#888'
      };
      reqPropsContainer.appendChild(buildPropertyItem(propObj, false));
    });
  } else {
    const empty = document.createElement('div');
    empty.className = 'trade-empty-text';
    empty.textContent = 'No properties';
    reqPropsContainer.appendChild(empty);
  }
  reqSide.appendChild(reqPropsContainer);

  if (trade.request && trade.request.money > 0) {
    const moneyDisplay = document.createElement('div');
    moneyDisplay.className = 'trade-money-display request-money';
    moneyDisplay.textContent = `$${trade.request.money.toLocaleString()}`;
    reqSide.appendChild(moneyDisplay);
  }

  config.appendChild(offerSide);
  config.appendChild(arrow);
  config.appendChild(reqSide);
  body.appendChild(config);

  /* ── action buttons ──────────────────────────────────────────────────── */
  const actions = document.createElement('div');
  actions.className = 'trade-actions';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'trade-btn trade-btn-decline';
  cancelBtn.id = 'trade-cancel-proposed-btn';
  cancelBtn.textContent = 'Cancel Proposed Trade';
  cancelBtn.style.width = '100%';
  cancelBtn.addEventListener('click', () => {
    const socket = getSocket();
    if (socket) {
      socket.emit('respond-trade', { tradeId: trade.tradeId, accepted: false });
    }
    closeModal();
  });

  actions.appendChild(cancelBtn);
  body.appendChild(actions);

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('visible'));
}

export { closeModal as closeTradeModal };
