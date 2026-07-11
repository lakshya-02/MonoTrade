// ─── Auction Modal ──────────────────────────────────────────────────────────
// Real-time auction with quick-bid buttons, custom input, timer bar,
// player roster, and Socket.IO integration.
// ─────────────────────────────────────────────────────────────────────────────

import { getSocket } from '../main.js';

/* ── state ─────────────────────────────────────────────────────────────────── */
let overlay = null;
let timerInterval = null;
let currentBid = 0;
let hasPassed = false;

/* ── style injection ───────────────────────────────────────────────────────── */
function injectStyles() {
  if (document.getElementById('auction-modal-styles')) return;
  const s = document.createElement('style');
  s.id = 'auction-modal-styles';
  s.textContent = `
    /* ── overlay ────────────────────────────────────────────────────────── */
    .auction-overlay {
      position: fixed; inset: 0;
      background: rgba(0,0,0,0.72);
      backdrop-filter: blur(4px);
      display: flex; align-items: center; justify-content: center;
      z-index: 10000;
      opacity: 0;
      transition: opacity 0.3s ease;
      font-family: 'Inter','Segoe UI',system-ui,sans-serif;
    }
    .auction-overlay.visible { opacity: 1; }

    /* ── card ────────────────────────────────────────────────────────────── */
    .auction-card {
      width: 92vw; max-width: 480px;
      background: rgba(13,11,20,0.93);
      backdrop-filter: blur(16px);
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 18px;
      box-shadow: 0 24px 64px rgba(0,0,0,0.55);
      overflow: hidden;
      transform: scale(0.9);
      transition: transform 0.35s cubic-bezier(.4,0,.2,1);
    }
    .auction-overlay.visible .auction-card { transform: scale(1); }

    /* ── property banner ────────────────────────────────────────────────── */
    .auction-prop-banner {
      padding: 4px 0 0;
    }
    .auction-prop-color-bar {
      height: 8px; border-radius: 0;
    }
    .auction-prop-info {
      padding: 18px 24px 14px;
      text-align: center;
    }
    .auction-prop-name {
      font-size: 20px; font-weight: 700;
      color: #fff; margin: 0 0 4px;
    }
    .auction-prop-detail {
      font-size: 12px; color: rgba(255,255,255,0.4);
    }

    /* ── bid display ────────────────────────────────────────────────────── */
    .auction-bid-display {
      text-align: center;
      padding: 12px 24px 16px;
    }
    .auction-bid-label {
      font-size: 11px; font-weight: 600;
      color: rgba(255,255,255,0.35);
      text-transform: uppercase;
      letter-spacing: 0.06em;
      margin-bottom: 6px;
    }
    .auction-bid-amount {
      font-size: 42px; font-weight: 800;
      color: #4ECDC4;
      transition: transform 0.25s cubic-bezier(.4,0,.2,1), color 0.2s;
      display: inline-block;
    }
    .auction-bid-amount.pulse {
      transform: scale(1.15);
      color: #5ee0d6;
    }
    .auction-bidder-row {
      display: flex; align-items: center; justify-content: center;
      gap: 8px; margin-top: 8px;
    }
    .auction-bidder-avatar {
      width: 28px; height: 28px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      font-weight: 700; font-size: 12px; color: #0d0b14;
    }
    .auction-bidder-name {
      font-size: 13px; font-weight: 600;
      color: rgba(255,255,255,0.75);
    }

    /* ── timer ──────────────────────────────────────────────────────────── */
    .auction-timer-bar {
      height: 5px;
      background: rgba(255,255,255,0.06);
      margin: 0 24px;
      border-radius: 3px;
      overflow: hidden;
    }
    .auction-timer-fill {
      height: 100%;
      border-radius: 3px;
      background: #4ECDC4;
      transition: width 0.3s linear, background 0.4s;
    }
    .auction-timer-fill.warn { background: #FFE66D; }
    .auction-timer-fill.danger { background: #FF6B6B; }

    /* ── controls ───────────────────────────────────────────────────────── */
    .auction-controls {
      padding: 18px 24px;
    }
    .auction-quick-bids {
      display: flex; gap: 8px; margin-bottom: 12px;
      flex-wrap: wrap;
    }
    .auction-quick-btn {
      flex: 1; min-width: 70px;
      padding: 9px 0;
      border-radius: 10px;
      border: 1px solid rgba(78,205,196,0.25);
      background: rgba(78,205,196,0.08);
      color: #4ECDC4;
      font-size: 13px; font-weight: 600; font-family: inherit;
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s, transform 0.12s, box-shadow 0.15s;
    }
    .auction-quick-btn:hover:not(:disabled) {
      background: rgba(78,205,196,0.18);
      border-color: rgba(78,205,196,0.5);
      box-shadow: 0 2px 12px rgba(78,205,196,0.15);
    }
    .auction-quick-btn:active:not(:disabled) { transform: scale(0.95); }
    .auction-quick-btn:disabled {
      opacity: 0.3; cursor: not-allowed;
    }
    .auction-custom-row {
      display: flex; gap: 8px; margin-bottom: 12px;
    }
    .auction-custom-input {
      flex: 1; height: 40px; padding: 0 14px;
      border-radius: 10px;
      border: 1px solid rgba(255,255,255,0.08);
      background: #1a1625;
      color: #fff; font-size: 14px; font-family: inherit;
      outline: none;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    .auction-custom-input:focus {
      border-color: rgba(78,205,196,0.4);
      box-shadow: 0 0 0 3px rgba(78,205,196,0.1);
    }
    .auction-custom-input::placeholder { color: rgba(255,255,255,0.2) }
    .auction-bid-btn {
      padding: 0 22px; height: 40px; border-radius: 10px;
      border: none; background: #4ECDC4; color: #0d0b14;
      font-size: 13px; font-weight: 600; font-family: inherit;
      cursor: pointer;
      box-shadow: 0 4px 16px rgba(78,205,196,0.25);
      transition: transform 0.12s, box-shadow 0.2s, opacity 0.2s;
    }
    .auction-bid-btn:hover:not(:disabled) {
      box-shadow: 0 6px 24px rgba(78,205,196,0.4);
    }
    .auction-bid-btn:active:not(:disabled) { transform: scale(0.95); }
    .auction-bid-btn:disabled {
      opacity: 0.35; cursor: not-allowed; transform: none; box-shadow: none;
    }
    .auction-pass-btn {
      width: 100%; padding: 10px 0; border-radius: 10px;
      border: 1px solid rgba(255,107,107,0.3);
      background: rgba(255,107,107,0.08);
      color: #FF6B6B;
      font-size: 13px; font-weight: 600; font-family: inherit;
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s, transform 0.12s;
    }
    .auction-pass-btn:hover:not(:disabled) {
      background: rgba(255,107,107,0.18);
      border-color: rgba(255,107,107,0.5);
    }
    .auction-pass-btn:active:not(:disabled) { transform: scale(0.97); }
    .auction-pass-btn:disabled {
      opacity: 0.3; cursor: not-allowed; transform: none;
    }

    /* ── player list ────────────────────────────────────────────────────── */
    .auction-players {
      padding: 12px 24px 18px;
      border-top: 1px solid rgba(255,255,255,0.05);
    }
    .auction-players-label {
      font-size: 11px; font-weight: 600;
      color: rgba(255,255,255,0.3);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 10px;
    }
    .auction-players-list {
      display: flex; flex-wrap: wrap; gap: 8px;
    }
    .auction-player-chip {
      display: flex; align-items: center; gap: 6px;
      padding: 6px 12px; border-radius: 8px;
      background: rgba(255,255,255,0.04);
      border: 1px solid rgba(255,255,255,0.06);
      transition: opacity 0.3s, background 0.15s;
    }
    .auction-player-chip.passed {
      opacity: 0.35;
    }
    .auction-player-chip-dot {
      width: 8px; height: 8px; border-radius: 50%;
    }
    .auction-player-chip-name {
      font-size: 12px; font-weight: 500;
      color: rgba(255,255,255,0.75);
    }
    .auction-player-chip.passed .auction-player-chip-name {
      text-decoration: line-through;
      color: rgba(255,255,255,0.35);
    }

    /* ── winner splash ──────────────────────────────────────────────────── */
    .auction-winner-splash {
      position: absolute; inset: 0;
      display: flex; flex-direction: column;
      align-items: center; justify-content: center;
      background: rgba(13,11,20,0.95);
      border-radius: 18px;
      animation: auction-winner-in 0.4s ease;
      z-index: 2;
    }
    @keyframes auction-winner-in {
      from { opacity: 0; transform: scale(0.8); }
      to   { opacity: 1; transform: scale(1); }
    }
    .auction-winner-icon { font-size: 48px; margin-bottom: 12px; }
    .auction-winner-text {
      font-size: 14px; color: rgba(255,255,255,0.5);
      text-transform: uppercase;
      letter-spacing: 0.06em; font-weight: 600;
    }
    .auction-winner-name {
      font-size: 22px; font-weight: 700; color: #4ECDC4;
      margin-top: 4px;
    }
    .auction-winner-amount {
      font-size: 16px; color: rgba(255,255,255,0.6);
      margin-top: 8px;
    }
  `;
  document.head.appendChild(s);
}

