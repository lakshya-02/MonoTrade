// ─── Property Card Component ──────────────────────────────────────────────────
// Renders the detailed Monopoly Title Deed card modal with group color header,
// rent tiers, mortgage values, ownership status, and property actions.
// ─────────────────────────────────────────────────────────────────────────────

import { getSocket } from '../main.js';
import { getSafeFloatingPosition } from '../utils/floatingPosition.js';
import {
  GROUP_COLORS,
  canBuildOnProperty,
  canMortgageProperty,
  canSellBuildingOnProperty,
  canUnmortgageProperty
} from '../utils/gameRulesView.js';

let overlay = null;
let escapeHandler = null;

function injectStyles() {
  if (document.getElementById('property-card-styles')) return;
  const s = document.createElement('style');
  s.id = 'property-card-styles';
  s.textContent = `
    .prop-overlay {
      position: fixed; inset: 0;
      background: rgba(0,0,0,0.72);
      backdrop-filter: blur(4px);
      display: flex; align-items: center; justify-content: center;
      z-index: 10000;
      opacity: 0;
      transition: opacity 0.25s ease;
      font-family: 'Inter','Segoe UI',system-ui,sans-serif;
    }
    .prop-overlay.visible { opacity: 1; }

    .prop-card {
      width: 90vw; max-width: 380px;
      background: rgba(22, 19, 32, 0.95);
      backdrop-filter: blur(16px);
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 16px;
      box-shadow: 0 20px 48px rgba(0,0,0,0.6);
      transform: scale(0.9);
      transition: transform 0.3s cubic-bezier(.34, 1.56, 0.64, 1);
      overflow: hidden;
      color: #fff;
    }
    .prop-overlay.visible .prop-card { transform: scale(1); }

    .prop-card-header {
      height: 24px;
      background: var(--group-color, #444);
      width: 100%;
    }

    .prop-card-body {
      padding: 24px 28px;
      display: flex;
      flex-direction: column;
      align-items: center;
    }

    .prop-deed-box {
      width: 100%;
      border: 2px solid #fff;
      border-radius: 4px;
      padding: 16px;
      background: #faf9f6;
      color: #0d0b14;
      display: flex;
      flex-direction: column;
      align-items: center;
      box-shadow: 0 4px 16px rgba(0,0,0,0.15);
      margin-bottom: 20px;
    }

    .prop-deed-header {
      width: 100%;
      background: var(--group-color, #444);
      color: #fff;
      padding: 8px;
      text-align: center;
      text-transform: uppercase;
      font-weight: 800;
      font-size: 14px;
      letter-spacing: 1px;
      border-radius: 2px;
      margin-bottom: 12px;
      border: 1px solid #000;
    }

    .prop-deed-title {
      font-size: 16px;
      font-weight: 800;
      text-align: center;
      margin-bottom: 10px;
      text-transform: uppercase;
    }

    .prop-deed-rent-table {
      width: 100%;
      font-size: 12px;
      font-weight: 500;
      margin-bottom: 12px;
    }

    .prop-deed-row {
      display: flex;
      justify-content: space-between;
      padding: 4px 0;
      border-bottom: 1px dashed rgba(0,0,0,0.1);
    }
    .prop-deed-row.active-rent {
      background: rgba(78, 205, 196, 0.15);
      font-weight: 700;
      border-radius: 4px;
      padding-left: 6px;
      padding-right: 6px;
      border-bottom: none;
    }

    .prop-deed-footer {
      font-size: 10px;
      color: #666;
      text-align: center;
      line-height: 1.4;
      border-top: 1px solid rgba(0,0,0,0.1);
      padding-top: 8px;
      width: 100%;
    }

    .prop-owner-info {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      background: rgba(255,255,255,0.04);
      border: 1px solid rgba(255,255,255,0.06);
      border-radius: 10px;
      margin-bottom: 16px;
      font-size: 13px;
    }
    .prop-owner-avatar {
      width: 32px; height: 32px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      font-size: 14px; font-weight: 700; color: #0d0b14;
    }
    .prop-owner-name {
      font-weight: 600;
    }

    .prop-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      width: 100%;
      margin-bottom: 12px;
    }

    .prop-btn {
      height: 38px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      border: none;
      transition: background 0.2s, transform 0.1s;
      display: flex; align-items: center; justify-content: center;
      gap: 6px;
    }
    .prop-btn:active { transform: scale(0.97); }
    .prop-btn:disabled { opacity: 0.35; cursor: not-allowed; transform: none; }

    .prop-btn-primary {
      background: #4ECDC4; color: #0d0b14;
    }
    .prop-btn-primary:hover:not(:disabled) { background: #5ee0d6; }

    .prop-btn-danger {
      background: #FF6B6B; color: #fff;
    }
    .prop-btn-danger:hover:not(:disabled) { background: #ff8585; }

    .prop-btn-secondary {
      background: rgba(255,255,255,0.07); color: rgba(255,255,255,0.85);
      border: 1px solid rgba(255,255,255,0.1);
    }
    .prop-btn-secondary:hover:not(:disabled) { background: rgba(255,255,255,0.12); }

    .prop-btn-close {
      width: 100%;
      background: rgba(255,255,255,0.05);
      color: rgba(255,255,255,0.5);
      border: 1px solid rgba(255,255,255,0.08);
    }
    .prop-btn-close:hover { background: rgba(255,255,255,0.08); color: #fff; }
    .prop-overlay {
      background: rgba(2, 4, 12, 0.22);
      backdrop-filter: none;
      display: block;
    }
    .prop-card {
      position: fixed;
      width: min(348px, calc(100vw - 24px));
      max-width: none;
      max-height: calc(100dvh - 24px);
      overflow: auto;
      border-radius: 10px;
      background: #10131c;
      border-color: rgba(148, 163, 184, 0.28);
      transform: translateY(4px);
      transition: transform 0.18s ease;
    }
    .prop-overlay.visible .prop-card { transform: translateY(0); }
    .prop-card-body { padding: 14px; }
    .prop-card-header { height: 18px; }
    .prop-deed-box {
      border: 1px solid rgba(148, 163, 184, 0.22);
      border-radius: 8px;
      padding: 12px 14px;
      margin-bottom: 12px;
    }
    .prop-deed-header {
      padding: 7px 8px;
      margin-bottom: 10px;
      font-size: 13px;
      letter-spacing: .08em;
    }
    .prop-deed-title {
      margin-bottom: 12px;
      font-size: 15px;
      line-height: 1.1;
    }
    .prop-deed-rent-table {
      font-size: 12px;
      margin-bottom: 10px;
    }
    .prop-deed-row {
      align-items: baseline;
      gap: 16px;
      padding: 4px 0;
    }
    .prop-deed-row span:last-child {
      min-width: 52px;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .prop-deed-footer {
      padding-top: 8px;
      font-size: 10px;
    }
    .prop-actions { gap: 6px; margin-bottom: 8px; }
    .prop-btn { height: 34px; border-radius: 7px; font-size: 11px; }
    .prop-btn-primary { background: #38bdf8; color: #04111d; }
    .prop-btn-danger { background: #b84a5a; }
  `;
  document.head.appendChild(s);
}

