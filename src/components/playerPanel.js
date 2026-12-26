// ─── Player Panel Component ──────────────────────────────────
// Sidebar showing all player info cards with live updates.
import { getPlayerAvatar, getPlayerColor, getTokenSvg } from '../utils/playerIdentity.js';

import { GROUP_COLORS, getPortfolioGroup, getPortfolioGroupLabel } from '../utils/gameRulesView.js';

let panelContainer = null;
let cardRefs = {};  // playerId -> { card, moneyEl, propsEl, turnBadge, ... }
let prevMoney = {}; // for change animation
let localPlayerId = null;
/**
 * Build a single player card element.
 */
function buildCard(player, isSelf, board) {
  const pcolor = getPlayerColor(player);
  const card = document.createElement('div');
  card.className = 'player-card';
  card.style.setProperty('--pcolor', pcolor);
  card.style.setProperty('border-left-color', 'transparent'); // override for pseudo
  // Color strip via pseudo-element
  card.style.cssText += `; --pcolor: ${pcolor}`;

  // Use a real left border instead of pseudo (simpler)
  const strip = document.createElement('div');
  strip.style.cssText = `position:absolute;left:0;top:0;bottom:0;width:4px;background:${pcolor};border-radius:12px 0 0 12px;`;
  card.appendChild(strip);

  if (isSelf) card.classList.add('is-self');
  if (player.isBankrupt) card.classList.add('is-bankrupt');
  if (!player.isConnected && !player.isBankrupt) card.classList.add('is-disconnected');
  if (player.isCurrentTurn) card.classList.add('is-turn');

  // Turn badge
  const turnBadge = document.createElement('span');
  turnBadge.className = 'turn-badge';
  turnBadge.textContent = isSelf ? 'Your turn' : 'Turn';

  card.appendChild(turnBadge);

  // Bankrupt overlay
  const bankruptOv = document.createElement('div');
  bankruptOv.className = 'bankrupt-overlay';
  const bankruptTxt = document.createElement('span');
  bankruptTxt.className = 'bankrupt-text';
  bankruptTxt.textContent = 'BANKRUPT';
  bankruptOv.appendChild(bankruptTxt);
  card.appendChild(bankruptOv);

  // Top row: avatar + info
  const topRow = document.createElement('div');
  topRow.className = 'pc-top-row';

  const avatarEl = document.createElement('div');
  avatarEl.className = 'pc-avatar';
  avatarEl.innerHTML = getTokenSvg(getPlayerAvatar(player), pcolor);
  const seatBadge = document.createElement('span');
  seatBadge.className = 'pawn-seat';
  seatBadge.setAttribute('aria-hidden', 'true');
  seatBadge.textContent = player.matchSeat ?? '';
  avatarEl.appendChild(seatBadge);
  topRow.appendChild(avatarEl);

  const infoEl = document.createElement('div');
  infoEl.className = 'pc-info';

  const nameEl = document.createElement('div');
  nameEl.className = 'pc-name';
  nameEl.textContent = player.name || player.username || 'Player';
  const disconnDot = document.createElement('span');
  disconnDot.className = 'disconnect-dot';
  disconnDot.textContent = '🔴';
  nameEl.appendChild(disconnDot);
  disconnDot.textContent = '';
  disconnDot.setAttribute('aria-label', 'Disconnected');
  infoEl.appendChild(nameEl);

  const moneyEl = document.createElement('div');
  moneyEl.className = 'pc-money';
  moneyEl.textContent = `$${(player.money ?? 1500).toLocaleString()}`;
  infoEl.appendChild(moneyEl);

  topRow.appendChild(infoEl);
  card.appendChild(topRow);

  // Property dots
  const propsEl = document.createElement('div');
  propsEl.setAttribute('role', 'group');
  propsEl.className = 'pc-props';
  renderPropertyDots(propsEl, player.properties || [], board);
  card.appendChild(propsEl);

  prevMoney[player.id] = player.money ?? 1500;

  return {
    card, moneyEl, propsEl, turnBadge, nameEl,
    pcolor, avatarEl, disconnDot, seatBadge,
  };
}

/**
 * Render small colored dots for owned properties.
 */
