// ─── Monopoly Board Component ─────────────────────────────────
// Renders a classic Monopoly board as an 11×11 CSS grid.
// Exports createBoard(container, gameState) and updateBoard(gameState).

import { GROUP_COLORS, getShortTileName, formatTileAmount } from '../utils/gameRulesView.js';
import {
  getPlayerAvatar,
  getPlayerColor,
  getTokenSvg,
  getTokenType
} from '../utils/playerIdentity.js';
import {
  getMarkerOffset,
  getMovementPath,
  normalizeBoardPosition,
  positionToGrid,
  sortPlayersForMarkers,
} from '../utils/boardPositionMap.js';

import { getTileIcon } from '../utils/tileIcons.js';

import DEFAULT_BOARD from '../../server/board.json';
import TAX_RULES from '../../server/taxRules.json';

function tileLabel(space) {
  const place = space.country ? `${space.name}, ${space.country}` : space.name;
  const amount = formatTileAmount(space);
  return amount ? `${place} (${amount})` : place;
}

function resolveBoardSpaces(gameState) {
  const board = gameState?.board;
  if (Array.isArray(board) && board.length === 40) return board;
  return gameState?.settings?.taxRuleVersion === 1 ? DEFAULT_BOARD.map(space => space.type === 'tax' ? {...space, ...TAX_RULES[space.position]} : space) : DEFAULT_BOARD;
}

const GROUP_HEX = GROUP_COLORS;
const compactTileNames = {
  'Go to jail': 'To jail', Pacific: 'Pac.', Alpine: 'Alp.',
  Mumbai: 'Mumb.', Manaus: 'Manau.', Chicago: 'Chic.',
};
const arrowDirections = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

let boardEl = null;
let tileRefs = {};   // position -> { el, tokenContainer, ownerGlow, housesEl }
let centerEl = null;
let tokensLayerEl = null;
let playerTokens = {}; // playerId -> tokenElement
let boardResizeObserver = null;
let lastBoardState = null;
let activeTokenMove = null;
const landingTimers = new WeakMap();

function finishTokenPositionTransitions(token) {
  for (const animation of token.getAnimations?.() || []) {
    if (['left', 'top', 'transform', 'translate'].includes(animation.transitionProperty)) animation.finish();
  }
}

function clearLanding(token) {
  clearTimeout(landingTimers.get(token));
  landingTimers.delete(token);
  token.classList.remove('landing');
}

// Resolve an interrupted presentation immediately and remove its marker, rather
// than allowing an old timer to move the pawn after reconnect or state refresh.
export function cancelTokenMovement() {
  const movement = activeTokenMove;
  activeTokenMove = null;
  if (!movement) return;
  clearTimeout(movement.timer);
  movement.token.removeAttribute('data-moving-position');
  clearLanding(movement.token);
  finishTokenPositionTransitions(movement.token);
  movement.resolve();
}
let inspectorDialog = null;

// Only bundled artwork enters this parser. Names and prices use textContent.
function artwork(markup) {
  const source = new DOMParser().parseFromString(markup, 'text/html');
  return document.importNode(source.body.firstElementChild, true);
}

// Every tile artwork stays within the same rotated content frame. Country
// flags preserve their original proportions instead of stretching to the tile.
function renderTileArtwork(content, space) {
  content.querySelector('.tile-icon')?.remove();
  const icon = document.createElement('div');
  icon.className = 'tile-icon';
  icon.append(artwork(getTileIcon(space)));
  content.prepend(icon);
}


/* ── Build a single tile element ─────────────────────────────── */
function setTileName(node, space) {
  const shortName = getShortTileName(space);
  const letters = Array.from(shortName);
  const abbreviated = letters.length > 7 ? letters.slice(0, 5).join('') + '…' : shortName;
  const compactName = Object.hasOwn(compactTileNames, shortName) ? compactTileNames[shortName] : abbreviated;
  const wide = document.createElement('span');
  wide.className = 'tile-name-wide';
  wide.textContent = shortName;
  const compact = document.createElement('span');
  compact.className = 'tile-name-compact';
  compact.textContent = compactName;
  compact.setAttribute('aria-hidden', 'true');
  node.setAttribute('aria-label', space.name);
  node.replaceChildren(wide, compact);
}