export function hidePropertyCard() {
  if (!overlay) return;
  const oldOverlay = overlay;
  overlay = null;
  if (escapeHandler) {
    window.removeEventListener('keydown', escapeHandler);
    escapeHandler = null;
  }
  oldOverlay.classList.remove('visible');
  setTimeout(() => {
    if (oldOverlay) oldOverlay.remove();
  }, 250);
}

/**
 * Show property deed card details with mortgage/build options.
 * @param {object} property – board property object
 * @param {object} owner – player object owning this, or null
 * @param {object} currentPlayer – client's player object
 * @param {object} gameState – global client state
 */
export function showPropertyCard(property, owner, currentPlayer, gameState, options = {}) {
  injectStyles();
  if (overlay) hidePropertyCard();
  document.querySelectorAll('.prop-overlay').forEach(existingOverlay => existingOverlay.remove());

  const color = GROUP_COLORS[property.group] || '#64748b';
  const isBuyDecision = gameState.pendingAction &&
                        gameState.pendingAction.type === 'buy-decision' &&
                        gameState.pendingAction.position === property.position &&
                        gameState.pendingAction.playerId === currentPlayer.id;

  overlay = document.createElement('div');
  overlay.className = 'prop-overlay';
  overlay.addEventListener('click', (e) => {
    if (!isBuyDecision && e.target === overlay) hidePropertyCard();
  });
  escapeHandler = (event) => {
    if (!isBuyDecision && event.key === 'Escape') hidePropertyCard();
  };
  window.addEventListener('keydown', escapeHandler);

  const card = document.createElement('div');
  card.className = 'prop-card';
  card.style.setProperty('--group-color', color);
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', `${property.name} details`);

  // Top color band
  const topBand = document.createElement('div');
  topBand.className = 'prop-card-header';
  card.appendChild(topBand);

  const body = document.createElement('div');
  body.className = 'prop-card-body';
  card.appendChild(body);

  // Deed card container
  const deed = document.createElement('div');
  deed.className = 'prop-deed-box';

  if (property.group && property.type === 'property') {
    deed.innerHTML = `
      <div class="prop-deed-header" style="background:${color}">Title Deed</div>
      <div class="prop-deed-title">${property.name}</div>
      <div class="prop-deed-rent-table">
        <div class="prop-deed-row ${owner && (gameState.ownedProperties[property.position]?.houses === 0) ? 'active-rent' : ''}">
          <span>Rent (Base)</span><span>$${property.rent[0]}</span>
        </div>
        <div class="prop-deed-row ${owner && (gameState.ownedProperties[property.position]?.houses === 1) ? 'active-rent' : ''}">
          <span>With 1 House</span><span>$${property.rent[1]}</span>
        </div>
        <div class="prop-deed-row ${owner && (gameState.ownedProperties[property.position]?.houses === 2) ? 'active-rent' : ''}">
          <span>With 2 Houses</span><span>$${property.rent[2]}</span>
        </div>
        <div class="prop-deed-row ${owner && (gameState.ownedProperties[property.position]?.houses === 3) ? 'active-rent' : ''}">
          <span>With 3 Houses</span><span>$${property.rent[3]}</span>
        </div>
        <div class="prop-deed-row ${owner && (gameState.ownedProperties[property.position]?.houses === 4) ? 'active-rent' : ''}">
          <span>With 4 Houses</span><span>$${property.rent[4]}</span>
        </div>
        <div class="prop-deed-row ${owner && (gameState.ownedProperties[property.position]?.houses === 5) ? 'active-rent' : ''}">
          <span>With Hotel</span><span>$${property.rent[5]}</span>
        </div>
      </div>
      <div class="prop-deed-footer">
        Houses cost $${property.houseCost} each.<br/>
        Hotels cost $${property.houseCost} plus 4 houses.
      </div>
    `;
  } else if (property.type === 'railroad') {
    deed.innerHTML = `
      <div class="prop-deed-header" style="background:#222;color:#fff;">Railroad</div>
      <div class="prop-deed-title" style="margin-top:10px;">${property.name}</div>
      <div style="font-size:32px;margin:8px 0;">🚂</div>
      <div class="prop-deed-rent-table" style="margin-top:10px;">
        <div class="prop-deed-row"><span>Rent (1 owned)</span><span>$25</span></div>
        <div class="prop-deed-row"><span>If 2 owned</span><span>$50</span></div>
        <div class="prop-deed-row"><span>If 3 owned</span><span>$100</span></div>
        <div class="prop-deed-row"><span>If 4 owned</span><span>$200</span></div>
      </div>
    `;
  } else if (property.type === 'utility') {
    deed.innerHTML = `
      <div class="prop-deed-header" style="background:#555;color:#fff;">Utility</div>
      <div class="prop-deed-title" style="margin-top:10px;">${property.name}</div>
      <div style="font-size:32px;margin:8px 0;">⚡</div>
      <div class="prop-deed-rent-table" style="margin-top:10px;font-size:11px;line-height:1.4;">
        If one Utility is owned, rent is 4 times amount shown on dice.<br/>
        If both Utilities are owned, rent is 10 times amount shown on dice.
      </div>
    `;
  } else {
    // Non-purchasable tile
    deed.innerHTML = `
      <div class="prop-deed-header" style="background:#111;color:#fff;">Special Space</div>
      <div class="prop-deed-title" style="margin:20px 0;">${property.name}</div>
      <div style="font-size:40px;margin-bottom:20px;">
        ${property.type === 'go' ? '💰' : property.type === 'jail' ? '🔒' : property.type === 'parking' ? '🅿️' : property.type === 'gotojail' ? '👮' : '❓'}
      </div>
    `;
  }
  body.appendChild(deed);

  // Balance Bar
  const balanceBar = document.createElement('div');
  balanceBar.style.cssText = 'width: 100%; display: flex; justify-content: space-between; align-items: center; background: rgba(255, 255, 255, 0.05); padding: 8px 12px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.07); margin-bottom: 14px; font-size: 13px; font-weight: 500;';
  balanceBar.innerHTML = `
    <span style="color: rgba(255,255,255,0.6);">Your Balance:</span>
    <span style="color: #22c55e; font-weight: 750;">$${(currentPlayer?.money ?? 0).toLocaleString()}</span>
  `;
  body.insertBefore(balanceBar, deed);

  // Owner Info
  if (owner) {
    const ownerCard = document.createElement('div');
    ownerCard.className = 'prop-owner-info';
    const initial = owner.name ? owner.name.charAt(0).toUpperCase() : '?';
    ownerCard.innerHTML = `
      <div class="prop-owner-avatar" style="background:${owner.color || '#888'}">${initial}</div>
      <div>
        Owned by <span class="prop-owner-name" style="color:${owner.color || '#fff'}">${owner.name}</span>
        ${gameState.mortgagedProperties?.includes(property.position) ? ' <span style="color:#ef4444;font-weight:700;">(MORTGAGED)</span>' : ''}
      </div>
    `;
    body.appendChild(ownerCard);
  }

  // Action Buttons
  const socket = getSocket();
  const isMyTurn = gameState.currentTurnPlayerId === currentPlayer.id;
  const isOwner = owner && owner.id === currentPlayer.id;
  if (isBuyDecision && socket) {
    const actions = document.createElement('div');
    actions.className = 'prop-actions';

    const buyBtn = document.createElement('button');
    buyBtn.className = 'prop-btn prop-btn-primary';
    buyBtn.textContent = `Buy $${property.price}`;
    buyBtn.disabled = currentPlayer.money < property.price;
    buyBtn.addEventListener('click', () => {
      socket.emit('buy-property');
      hidePropertyCard();
    });
    actions.appendChild(buyBtn);

    const auctionBtn = document.createElement('button');
    auctionBtn.className = 'prop-btn prop-btn-danger';
    auctionBtn.textContent = 'Auction';
    auctionBtn.addEventListener('click', () => {
      socket.emit('decline-property');
      hidePropertyCard();
    });
    actions.appendChild(auctionBtn);

    if (currentPlayer.money < property.price) {
      const warningMsg = document.createElement('div');
      warningMsg.style.cssText = 'width: 100%; padding: 10px; background: rgba(255, 89, 100, 0.1); border: 1.5px solid rgba(255, 89, 100, 0.35); border-radius: 8px; color: #ff8585; font-size: 11px; text-align: center; margin-bottom: 12px; font-weight: 600; line-height: 1.4; width: 100%;';
      warningMsg.textContent = `Need $${(property.price - currentPlayer.money).toLocaleString()} more to buy.`;
      body.appendChild(warningMsg);
    }

    body.appendChild(actions);
  }

  if (isOwner && socket && (property.type === 'property' || property.type === 'railroad' || property.type === 'utility')) {
    const actions = document.createElement('div');
    actions.className = 'prop-actions';

    const isMortgaged = gameState.mortgagedProperties?.includes(property.position);

    // House build actions (only properties)
    if (property.type === 'property') {
      const houses = gameState.ownedProperties[property.position]?.houses || 0;
      const buildBtn = document.createElement('button');
      buildBtn.className = 'prop-btn prop-btn-primary';
      const buildState = canBuildOnProperty(gameState, currentPlayer, property);
      buildBtn.textContent = houses === 5 ? 'Full' : `Build $${property.houseCost}`;
      buildBtn.disabled = !buildState.allowed;
      buildBtn.title = buildState.reason || 'Build';
      buildBtn.addEventListener('click', () => {
        if (!buildState.allowed) return;
        socket.emit('build-house', { position: property.position });
        hidePropertyCard();
      });
      actions.appendChild(buildBtn);

      const sellBtn = document.createElement('button');
      sellBtn.className = 'prop-btn prop-btn-danger';
      const sellState = canSellBuildingOnProperty(gameState, currentPlayer, property);
      sellBtn.textContent = 'Sell';
      sellBtn.disabled = !sellState.allowed;
      sellBtn.title = sellState.reason || 'Sell building';
      sellBtn.addEventListener('click', () => {
        if (!sellState.allowed) return;
        socket.emit('sell-house', { position: property.position });
        hidePropertyCard();
      });
      actions.appendChild(sellBtn);
    }

    // Mortgage unmortgage
    const mortBtn = document.createElement('button');
    mortBtn.className = 'prop-btn prop-btn-secondary';
    if (isMortgaged) {
      const cost = Math.floor(Math.floor(property.price / 2) * 1.1);
      const unmortgageState = canUnmortgageProperty(gameState, currentPlayer, property);
      mortBtn.textContent = `Unmortgage $${cost}`;
      mortBtn.disabled = !unmortgageState.allowed;
      mortBtn.title = unmortgageState.reason || 'Unmortgage';
      mortBtn.addEventListener('click', () => {
        if (!unmortgageState.allowed) return;
        socket.emit('unmortgage-property', { position: property.position });
        hidePropertyCard();
      });
    } else {
      const value = Math.floor(property.price / 2);
      const mortgageState = canMortgageProperty(gameState, currentPlayer, property);
      mortBtn.textContent = `Mortgage +$${value}`;
      mortBtn.disabled = !mortgageState.allowed;
      mortBtn.title = mortgageState.reason || 'Mortgage';
      mortBtn.addEventListener('click', () => {
        if (!mortgageState.allowed) return;
        socket.emit('mortgage-property', { position: property.position });
        hidePropertyCard();
      });
    }
    actions.appendChild(mortBtn);

    body.appendChild(actions);
  }

  if (!isBuyDecision) {
    const closeBtn = document.createElement('button');
    closeBtn.className = 'prop-btn prop-btn-close';
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', hidePropertyCard);
    body.appendChild(closeBtn);
  }

  card.appendChild(body);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const placeCard = () => {
    const anchorRect = options.anchorEl?.getBoundingClientRect?.();
    const rect = card.getBoundingClientRect();
    if (!anchorRect || isBuyDecision) {
      card.style.left = `${Math.max(12, (window.innerWidth - rect.width) / 2)}px`;
      card.style.top = `${Math.max(12, (window.innerHeight - rect.height) / 2)}px`;
      card.setAttribute('data-placement', 'center');
      return;
    }
    const pos = getSafeFloatingPosition(anchorRect, rect, { padding: 12, gap: 10 });
    card.style.left = `${pos.left}px`;
    card.style.top = `${pos.top}px`;
    card.setAttribute('data-placement', pos.placement);
  };
  placeCard();
  requestAnimationFrame(placeCard);
  card.setAttribute('tabindex', '-1');
  card.focus({ preventScroll: true });

  requestAnimationFrame(() => overlay.classList.add('visible'));
}