function renderPropertyDots(container, properties, board) {
  container.replaceChildren();
  const count = document.createElement('span');
  count.className = 'pc-property-count';
  count.textContent = `${properties.length} ${properties.length === 1 ? 'deed' : 'deeds'}`;
  container.setAttribute('aria-label', count.textContent);
  container.appendChild(count);

  const boardSpaces = board || [];

  // Group by group color
  const groups = {};
  let railroads = 0;
  let utilities = 0;

  properties.forEach(pIndex => {
    const p = boardSpaces[pIndex];
    if (!p) return;
    if (p.type === 'railroad') { railroads++; return; }
    if (p.type === 'utility') { utilities++; return; }
    const g = getPortfolioGroup(p);
    const group = groups[g] ||= { count: 0, label: getPortfolioGroupLabel(g, p.country) };
    group.count++;
  });

  Object.entries(groups).forEach(([group, { count, label }]) => {
    for (let i = 0; i < count; i++) {
      const dot = document.createElement('span');
      dot.className = 'pc-prop-dot';
      dot.style.background = GROUP_COLORS[group] || '#888';
      dot.title = `${label} property`;
      dot.setAttribute('aria-hidden', 'true');
      container.appendChild(dot);
    }
  });

  if (railroads > 0) {
    const lbl = document.createElement('span');
    lbl.className = 'pc-prop-label';
    lbl.textContent = `Rail ${railroads}`;
    container.appendChild(lbl);
  }

  if (utilities > 0) {
    const lbl = document.createElement('span');
    lbl.className = 'pc-prop-label';
    lbl.textContent = `Utility ${utilities}`;
    container.appendChild(lbl);
  }
}

/**
 * Create the player panel sidebar and append to container.
 * @param {HTMLElement} container
 * @param {Array} players
 * @param {string} currentPlayerId – the local user's player ID
 * @param {Array} board - board spaces array
 * @returns {HTMLElement}
 */
export function createPlayerPanel(container, players, currentPlayerId, board) {

  localPlayerId = currentPlayerId;
  cardRefs = {};
  prevMoney = {};

  panelContainer = document.createElement('div');
  panelContainer.className = 'player-panel';

  const header = document.createElement('div');
  header.className = 'player-panel-header';
  header.textContent = 'Players';
  panelContainer.appendChild(header);

  (players || []).forEach(p => {
    const isSelf = p.id === currentPlayerId;
    const refs = buildCard(p, isSelf, board);
    cardRefs[p.id] = refs;
    panelContainer.appendChild(refs.card);
  });

  container.appendChild(panelContainer);
  return panelContainer;
}

/**
 * Update all player cards to reflect current game state.
 * @param {object} gameState – must have { players, currentTurnPlayerId, board }
 */
export function updatePlayerPanel(gameState) {
  if (!panelContainer || !gameState?.players) return;

  const currentTurn = gameState.currentTurnPlayerId;
  const board = gameState.board;

  const activeIds = new Set(gameState.players.map(player => player.id));
  Object.keys(cardRefs).forEach(id => {
    if (!activeIds.has(id)) { cardRefs[id].card.remove(); delete cardRefs[id]; delete prevMoney[id]; }
  });

  gameState.players.forEach(p => {
    let refs = cardRefs[p.id];

    // If player card doesn't exist yet, create it
    if (!refs) {
      const isSelf = p.id === localPlayerId;
      refs = buildCard(p, isSelf, board);
      cardRefs[p.id] = refs;
      panelContainer.appendChild(refs.card);
    }

    // Update money
    const newMoney = p.money ?? 0;
    const oldMoney = prevMoney[p.id] ?? newMoney;
    if (newMoney !== oldMoney) {
      refs.moneyEl.textContent = `$${newMoney.toLocaleString()}`;
      const flashClass = newMoney > oldMoney ? 'flash-gain' : 'flash-loss';
      refs.moneyEl.classList.add(flashClass);
      setTimeout(() => refs.moneyEl.classList.remove(flashClass), 500);
      prevMoney[p.id] = newMoney;
    }

    // Update properties
    renderPropertyDots(refs.propsEl, p.properties || [], board);

    refs.seatBadge.textContent = p.matchSeat ?? '';

    // Turn
    const isTurn = p.id === currentTurn;
    refs.card.classList.toggle('is-turn', isTurn);
    if (isTurn) refs.card.setAttribute('aria-current', 'true');
    else refs.card.removeAttribute('aria-current');

    // Bankrupt
    refs.card.classList.toggle('is-bankrupt', !!p.isBankrupt);

    // Disconnected
    const isDisconnected = !p.isConnected && !p.isBankrupt;
    refs.card.classList.toggle('is-disconnected', isDisconnected);

    // Name update with disconnect countdown
    let nameString = p.name || p.username || `Player`;
    if (isDisconnected && p.disconnectExpiresAt) {
      const secondsLeft = Math.max(0, Math.ceil((p.disconnectExpiresAt - Date.now()) / 1000));
      nameString += ` (DC: ${secondsLeft}s)`;
    }

    const nameText = refs.nameEl.childNodes[0];
    if (nameText && nameText.nodeType === Node.TEXT_NODE) {
      nameText.textContent = nameString;
    }
  });
}
