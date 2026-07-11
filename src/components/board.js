// ─── Monopoly Board Component ─────────────────────────────────
// Renders a classic Monopoly board as an 11×11 CSS grid.
// Exports createBoard(container, gameState) and updateBoard(gameState).

import { GROUP_COLORS, getShortTileName } from '../utils/gameRulesView.js';
import {
  PLAYER_COLORS,
  getPlayerAvatar,
  getPlayerColor,
  getTokenSvg,
  getTokenType
} from '../utils/playerIdentity.js';
import {
  getMarkerOffset,
  getMovementPath,
  positionToGrid,
  sortPlayersForMarkers,
} from '../utils/boardPositionMap.js';
import { getBrandMarkSvg } from '../utils/brand.js';

// Shared identity palette imported from utils/playerIdentity.js.
const PLAYER_AVATARS = ['🚀', '🛸', '👾', '💎', '👑'];

const AVATAR_MAP = {
  '🚀': 'rocket',
  '🛸': 'ufo',
  '👾': 'robot',
  '💎': 'diamond',
  '👑': 'crown'
};

function getVectorTokenSVG(avatarStr, color = '#7c6ff7') {
  return getTokenSvg(avatarStr, color, { label: `${getTokenType(avatarStr)} token` });
  const type = AVATAR_MAP[avatarStr] || avatarStr;
  const iconPaths = {
    rocket: `<circle cx="12" cy="7.5" r="2.8"/><path d="M8.2 19c.7-4 2-6.1 3.8-6.1s3.1 2.1 3.8 6.1"/><path d="M7.4 19.4h9.2"/>`,
    ufo: `<path d="M5 12.5c1.8-3 12.2-3 14 0"/><path d="M4 13.5c1.2 2 14.8 2 16 0"/><path d="M8 15.5h.01M12 16h.01M16 15.5h.01"/>`,
    robot: `<rect x="7" y="7" width="10" height="9" rx="2"/><path d="M12 7V4"/><path d="M9.5 11h.01M14.5 11h.01"/><path d="M10 14h4"/>`,
    diamond: `<path d="M6 8h12l-6 11Z"/><path d="m6 8 3-4h6l3 4"/><path d="M9 8 12 4l3 4"/>`,
    crown: `<path d="m5 8 4 4 3-6 3 6 4-4-2 9H7Z"/><path d="M7 20h10"/>`
  };
  const path = iconPaths[type] || iconPaths.rocket;
  return `
    <svg class="token-svg token-svg--badge" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="tokenGlow-${String(type).replace(/[^a-z0-9_-]/gi, '')}" x1="6" y1="4" x2="26" y2="28" gradientUnits="userSpaceOnUse">
          <stop stop-color="#ffffff" stop-opacity=".28"/>
          <stop offset="1" stop-color="#000000" stop-opacity=".12"/>
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="13.2" fill="${color}"/>
      <circle cx="16" cy="16" r="13.2" fill="url(#tokenGlow-${String(type).replace(/[^a-z0-9_-]/gi, '')})"/>
      <circle cx="16" cy="16" r="13.2" fill="none" stroke="rgba(255,255,255,.92)" stroke-width="2.2"/>
      <g fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 0)">
        ${path}
      </g>
    </svg>
  `;
  
  if (type === 'rocket') {
    return `
      <svg class="token-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:100%; height:100%;">
        <path d="M4.5 16.5c-1.5 1.26-2.5 3.19-2.5 5.5h20c0-2.31-1-4.24-2.5-5.5" stroke="#fff" />
        <path d="M12 2C7.5 2 4 10 4 16h16c0-6-3.5-14-8-14Z" fill="${color}" stroke="#fff" />
        <circle cx="12" cy="9" r="2" fill="#fff" />
      </svg>
    `;
  }
  if (type === 'ufo') {
    return `
      <svg class="token-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:100%; height:100%;">
        <path d="M2 13c0-3.5 4.5-6.5 10-6.5s10 3 10 6.5" fill="${color}" stroke="#fff" />
        <ellipse cx="12" cy="14" rx="10" ry="3" fill="${color}" stroke="#fff" stroke-width="1.5" />
        <circle cx="7" cy="14" r="1" fill="#fff" />
        <circle cx="12" cy="14" r="1" fill="#fff" />
        <circle cx="17" cy="14" r="1" fill="#fff" />
        <path d="M9 17l-2 3" stroke="#fff" />
        <path d="M15 17l2 3" stroke="#fff" />
      </svg>
    `;
  }
  if (type === 'robot') {
    return `
      <svg class="token-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:100%; height:100%;">
        <rect x="5" y="7" width="14" height="12" rx="2" fill="${color}" stroke="#fff" />
        <circle cx="9" cy="11" r="1" fill="#fff" />
        <circle cx="15" cy="11" r="1" fill="#fff" />
        <path d="M9 15h6" stroke="#fff" stroke-width="1.5" />
        <path d="M12 7V3" stroke="#fff" />
        <circle cx="12" cy="3" r="1" fill="#fff" />
        <path d="M5 12H3" stroke="#fff" />
        <path d="M21 12h-2" stroke="#fff" />
      </svg>
    `;
  }
  if (type === 'diamond') {
    return `
      <svg class="token-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:100%; height:100%;">
        <path d="M6 3h12l4 6-10 12L2 9z" fill="${color}" stroke="#fff" stroke-width="1.5" />
        <path d="M11 3 8 9l4 12 4-12-3-6" stroke="#fff" />
        <path d="M2 9h20" stroke="#fff" />
      </svg>
    `;
  }
  if (type === 'crown') {
    return `
      <svg class="token-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:100%; height:100%;">
        <path d="M2 4l3 12h14l3-12-6 7-4-7-4 7-6-7z" fill="${color}" stroke="#fff" stroke-width="1.5" />
        <path d="M3 20h18" stroke="#fff" stroke-width="2" />
      </svg>
    `;
  }
  return `<span class="fallback-token-emoji">${avatarStr}</span>`;
}

