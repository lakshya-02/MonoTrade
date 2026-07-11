// ─── Player Panel Component ──────────────────────────────────
// Sidebar showing all player info cards with live updates.
import { PLAYER_COLORS, getPlayerAvatar, getPlayerColor, getTokenSvg, getTokenType } from '../utils/playerIdentity.js';
const PLAYER_AVATAR_TYPES = ['rocket', 'ufo', 'robot', 'diamond', 'crown'];
const PLAYER_AVATARS = ['🚀', '🛸', '👾', '💎', '👑'];

const GROUP_COLORS = {
  brown: '#8B4513', lightblue: '#87CEEB', pink: '#FF69B4', orange: '#FF8C00',
  red: '#FF0000', yellow: '#FFD700', green: '#008000', blue: '#0000FF',
  railroad: '#94a3b8', utility: '#94a3b8',
};

const AVATAR_TYPES = {
  '🚀': 'rocket',
  '🛸': 'ufo',
  '👾': 'robot',
  '💎': 'diamond',
  '👑': 'crown'
};

function getGameAvatarBadgeSVG(avatarStr, color = '#7c6ff7') {
  return getTokenSvg(avatarStr, color, { label: `${getTokenType(avatarStr)} token` });
  const type = AVATAR_TYPES[avatarStr] || avatarStr || 'rocket';
  const iconPaths = {
    rocket: `<circle cx="12" cy="7.5" r="2.8"/><path d="M8.2 19c.7-4 2-6.1 3.8-6.1s3.1 2.1 3.8 6.1"/><path d="M7.4 19.4h9.2"/>`,
    ufo: `<path d="M5 12.5c1.8-3 12.2-3 14 0"/><path d="M4 13.5c1.2 2 14.8 2 16 0"/><path d="M8 15.5h.01M12 16h.01M16 15.5h.01"/>`,
    robot: `<rect x="7" y="7" width="10" height="9" rx="2"/><path d="M12 7V4"/><path d="M9.5 11h.01M14.5 11h.01"/><path d="M10 14h4"/>`,
    diamond: `<path d="M6 8h12l-6 11Z"/><path d="m6 8 3-4h6l3 4"/><path d="M9 8 12 4l3 4"/>`,
    crown: `<path d="m5 8 4 4 3-6 3 6 4-4-2 9H7Z"/><path d="M7 20h10"/>`
  };
  const safeType = String(type).replace(/[^a-z0-9_-]/gi, '');
  const path = iconPaths[type] || iconPaths.rocket;
  return `
    <svg class="token-svg token-svg--badge" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="panelToken-${safeType}" x1="6" y1="4" x2="26" y2="28" gradientUnits="userSpaceOnUse">
          <stop stop-color="#ffffff" stop-opacity=".3"/>
          <stop offset="1" stop-color="#000000" stop-opacity=".14"/>
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="13.2" fill="${color}"/>
      <circle cx="16" cy="16" r="13.2" fill="url(#panelToken-${safeType})"/>
      <circle cx="16" cy="16" r="13.2" fill="none" stroke="rgba(255,255,255,.92)" stroke-width="2.2"/>
      <g fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
        ${path}
      </g>
    </svg>
  `;
}

let panelContainer = null;
let cardRefs = {};  // playerId -> { card, moneyEl, propsEl, turnBadge, ... }
let prevMoney = {}; // for change animation
let localPlayerId = null;
let styleInjected = false;

function injectStyles() {
  // Styles have been refactored and centralized in src/styles/game.css
}

/**
 * Build a single player card element.
 */
function buildCard(player, isSelf, board) {
  const colorIdx = player.colorIndex ?? player.color ?? 0;
  const pcolor = getPlayerColor(player, Number.isInteger(colorIdx) ? colorIdx : 0);
  const pavatar = getPlayerAvatar(player);
  const avatarType = PLAYER_AVATAR_TYPES[player.avatarIndex]
    || PLAYER_AVATAR_TYPES[PLAYER_AVATARS.indexOf(pavatar)]
    || AVATAR_TYPES[pavatar]
    || 'rocket';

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
  turnBadge.textContent = '▶ TURN';
  turnBadge.style.background = pcolor;
  turnBadge.style.color = '#0f172a';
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
  avatarEl.innerHTML = getGameAvatarBadgeSVG(avatarType, pcolor);
  topRow.appendChild(avatarEl);

  const infoEl = document.createElement('div');
  infoEl.className = 'pc-info';

  const nameEl = document.createElement('div');
  nameEl.className = 'pc-name';
  nameEl.textContent = player.name || player.username || `Player ${colorIdx + 1}`;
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
  propsEl.className = 'pc-props';
  renderPropertyDots(propsEl, player.properties || [], board);
  card.appendChild(propsEl);

  prevMoney[player.id] = player.money ?? 1500;

  return {
    card, moneyEl, propsEl, turnBadge, nameEl,
    pcolor, avatarEl, disconnDot,
  };
}

/**
 * Render small colored dots for owned properties.
 */
function renderPropertyDots(container, properties, board) {
  container.innerHTML = '';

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
    const g = p.group || 'brown';
    groups[g] = (groups[g] || 0) + 1;
  });

  Object.entries(groups).forEach(([group, count]) => {
    for (let i = 0; i < count; i++) {
      const dot = document.createElement('span');
      dot.className = 'pc-prop-dot';
      dot.style.background = GROUP_COLORS[group] || '#888';
      dot.title = `${group} property`;
      container.appendChild(dot);
    }
  });

  if (railroads > 0) {
    const lbl = document.createElement('span');
    lbl.className = 'pc-prop-label';
    lbl.textContent = `🚂${railroads}`;
    container.appendChild(lbl);
  }

  if (utilities > 0) {
    const lbl = document.createElement('span');
    lbl.className = 'pc-prop-label';
    lbl.textContent = `⚡${utilities}`;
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
  injectStyles();

  localPlayerId = currentPlayerId;
  cardRefs = {};
  prevMoney = {};

  panelContainer = document.createElement('div');
  panelContainer.className = 'player-panel';

  const header = document.createElement('div');
  header.className = 'player-panel-header';
  header.textContent = '👥 Players';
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

    // Turn
    const isTurn = p.id === currentTurn;
    refs.card.classList.toggle('is-turn', isTurn);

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
