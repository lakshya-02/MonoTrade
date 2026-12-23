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

import DEFAULT_BOARD from '../../server/board.json';

function tileLabel(space) {
  const place = space.country ? `${space.name}, ${space.country}` : space.name;
  return space.price ? `${place} ($${space.price})` : place;
}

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
let boardResizeObserver = null;
let lastBoardState = null;
let activeTokenMove = null;

export function cancelTokenMovement() {
  const movement = activeTokenMove;
  activeTokenMove = null;
  if (!movement) return;
  movement.animation?.cancel();
  movement.token.removeAttribute('data-moving-position');
}


// Only bundled artwork enters this parser. Names and prices use textContent.
function artwork(markup) {
  const source = new DOMParser().parseFromString(markup, 'text/html');
  return document.importNode(source.body.firstElementChild, true);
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
  const tooltipText = tileLabel(space);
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
  icon.append(artwork(getTileIcon(space)));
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

  cancelTokenMovement();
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
  title.append(artwork(`
    <div class="board-center-brand">
      ${getBrandMarkSvg({ className: 'board-center-brand__mark', title: 'MonoTrade board mark' })}
      <span>Mono<strong>Trade</strong></span>
    </div>
  `));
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
  recentEvent.setAttribute('role', 'log');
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

  // CSS owns the dimensions. JS only publishes resolved size and re-snaps tokens.
  const resizeBoardResponsive = () => {
    if (!boardEl) return;
    const rect = boardEl.getBoundingClientRect();
    const side = Math.floor(Math.min(rect.width, rect.height));
    if (side <= 0) return;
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
  cancelTokenMovement();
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
          const label = document.createElement('span');
          label.className = 'your-turn';
          label.textContent = 'Your turn';
          statusEl.replaceChildren(label);
        } else {
          statusEl.textContent = `${activePlayer.name}'s turn`;
        }
      } else {
        statusEl.textContent = 'Synchronizing...';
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
      const posPlayers = sortPlayersForMarkers(unsortedPlayers);

      const total = posPlayers.length;
      const tile = tileRefs[pos]?.el;
      if (!tile) return;
      const tileSize = Math.min(tile.offsetWidth, tile.offsetHeight);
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
        if (total > 1) {
          const scale = total === 5 ? .34 : .42;
          token.style.setProperty('--marker-size', Math.min(32, tileSize * scale) + 'px');
        } else {
          token.style.removeProperty('--marker-size');
        }
        token.style.background = ''; // Clear inline background

        const tokenArt = getTokenSvg(avatarStr, pcolor);
        if (token.artwork !== tokenArt) {
          token.replaceChildren(artwork(tokenArt));
          token.artwork = tokenArt;
        }

        token.title = player.username || player.name || 'Player';
        token.tabIndex = 0;
        token.setAttribute('role', 'img');
        token.setAttribute(
          'aria-label',
          `${player.username || player.name || 'Player'}, ${getTokenType(avatarStr)} token on ${resolveBoardSpaces(gameState)[pos]?.name || `space ${pos}`}`,
        );

        token.classList.toggle('current-player', player.id === currentTurn);

        const { x, y } = getMarkerOffset(idx, total, tileSize, pos);
        token.classList.toggle('in-jail', !!player.inJail);
        // Snapshot rendering snaps; only authoritative roll events animate.
        token.style.setProperty('transition', 'none', 'important');
        token.style.left = `${tile.offsetLeft + tile.offsetWidth / 2}px`;
        token.style.top = `${tile.offsetTop + tile.offsetHeight / 2}px`;
        token.style.setProperty('--token-dx', `${x}px`);
        token.style.setProperty('--token-dy', `${y}px`);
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
      const nameChanged = prev.name !== spaceData.name || prev.country !== spaceData.country;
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
            iconEl.replaceChildren(artwork(getTileIcon(spaceData)));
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

        const tooltipText = tileLabel(spaceData);
        ref.el.setAttribute('data-tooltip', tooltipText);
        ref.el.setAttribute('aria-label', tooltipText);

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
      ref.housesEl.replaceChildren();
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
      ref.housesEl.replaceChildren();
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
export async function animateTokenMove(playerId, fromPos, toPos, gameState, teleportToPos, teleportInJail) {
  cancelTokenMovement();
  const token = playerTokens[playerId];
  if (!token) return;
  const movement = { token, animation: null };
  activeTokenMove = movement;
  const isCurrent = () => activeTokenMove === movement && token.isConnected;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const steps = getMovementPath(fromPos, toPos);
  const finalPosition = teleportToPos ?? toPos;
  const stepDuration = Math.min(145, Math.max(85, 1420 / Math.max(1, steps.length)));

  const place = (position) => {
    const tile = tileRefs[position]?.el;
    if (!tile || !isCurrent()) return false;
    token.style.left = `${tile.offsetLeft + tile.offsetWidth / 2}px`;
    token.style.top = `${tile.offsetTop + tile.offsetHeight / 2}px`;
    token.style.setProperty('--token-dx', '0px');
    token.style.setProperty('--token-dy', '0px');
    token.setAttribute('data-moving-position', String(position));
    return true;
  };
  try {
    if (reducedMotion || typeof token.animate !== 'function') {
      place(finalPosition);
      return;
    }
    // Animate the compositor-only translate property, keeping clustered marker transforms separate.
    for (const position of steps) {
      if (!isCurrent()) return;
      const oldLeft = Number.parseFloat(token.style.left) + (Number.parseFloat(token.style.getPropertyValue('--token-dx')) || 0);
      const oldTop = Number.parseFloat(token.style.top) + (Number.parseFloat(token.style.getPropertyValue('--token-dy')) || 0);
      if (!place(position)) return;
      const dx = oldLeft - Number.parseFloat(token.style.left);
      const dy = oldTop - Number.parseFloat(token.style.top);
      movement.animation = token.animate([
        { translate: `${dx}px ${dy}px`, easing: 'cubic-bezier(.25,.9,.45,1)' },
        { translate: `${dx * .42}px ${dy * .42 - 5}px`, offset: .58, easing: 'ease-in' },
        { translate: '0px 0px' },
      ], { duration: stepDuration });
      await movement.animation.finished.catch(() => {});
    }
    if (!isCurrent()) return;
    if (finalPosition !== toPos) {
      // A card or jail rule is not an ordinary clockwise roll. Fade instead of crossing the board.
      movement.animation = token.animate([{ opacity: 1 }, { opacity: 0.15 }], { duration: 100, fill: 'forwards' });
      await movement.animation.finished.catch(() => {});
      if (!isCurrent()) return;
      movement.animation.cancel();
      place(finalPosition);
      movement.animation = token.animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 100 });
      await movement.animation.finished.catch(() => {});
    }
    if (isCurrent()) {
      place(finalPosition);
      if (teleportInJail !== undefined) token.classList.toggle('in-jail', teleportInJail);
      token.classList.add('landing');
      setTimeout(() => token.classList.remove('landing'), 260);
    }
  } finally {
    if (activeTokenMove === movement) {
      movement.animation?.cancel();
      activeTokenMove = null;
      token.removeAttribute('data-moving-position');
    }
  }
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
  cancelTokenMovement();
  boardResizeObserver?.disconnect();
  boardResizeObserver = null;
  boardEl = null;
  centerEl = null;
  tokensLayerEl = null;
  tileRefs = {};
  playerTokens = {};
  lastBoardState = null;
}