/* ── Default 40-space board (matches server Indian map) ── */
const DEFAULT_BOARD = [
  { position: 0,  name: 'GO',                 type: 'go',              group: null },
  { position: 1,  name: 'Kochi Fort',         type: 'property',        price: 60,  group: 'brown' },
  { position: 2,  name: 'Community Chest',    type: 'community-chest', group: null },
  { position: 3,  name: 'Jaipur Bazaar',      type: 'property',        price: 60,  group: 'brown' },
  { position: 4,  name: 'Income Tax',         type: 'tax',             price: 200, group: null },
  { position: 5,  name: 'Indian Railways',    type: 'railroad',        price: 200, group: 'railroad' },
  { position: 6,  name: 'Ahmedabad',          type: 'property',        price: 100, group: 'light-blue' },
  { position: 7,  name: 'Chance',             type: 'chance',          group: null },
  { position: 8,  name: 'Pune',               type: 'property',        price: 100, group: 'light-blue' },
  { position: 9,  name: 'Hyderabad',          type: 'property',        price: 120, group: 'light-blue' },
  { position: 10, name: 'Jail / Just Visiting', type: 'jail',           group: null },
  { position: 11, name: 'Chennai',            type: 'property',        price: 140, group: 'pink' },
  { position: 12, name: 'Power Grid',         type: 'utility',         price: 150, group: 'utility' },
  { position: 13, name: 'Bengaluru',          type: 'property',        price: 140, group: 'pink' },
  { position: 14, name: 'Mysuru',             type: 'property',        price: 160, group: 'pink' },
  { position: 15, name: 'Konkan Rail',        type: 'railroad',        price: 200, group: 'railroad' },
  { position: 16, name: 'Kolkata',            type: 'property',        price: 180, group: 'orange' },
  { position: 17, name: 'Community Chest',    type: 'community-chest', group: null },
  { position: 18, name: 'Lucknow',            type: 'property',        price: 180, group: 'orange' },
  { position: 19, name: 'Chandigarh',         type: 'property',        price: 200, group: 'orange' },
  { position: 20, name: 'Free Parking',       type: 'free-parking',    group: null },
  { position: 21, name: 'Goa Panaji',         type: 'property',        price: 220, group: 'red' },
  { position: 22, name: 'Chance',             type: 'chance',          group: null },
  { position: 23, name: 'Kochi Marine',       type: 'property',        price: 220, group: 'red' },
  { position: 24, name: 'Mumbai Bandra',      type: 'property',        price: 240, group: 'red' },
  { position: 25, name: 'Delhi Metro',        type: 'railroad',        price: 200, group: 'railroad' },
  { position: 26, name: 'Agra',               type: 'property',        price: 260, group: 'yellow' },
  { position: 27, name: 'Varanasi',           type: 'property',        price: 260, group: 'yellow' },
  { position: 28, name: 'Water Works',        type: 'utility',         price: 150, group: 'utility' },
  { position: 29, name: 'Amritsar',           type: 'property',        price: 280, group: 'yellow' },
  { position: 30, name: 'Go to Jail',         type: 'go-to-jail',      group: null },
  { position: 31, name: 'New Delhi',          type: 'property',        price: 300, group: 'green' },
  { position: 32, name: 'Mumbai Point',       type: 'property',        price: 300, group: 'green' },
  { position: 33, name: 'Community Chest',    type: 'community-chest', group: null },
  { position: 34, name: 'Bengaluru Tech',     type: 'property',        price: 320, group: 'green' },
  { position: 35, name: 'Vande Bharat',       type: 'railroad',        price: 200, group: 'railroad' },
  { position: 36, name: 'Chance',             type: 'chance',          group: null },
  { position: 37, name: 'Kashmir Valley',     type: 'property',        price: 350, group: 'dark-blue' },
  { position: 38, name: 'Luxury Tax',         type: 'tax',             price: 100, group: null },
  { position: 39, name: 'Andaman Isles',      type: 'property',        price: 400, group: 'dark-blue' },
];

