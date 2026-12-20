// ─── Monopoly Board Component ─────────────────────────────────
// Renders a classic Monopoly board as an 11×11 CSS grid.
// Exports createBoard(container, gameState) and updateBoard(gameState).

import { GROUP_COLORS, getShortTileName } from '../utils/gameRulesView.js';
import {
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

import { getTileIcon } from '../utils/tileIcons.js';
import '../styles/tiles.css';
import '../styles/table-layout.css';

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
  { position: 23, name: 'Jodhpur',            type: 'property',        price: 220, group: 'red' },
  { position: 24, name: 'Mumbai Bandra',      type: 'property',        price: 240, group: 'red' },
  { position: 25, name: 'Delhi Metro',        type: 'railroad',        price: 200, group: 'railroad' },
  { position: 26, name: 'Agra',               type: 'property',        price: 260, group: 'yellow' },
  { position: 27, name: 'Varanasi',           type: 'property',        price: 260, group: 'yellow' },
  { position: 28, name: 'Water Works',        type: 'utility',         price: 150, group: 'utility' },
  { position: 29, name: 'Amritsar',           type: 'property',        price: 280, group: 'yellow' },
  { position: 30, name: 'Go to Jail',         type: 'go-to-jail',      group: null },
  { position: 31, name: 'New Delhi',          type: 'property',        price: 300, group: 'green' },
  { position: 32, name: 'Surat',              type: 'property',        price: 300, group: 'green' },
  { position: 33, name: 'Community Chest',    type: 'community-chest', group: null },
  { position: 34, name: 'Nagpur',             type: 'property',        price: 320, group: 'green' },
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
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'board-tile';
  tile.setAttribute('data-pos', space.position);
  tile.setAttribute('data-edge', edge);
  tile.setAttribute('data-type', space.type || 'property');
  // Use custom CSS tooltip instead of native title tooltip
  const tooltipText = space.price ? `${space.name} ($${space.price})` : space.name;
  tile.setAttribute('data-tooltip', tooltipText);
  tile.setAttribute('aria-label', tooltipText);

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

  const icon = document.createElement('div');
  icon.className = 'tile-icon';
  icon.innerHTML = getTileIcon(space);
  content.appendChild(icon);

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
      ${getBrandMarkSvg({ className: 'board-center-brand__mark', title: 'MonoTrade board mark' })}
      <span>Mono<strong>Trade</strong></span>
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
      // Snap to the resized tile immediately. Only game moves should animate.
      updateBoard(lastBoardState);
      for (const token of Object.values(playerTokens)) {
        for (const animation of token.getAnimations()) {
          if (['left', 'top'].includes(animation.transitionProperty)) animation.finish();
        }
      }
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
          statusEl.textContent = `${activePlayer.name}'s turn`;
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

        const avatarStr = getPlayerAvatar(player);

        let token = playerTokens[player.id];
        if (!token) {
          token = document.createElement('div');
          tokensLayerEl.appendChild(token);
          playerTokens[player.id] = token;
        }

        const pcolor = getPlayerColor(player);

        // Reset and set class/styles depending on token type
        token.className = 'player-token player-token-svg';
        token.style.setProperty('--token-color', pcolor);
        token.style.background = ''; // Clear inline background

        token.innerHTML = getTokenSvg(avatarStr, pcolor, { label: getTokenType(avatarStr) + " token" });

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
          if (!iconEl) {
            iconEl = document.createElement('div');
            iconEl.className = 'tile-icon';
            content.insertBefore(iconEl, content.firstChild);
          }
          if (typeChanged || nameChanged) {
            iconEl.innerHTML = getTileIcon(spaceData);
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
        ref.el.setAttribute('aria-label', tooltipText);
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
      const ownerColor = getPlayerColor(owner);

      ref.ownerGlow.classList.add('owned');
      ref.ownerGlow.style.setProperty('--owner-color', ownerColor);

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
      ref.ownerGlow.style.removeProperty('--owner-color');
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