/* ── helpers ───────────────────────────────────────────────────────────────── */
function playerInitial(name) {
  return name ? name.charAt(0).toUpperCase() : '?';
}

function destroy() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if (!overlay) return;
  const oldOverlay = overlay;
  overlay = null;
  oldOverlay.classList.remove('visible');
  setTimeout(() => {
    if (oldOverlay) oldOverlay.remove();
  }, 320);
}

/* ── public API ────────────────────────────────────────────────────────────── */

/**
 * Open the auction modal.
 * @param {object}   property        – { id, name, color, price, rent, rentLevels }
 * @param {object[]} players         – list of players participating
 * @param {string}   currentPlayerId – this client's player id
 */
/**
 * Open or update the auction modal.
 * @param {object}   property        – { id, name, color, price, rent, rentLevels, position }
 * @param {object[]} players         – list of players participating
 * @param {string}   currentPlayerId – this client's player id
 * @param {object}   auctionState    – the server's current auction state
 */
export function showAuctionModal(property, players, currentPlayerId, auctionState) {
  injectStyles();
  if (overlay) {
    if (overlay.dataset.position === property.position.toString()) {
      updateAuction(auctionState, players, currentPlayerId);
      return;
    }
    destroy();
  }

  currentBid = auctionState ? (auctionState.currentBid || 0) : 0;
  hasPassed = false;

  overlay = document.createElement('div');
  overlay.className = 'auction-overlay';
  overlay.id = 'auction-modal-overlay';
  overlay.dataset.position = property.position;

  const card = document.createElement('div');
  card.className = 'auction-card';
  card.style.position = 'relative';
  overlay.appendChild(card);

  /* ── property banner ─────────────────────────────────────────────────── */
  const banner = document.createElement('div');
  banner.className = 'auction-prop-banner';

  const colorBar = document.createElement('div');
  colorBar.className = 'auction-prop-color-bar';
  colorBar.style.background = property.color || '#888';
  banner.appendChild(colorBar);

  const info = document.createElement('div');
  info.className = 'auction-prop-info';
  info.innerHTML = `
    <div class="auction-prop-name">${property.name}</div>
    <div class="auction-prop-detail">List Price: $${property.price || 0}${property.rent != null ? ` · Rent: $${property.rent}` : ''}</div>
  `;
  banner.appendChild(info);
  card.appendChild(banner);

  /* ── bid display ─────────────────────────────────────────────────────── */
  const bidDisplay = document.createElement('div');
  bidDisplay.className = 'auction-bid-display';
  bidDisplay.innerHTML = `
    <div class="auction-bid-label">Open Auction - everyone can bid</div>
    <div class="auction-bid-amount" id="auction-bid-amount">$0</div>
    <div class="auction-bidder-row" id="auction-bidder-row" style="opacity:0">
      <div class="auction-bidder-avatar" id="auction-bidder-avatar"></div>
      <span class="auction-bidder-name" id="auction-bidder-name"></span>
    </div>
  `;
  card.appendChild(bidDisplay);

  /* ── timer bar ───────────────────────────────────────────────────────── */
  const timerWrap = document.createElement('div');
  timerWrap.className = 'auction-timer-bar';
  timerWrap.innerHTML = `<div class="auction-timer-fill" id="auction-timer-fill" style="width:100%"></div>`;
  card.appendChild(timerWrap);

  /* ── controls ────────────────────────────────────────────────────────── */
  const controls = document.createElement('div');
  controls.className = 'auction-controls';
  controls.id = 'auction-controls';

  // Quick bids
  const quickRow = document.createElement('div');
  quickRow.className = 'auction-quick-bids';
  [10, 50, 100, 200].forEach((amt) => {
    const btn = document.createElement('button');
    btn.className = 'auction-quick-btn';
    btn.textContent = `+$${amt}`;
    btn.id = `auction-quick-${amt}`;
    btn.addEventListener('click', () => {
      const newBid = currentBid + amt;
      placeBid(newBid);
    });
    quickRow.appendChild(btn);
  });
  controls.appendChild(quickRow);

  // Custom input + bid
  const customRow = document.createElement('div');
  customRow.className = 'auction-custom-row';

  const customInput = document.createElement('input');
  customInput.type = 'number';
  customInput.className = 'auction-custom-input';
  customInput.id = 'auction-custom-input';
  customInput.placeholder = 'Custom bid...';
  customInput.min = 1;

  const bidBtn = document.createElement('button');
  bidBtn.className = 'auction-bid-btn';
  bidBtn.id = 'auction-bid-btn';
  bidBtn.textContent = 'Place Bid';
  bidBtn.addEventListener('click', () => {
    const val = parseInt(customInput.value, 10);
    if (val && val > currentBid) {
      placeBid(val);
      customInput.value = '';
    }
  });

  customInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') bidBtn.click();
  });

  customRow.appendChild(customInput);
  customRow.appendChild(bidBtn);
  controls.appendChild(customRow);

  // Pass button
  const passBtn = document.createElement('button');
  passBtn.className = 'auction-pass-btn';
  passBtn.id = 'auction-pass-btn';
  passBtn.textContent = 'Pass';
  passBtn.addEventListener('click', () => {
    hasPassed = true;
    disableControls();
    const socket = getSocket();
    if (socket) socket.emit('pass-auction');
  });
  controls.appendChild(passBtn);
  card.appendChild(controls);

  /* ── player list ─────────────────────────────────────────────────────── */
  const playersSection = document.createElement('div');
  playersSection.className = 'auction-players';
  playersSection.innerHTML = `<div class="auction-players-label">Live Bidders</div>`;
  const playersList = document.createElement('div');
  playersList.className = 'auction-players-list';
  playersList.id = 'auction-players-list';

  playersSection.appendChild(playersList);
  card.appendChild(playersSection);

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('visible'));

  // Run initial state synchronization
  if (auctionState) {
    updateAuction(auctionState, players, currentPlayerId);
  }
}