function resolveBoardSpaces(gameState) {
  const board = gameState?.board;
  return Array.isArray(board) && board.length === 40 ? board : DEFAULT_BOARD;
}

const GROUP_HEX = GROUP_COLORS;

function getTileIcon(space) {
  switch (space.type) {
    case 'go':
      return `
        <svg viewBox="0 0 24 24" fill="none" stroke="#34d399" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" class="board-svg-icon">
          <path d="M5 12h12"></path>
          <path d="m13 7 5 5-5 5"></path>
          <path d="M5 6v12"></path>
        </svg>
      `;
    case 'jail':
      return `
        <svg viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="board-svg-icon">
          <rect x="3" y="3" width="18" height="18" rx="2"></rect>
          <line x1="9" y1="3" x2="9" y2="21"></line>
          <line x1="15" y1="3" x2="15" y2="21"></line>
          <line x1="3" y1="9" x2="21" y2="9"></line>
          <line x1="3" y1="15" x2="21" y2="15"></line>
        </svg>
      `;
    case 'parking':
    case 'free-parking':
      return `
        <svg viewBox="0 0 24 24" fill="none" class="board-svg-icon" aria-hidden="true">
          <rect x="5" y="4" width="14" height="16" rx="3" fill="rgba(56,189,248,.08)" stroke="#38bdf8" stroke-width="1.8"></rect>
          <path d="M9.5 17V7.5H13a3 3 0 0 1 0 6H9.5" stroke="#e0f2fe" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"></path>
        </svg>
      `;
    case 'gotojail':
    case 'go-to-jail':
      return `
        <svg viewBox="0 0 24 24" fill="none" stroke="#ff5c5c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="board-svg-icon">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
        </svg>
      `;
    case 'community':
    case 'community-chest':
      return `
        <svg viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="board-svg-icon">
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
        </svg>
      `;
    case 'chance':
      return `
        <svg viewBox="0 0 24 24" fill="none" stroke="#f472b6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="board-svg-icon">
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
      `;
    case 'tax':
      if (space.name.toLowerCase().includes('income')) {
        return `
          <svg viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="board-svg-icon">
            <line x1="12" y1="1" x2="12" y2="23"></line>
            <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
          </svg>
        `;
      } else {
        return `
          <svg viewBox="0 0 24 24" fill="none" stroke="#c084fc" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="board-svg-icon">
            <path d="M6 3h12l4 6-10 12L2 9z"></path>
            <path d="M11 3 8 9l4 12 4-12-3-6"></path>
            <path d="M2 9h20"></path>
          </svg>
        `;
      }
    case 'railroad':
      return `
        <svg viewBox="0 0 24 24" fill="none" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="board-svg-icon">
          <rect x="4" y="3" width="16" height="14" rx="2"></rect>
          <path d="M4 11h16M12 3v8M8 17l-2 4M16 17l2 4"></path>
          <circle cx="8" cy="14" r="1" fill="currentColor"></circle>
          <circle cx="16" cy="14" r="1" fill="currentColor"></circle>
        </svg>
      `;
    case 'utility':
      if (space.name.toLowerCase().includes('water')) {
        return `
          <svg viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="board-svg-icon">
            <path d="M7 10h10M12 6V3M8 3h8M12 10v6a3 3 0 0 0 3 3h3"></path>
          </svg>
        `;
      } else {
        return `
          <svg viewBox="0 0 24 24" fill="none" stroke="#facc15" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="board-svg-icon">
            <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A5 5 0 0 0 8 8c0 1.3.5 2.6 1.5 3.5.8.8 1.3 1.5 1.5 2.5"></path>
            <path d="M9 18h6M10 22h4"></path>
          </svg>
        `;
      }
    case 'property':
    default:
      return `<svg class="board-svg-icon" viewBox="0 0 24 24" fill="none" stroke="var(--group-color, #a78bfa)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity: 0.85;"><path d="M3 21h18M9 21V9a3 3 0 0 1 6 0v12M4 9h4M16 9h4M4 14h4M16 14h4"/></svg>`;
  }
}

