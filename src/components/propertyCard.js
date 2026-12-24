// ─── Property Card Component ──────────────────────────────────────────────────
// Renders the detailed Monopoly Title Deed card modal with group color header,
// rent tiers, mortgage values, ownership status, and property actions.
// ─────────────────────────────────────────────────────────────────────────────

import { getTileIcon } from '../utils/tileIcons.js';
import { getSocket } from '../main.js';
import { getSafeFloatingPosition } from '../utils/floatingPosition.js';
import {
  GROUP_COLORS,
  formatTileAmount,
  canBuildOnProperty,
  canMortgageProperty,
  canSellBuildingOnProperty,
  canUnmortgageProperty
} from '../utils/gameRulesView.js';

let overlay = null;
let resizeHandler = null;

function injectStyles() {
  if (document.getElementById('property-card-styles')) return;
  const s = document.createElement('style');
  s.id = 'property-card-styles';
  s.textContent = `
    .prop-overlay {
      position: fixed; inset: 0; margin: 0; padding: 0; border: 0;
      width: 100%; height: 100dvh; max-width: none; max-height: none;
      background: transparent;
    }
    .prop-overlay::backdrop { background: #071f2a99; }
    .prop-card {
      --paper: #194350; --ink: #fff8f0; --muted: #9dbeb8; --wash: #102e38;
      --active: #28565d; --line: #6d9693; --warning: #ffc2b4;
      position: fixed; box-sizing: border-box; width: min(320px, calc(100vw - 24px));
      max-height: calc(100dvh - 24px); overflow: auto; overscroll-behavior: contain;
      background: var(--paper); color: var(--ink); border-radius: 16px;
      box-shadow: 0 16px 42px #071f2a80; border: 1px solid var(--line);
      font: 400 13px/1.35 Inter, sans-serif; font-variant-numeric: tabular-nums;
      text-align: left; outline: none;
    }
    body.dark-theme .prop-card {
      --paper: #194350; --ink: #fff8f0; --muted: #9dbeb8; --wash: #102e38;
      --active: #28565d; --line: #6d9693; --warning: #ffc2b4;
    }
    .prop-card-header {
      display: flex; align-items: center; gap: 10px; padding: 6px 12px;
      background: var(--paper);
      border-top: 4px solid var(--group-color);
      border-bottom: 1px solid var(--line);
    }
    .prop-card-header svg {
      flex: none; width: 42px; height: 36px;
    }
    @media (prefers-reduced-motion: no-preference) {
      .prop-card { animation: deal-in .23s ease-out; }
      @keyframes deal-in { from { opacity: 0; translate: 0 7px; } }
    }
    .prop-deed-header {
      display: flex; align-items: center; gap: 6px; color: var(--muted);
      font-size: 12px; font-weight: 500;
    }
    .prop-deed-header::before {
      content: ""; background: var(--group-color); width: 10px; height: 10px; border-radius: 3px;
    }
    .prop-deed-title { margin: 2px 0 0; font: 600 20px/1.15 Inter, sans-serif; color: var(--ink); }
    .prop-card-body { display: grid; gap: 6px; padding: 8px 12px 10px; }
    .prop-summary, .prop-deed-row {
      display: flex; justify-content: space-between; align-items: center; gap: 5px;
    }
    .prop-summary, .prop-deed-footer, .prop-owner-info {
      font-size: 12px; color: var(--muted); overflow-wrap: anywhere; margin:0;
    }
    .prop-summary {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding-bottom:6px;border-bottom:1px solid var(--line);}
    .prop-summary span {display:flex;align-items:baseline;flex-wrap:wrap;gap:4px;font-size:12px;}
    .prop-summary span:last-child {justify-content:flex-end;text-align:right;}
    .prop-summary strong {font-size:17px;font-weight:650;}
    .prop-summary strong, .prop-owner-info strong { color: var(--ink); }
    .prop-rent-label {font-weight:600;color:var(--muted);font-size:12px;margin-bottom:-2px;}
    .prop-owner-info {padding:0 2px;}
    .prop-owner-info strong {font-weight:600;}
    .prop-deed-box {
      display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:4px;
      border-radius:10px; background:var(--wash); padding:4px;
    }
    .prop-card[data-type="utility"] .prop-deed-box { grid-template-columns:minmax(0,1fr); }
    .prop-deed-row {
      min-width:0; min-height:28px; box-sizing:border-box; border-radius:6px;
      padding:4px 6px; border:1px solid #6d96934d; font-size:12px; line-height:1.3;
    }
    .prop-deed-row > span {min-width:0;overflow-wrap:anywhere;}
    .prop-deed-row > strong {font-size:13px;white-space:nowrap;color:var(--ink);}
    .prop-card[data-type="property"] .prop-deed-row:last-child {grid-column:1/-1;}
    .prop-deed-row.active-rent { background:var(--active); border-color:var(--warning); font-weight:600; }
    .prop-deed-row small {margin-left:3px;font-size:10px;color:var(--warning);font-weight:600;}
    .prop-deed-footer {line-height:1.35;}
    .prop-actions { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 6px; }
    .prop-btn {
      border-radius: 9px; min-height: 44px; padding: 6px 8px; cursor: pointer;
      color: var(--ink); background: var(--wash); border: 1px solid var(--line);
      font: 600 13px/1.2 Inter, sans-serif;
    }
    .prop-btn-secondary { grid-column: 1 / -1; }
    .prop-actions-owned .prop-btn-secondary {grid-column:auto;}
    .prop-btn-primary { background: #ff8882; color: #102e38; border-color: #ff8882; }
    .prop-btn-close { background: transparent; }
    .prop-btn:enabled:hover { border-color: #ff8882; }
    .prop-btn:focus-visible { outline: 2px solid #ff8882; outline-offset: 2px; }
    .prop-btn:disabled { opacity: .58; cursor: not-allowed; }
    .prop-warning { color: var(--warning); font-weight: 650; }
    @media (max-height: 420px) {
      .prop-card-header { padding-block:6px; }
      .prop-card-body { gap:6px; }
      .prop-deed-row { min-height:28px; padding-block:3px; }
    }
  `;
  document.head.appendChild(s);
}