function placeBid(amount) {
  if (hasPassed) return;
  const socket = getSocket();
  if (socket) socket.emit('place-bid', { amount });
}

function disableControls() {
  const controlsEl = document.getElementById('auction-controls');
  if (!controlsEl) return;
  controlsEl.querySelectorAll('button, input').forEach((el) => {
    el.disabled = true;
  });
}

/**
 * Update the auction state authoritatively.
 */
export function updateAuction(auctionState, players, currentPlayerId) {
  if (!overlay) return;

  currentBid = auctionState.currentBid || 0;

  // Bid amount
  const amountEl = document.getElementById('auction-bid-amount');
  if (amountEl) {
    amountEl.textContent = `$${currentBid.toLocaleString()}`;
    amountEl.classList.add('pulse');
    setTimeout(() => amountEl.classList.remove('pulse'), 300);
  }

  // Bidder
  const bidderRow = document.getElementById('auction-bidder-row');
  const bidderAvatar = document.getElementById('auction-bidder-avatar');
  const bidderName = document.getElementById('auction-bidder-name');
  if (bidderRow) {
    if (auctionState.currentBidder) {
      bidderRow.style.opacity = '1';
      const bidderObj = players.find(p => p.id === auctionState.currentBidder);
      if (bidderAvatar) {
        bidderAvatar.style.background = bidderObj?.color || '#888';
        bidderAvatar.textContent = playerInitial(bidderObj?.name);
      }
      if (bidderName) bidderName.textContent = bidderObj?.name || 'Player';
    } else {
      bidderRow.style.opacity = '0';
    }
  }

  startCountdown(auctionState);

  // Participants roster
  const listEl = document.getElementById('auction-players-list');
  if (listEl && players) {
    listEl.innerHTML = '';
    auctionState.participants.forEach((p) => {
      const playerObj = players.find(pl => pl.id === p.id);
      const chip = document.createElement('div');
      chip.className = 'auction-player-chip';
      if (p.passed) chip.classList.add('passed');

      const isLeader = (p.id === auctionState.currentBidder);
      if (isLeader && !p.passed) {
        chip.style.borderColor = '#4ECDC4';
        chip.style.boxShadow = '0 0 8px rgba(78,205,196,0.3)';
        chip.style.background = 'rgba(78,205,196,0.1)';
      }

      chip.innerHTML = `
        <span class="auction-player-chip-dot" style="background:${playerObj?.color || '#888'}"></span>
        <span class="auction-player-chip-name">${p.name}${isLeader ? ' leading' : ''}</span>
      `;
      listEl.appendChild(chip);
    });
  }

  // Bidding & passing inputs
  const controlsEl = document.getElementById('auction-controls');
  if (controlsEl) {
    const inputs = controlsEl.querySelectorAll('button, input');
    const myParticipant = auctionState.participants.find(p => p.id === currentPlayerId);
    const hasMePassed = myParticipant ? myParticipant.passed : true;

    inputs.forEach((el) => {
      el.disabled = hasMePassed;
    });
  }

  // Update custom input min
  const customInput = document.getElementById('auction-custom-input');
  if (customInput) customInput.min = currentBid + 1;
}