let boardEl = null;
let tileRefs = {};   // position -> { el, tokenContainer, ownerGlow, housesEl }
let centerEl = null;
let tokensLayerEl = null;
let playerTokens = {}; // playerId -> tokenElement
let styleInjected = false;
let boardResizeObserver = null;
let lastBoardState = null;
let lastBoardSide = 0;

function injectStyles() {
  // Styles have been refactored and centralized in src/styles/board.css
}

/* ── Build a single tile element ─────────────────────────────── */
function buildTile(space, edge) {
  const tile = document.createElement('div');
  tile.className = 'board-tile';
  tile.setAttribute('data-pos', space.position);
  tile.setAttribute('data-edge', edge);
  tile.setAttribute('data-type', space.type || 'property');
  // Use custom CSS tooltip instead of native title tooltip
  const tooltipText = space.price ? `${space.name} ($${space.price})` : space.name;
  tile.setAttribute('data-tooltip', tooltipText);

  const isCorner = [0, 10, 20, 30].includes(space.position);
  if (isCorner) tile.classList.add('corner');

  // Color band for property groups
  const groupColor = GROUP_HEX[space.group];
  if (groupColor && space.type === 'property') {
    const band = document.createElement('div');
    band.className = 'tile-color-band';
    tile.style.setProperty('--group-color', groupColor);
    tile.appendChild(band);
  }

  // Wrap name, price, badge, and icons in a tile-content container
  const content = document.createElement('div');
  content.className = 'tile-content';

  // Normal property tiles use text and color strips; special spaces keep icons.
  if (space.type !== 'property') {
    const icon = document.createElement('div');
    icon.className = 'tile-icon';
    icon.innerHTML = getTileIcon(space);
    content.appendChild(icon);
  }

  // Name
  const name = document.createElement('div');
  name.className = 'tile-name';
  name.textContent = getShortTileName(space);
  name.setAttribute('aria-label', space.name);
  content.appendChild(name);

  // Price
  if (space.price && (space.type === 'property' || space.type === 'railroad' || space.type === 'utility')) {
    const price = document.createElement('div');
    price.className = 'tile-price';
    price.textContent = `$${space.price}`;
    content.appendChild(price);
  }

  tile.appendChild(content);

  // Owner glow (hidden by default)
  const ownerGlow = document.createElement('div');
  ownerGlow.className = 'tile-owner-glow';
  tile.appendChild(ownerGlow);

  // Houses container
  const housesEl = document.createElement('div');
  housesEl.className = 'tile-houses';
  tile.appendChild(housesEl);

  // Token container
  const tokenContainer = document.createElement('div');
  tokenContainer.className = 'tile-tokens';
  tile.appendChild(tokenContainer);

  return { el: tile, tokenContainer, ownerGlow, housesEl };
}