function closeBoardInspector() {
  if (!inspectorDialog) return;
  inspectorDialog.close();
  inspectorDialog.remove();
  inspectorDialog = null;
}

function showBoardInspector(clickCallback, gameState) {
  if (!clickCallback) return;
  closeBoardInspector();
  const dialog = document.createElement('dialog');
  inspectorDialog = dialog;
  dialog.className = 'game-dialog board-inspector';
  dialog.setAttribute('aria-labelledby', 'board-inspector-title');
  const header = document.createElement('header');
  const heading = document.createElement('h2');
  heading.id = 'board-inspector-title';
  heading.textContent = 'Inspect spaces';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  close.addEventListener('click', closeBoardInspector);
  header.append(heading, close);
  const hint = document.createElement('p');
  hint.textContent = 'Select any space to see its full deed or rules.';
  const list = document.createElement('div');
  list.className = 'board-inspector-grid';
  const spaces = resolveBoardSpaces(gameState);
  for (const space of spaces) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'board-inspector-card';
    card.dataset.pos = String(space.position);
    card.style.setProperty('--space-color', GROUP_HEX[space.group] || '#696177');
    card.setAttribute('aria-label', tileLabel(space));
    const icon = document.createElement('span');
    icon.className = 'board-inspector-art';
    icon.append(artwork(getTileIcon(space)));
    const content = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = space.name;
    const value = document.createElement('small');
    value.textContent = formatTileAmount(space) || 'Special space';
    content.append(name, value);
    card.append(icon, content);
    card.addEventListener('click', () => {
      const liveSpace = resolveBoardSpaces(gameState)[space.position] || space;
      closeBoardInspector();
      clickCallback(liveSpace, tileRefs[space.position]?.el);
    });
    list.append(card);
  }
  dialog.append(header, hint, list);
  dialog.addEventListener('close', () => {
    if (inspectorDialog === dialog) inspectorDialog = null;
    dialog.remove();
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
}

function buildTile(space, edge) {
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'board-tile';
  tile.setAttribute('data-pos', space.position);
  tile.setAttribute('data-edge', edge);
  tile.setAttribute('data-type', space.type || 'property');
  if (space.type === 'property' && space.group) tile.dataset.group = space.group;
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

  renderTileArtwork(content, space);

  // Name
  const name = document.createElement('div');
  name.className = 'tile-name';
  setTileName(name, space);
  content.appendChild(name);

  // Price
  if ((space.type === 'tax' && space.amount) || (space.price && ['property', 'railroad', 'utility'].includes(space.type))) {
    const price = document.createElement('div');
    price.className = 'tile-price';
    price.textContent = formatTileAmount(space);
    content.appendChild(price);
  }

  tile.appendChild(content);

  // Owner glow (hidden by default)
  const ownerGlow = document.createElement('div');
  ownerGlow.className = 'tile-owner-glow';
  ownerGlow.setAttribute('aria-hidden', 'true');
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

function positionToken(token, tile, position, index = 0, total = 1) {
  const width = tile.offsetWidth;
  const height = tile.offsetHeight;
  const { x, y } = getMarkerOffset(index, total, { width, height }, position);
  token.style.left = `${tile.offsetLeft + width / 2}px`;
  token.style.top = `${tile.offsetTop + height / 2}px`;
  token.style.setProperty('--token-dx', `${x}px`);
  token.style.setProperty('--token-dy', `${y}px`);
}

function bindTileNavigation(board, tiles) {
  let tabStop = tiles[0].el;
  board.addEventListener('focusin', event => {
    if (!event.target.matches('.board-tile') || event.target === tabStop) return;
    tabStop.tabIndex = -1;
    tabStop = event.target;
    tabStop.tabIndex = 0;
  });
  board.addEventListener('keydown', event => {
    const direction = arrowDirections[event.key];
    if (!Array.isArray(direction) || !event.target.matches('.board-tile') ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    event.preventDefault();
    const position = Number(event.target.dataset.pos);
    const { row, col } = positionToGrid(position);
    const [rowOffset, colOffset] = direction;
    const adjacent = [position - 1, position + 1].map(normalizeBoardPosition).find(neighbor => {
      const next = positionToGrid(neighbor);
      return next.row === row + rowOffset && next.col === col + colOffset;
    });
    if (adjacent !== undefined) tiles[adjacent].el.focus({ preventScroll: true });
  });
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
  boardEl.setAttribute('role', 'group');
  boardEl.setAttribute('aria-label', 'Game board');
  boardEl.setAttribute('aria-describedby', 'board-keyboard-hint');
  boardEl.style.setProperty('--board-pad', '0px');
  boardEl.style.setProperty('--board-gap', '2px');

  // Place all 40 tiles
  for (let pos = 0; pos < 40; pos++) {
    const space = spaces[pos] || DEFAULT_BOARD[pos];
    const { row, col, edge } = positionToGrid(pos);
    const { el, tokenContainer, ownerGlow, housesEl } = buildTile(space, edge);
    el.tabIndex = pos === 0 ? 0 : -1;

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
  bindTileNavigation(boardEl, tileRefs);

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

  const inspectHint = document.createElement('p');
  inspectHint.className = 'board-inspect-hint';
  inspectHint.textContent = 'Select a tile to see its details';
  centerEl.appendChild(inspectHint);

  boardEl.appendChild(centerEl);

  tokensLayerEl = document.createElement('div');
  tokensLayerEl.className = 'board-tokens-layer';
  boardEl.appendChild(tokensLayerEl);

  playerTokens = {};

  const boardWrapper = document.createElement('div');
  boardWrapper.className = 'monopoly-board-wrapper';
  const keyboardHint = document.createElement('p');
  keyboardHint.id = 'board-keyboard-hint';
  keyboardHint.hidden = true;
  keyboardHint.textContent = 'Use the arrow keys to move around the board. Press Enter to inspect a space.';
  boardWrapper.append(keyboardHint, boardEl);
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
    }
  };
  if (boardResizeObserver) boardResizeObserver.disconnect();
  boardResizeObserver = new ResizeObserver(resizeBoardResponsive);
  boardResizeObserver.observe(boardEl);

  // Initial render
  if (gameState) updateBoard(gameState);

  return { boardEl, centerEl, boardWrapper, inspectSpaces: () => showBoardInspector(clickCallback, gameState) };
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
  const spaces = resolveBoardSpaces(gameState);
  const activePlayer = players.find(p => p.id === currentTurn);

  // Update center turn status texts
  if (centerEl) {
    const statusEl = centerEl.querySelector('#board-center-turn-status');
    if (statusEl) {
      const currentTurnId = gameState.currentTurnPlayerId;
      const myId = gameState.myPlayerId;
      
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
        token.toggleAttribute('data-shared-space', total > 1);
        if (total > 1) {
          const scale = total >= 5 ? .30 : total === 2 ? .49 : .44;
          token.style.setProperty('--marker-size', `${Math.max(15, Math.min(32, tileSize * scale))}px`);
        } else {
          token.style.removeProperty('--marker-size');
        }
        token.style.background = ''; // Clear inline background

        const tokenArt = getTokenSvg(avatarStr, pcolor);
        if (token.artwork !== tokenArt) {
          const seat = document.createElement('span');
          seat.className = 'pawn-seat';
          seat.setAttribute('aria-hidden', 'true');
          token.replaceChildren(artwork(tokenArt), seat);
          token.seatBadge = seat;
          token.artwork = tokenArt;
        }
        token.seatBadge.textContent = player.matchSeat ?? '';

        token.title = player.username || player.name || 'Player';
        token.tabIndex = 0;
        token.setAttribute('role', 'img');
        token.setAttribute(
          'aria-label',
          `${player.username || player.name || 'Player'}, ${getTokenType(avatarStr)} token on ${spaces[pos]?.name || `space ${pos}`}`,
        );

        token.classList.toggle('current-player', player.id === currentTurn);

        token.classList.toggle('in-jail', !!player.inJail);
        positionToken(token, tile, pos, idx, total);
        // A server snapshot (or a viewport reflow) is a snap, not a move.
        token.removeAttribute('data-moving-position');
        clearLanding(token);
        finishTokenPositionTransitions(token);
      });
    });

    // Clean up bankrupt, disconnected, or left player tokens
    Object.keys(playerTokens).forEach(id => {
      if (!activePlayerIds.has(id)) {
        clearLanding(playerTokens[id]);
        playerTokens[id].remove();
        delete playerTokens[id];
      }
    });
  }

  // Update ownership glows & houses
  const ownedProperties = gameState.ownedProperties || {};
  // ownedProperties format: { position: { ownerId, houses } }
  for (let pos = 0; pos < 40; pos++) {
    const ref = tileRefs[pos];
    if (!ref) continue;
    ref.el.classList.toggle('current-pawn-space', !!activePlayer && !activePlayer.isBankrupt && (activePlayer.position ?? 0) === pos);

    // Keep tile labels/icons in sync with the authoritative server board map
    if (spaces[pos]) {
      const spaceData = spaces[pos];
      const prev = ref.space || {};
      const typeChanged = prev.type !== spaceData.type;
      const nameChanged = prev.name !== spaceData.name || prev.country !== spaceData.country;
      const groupChanged = prev.group !== spaceData.group;
      const priceChanged = prev.price !== spaceData.price || prev.amount !== spaceData.amount || prev.taxMin !== spaceData.taxMin || prev.taxMax !== spaceData.taxMax;

      if (typeChanged || nameChanged || groupChanged || priceChanged) {
        ref.el.setAttribute('data-type', spaceData.type || 'property');
        if (spaceData.type === 'property' && spaceData.group) ref.el.dataset.group = spaceData.group;
        else delete ref.el.dataset.group;
        ref.space = spaceData;

        const content = ref.el.querySelector('.tile-content');
        if (content) {
          if (typeChanged || nameChanged) {
            renderTileArtwork(content, spaceData);
          }

          const nameEl = content.querySelector('.tile-name');
          if (nameEl) {
            setTileName(nameEl, spaceData);
          }

          let priceEl = content.querySelector('.tile-price');
          const showPrice = (spaceData.type === 'tax' && spaceData.amount) || (spaceData.price && ['property', 'railroad', 'utility'].includes(spaceData.type));
          if (showPrice) {
            if (!priceEl) {
              priceEl = document.createElement('div');
              priceEl.className = 'tile-price';
              content.appendChild(priceEl);
            }
            priceEl.textContent = formatTileAmount(spaceData);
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

    const isMortgaged = gameState.mortgagedProperties?.includes(pos) === true;
    ref.el.classList.toggle('mortgaged', isMortgaged);

    const propData = ownedProperties[pos];
    if (propData && propData.ownerId) {
      // Find owner's color
      const owner = players.find(p => p.id === propData.ownerId);
      const ownerColor = getPlayerColor(owner);

      ref.ownerGlow.classList.add('owned');
      ref.ownerGlow.style.setProperty('--owner-color', ownerColor);
      const ownerName = owner?.name || owner?.username || 'Another player';
      const ownerAvatar = getPlayerAvatar(owner);
      const ownerBadgeKey = JSON.stringify([propData.ownerId, ownerName, ownerColor, ownerAvatar, owner?.matchSeat]);
      // A dark, labelled mini-pawn distinguishes ownership from the moving
      // tokens and the property group's color. Only refresh it on identity changes.
      if (ref.ownerBadgeKey !== ownerBadgeKey) {
        const badge = document.createElement('span');
        badge.className = 'tile-owner-badge';
        badge.append(artwork(getTokenSvg(ownerAvatar, ownerColor, {
          className: 'tile-owner-token', label: `${ownerName} token`,
        })));
        const label = document.createElement('span');
        label.className = 'tile-owner-label';
        const parts = ownerName.trim().split(/\s+/).filter(Boolean);
        const characters = parts.length > 1 ? parts.map(part => Array.from(part)[0]) : Array.from(parts[0] || '?');
        label.textContent = owner?.matchSeat ?? characters.slice(0, 2).join('').toUpperCase();
        badge.append(label);
        ref.ownerGlow.replaceChildren(badge);
        ref.ownerBadgeKey = ownerBadgeKey;
      }
      const ownerLabel = `${tileLabel(ref.space)} · Owned by ${ownerName}${isMortgaged ? ' · Mortgaged' : ''}`;
      ref.el.setAttribute('aria-label', ownerLabel);
      ref.el.setAttribute('data-tooltip', ownerLabel);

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
      if (ref.ownerBadgeKey) {
        ref.ownerGlow.replaceChildren();
        ref.ownerBadgeKey = null;
      }
      ref.el.setAttribute('aria-label', tileLabel(ref.space));
      ref.el.setAttribute('data-tooltip', tileLabel(ref.space));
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
export function animateTokenMove(playerId, fromPos, toPos, gameState, teleportToPos, teleportInJail) {
  cancelTokenMovement();
  const token = playerTokens[playerId];
  if (!token) return Promise.resolve();
  clearLanding(token);
  const steps = getMovementPath(fromPos, toPos);
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const stepDuration = Math.min(86, Math.ceil(1350 / Math.max(1, steps.length)));
  const finalPosition = teleportToPos ?? toPos;
  const isTeleport = finalPosition !== toPos;

  return new Promise((resolve) => {
    const movement = { token, timer: null, resolve };
    activeTokenMove = movement;
    const isCurrent = () => activeTokenMove === movement && playerTokens[playerId] === token && token.isConnected;
    let stepIndex = 0;

    const moveTokenTo = (position, track = true) => {
      const tile = tileRefs[position]?.el;
      if (!tile) return;
      positionToken(token, tile, position);
      if (track) token.setAttribute('data-moving-position', String(position));
    };

    const finish = () => {
      if (!isCurrent()) { resolve(); return; }
      moveTokenTo(finalPosition, !reducedMotion);
      if (teleportInJail !== undefined) token.classList.toggle('in-jail', teleportInJail);
      finishTokenPositionTransitions(token);
      token.removeAttribute('data-moving-position');
      activeTokenMove = null;
      if (!reducedMotion) {
        token.classList.add('landing');
        landingTimers.set(token, setTimeout(() => clearLanding(token), 260));
      }
      resolve();
    };

    const advance = () => {
      if (!isCurrent()) { resolve(); return; }
      if (stepIndex >= steps.length) {
        if (isTeleport) movement.timer = setTimeout(finish, 130);
        else finish();
        return;
      }
      moveTokenTo(steps[stepIndex]);
      stepIndex += 1;
      movement.timer = setTimeout(advance, stepDuration);
    };

    // Reduced motion and non-dice jumps snap to the authoritative destination.
    if (reducedMotion || steps.length > 12) finish();
    else advance();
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
  closeBoardInspector();
  cancelTokenMovement();
  for (const token of Object.values(playerTokens)) clearLanding(token);
  boardResizeObserver?.disconnect();
  boardResizeObserver = null;
  boardEl = null;
  centerEl = null;
  tokensLayerEl = null;
  tileRefs = {};
  playerTokens = {};
  lastBoardState = null;
}