function startCountdown(auctionState) {
  const timerFill = document.getElementById('auction-timer-fill');
  if (!timerFill) return;

  if (timerInterval) clearInterval(timerInterval);

  const durationMs = auctionState.durationMs || 6000;
  const endsAt = auctionState.endsAt || (Date.now() + durationMs);

  const render = () => {
    const remaining = Math.max(0, endsAt - Date.now());
    const progress = Math.max(0, Math.min(1, remaining / durationMs));
    timerFill.style.width = `${Math.round(progress * 100)}%`;
    timerFill.className = 'auction-timer-fill'
      + (progress <= 0.25 ? ' danger' : progress <= 0.5 ? ' warn' : '');

    if (remaining <= 0 && timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  };

  render();
  timerInterval = setInterval(render, 100);
}

function handleAuctionWon(data) {
  // data: { winner: { id, name, color }, amount }
  if (!overlay) return;

  const card = overlay.querySelector('.auction-card');
  if (!card) return;

  const splash = document.createElement('div');
  splash.className = 'auction-winner-splash';
  splash.innerHTML = `
    <div class="auction-winner-icon">🏆</div>
    <div class="auction-winner-text">Auction Won By</div>
    <div class="auction-winner-name" style="color:${data.winner?.color || '#4ECDC4'}">${data.winner?.name || 'Unknown'}</div>
    <div class="auction-winner-amount">for $${(data.amount || 0).toLocaleString()}</div>
  `;
  card.appendChild(splash);

  // Auto close after 3 seconds
  setTimeout(() => closeAuction(), 3000);
}

/**
 * Close and remove the auction modal.
 */
export function closeAuction() {
  const socket = getSocket();
  if (socket) {
    socket.off('auction-update', updateAuction);
    socket.off('auction-won', handleAuctionWon);
  }
  destroy();
}