/**
 * Create the board and append to container.
 * @param {HTMLElement} container
 * @param {object} gameState – { board (array of 40 spaces), players, currentTurnPlayerId }
 * @param {Function} clickCallback - callback when a tile is clicked
 * @returns {{ boardEl: HTMLElement, centerEl: HTMLElement, boardWrapper: HTMLElement }}
 */
export function createBoard(container, gameState, clickCallback) {
  injectStyles();

  tileRefs = {};
  const spaces = resolveBoardSpaces(gameState);

  boardEl = document.createElement('div');
  boardEl.className = 'monopoly-board';
  boardEl.style.setProperty('--board-pad', '5px');
  boardEl.style.setProperty('--board-gap', '4px');

  // Place all 40 tiles
  for (let pos = 0; pos < 40; pos++) {
    const space = spaces[pos] || DEFAULT_BOARD[pos];
    const { row, col, edge } = positionToGrid(pos);
    const { el, tokenContainer, ownerGlow, housesEl } = buildTile(space, edge);

    el.style.gridRow = `${row + 1}`;
    el.style.gridColumn = `${col + 1}`;
    
    // Make tiles visually interactive and bind click events
    el.style.cursor = 'pointer';
    el.addEventListener('click', () => {
      if (clickCallback) {
        const liveBoard = resolveBoardSpaces(gameState);
        const currentSpace = liveBoard[pos] || space;
        clickCallback(currentSpace, el);
      }
    });

    tileRefs[pos] = { el, tokenContainer, ownerGlow, housesEl, space };
    boardEl.appendChild(el);
  }

  // Center area
  centerEl = document.createElement('div');
  centerEl.className = 'board-center';

  const holoGrid = document.createElement('div');
  holoGrid.className = 'board-center-hologrid';
  centerEl.appendChild(holoGrid);

  // Status / Turn Indicator at top
  const turnStatus = document.createElement('div');
  turnStatus.id = 'board-center-turn-status';
  turnStatus.className = 'board-center-status';
  centerEl.appendChild(turnStatus);

  const title = document.createElement('div');
  title.className = 'board-center-title';
  title.innerHTML = `
    <div class="board-center-brand">
      ${getBrandMarkSvg({ className: 'board-center-brand__mark', title: 'Monotrade board mark' })}
      <span>Monotrade</span>
    </div>
  `;
  centerEl.appendChild(title);

  const sub = document.createElement('div');
  sub.className = 'board-center-sub';
  sub.textContent = 'Live board';
  centerEl.appendChild(sub);

  const diceSlot = document.createElement('div');
  diceSlot.className = 'board-center-dice';
  diceSlot.id = 'board-dice-slot';
  centerEl.appendChild(diceSlot);

  // Recent Log Event at bottom
  const recentEvent = document.createElement('div');
  recentEvent.id = 'board-center-recent-event';
  recentEvent.className = 'board-center-event';
  centerEl.appendChild(recentEvent);

  boardEl.appendChild(centerEl);

  tokensLayerEl = document.createElement('div');
  tokensLayerEl.className = 'board-tokens-layer';
  boardEl.appendChild(tokensLayerEl);

  playerTokens = {};

  const boardWrapper = document.createElement('div');
  boardWrapper.className = 'monopoly-board-wrapper';
  boardWrapper.appendChild(boardEl);
  container.appendChild(boardWrapper);

  // CSS owns the square. JS only publishes resolved size and re-snaps tokens.
  const resizeBoardResponsive = () => {
    if (!boardEl) return;
    const rect = boardEl.getBoundingClientRect();
    const side = Math.floor(Math.min(rect.width, rect.height));
    if (side <= 0 || side === lastBoardSide) return;
    lastBoardSide = side;
    boardEl.style.setProperty('--board-size', `${side}px`);
    if (lastBoardState) {
      // Re-run token layout after board geometry settles
      requestAnimationFrame(() => {
        if (lastBoardState) updateBoard(lastBoardState);
      });
    }
  };
  if (boardResizeObserver) boardResizeObserver.disconnect();
  boardResizeObserver = new ResizeObserver(resizeBoardResponsive);
  boardResizeObserver.observe(boardEl);
  requestAnimationFrame(resizeBoardResponsive);

  // Initial render
  if (gameState) updateBoard(gameState);

  return { boardEl, centerEl, boardWrapper };
}