export function hidePropertyCard() {
  if (!overlay) return;
  window.removeEventListener('resize', resizeHandler);
  overlay.close();
  overlay.remove();
  overlay = null;
  resizeHandler = null;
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

  overlay = document.createElement('dialog');
  overlay.setAttribute('aria-label', `${property.name} details`);
  overlay.className = 'prop-overlay';
  overlay.addEventListener('click', (e) => {
    if (!isBuyDecision && e.target === overlay) hidePropertyCard();
  });
  overlay.addEventListener('cancel', event => {
    event.preventDefault();
    if (!isBuyDecision) hidePropertyCard();
  });

  const card = document.createElement('div');
  card.className = 'prop-card';
  card.dataset.type = property.type;
  card.style.setProperty('--group-color', color);


  const { type, position, price, rent } = property;
  const isMortgaged = gameState.mortgagedProperties?.includes(position);
  const groupCount = owner?.properties.filter(pos =>
    gameState.board[pos]?.group === property.group && !gameState.mortgagedProperties?.includes(pos)
  ).length || 0;
  const houses = gameState.ownedProperties[position]?.houses || 0;
  const category = { utility: 'Utility', railroad: 'Railroad', property: 'Title deed', tax: 'Tax bill' }[type] || 'Board space';
  const header = document.createElement('div');
  header.className = 'prop-card-header';
  header.innerHTML = `
    ${getTileIcon(property)}
    <div><div class="prop-deed-header">${category}</div><h2 class="prop-deed-title">${property.name}</h2></div>
  `;
  card.appendChild(header);

  const body = document.createElement('div');
  body.className = 'prop-card-body';
  if (type === 'tax') {
    const tax = document.createElement('div');
    tax.className = 'prop-summary';
    tax.innerHTML = '<span>Tax charge <strong></strong></span><span>Your cash <strong></strong></span>';
    const amounts = tax.querySelectorAll('strong');
    amounts[0].textContent = formatTileAmount(property);
    amounts[1].textContent = '$' + currentPlayer.money.toLocaleString();
    const note = document.createElement('p');
    note.className = 'prop-deed-footer';
    note.textContent = Number.isFinite(property.taxMin) ? 'A random tax within this range is selected by the game server each time you land here.' : 'Pay this fixed tax when you land here.';
    body.append(tax, note);
  }
  if (price) {
    body.innerHTML = `
      <div class="prop-summary">
        <span>Price <strong>$${price}</strong></span>
        <span>Your cash <strong>$${currentPlayer.money.toLocaleString()}</strong></span>
      </div>
      <div class="prop-rent-label">Rent schedule</div>
    `;
    const deed = document.createElement('div');
    deed.className = 'prop-deed-box';
    deed.setAttribute('role', 'group');
    deed.setAttribute('aria-label', 'Rent');
    const row = (label, amount, selected) => {
      const active = owner && !isMortgaged && selected;
      return `<div class="prop-deed-row${active ? ' active-rent' : ''}">
        <span>${label}${active ? ' <small>Current</small>' : ''}</span><strong>${amount}</strong>
      </div>`;
    };
    let note;
    if (type === 'utility') {
      deed.innerHTML = row('One utility', '4 × dice total', groupCount === 1)
        + row('Both utilities', '10 × dice total', groupCount === 2);
      note = 'On a roll of 7, rent is $28 for one utility or $70 for both.';
    } else if (type === 'railroad') {
      deed.innerHTML = rent.map((amount, i) =>
        row(i ? `${i + 1} railroads` : 'One railroad', `$${amount}`, groupCount === i + 1)
      ).join('');
      note = 'Rent doubles for each additional unmortgaged railroad.';
    } else {
      const fullSet = groupCount === property.groupSize;
      deed.innerHTML = row('Base rent', `$${rent[0]}`, !houses && !fullSet)
        + row('Full color set', `$${rent[0] * 2}`, !houses && fullSet)
        + rent.slice(1).map((amount, i) =>
          row(i === 4 ? 'Hotel' : i ? `${i + 1} houses` : '1 house', `$${amount}`, houses === i + 1)
        ).join('');
      note = `House $${property.houseCost} · Hotel upgrade $${property.houseCost} after 4 houses.`;
    }
    body.appendChild(deed);
    const footer = document.createElement('div');
    footer.className = 'prop-deed-footer';
    footer.textContent = note;
    body.appendChild(footer);
  }
  if (owner) {
    const ownerCard = document.createElement('div');
    ownerCard.className = 'prop-owner-info';
    ownerCard.textContent = 'Owned by ';
    const name = document.createElement('strong');
    name.textContent = owner.id === currentPlayer.id ? 'you' : owner.name;
    ownerCard.append(name);
    if (isMortgaged) ownerCard.append(' · Mortgaged · No rent');
    body.appendChild(ownerCard);
  }

  // Action Buttons
  const socket = getSocket();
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
      warningMsg.className = 'prop-warning';
      warningMsg.textContent = `Need $${(property.price - currentPlayer.money).toLocaleString()} more to buy.`;
      body.appendChild(warningMsg);
    }

    body.appendChild(actions);
  }

  if (isOwner && socket && (property.type === 'property' || property.type === 'railroad' || property.type === 'utility')) {
    const actions = document.createElement('div');
    actions.className = 'prop-actions';


    // House build actions (only properties)
    if (property.type === 'property') {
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
      sellBtn.textContent = houses === 5 ? 'Sell hotel' : 'Sell house';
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
    const ownerActions = isOwner && body.querySelector('.prop-actions');
    if (ownerActions) {
      ownerActions.classList.add('prop-actions-owned');
      ownerActions.appendChild(closeBtn);
    } else body.appendChild(closeBtn);
  }

  card.appendChild(body);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  overlay.showModal();

  const placeCard = () => {
    if (window.innerWidth < 520) {
      card.style.left = Math.max(12, (window.innerWidth - card.offsetWidth) / 2) + 'px';
      card.style.top = Math.max(12, window.innerHeight - card.offsetHeight - 12) + 'px';
      card.setAttribute('data-placement', 'bottom-sheet');
      return;
    }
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
  resizeHandler = placeCard;
  window.addEventListener('resize', resizeHandler);
  card.setAttribute('tabindex', '-1');
  card.focus({ preventScroll: true });


}