/**
 * Update the board to reflect current game state.
 * @param {object} gameState – { players, currentTurnPlayerId, properties (ownership map) }
 */
export function updateBoard(gameState) {
  if (!boardEl || !gameState) return;
  lastBoardState = gameState;

  const players = gameState.players || [];
  const currentTurn = gameState.currentTurnPlayerId;

  // Update center turn status texts
  if (centerEl) {
    const statusEl = centerEl.querySelector('#board-center-turn-status');
    if (statusEl) {
      const currentTurnId = gameState.currentTurnPlayerId;
      const myId = gameState.myPlayerId;
      const activePlayer = players.find(p => p.id === currentTurnId);
      
      if (activePlayer) {
        if (currentTurnId === myId) {
          statusEl.innerHTML = `<span class="your-turn">Your turn</span>`;
        } else {
          statusEl.innerHTML = `<span>${activePlayer.name}'s turn</span>`;
        }
      } else {
        statusEl.innerHTML = `<span>Synchronizing...</span>`;
      }
    }
  }

  // 1. Group active players by position for overlap clustering
  const playersByPosition = {};
  players.forEach(player => {
    if (player.isBankrupt) return;
    const pos = player.position ?? 0;
    if (!playersByPosition[pos]) playersByPosition[pos] = [];
    playersByPosition[pos].push(player);
  });

  // 2. Track seen player IDs to clean up disconnected/removed players later
  const activePlayerIds = new Set();

  // 3. Position player tokens in our tokens overlay layer
  if (tokensLayerEl) {
    Object.entries(playersByPosition).forEach(([posStr, unsortedPlayers]) => {
      const pos = parseInt(posStr, 10);
      const { row, col } = positionToGrid(pos);
      const posPlayers = sortPlayersForMarkers(unsortedPlayers);

      const total = posPlayers.length;
      posPlayers.forEach((player, idx) => {
        activePlayerIds.add(player.id);

        const avatarStr = player.emoji || player.avatar || '🚀';
        const type = AVATAR_MAP[avatarStr] || 'rocket';

        let token = playerTokens[player.id];
        if (!token) {
          token = document.createElement('div');
          tokensLayerEl.appendChild(token);
          playerTokens[player.id] = token;
        }

        const colorIdx = player.colorIndex ?? player.color ?? 0;
        const pcolor = PLAYER_COLORS[colorIdx] || PLAYER_COLORS[0];

        // Reset and set class/styles depending on token type
        token.className = 'player-token player-token-svg';
        token.style.setProperty('--token-color', pcolor);
        token.style.background = ''; // Clear inline background

        token.innerHTML = getVectorTokenSVG(avatarStr, pcolor);

        token.title = player.username || player.name || 'Player';
        token.tabIndex = 0;
        token.setAttribute('role', 'img');
        token.setAttribute(
          'aria-label',
          `${player.username || player.name || 'Player'} token on ${resolveBoardSpaces(gameState)[pos]?.name || `space ${pos}`}`,
        );

        token.classList.toggle('current-player', player.id === currentTurn);

        // Compute base factors, offset at Jail tile (pos === 10)
        let colFactor = 0.5;
        let rowFactor = 0.5;
        let dx = 0;
        let dy = 0;

        if (pos === 10) {
          if (player.inJail) {
            // Top-right area of Jail cell
            colFactor = 0.72;
            rowFactor = 0.28;
          } else {
            // Bottom-left area of Just Visiting cell
            colFactor = 0.28;
            rowFactor = 0.72;
          }

          // Cluster only within same group (In Jail vs Just Visiting)
          const sameStatePlayers = posPlayers.filter(p => !!p.inJail === !!player.inJail);
          const sameStateIdx = sameStatePlayers.findIndex(p => p.id === player.id);
          const totalSame = sameStatePlayers.length;
          if (totalSame > 1) {
            const offset = getMarkerOffset(sameStateIdx, totalSame, 8);
            dx = offset.x;
            dy = offset.y;
          }
        } else {
          if (total > 1) {
            const offset = getMarkerOffset(idx, total, 12);
            dx = offset.x;
            dy = offset.y;
          }
        }

        // Position tokens from the live tile box so map layout always stays aligned
        const tileRef = tileRefs[pos];
        if (tileRef?.el) {
          const tile = tileRef.el;
          const left = tile.offsetLeft + tile.offsetWidth * colFactor;
          const top = tile.offsetTop + tile.offsetHeight * rowFactor;
          token.style.left = `${left}px`;
          token.style.top = `${top}px`;
        } else {
          // Fallback grid math if a tile ref is missing
          const cellWidthExpr = `((100% - (var(--board-pad) * 2) - (var(--board-gap) * 10)) / 11)`;
          token.style.left = `calc(var(--board-pad) + (${col} + ${colFactor}) * ${cellWidthExpr} + ${col} * var(--board-gap))`;
          token.style.top = `calc(var(--board-pad) + (${row} + ${rowFactor}) * ${cellWidthExpr} + ${row} * var(--board-gap))`;
        }
        token.style.setProperty('--token-dx', `${dx}px`);
        token.style.setProperty('--token-dy', `${dy}px`);
      });
    });

    // Clean up bankrupt, disconnected, or left player tokens
    Object.keys(playerTokens).forEach(id => {
      if (!activePlayerIds.has(id)) {
        playerTokens[id].remove();
        delete playerTokens[id];
      }
    });
  }

  // Update ownership glows & houses
  const ownedProperties = gameState.ownedProperties || {};
  // ownedProperties format: { position: { ownerId, houses } }
  const spaces = resolveBoardSpaces(gameState);

  for (let pos = 0; pos < 40; pos++) {
    const ref = tileRefs[pos];
    if (!ref) continue;

    // Keep tile labels/icons in sync with the authoritative server board map
    if (spaces[pos]) {
      const spaceData = spaces[pos];
      const prev = ref.space || {};
      const typeChanged = prev.type !== spaceData.type;
      const nameChanged = prev.name !== spaceData.name;
      const groupChanged = prev.group !== spaceData.group;
      const priceChanged = prev.price !== spaceData.price;

      if (typeChanged || nameChanged || groupChanged || priceChanged) {
        ref.el.setAttribute('data-type', spaceData.type || 'property');
        ref.space = spaceData;

        const content = ref.el.querySelector('.tile-content');
        if (content) {
          let iconEl = content.querySelector('.tile-icon');
          if (spaceData.type !== 'property') {
            if (!iconEl) {
              iconEl = document.createElement('div');
              iconEl.className = 'tile-icon';
              content.insertBefore(iconEl, content.firstChild);
            }
            if (typeChanged || nameChanged) {
              iconEl.innerHTML = getTileIcon(spaceData);
            }
          } else if (iconEl) {
            iconEl.remove();
          }

          const nameEl = content.querySelector('.tile-name');
          if (nameEl) {
            nameEl.textContent = getShortTileName(spaceData);
            nameEl.setAttribute('aria-label', spaceData.name);
          }

          let priceEl = content.querySelector('.tile-price');
          const showPrice = spaceData.price && (spaceData.type === 'property' || spaceData.type === 'railroad' || spaceData.type === 'utility');
          if (showPrice) {
            if (!priceEl) {
              priceEl = document.createElement('div');
              priceEl.className = 'tile-price';
              content.appendChild(priceEl);
            }
            priceEl.textContent = `$${spaceData.price}`;
          } else if (priceEl) {
            priceEl.remove();
          }
        }

        const tooltipText = spaceData.price ? `${spaceData.name} ($${spaceData.price})` : spaceData.name;
        ref.el.setAttribute('data-tooltip', tooltipText);
        ref.el.title = spaceData.name;

        const bandColor = GROUP_HEX[spaceData.group];
        let bandEl = ref.el.querySelector('.tile-color-band');
        if (bandColor && spaceData.type === 'property') {
          ref.el.style.setProperty('--group-color', bandColor);
          if (!bandEl) {
            bandEl = document.createElement('div');
            bandEl.className = 'tile-color-band';
            ref.el.appendChild(bandEl);
          }
        } else if (bandEl) {
          bandEl.remove();
          ref.el.style.removeProperty('--group-color');
        }
      }
    }

    const isMortgaged = gameState.mortgagedProperties && gameState.mortgagedProperties.includes(pos);
    ref.el.classList.toggle('mortgaged', isMortgaged);

    const propData = ownedProperties[pos];
    if (propData && propData.ownerId) {
      // Find owner's color
      const owner = players.find(p => p.id === propData.ownerId);
      const colorIdx = owner ? (owner.colorIndex ?? owner.color ?? 0) : 0;
      const ownerColor = PLAYER_COLORS[colorIdx];

      ref.ownerGlow.classList.add('owned');
      ref.ownerGlow.style.boxShadow = `inset 0 0 12px ${ownerColor}44, 0 0 6px ${ownerColor}33`;

      // Houses
      ref.housesEl.innerHTML = '';
      const houses = propData.houses || 0;
      if (houses === 5) {
        // Hotel
        const h = document.createElement('div');
        h.className = 'hotel-dot';
        h.title = 'Hotel';
        ref.housesEl.appendChild(h);
      } else {
        for (let i = 0; i < houses; i++) {
          const h = document.createElement('div');
          h.className = 'house-dot';
          h.title = `House ${i + 1}`;
          ref.housesEl.appendChild(h);
        }
      }
    } else {
      ref.ownerGlow.classList.remove('owned');
      ref.ownerGlow.style.boxShadow = '';
      ref.housesEl.innerHTML = '';
    }
  }
}

/**
 * Animate a player token moving step-by-step from one position to another.
 * Optionally teleports to a final position (e.g. Jail) after the step animation finishes.
 * @param {string} playerId
 * @param {number} fromPos
 * @param {number} toPos
 * @param {object} gameState
 * @param {number} [teleportToPos]
 * @param {boolean} [teleportInJail]
 * @returns {Promise<void>}
 */
export function animateTokenMove(playerId, fromPos, toPos, gameState, teleportToPos, teleportInJail) {
  const token = playerTokens[playerId];
  const player = gameState.players?.find((candidate) => candidate.id === playerId);
  const steps = getMovementPath(fromPos, toPos);
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const stepDuration = reducedMotion ? 0 : 86;

  const moveTokenTo = (position) => {
    const tile = tileRefs[position]?.el;
    if (!tile || !token) return;
    token.style.left = `${tile.offsetLeft + tile.offsetWidth * 0.5}px`;
    token.style.top = `${tile.offsetTop + tile.offsetHeight * 0.5}px`;
    token.style.setProperty('--token-dx', '0px');
    token.style.setProperty('--token-dy', '0px');
    token.setAttribute('data-moving-position', String(position));
  };

  return new Promise((resolve) => {
    let stepIndex = 0;

    const finish = () => {
      const finalPosition = teleportToPos !== undefined ? teleportToPos : toPos;
      moveTokenTo(finalPosition);
      if (player) {
        player.position = finalPosition;
        if (teleportInJail !== undefined) player.inJail = teleportInJail;
      }
      if (token) {
        token.classList.add('landing');
        setTimeout(() => token.classList.remove('landing'), reducedMotion ? 0 : 260);
      }
      resolve();
    };

    const advance = () => {
      if (stepIndex >= steps.length) {
        if (teleportToPos !== undefined && teleportToPos !== toPos && !reducedMotion) {
          setTimeout(finish, 130);
        } else {
          finish();
        }
        return;
      }

      moveTokenTo(steps[stepIndex]);
      stepIndex += 1;
      if (stepDuration === 0) {
        advance();
      } else {
        setTimeout(advance, stepDuration);
      }
    };

    advance();
  });
}

/**
 * Get the center element (for mounting dice, etc.).
 * @returns {HTMLElement|null}
 */
export function getBoardCenter() {
  return centerEl;
}

/**
 * Get the dice slot element inside the board center.
 * @returns {HTMLElement|null}
 */
export function getDiceSlot() {
  return document.getElementById('board-dice-slot');
}

export function destroyBoard() {
  boardResizeObserver?.disconnect();
  boardResizeObserver = null;
  boardEl = null;
  centerEl = null;
  tokensLayerEl = null;
  tileRefs = {};
  playerTokens = {};
  lastBoardState = null;
  lastBoardSide = 0;
}
