// ─── Game Page Orchestrator ──────────────────────────────────────────────────
// Manages the active game board layout, syncs server-authoritative state,
// and coordinates other modular board components and modals.
// ─────────────────────────────────────────────────────────────────────────────

import { clearReconnectToken, requestBoardSnapshot, requestSeatReconnect, saveReconnectToken, returnToLobby, state as globalState } from '../main.js';
import { transport } from '../network/transport.js';
import { createBoard, updateBoard, animateTokenMove, cancelTokenMovement, destroyBoard } from '../components/board.js';
import {
  createDice,
  rollDice,
  setDiceStatus,
  setRollButtonState,
  setRollCallback,
  showDiceResult,
  cancelDiceAnimation,
} from '../components/dice.js';
import { getRollMovement } from '../utils/boardPositionMap.js';
import { DiceRollController, DICE_ROLL_STATES } from '../controllers/diceRollController.js';
import { createPlayerPanel, updatePlayerPanel } from '../components/playerPanel.js';
import { addEvent, clearEvents } from '../components/eventLog.js';
import { renderActivityHistory, showActivityHistory } from '../components/activityHistory.js';
import { createChat, addChatMessage, toggleChat, updateChatRecipients } from '../components/chat.js';
import { canTrade, syncTradeModal, showTradeModal, showTradeProposal, closeTradeModal, showPendingTradeProposal } from '../components/tradeModal.js';
import { showAuctionModal, closeAuction } from '../components/auctionModal.js';
import { showPropertyCard, hidePropertyCard } from '../components/propertyCard.js';
import { SoundManager } from '../audio/soundManager.js';
import { closeCardDrawModal, showCardDrawModal } from '../components/cardModal.js';
import { getBrandLockup } from '../utils/brand.js';
import {
  GROUP_COLORS,
  getShortTileName, getPortfolioGroup, getPortfolioGroupLabel, sortPortfolioPositions,
  getPropertyActionState
} from '../utils/gameRulesView.js';
import {
  PLAYER_COLORS, PLAYER_AVATARS,
  getPlayerAvatar,
  getPlayerColor,
  getPlayerColorIndex,
  getTokenSvg
} from '../utils/playerIdentity.js';

/* ── Constants & Local State ────────────────────────────────────────────── */
const TURN_DURATION = 90; // seconds

const toolbarIcons = {
  gamepad: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 10h.1M10 10h.1M14 10h.1M18 10h.1M8 14h8"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14m0 3h.01"/>',
  sound: '<path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14"/>',
  'sound-off': '<path d="M3 9h4l5-5v16l-5-5H3zm13 1 5 5m-5 0 5-5"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M5 16H4a1 1 0 0 1-1-1V5q0-2 2-2h9q2 0 2 2"/>',
};
const uiIcon = name => `<svg class="toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${toolbarIcons[name]}</svg>`;

const initialGameState = () => ({
  board: [],
  players: [],
  myPlayerId: null,
  currentTurnPlayerId: null,
  ownedProperties: {},
  mortgagedProperties: [],
  pendingAction: null,
  auction: null,
  phase: 'waiting', // waiting, rolling, moved, buying, auctioning, trading, ended
  turnTimer: TURN_DURATION,
  turnDuration: TURN_DURATION, // configured turn length in seconds (null = unlimited)
  roomCode: null,
  settings: null,
  endTurnReadyAt: null,
  turnExpiresAt: null
});
const gameState = initialGameState();
if (typeof window !== 'undefined') window.gameState = gameState;
if (typeof window !== 'undefined') {
  window.render_game_to_text = () => JSON.stringify({
    coordinateSystem: 'Board positions run clockwise from Start at position 0 through position 39.',
    roomCode: gameState.roomCode,
    phase: gameState.phase,
    currentPlayerId: gameState.currentTurnPlayerId,
    localPlayerId: gameState.myPlayerId,
    pendingAction: gameState.pendingAction,
    auction: gameState.auction,
    players: gameState.players.map(player => ({
      id: player.id,
      name: player.name,
      position: player.position,
      money: player.money,
      inJail: Boolean(player.inJail),
      isBankrupt: Boolean(player.isBankrupt),
      avatar: player.avatar,
      color: player.color,
    })),
  });
}

let socket = null;
let timerInterval = null;
let lastPanelSec = 0;
let styleInjected = false;
let els = {};
let activeKeyDownHandler = null;
let panelMediaController;
let diceRollController = null;
let gameRenderGeneration = 0;
let activeRollPresentation = null;
let synchronized = false;
let joinRetryCount = 0;
let nextRollReadyAt = 0;
let rollCooldownTimer = null;

/* ── Style Injection ──────────────────────────────────────────────────────── */
function injectStyles() {
  // Styles have been refactored and centralized in src/styles/game.css
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
function formatDuration(ms) {
  if (!ms) return '00:00';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function withTimeout(promise, timeoutMs, fallbackValue) {
  let timeoutId;
  const timeout = new Promise((resolve) => {
    timeoutId = setTimeout(() => resolve(fallbackValue), timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
}

function isMyTurn() {
  return gameState.currentTurnPlayerId === gameState.myPlayerId;
}

function clearRollCooldown() {
  clearTimeout(rollCooldownTimer);
  rollCooldownTimer = null;
  nextRollReadyAt = 0;
}

function syncRollCooldown(rollReadyAt, serverTime) {
  clearRollCooldown();
  if (!Number.isFinite(rollReadyAt) || !Number.isFinite(serverTime)) return;
  // The server owns the absolute deadline. A local monotonic countdown is
  // immune to skewed wall clocks, and never permits a pre-deadline roll.
  const remaining = Math.max(0, rollReadyAt - serverTime);
  if (!remaining) return;
  nextRollReadyAt = performance.now() + remaining;
  rollCooldownTimer = setTimeout(() => {
    clearRollCooldown();
    refreshRollControl();
  }, remaining + 15);
}

function getRollAvailability() {
  if (!transport.isConnected()) {
    return { allowed: false, reason: 'Reconnecting to the game server.' };
  }
  if (!synchronized || !gameState.currentTurnPlayerId) {
    return { allowed: false, reason: 'Synchronizing the current turn.' };
  }
  if (!isMyTurn()) {
    const current = getPlayer(gameState.currentTurnPlayerId);
    return { allowed: false, reason: `Waiting for ${current?.name || 'the current player'}.` };
  }
  if (gameState.pendingAction?.playerId === gameState.myPlayerId) {
    const pendingLabels = {
      'buy-decision': 'Choose Buy or Auction in the property card.',
      'must-liquidate': 'Resolve your balance before rolling.',
    };
    return {
      allowed: false,
      reason: pendingLabels[gameState.pendingAction.type] || 'Resolve the current action first.',
    };
  }
  if (gameState.auction) {
    return { allowed: false, reason: 'The auction must finish before rolling.' };
  }
  if (gameState.phase !== 'waiting' && gameState.phase !== 'rolling') {
    return { allowed: false, reason: 'Complete the current turn action first.' };
  }

  if (nextRollReadyAt > performance.now()) return { allowed: false, reason: 'Next roll ready shortly.' };
  return { allowed: true, reason: '' };
}

function refreshRollControl() {
  const availability = getRollAvailability();
  const pending = Boolean(diceRollController?.isBusy());
  const hasContextAction = isMyTurn()
    && (gameState.phase === 'end-turn' || Boolean(gameState.pendingAction) || Boolean(gameState.auction));
  const pendingReason = pending
    ? (diceRollController.state === DICE_ROLL_STATES.ROLL_REQUESTED
      ? 'Waiting for the server result.'
      : 'Resolving the confirmed roll.')
    : availability.reason;

  setRollButtonState({
    enabled: availability.allowed && !pending,
    pending,
    reason: pendingReason,
    hidden: hasContextAction && !pending,
  });
}

function getPlayer(id) {
  return gameState.players.find(p => p.id === id);
}

function getMyPlayer() {
  return getPlayer(gameState.myPlayerId);
}

function requestGameJoin() {
  if (!gameState.roomCode) return;
  const admitted = globalState.authenticatedRoom;
  if (admitted?.roomCode === gameState.roomCode && admitted.socketId === globalState.socket?.id) {
    requestBoardSnapshot();
    return;
  }
  if (requestSeatReconnect(gameState.roomCode)) return;
  transport.emit('join-room', {
    roomCode: gameState.roomCode,
    code: gameState.roomCode,
    playerName: globalState.currentPlayer.name,
    username: globalState.currentPlayer.name,
    playerEmoji: globalState.currentPlayer.emoji,
    avatar: globalState.currentPlayer.emoji,
    playerId: globalState.currentPlayer.id
  });
}

function isRoomRecoveryError(message) {
  return ['Room not found.', 'You are not in a room.', 'Game has already started.',
    'This seat is no longer active here.', 'Invalid session token.',
    'Leave your current room first.'].includes(message)
    || message?.startsWith('Reconnect session expired')
    || message?.startsWith('Reconnect denied');
}

function recoverOrRetry(message) {
  if (!synchronized && message.startsWith('Reconnect denied')) {
    // The transport continues retrying while the old socket clears its heartbeat.
    if (++joinRetryCount !== 3) return;
  }
  showRoomRecovery(message);
}

function showRoomRecovery(message) {
  synchronized = false;
  clearRollCooldown();
  gameRenderGeneration += 1;
  cancelRollPresentation();
  diceRollController?.reset({ disconnected: true });
  clearInterval(timerInterval);
  closeCardDrawModal();
  closeTradeModal();
  closeAuction();
  hidePropertyCard();
  hideLiquidationModal();
  updateActions();

  document.querySelector('.game-recovery-dialog[open]')?.close();
  const dialog = document.createElement('dialog');
  dialog.className = 'game-dialog info-modal-overlay game-recovery-dialog';
  const retrying = message.startsWith('Reconnect denied');
  dialog.innerHTML = `<section class="info-modal-card">
    <h2 id="recovery-title">${retrying ? 'Reconnecting to your seat' : 'Unable to reconnect'}</h2>
    <p class="game-recovery-message"></p>
    <p>${retrying ? 'Waiting for the previous connection to close. This game will resume automatically.' : 'Return to the lobby to join an available room or start a new game.'}</p>
    <button class="info-modal-close" type="button">Back to Lobby</button>
  </section>`;
  dialog.querySelector('.game-recovery-message').textContent = message;
  dialog.addEventListener('cancel', event => event.preventDefault());
  dialog.querySelector('button').onclick = () => {
    if (message.startsWith('Reconnect session expired') || message === 'Invalid session token.') clearReconnectToken(gameState.roomCode);
    globalState.gameStarted = false;
    dialog.close();
    returnToLobby();
  };
  dialog.setAttribute('aria-labelledby', 'recovery-title');
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
}

function showToast(text, duration = 3000) {
  // Reliable auto-dismiss with CSS fade-out (no stacked leftovers)
  document.querySelectorAll('.game-toast').forEach((el) => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 320);
  });

  const toast = document.createElement('div');
  toast.className = 'game-toast';
  toast.setAttribute('role', 'status');
  toast.textContent = text;
  document.body.appendChild(toast);

  // Double rAF so the enter transition always plays
  requestAnimationFrame(() => {
    requestAnimationFrame(() => toast.classList.add('in'));
  });

  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => {
    toast.classList.remove('in');
    toast.classList.add('out');
    setTimeout(() => toast.remove(), 320);
  }, duration);
}

function createPortfolio(container) {
  const portfolioDiv = document.createElement('div');
  portfolioDiv.className = 'sidebar-portfolio';
  portfolioDiv.innerHTML = `
    <div class="portfolio-header">
      <span>My Properties</span>
      <span class="portfolio-count">0</span>
    </div>
    <div class="portfolio-list"></div>
  `;
  container.appendChild(portfolioDiv);
  return portfolioDiv;
}

function updatePortfolio(state) {
  const portfolio = els.sidebarPortfolio;
  if (!portfolio) return;

  const listContainer = portfolio.querySelector('.portfolio-list');
  const countEl = portfolio.querySelector('.portfolio-count');
  if (!listContainer || !countEl) return;

  const myPlayer = state.players.find(p => p.id === state.myPlayerId);
  if (!myPlayer || !myPlayer.properties || myPlayer.properties.length === 0) {
    countEl.textContent = '0';
    listContainer.innerHTML = `
      <div class="portfolio-empty-state">
        <img class="portfolio-empty-art" src="/art/first-deed.svg" alt="" width="150" height="90" />
        No properties owned yet.
      </div>
    `;
    return;
  }

  const myProps = myPlayer.properties;
  countEl.textContent = myProps.length;
  listContainer.replaceChildren();

  const sortedProps = sortPortfolioPositions(myProps, state.board);
  let lastGroup = null;
  sortedProps.forEach(pos => {
    const tile = state.board[pos];
    if (!tile) return;
    const group = getPortfolioGroup(tile);
    if (group !== lastGroup) {
      const heading = document.createElement('h3');
      heading.className = 'portfolio-group-label';
      heading.textContent = getPortfolioGroupLabel(group, tile.country);
      listContainer.appendChild(heading);
      lastGroup = group;
    }

    const actionState = getPropertyActionState(state, myPlayer, tile);
    const isMortgaged = actionState.mortgaged;
    const houses = actionState.houses;
    const isHotel = actionState.isHotel;
    const groupColor = GROUP_COLORS[tile.group] || '#94a3b8';
    const buildingLabel = isMortgaged ? 'M' : (isHotel ? 'Hotel' : `${houses}h`);
    const actionButtons = [];
    if (isMortgaged && actionState.unmortgage.allowed) {
      actionButtons.push(`<button class="portfolio-btn btn-unmortgage" data-pos="${pos}" title="Unmortgage">Unmortgage</button>`);
    }
    if (!isMortgaged) {
      if (tile.type === 'property' && actionState.build.allowed) {
        actionButtons.push(`<button class="portfolio-btn btn-build" data-pos="${pos}" title="Build">Build</button>`);
      }
      if (tile.type === 'property' && actionState.sell.allowed) {
        actionButtons.push(`<button class="portfolio-btn btn-sell" data-pos="${pos}" title="Sell building">Sell</button>`);
      }
      if (actionState.mortgage.allowed) {
        actionButtons.push(`<button class="portfolio-btn btn-mortgage" data-pos="${pos}" title="Mortgage">Mortgage</button>`);
      }
    }

    const item = document.createElement('div');
    item.className = 'portfolio-item';
    if (isMortgaged) item.classList.add('mortgaged');

    item.innerHTML = `
      <div class="portfolio-item-color" style="background: ${groupColor};"></div>
      <div class="portfolio-item-info">
        <div class="portfolio-item-name" title="${tile.name}">${getShortTileName(tile)}</div>
        <div class="portfolio-item-details">
          <span>${isMortgaged ? '<span style="color:#FF6B6B;font-weight:700;">MORTGAGED</span>' : (isHotel ? '🏨 Hotel' : (houses > 0 ? `🏠 ${houses} House${houses > 1 ? 's' : ''}` : 'No buildings'))}</span>
        </div>
      </div>
      <div class="portfolio-item-actions">
        ${actionButtons.join('')}
      </div>
    `;

    const detailEl = item.querySelector('.portfolio-item-details span');
    if (detailEl) detailEl.textContent = buildingLabel;

    const unmortgageBtn = item.querySelector('.btn-unmortgage');
    if (unmortgageBtn) {
      unmortgageBtn.disabled = !actionState.unmortgage.allowed;
      unmortgageBtn.title = actionState.unmortgage.reason || 'Unmortgage';
    }
    const mortgageBtn = item.querySelector('.btn-mortgage');
    if (mortgageBtn) {
      mortgageBtn.disabled = !actionState.mortgage.allowed;
      mortgageBtn.title = actionState.mortgage.reason || 'Mortgage';
    }
    const buildBtn = item.querySelector('.btn-build');
    if (buildBtn) {
      buildBtn.disabled = !actionState.build.allowed;
      buildBtn.title = actionState.build.reason || 'Build';
    }
    const sellBtn = item.querySelector('.btn-sell');
    if (sellBtn) {
      sellBtn.disabled = !actionState.sell.allowed;
      sellBtn.title = actionState.sell.reason || 'Sell';
    }

    item.querySelector('.btn-unmortgage')?.addEventListener('click', () => {
      if (!actionState.unmortgage.allowed) return;
      transport.emit('unmortgage-property', { position: pos });
    });
    item.querySelector('.btn-mortgage')?.addEventListener('click', () => {
      if (!actionState.mortgage.allowed) return;
      transport.emit('mortgage-property', { position: pos });
    });
    item.querySelector('.btn-build')?.addEventListener('click', () => {
      if (!actionState.build.allowed) return;
      transport.emit('build-house', { position: pos });
    });
    item.querySelector('.btn-sell')?.addEventListener('click', () => {
      if (!actionState.sell.allowed) return;
      transport.emit('sell-house', { position: pos });
    });

    listContainer.appendChild(item);
  });
}

/* ── Timer UI ────────────────────────────────────────────────────────────── */
function createTimer() {
  const wrapper = document.createElement('div');
  wrapper.className = 'topbar-timer';

  const radius = 18;
  const circumference = 2 * Math.PI * radius;

  wrapper.innerHTML = `
    <svg class="timer-svg" width="44" height="44" viewBox="0 0 44 44">
      <circle class="timer-bg" cx="22" cy="22" r="${radius}" />
      <circle class="timer-fg" cx="22" cy="22" r="${radius}"
        stroke-dasharray="${circumference}"
        stroke-dashoffset="0" />
    </svg>
    <div class="timer-text">${TURN_DURATION}</div>
  `;

  return wrapper;
}

function updateTimerDisplay(seconds) {
  gameState.turnTimer = seconds;
  const text = els.timerWrapper?.querySelector('.timer-text');
  const fg = els.timerWrapper?.querySelector('.timer-fg');
  if (!text || !fg) return;

  text.textContent = seconds ?? (gameState.auction ? 'Ⅱ' : '∞');

  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  // Scale the ring to the configured turn length, not a hardcoded 90s.
  const ending = gameState.settings?.endTurnRuleVersion === 1 && gameState.phase === 'end-turn' && gameState.endTurnReadyAt != null && seconds != null;
  const max = ending ? 15 : (gameState.turnDuration || TURN_DURATION);
  const end = els.actionBtns?.endTurn;
  if (end) {
    const label = ending ? `End turn · ${seconds}s` : 'End turn';
    if (end.textContent !== label) end.textContent = label;
    end.title = ending ? 'Your turn ends automatically when this timer reaches zero.' : '';
  }
  const fraction = max > 0 ? Math.min(seconds ?? max, max) / max : 0;
  const offset = circumference * (1 - fraction);
  fg.style.strokeDashoffset = offset;

  fg.classList.remove('warning', 'critical');
  if (seconds == null) return;
  if (seconds <= 10) fg.classList.add('critical');
  else if (seconds <= 30) fg.classList.add('warning');
}

function startLocalTimer() {
  clearInterval(timerInterval);

  function tick() {
    const now = Date.now();

    // Update player panels (for offline countdown display) once per second
    const secNow = Math.floor(now / 1000);
    if (secNow !== lastPanelSec) {
      updatePlayerPanel(gameState);
      lastPanelSec = secNow;
    }

    const expiry = gameState.turnExpiresAt;
    updateTimerDisplay(expiry ? Math.max(0, Math.ceil((expiry - now) / 1000)) : null);
  }
  tick();
  timerInterval = setInterval(tick, 250);
}

/* ── UI Actions Visibility ──────────────────────────────────────────────── */
function updateActions() {
  if (!els.actionBtns) return;
  const my = synchronized && transport.isConnected() && isMyTurn();
  const phase = gameState.phase;
  const isDebt = gameState.pendingAction && gameState.pendingAction.type === 'must-liquidate' && gameState.pendingAction.playerId === gameState.myPlayerId;

  // Property purchase is resolved inside the deed modal, not duplicated
  // in the board-bottom action bar.
  els.actionBtns.buy.classList.add('hidden');
  els.actionBtns.decline.classList.add('hidden');
  els.actionBtns.buy.disabled = true;
  els.actionBtns.decline.disabled = true;

  // Jail options
  const myPlayer = getMyPlayer();
  const isInJail = myPlayer && myPlayer.inJail;
  const showJailOptions = my && !isDebt && isInJail && (phase === 'waiting' || phase === 'rolling');
  
  if (els.actionBtns.payJail) {
    els.actionBtns.payJail.classList.toggle('hidden', !showJailOptions);
    els.actionBtns.payJail.disabled = !myPlayer || isDebt;
  }
  if (els.actionBtns.useJailCard) {
    const hasJailCard = myPlayer && myPlayer.hasJailFreeCard;
    els.actionBtns.useJailCard.classList.toggle('hidden', !(showJailOptions && hasJailCard));
  }

  // Roll dice
  refreshRollControl();

  // End turn
  const canEnd = my && !isDebt && phase === 'end-turn' && !diceRollController?.isBusy();
  els.actionBtns.endTurn.disabled = !canEnd;
  els.actionBtns.endTurn.classList.toggle('hidden', !canEnd);

  // General buttons
  const tradingAllowed = synchronized && transport.isConnected() && canTrade(gameState);
  els.actionBtns.trade.disabled = !tradingAllowed;
  els.actionBtns.trade.classList.toggle('hidden', !tradingAllowed);

  if (els.actionBar) {
    const hasVisibleActions = Array.from(els.actionBar.children).some(btn => btn && !btn.classList.contains('hidden'));
    els.actionBar.classList.toggle('game-action-bar--empty', !hasVisibleActions);
  }

  if (els.voteKickBtn) {
    const canVoteKick = voteTargets().length > 0;
    els.voteKickBtn.classList.toggle('hidden', !canVoteKick);
    els.voteKickBtn.disabled = !canVoteKick;
    els.voteKickBtn.title = 'Start a vote kick';
    if (!canVoteKick) document.querySelector('.vote-kick-overlay[open]')?.close();
  }

  // Quit / Leave button state update
  if (els.quitBtn) {
    if (myPlayer && myPlayer.isBankrupt) {
      els.quitBtn.textContent = 'Leave';
      els.quitBtn.classList.remove('game-command-btn--danger');
    } else {
      els.quitBtn.textContent = 'Surrender';
      els.quitBtn.classList.add('game-command-btn--danger');
    }
  }
}

/* ── Top Bar Updates ────────────────────────────────────────────────────── */
function updateTurnIndicator() {
  const current = getPlayer(gameState.currentTurnPlayerId);
  if (!current) return;

  const colorIdx = current.colorIndex ?? 0;
  const avatarIdx = current.avatarIndex ?? 0;

  if (els.topbarAvatar) els.topbarAvatar.textContent = PLAYER_AVATARS[avatarIdx] || '🎩';
  if (els.topbarAvatar) {
    els.topbarAvatar.innerHTML = getTokenSvg(getPlayerAvatar(current), getPlayerColor(current), { label: `${current.name || 'Player'} token` });
    els.topbarAvatar.style.setProperty('--pcolor', getPlayerColor(current));
  }
  if (els.topbarName) {
    els.topbarName.textContent = current.name || 'Player';
    els.topbarName.style.color = getPlayerColor(current);
  }
}

/* ── SATE AUTHORITATIVE STATE SYNCHRONISATION ───────────────────────────── */
// A newer snapshot can arrive while the dice or pawn are still moving.
let latestSnapshot;
let clockOffset;
function cancelRollPresentation() {
  activeRollPresentation = null;
  cancelTokenMovement();
  cancelDiceAnimation();
}
function rememberSnapshot(snapshot) {
  latestSnapshot = snapshot;
  clockOffset = snapshot?.serverTime ? Date.now() - snapshot.serverTime : 0;
  renderActivityHistory(snapshot);
}

function restorePendingTrades(trades = []) {
  for (const trade of trades) {
    const restored = { ...trade, endsAt: trade.endsAt + clockOffset };
    if (trade.toId === gameState.myPlayerId) showTradeProposal(restored, getPlayer(trade.fromId), gameState);
    else showPendingTradeProposal(restored, getPlayer(trade.toId), gameState);
  }
}

function updateLocalState(serverState, { deferBoard = false, deferOverlays = false } = {}) {
  if (!serverState || (serverState.roomCode && serverState.roomCode !== gameState.roomCode)) return;
  synchronized = true;
  joinRetryCount = 0;
  document.querySelector('.game-recovery-dialog[open]')?.close();
  if (serverState !== latestSnapshot) {
    // Cancel accepted visual playback, not a still-pending roll request.
    if (activeRollPresentation) {
      cancelRollPresentation();
      diceRollController?.reset({ superseded: true });
    }
    rememberSnapshot(serverState);
  }

  gameState.board = serverState.board || gameState.board;
  gameState.settings = serverState.settings || gameState.settings;
  gameState.roomCode = serverState.roomCode || gameState.roomCode;
  gameState.phase = serverState.gameOver ? 'ended' : serverState.turnPhase;
  gameState.pendingAction = serverState.pendingAction;
  gameState.auction = serverState.auction && {
    ...serverState.auction, endsAt: serverState.auction.endsAt + clockOffset,
  };
  gameState.mortgagedProperties = serverState.mortgagedProperties || [];
  gameState.currentTurnPlayerId = serverState.currentPlayerId;

  // Capture the configured turn length so the timer ring scales correctly
  // for 60s / 120s / Unlimited lobby settings (the server treats >= 3600 as
  // Unlimited and leaves turnExpiresAt null).
  const cfgTimer = serverState.settings && typeof serverState.settings.turnTimer === 'number'
    ? serverState.settings.turnTimer
    : TURN_DURATION;
  gameState.turnDuration = cfgTimer >= 3600 ? null : cfgTimer;

  gameState.turnExpiresAt = serverState.turnExpiresAt ? serverState.turnExpiresAt + clockOffset : null;
  gameState.endTurnReadyAt = serverState.endTurnReadyAt ? serverState.endTurnReadyAt + clockOffset : null;

  // Transform players object map to array
  if (serverState.players) {
    const serverPlayers = Object.values(serverState.players);
    const matchOrder = serverState.playerOrder || serverPlayers.map(player => player.id);
    gameState.players = serverPlayers.map((p, idx) => {
      const colorIndex = getPlayerColorIndex(p, idx);
      const avatarIndex = PLAYER_AVATARS.indexOf(p.avatar);
      const seatIndex = matchOrder.indexOf(p.id);
      return {
        ...p,
        matchSeat: (seatIndex === -1 ? idx : seatIndex) + 1,
        colorIndex: colorIndex !== -1 ? colorIndex : 0,
        avatarIndex: avatarIndex !== -1 ? avatarIndex : 0
      };
    });
  }

  syncTradeModal(gameState);

  // Update owned properties state map
  gameState.ownedProperties = {};
  gameState.players.forEach(p => {
    if (p.properties) {
      p.properties.forEach(pos => {
        gameState.ownedProperties[pos] = {
          ownerId: p.id,
          houses: p.houses ? (p.houses[pos] || 0) : 0
        };
      });
    }
  });

  // Trigger UI Component updates
  if (!deferBoard) updateBoard(gameState);
  updatePlayerPanel(gameState);
  updatePortfolio(gameState);
  updateTurnIndicator();
  updateActions();

  if (!diceRollController?.isBusy()
    && Array.isArray(serverState.lastDiceRoll)
    && serverState.lastDiceRoll.every(value => Number(value) >= 1)) {
    showDiceResult(serverState.lastDiceRoll[0], serverState.lastDiceRoll[1]);
  }

  // Sync Chat recipients select dropdown list
  updateChatRecipients(gameState.players, gameState.myPlayerId);

  // Handle active action overlays
  if (!deferOverlays) {
    if (gameState.auction && gameState.phase === 'auction') {
      const space = gameState.board[gameState.auction.position];
      showAuctionModal(space, gameState.players, gameState.myPlayerId, gameState.auction);
    } else if (!gameState.auction) {
      closeAuction();
    }

    const isPendingForMe = gameState.pendingAction
      && gameState.pendingAction.type === 'buy-decision'
      && gameState.pendingAction.playerId === gameState.myPlayerId;
    if (isPendingForMe) {
      const space = gameState.board[gameState.pendingAction.position];
      showPropertyCard(space, null, getMyPlayer(), gameState);
    } else {
      hidePropertyCard();
    }

    const isDebtForMe = gameState.pendingAction
      && gameState.pendingAction.type === 'must-liquidate'
      && gameState.pendingAction.playerId === gameState.myPlayerId;
    if (isDebtForMe) {
      showLiquidationModal(gameState.pendingAction.amountNeeded);
    } else {
      hideLiquidationModal();
    }
  }

  // Sync and restart local countdown timer on state change
  startLocalTimer();
  if (serverState.gameOver) showGameOver({ winner: serverState.winner, gameState: serverState });
}

function openGameDialog(dialog, titleId) {
  if (titleId) {
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.setAttribute('closedby', 'any');
    if (!('closedBy' in dialog)) {
      dialog.addEventListener('click', event => {
        if (event.target === dialog) dialog.close();
      });
    }
  }
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
}

function voteTargets() {
  const voters = gameState.players.filter(p => !p.isBankrupt && !p.isBot && p.isConnected && p.money >= 0);
  if (!synchronized || voters.length < 3 || !voters.some(p => p.id === gameState.myPlayerId)) return [];
  return voters.filter(p => p.id !== gameState.myPlayerId);
}

function showVoteKickModal() {
  const opponents = voteTargets();
  if (opponents.length === 0) {
    showToast('Vote kick requires at least three connected, solvent human players.');
    return;
  }

  const existing = document.querySelector('.vote-kick-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('dialog');
  overlay.className = 'game-dialog vote-kick-overlay';
  overlay.innerHTML = `
    <div class="vote-kick-card">
      <div class="vote-kick-title" id="vote-kick-title">Vote kick</div>
      <div class="vote-kick-subtitle">Choose a player. At least three connected, solvent human players are required and a strict majority of the other eligible players must vote yes. The final two cannot kick each other.</div>
      <div class="vote-kick-list"></div>
      <form method="dialog" class="vote-kick-footer">
        <button class="vote-kick-close" autofocus>Cancel</button>
      </form>
    </div>
  `;

  const list = overlay.querySelector('.vote-kick-list');
  opponents.forEach(player => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'vote-kick-player';
    item.innerHTML = `
      <span class="vote-kick-player-name"></span>
      <span class="vote-kick-player-money">$${(player.money ?? 0).toLocaleString()}</span>
    `;
    item.querySelector('.vote-kick-player-name').textContent = player.name || 'Player';
    item.addEventListener('click', () => {
      if (voteTargets().some(target => target.id === player.id)) {
        transport.emit('vote-kick', { targetPlayerId: player.id });
      } else {
        showToast('This player is no longer eligible for a vote kick.');
      }
      overlay.close();
    });
    list.appendChild(item);
  });

  openGameDialog(overlay, 'vote-kick-title');
}

function showGamepadControlsModal() {
  const existing = document.querySelector('.info-modal-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('dialog');
  overlay.className = 'game-dialog info-modal-overlay animate-fade-in';
  overlay.innerHTML = `
    <div class="info-modal-card">
      <div class="info-modal-title" id="info-modal-title">🎮 Game Controls & Hotkeys</div>
      <div class="info-modal-body">
        <div class="info-section">
          <h3>Keyboard Shortcuts</h3>
          <ul class="shortcut-list">
            <li><kbd>Space</kbd> - Roll Dice / End Turn</li>
            <li><kbd>T</kbd> - Propose Trade</li>
            <li><kbd>C</kbd> - Focus Chat Input</li>
          </ul>
        </div>
        <div class="info-section">
          <h3>Board Interaction</h3>
          <p>Select any tile to view its property card, mortgage it, or build houses.</p>
        </div>
      </div>
      <form method="dialog" class="info-modal-footer">
        <button class="info-modal-close" autofocus>Close</button>
      </form>
    </div>
  `;
  openGameDialog(overlay, 'info-modal-title');
}

function showHelpModal() {
  const existing = document.querySelector('.info-modal-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('dialog');
  overlay.className = 'game-dialog info-modal-overlay animate-fade-in';
  overlay.innerHTML = `
    <div class="info-modal-card">
      <div class="info-modal-title" id="info-modal-title">ℹ️ How to Play MonoTrade</div>
      <div class="info-modal-body" style="max-height: 320px; overflow-y: auto;">
        <div class="info-section">
          <h3>The Objective</h3>
          <p>Buy properties, collect rent, and trade with other players to build your monopoly. Force your opponents into bankruptcy to win the game!</p>
        </div>
        <div class="info-section">
          <h3>Turn Phases</h3>
          <p><strong>1. Roll Dice:</strong> Roll to move your token forward around the board. Doubles earn an extra roll after resolving the space. Three consecutive doubles send you to jail; doubles to leave jail move you once, with no bonus roll.</p>
          <p><strong>2. Take Action:</strong> Buy unowned properties or pass to auction. Valid bids reset the bid timer but cannot extend the 15-second auction limit. Build evenly on complete color groups, or pay rent when landing on another player's unmortgaged property.</p>
          <p><strong>3. End Turn:</strong> Pass the turn after all required decisions and extra rolls are resolved. In new rooms, ready turns automatically advance after 15 seconds without a missed-turn penalty.</p>
        </div>
        <div class="info-section">
          <h3>Insolvency & Bankruptcy</h3>
          <p>If you owe more rent or tax than you can afford, you will enter insolvency. Click on your properties to mortgage them or sell buildings to raise cash. If you cannot raise enough cash, declare bankruptcy. Remaining deeds go to an eligible creditor if you owe another player; otherwise they return to the bank. Vote kick requires three or more connected, solvent humans and a strict majority of the other eligible players. The final two cannot kick each other.</p>
        </div>
      </div>
      <form method="dialog" class="info-modal-footer">
        <button class="info-modal-close" autofocus>Got It</button>
      </form>
    </div>
  `;
  openGameDialog(overlay, 'info-modal-title');
}

/* ══════════════════════════════════════════════════════════════════════════════
   MAIN PAGE MOUNTING
   ══════════════════════════════════════════════════════════════════════════ */

export function render(container, roomCode) {
  Object.assign(gameState, initialGameState());
  synchronized = false;
  clearRollCooldown();
  joinRetryCount = 0;
  els = {};
  lastPanelSec = 0;
  clockOffset = 0;
  latestSnapshot = undefined;
  cancelRollPresentation();
  gameRenderGeneration += 1;
  diceRollController?.destroy();
  diceRollController = null;
  injectStyles();
  document.documentElement.classList.add('game-active-root');
  document.body.classList.add('game-active');
  gameState.roomCode = roomCode;
  globalState.roomCode = roomCode;

  // Decoupled Layer 2 Realtime Transport initialization
  const activeSocket = transport.init();
  if (!activeSocket) {
    console.error('[game] Transport connection unavailable!');
    showToast('⚠️ Multiplayer connection unavailable!');
    return;
  }

  gameState.myPlayerId = globalState.currentPlayer.id;

  // Build high-fidelity Grid layout
  const page = document.createElement('div');
  page.className = 'game-page animate-fade-in';
  page.addEventListener('click', SoundManager.onButtonClick, true);

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'game-command-btn game-back-btn';
  backBtn.id = 'game-back-btn';
  backBtn.textContent = '← Lobby';
  backBtn.setAttribute('aria-label', 'Back to lobby');
  backBtn.addEventListener('click', () => { returnToLobby(); });
  page.append(backBtn);

  const quitBtn = document.createElement('button');
  quitBtn.className = 'game-command-btn game-command-btn--danger';
  quitBtn.id = 'topbar-quit-btn';
  quitBtn.innerHTML = '🏳️ Surrender';
  quitBtn.textContent = 'Surrender';
  els.quitBtn = quitBtn;
  quitBtn.addEventListener('click', () => {
    const my = getMyPlayer();
    if (my && my.isBankrupt) {
      returnToLobby();
      return;
    }
    if (confirm('Surrender this match? You will be eliminated. If you owe another active player, remaining deeds transfer to that creditor; otherwise they return to the bank.')) {
      transport.emit('declare-bankruptcy');
    }
  });

  const voteKickBtn = document.createElement('button');
  voteKickBtn.className = 'game-command-btn vote-kick-btn hidden';
  voteKickBtn.disabled = true;
  voteKickBtn.id = 'right-votekick-btn';
  voteKickBtn.textContent = 'Vote kick';
  voteKickBtn.addEventListener('click', showVoteKickModal);
  els.voteKickBtn = voteKickBtn;

  els.timerWrapper = createTimer();

  // Global Keyboard Shortcuts
  activeKeyDownHandler = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]:not(.trade-overlay), .auction-overlay, .card-modal-overlay, .prop-card')) return;
    if (e.key === 'Escape' && document.body.classList.contains('game-sidebar-open')) {
      closePanel();
      return;
    }
    if (e.key === ' ' && (centerArea.inert || e.target.closest('button'))) return;
    if (e.target.closest('input, select, textarea, [contenteditable]')) return;
    if (e.key === ' ') {
      e.preventDefault();
      if (isMyTurn()) {
        if (gameState.phase === 'waiting' || gameState.phase === 'rolling') {
          diceRollController?.request();
        } else if (gameState.phase === 'end-turn' && !els.actionBtns.endTurn.disabled) {
          els.actionBtns.endTurn.click();
        }
      }
    } else if (e.key.toLowerCase() === 't') {
      if (canTrade(gameState)) {
        e.preventDefault();
        showTradeModal(getMyPlayer(), gameState.players, gameState);
      }
    } else if (e.key.toLowerCase() === 'c') {
      const chatInput = document.getElementById('chat-input');
      if (chatInput) {
        e.preventDefault();
        setPanel('chat');
        chatInput.focus();
      }
    }
  };
  window.addEventListener('keydown', activeKeyDownHandler);

  // === GAME LAYOUT ===
  const gameLayout = document.createElement('div');
  gameLayout.className = 'game-layout';

  // === Game header ===

  const leftHeader = document.createElement('div');
  leftHeader.className = 'left-sidebar-header';
  leftHeader.innerHTML = `
    <div class="left-sidebar-brand-row">
      ${getBrandLockup({ className: 'game-brand-lockup', compact: true })}
      <div class="left-sidebar-tools">
        <button class="tool-btn btn-gamepad" title="Keyboard shortcuts" aria-label="Keyboard shortcuts">${uiIcon('gamepad')}</button>
        <button class="tool-btn btn-help" title="How to play" aria-label="How to play">${uiIcon('help')}</button>
        <button class="tool-btn btn-mute" title="Toggle Sound">${uiIcon('sound')}</button>
      </div>
    </div>
  `;
  leftHeader.querySelector('.btn-gamepad').addEventListener('click', showGamepadControlsModal);
  leftHeader.querySelector('.btn-help').addEventListener('click', showHelpModal);

  const toolMuteBtn = leftHeader.querySelector('.btn-mute');
  function updateMuteButton(nowMuted) {
    toolMuteBtn.innerHTML = uiIcon(nowMuted ? 'sound-off' : 'sound');
    toolMuteBtn.classList.toggle('muted', nowMuted);
    toolMuteBtn.setAttribute('aria-label', 'Sound');
    toolMuteBtn.setAttribute('aria-pressed', String(!nowMuted));
    toolMuteBtn.title = nowMuted ? 'Unmute sound' : 'Mute sound';
  }
  updateMuteButton(SoundManager.isMuted());
  toolMuteBtn.addEventListener('click', () => {
    updateMuteButton(SoundManager.toggleMute());
    SoundManager.playButtonClick();
  });

  // === Room controls ===
  const rightControlsRow = document.createElement('div');
  rightControlsRow.className = 'right-sidebar-controls';
  rightControlsRow.appendChild(voteKickBtn);
  rightControlsRow.appendChild(quitBtn);
  rightControlsRow.appendChild(els.timerWrapper);

  // === SHARE GAME LINK ===
  const sharePanel = document.createElement('div');
  sharePanel.className = 'share-game-panel';
  const shareUrl = `${location.origin}${location.pathname}#lobby/${roomCode}`;
  sharePanel.innerHTML = `
    <div class="share-game-title">Share game link</div>
    <div class="share-game-row">
      <input class="share-game-url" name="invite" readonly value="${shareUrl}" aria-label="Game invite link" />
      <button class="share-game-copy" type="button">${uiIcon('copy')} Copy</button>
    </div>
  `;
  const settingsButton = document.createElement('button');
  settingsButton.type = 'button';
  settingsButton.className = 'room-details room-settings-btn';
  settingsButton.textContent = 'Room settings';
  sharePanel.append(settingsButton);
  settingsButton.onclick = () => {
    if (document.querySelector('.room-settings-dialog[open]')) return;
    const rules = gameState.settings || globalState.lobbySettings || {};
    const volume = SoundManager.volume();
    const dialog = document.createElement('dialog');
    dialog.className = 'game-dialog info-modal-overlay room-settings-dialog';
    dialog.innerHTML = `<section class="info-modal-card room-settings-card">
      <header class="room-settings-heading">
        <h2 id="room-settings-title">Room settings</h2>
        <p class="room-settings-intro">Your match rules and local sound preferences.</p>
      </header>
      <section class="room-settings-section" aria-labelledby="room-rules-title">
        <h3 id="room-rules-title">Match rules</h3>
        <dl class="room-settings-rules">
          <div class="room-rule-row"><dt>Player limit</dt><dd>${Number(rules.maxPlayers || 5)} players</dd></div>
          <div class="room-rule-row"><dt>Starting cash</dt><dd>$${Number(rules.startingMoney || 1500).toLocaleString()}</dd></div>
          <div class="room-rule-row"><dt>Turn timer</dt><dd>${rules.turnTimer >= 3600 ? 'Unlimited' : Number(rules.turnTimer || 90) + ' seconds'}</dd></div>
          <div class="room-rule-row"><dt>Auction</dt><dd>${Number(rules.auctionSeconds ?? 5)}s per bid</dd></div>
          ${rules.endTurnRuleVersion === 1 ? '<div class="room-rule-row"><dt>End turn</dt><dd>Auto after 15s when ready</dd></div>' : ''}
        </dl>
      </section>
      <section class="room-settings-section" aria-labelledby="room-audio-title">
        <h3 id="room-audio-title">Audio</h3>
        <p class="room-settings-help" id="room-audio-help">Sound preferences apply only to you.</p>
        <div class="room-audio-card">
          <div class="room-volume-label">
            <label for="room-game-volume">Game volume</label>
            <output class="room-volume-output" aria-hidden="true">${volume}%</output>
          </div>
          <input id="room-game-volume" type="range" name="game-volume" min="0" max="100" value="${volume}" aria-valuetext="${volume}%" aria-describedby="room-audio-help" />
          <label class="room-music-row"><input type="checkbox" name="background-music" ${SoundManager.musicEnabled() ? 'checked' : ''}> Background music</label>
        </div>
      </section>
      <form method="dialog" class="room-settings-footer">
        <button type="button" class="room-history-action">Game history</button>
        <button type="submit" class="info-modal-close" autofocus>Close</button>
      </form>
    </section>`;
    dialog.querySelector('[name="background-music"]').onchange = e => SoundManager.setMusicEnabled(e.target.checked);
    dialog.querySelector('[name="game-volume"]').oninput = e => {
      SoundManager.setVolume(Number(e.target.value));
      const value = SoundManager.volume() + '%';
      dialog.querySelector('.room-volume-output').textContent = value;
      e.target.setAttribute('aria-valuetext', value);
      updateMuteButton(SoundManager.isMuted());
    };
    let openHistory = false;
    dialog.querySelector('.room-history-action').onclick = () => {
      openHistory = true;
      dialog.close();
    };
    dialog.addEventListener('close', () => {
      if (!settingsButton.isConnected || panelMediaController?.signal.aborted) return;
      if (openHistory) {
        showActivityHistory(latestSnapshot, openGameDialog, settingsButton);
      } else {
        settingsButton.focus({ preventScroll: true });
      }
    }, { once: true });
    openGameDialog(dialog, 'room-settings-title');
  };
  sharePanel.querySelector('.share-game-copy').addEventListener('click', async () => {
    const input = sharePanel.querySelector('.share-game-url');
    try {
      await navigator.clipboard.writeText(input.value);
      showToast('Invite link copied');
    } catch (_) {
      input.select();
      document.execCommand('copy');
      showToast('Invite link copied');
    }
  });

  // === CENTER AREA ===
  const centerArea = document.createElement('div');
  centerArea.className = 'game-center-area';
  const mobileActivity = document.createElement('section');
  mobileActivity.className = 'mobile-table-activity';
  mobileActivity.setAttribute('aria-label', 'Recent game activity');
  mobileActivity.innerHTML = '<header><h2>Recent moves</h2></header><ol id="mobile-activity-list"><li>No game activity yet.</li></ol>';

  // === BOARD AREA ===
  const boardArea = document.createElement('div');
  boardArea.className = 'game-board-area';

  // Wire board rendering with interactive board space tile clicks
  const { inspectSpaces } = createBoard(boardArea, gameState, (clickedSpace, tileEl) => {
    const propOwnership = gameState.ownedProperties[clickedSpace.position];
    const owner = propOwnership ? getPlayer(propOwnership.ownerId) : null;
    showPropertyCard(clickedSpace, owner, getMyPlayer(), gameState, { anchorEl: tileEl });
  });

  centerArea.appendChild(boardArea);
  const inspectButton = document.createElement('button');
  inspectButton.className = 'game-command-btn game-inspect-btn';
  inspectButton.type = 'button';
  inspectButton.textContent = 'Inspect spaces';
  inspectButton.addEventListener('click', inspectSpaces);
  page.append(inspectButton);

  // === ACTION BUTTON BAR ===
  const actionBar = document.createElement('div');
  actionBar.className = 'game-action-bar';
  els.actionBar = actionBar;

  els.actionBtns = {};

  els.actionBtns.buy = document.createElement('button');
  els.actionBtns.buy.className = 'action-btn primary hidden';
  els.actionBtns.buy.textContent = '🏠 Buy Property';
  els.actionBtns.buy.addEventListener('click', () => {
    transport.emit('buy-property');
    hidePropertyCard();
  });

  els.actionBtns.decline = document.createElement('button');
  els.actionBtns.decline.className = 'action-btn danger hidden';
  els.actionBtns.decline.textContent = '👎 Pass to Auction';
  els.actionBtns.decline.addEventListener('click', () => {
    transport.emit('decline-property');
    hidePropertyCard();
  });

  els.actionBtns.endTurn = document.createElement('button');
  els.actionBtns.endTurn.className = 'dice-end-turn-btn hidden';
  els.actionBtns.endTurn.textContent = 'End turn';
  els.actionBtns.endTurn.addEventListener('click', () => {
    transport.emit('end-turn');
  });

  els.actionBtns.payJail = document.createElement('button');
  els.actionBtns.payJail.className = 'action-btn secondary hidden';
  els.actionBtns.payJail.textContent = '🔓 Pay $50 Bail';
  els.actionBtns.payJail.textContent = 'Pay $50';
  els.actionBtns.payJail.addEventListener('click', () => {
    transport.emit('pay-jail-fee');
  });

  els.actionBtns.useJailCard = document.createElement('button');
  els.actionBtns.useJailCard.className = 'action-btn secondary hidden';
  els.actionBtns.useJailCard.textContent = '🎫 Use Jail Card';
  els.actionBtns.useJailCard.textContent = 'Use card';
  els.actionBtns.useJailCard.addEventListener('click', () => {
    transport.emit('use-jail-card');
  });

  els.actionBtns.trade = document.createElement('button');
  els.actionBtns.trade.className = 'game-command-btn topbar-trade-btn hidden';
  els.actionBtns.trade.title = 'Propose trade';
  els.actionBtns.trade.textContent = 'Trade';
  els.actionBtns.trade.textContent = '🤝 Propose Trade';
  els.actionBtns.trade.addEventListener('click', () => {
    showTradeModal(getMyPlayer(), gameState.players, gameState);
  });
  els.actionBtns.trade.textContent = 'Trade';

  actionBar.appendChild(els.actionBtns.buy);
  actionBar.appendChild(els.actionBtns.decline);
  actionBar.appendChild(els.actionBtns.payJail);
  actionBar.appendChild(els.actionBtns.useJailCard);
  rightControlsRow.insertBefore(els.actionBtns.trade, quitBtn);
  centerArea.appendChild(actionBar);

  // === SIDEBAR PANELS ===
  const sidebar = document.createElement('div');
  sidebar.className = 'game-sidebar';
  sidebar.appendChild(rightControlsRow);

  els.sidebarPlayers = document.createElement('div');
  els.sidebarPlayers.className = 'sidebar-players';

  const tabContainer = document.createElement('div');
  tabContainer.className = 'sidebar-tabbed-panel';
  tabContainer.innerHTML = `
    <nav class="sidebar-tab-header" aria-label="Game panels">
      <button class="sidebar-tab-btn" data-tab="players">Players</button>
      <button class="sidebar-tab-btn" data-tab="properties">Properties</button>
      <button class="sidebar-tab-btn game-sidebar-toggle" data-tab="chat">Chat</button>
    </nav>
    <div class="sidebar-tab-content">
      <div class="sidebar-tab-pane" id="tab-pane-properties"></div>
      <div class="sidebar-tab-pane" id="tab-pane-chat"></div>
    </div>
  `;
  const nav = tabContainer.querySelector('nav');
  const tabs = nav.querySelectorAll('button');
  const panes = tabContainer.querySelectorAll('.sidebar-tab-pane');
  els.sidebarPortfolio = createPortfolio(tabContainer.querySelector('#tab-pane-properties'));
  createChat(tabContainer.querySelector('#tab-pane-chat'));

  const drawerHeader = document.createElement('div');
  drawerHeader.className = 'drawer-header';
  drawerHeader.innerHTML = '<strong></strong><button type="button" class="game-command-btn">Close</button>';
  sidebar.id = 'game-sidebar-panel';
  sidebar.prepend(drawerHeader, leftHeader);
  sidebar.append(sharePanel, tabContainer);
  const compact = matchMedia('(max-width: 1100px)');
  const portrait = matchMedia('(max-width: 720px) and (max-aspect-ratio: 3/5)');
  function setPanel(tab) {
    const open = compact.matches && !!tab;
    document.body.classList.toggle('game-sidebar-open', open);
    centerArea.inert = open;
    sidebar.dataset.panel = tab || '';
    for (const btn of tabs) {
      const selected = btn.dataset.tab === tab;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-pressed', String(selected));
      btn.setAttribute('aria-controls', 'game-sidebar-panel');
      if (selected) drawerHeader.firstElementChild.textContent = btn.textContent;
    }
    for (const pane of panes) pane.classList.toggle('active', pane.id === 'tab-pane-' + tab);
    if (compact.matches && !open) centerArea.append(els.sidebarPlayers, mobileActivity);
    else rightControlsRow.after(els.sidebarPlayers);
    if (open) sidebar.scrollTop = 0;
  }
  function closePanel() {
    const trigger = nav.querySelector('.active');
    setPanel(null);
    trigger?.focus();
  }
  drawerHeader.querySelector('button').addEventListener('click', closePanel);
  for (const btn of tabs) {
    btn.addEventListener('click', () => {
      if (compact.matches && btn.classList.contains('active')) closePanel();
      else setPanel(btn.dataset.tab);
    });
  }
  const leftSidebar = document.createElement('aside');
  leftSidebar.className = 'game-left-sidebar';
  function layoutHeader() {
    if (portrait.matches) {
      centerArea.prepend(leftHeader);
      leftHeader.append(els.timerWrapper);
    } else {
      if (compact.matches) drawerHeader.after(leftHeader);
      rightControlsRow.append(els.timerWrapper);
    }
  }
  function layoutPanel() {
    layoutHeader();
    if (compact.matches) {
      page.append(backBtn);
      page.append(nav);
      sidebar.append(sharePanel, tabContainer);
      tabContainer.querySelector('#tab-pane-properties').append(els.sidebarPortfolio);
    } else {
      tabContainer.prepend(nav);
      leftSidebar.append(backBtn, leftHeader, sharePanel, tabContainer);
      sidebar.append(els.sidebarPortfolio);
    }
    setPanel(compact.matches ? null : 'chat');
  }
  panelMediaController?.abort();
  panelMediaController = new AbortController();
  const syncScenePause = () => document.body.toggleAttribute('data-scene-paused', document.hidden);
  document.addEventListener('visibilitychange', syncScenePause, { signal: panelMediaController.signal });
  syncScenePause();
  compact.addEventListener('change', layoutPanel, { signal: panelMediaController.signal });
  portrait.addEventListener('change', layoutHeader, { signal: panelMediaController.signal });
  layoutPanel();
  gameLayout.append(leftSidebar, centerArea, sidebar);
  page.prepend(gameLayout);

  // Clean container & mount
  container.replaceChildren(page);

  // === DUST MOUNTING THE DICE ===
  const diceSlot = page.querySelector('#board-dice-slot');
  if (diceSlot) {
    createDice(diceSlot);
    diceRollController = new DiceRollController({
      emitRoll: payload => transport.emit('roll-dice', payload),
      getAvailability: getRollAvailability,
      isConnected: () => transport.isConnected(),
      onStateChange: (state) => {
        refreshRollControl();
        if (state === DICE_ROLL_STATES.ROLL_REQUESTED) {
          setDiceStatus('Roll requested. Waiting for the server result.');
        }
      },
      onError: (message) => {
        setDiceStatus(message);
        showToast(message);
        if (import.meta.env.DEV) console.warn('[game:roll]', message);
      },
    });
    setRollCallback(() => diceRollController?.request());

    const diceArea = diceSlot.querySelector('.dice-area');
    if (diceArea) {
      const contextActions = document.createElement('div');
      contextActions.className = 'dice-context-actions';
      contextActions.append(
        els.actionBtns.payJail,
        els.actionBtns.useJailCard,
        els.actionBtns.endTurn,
      );
      diceArea.appendChild(contextActions);
    }
    refreshRollControl();
  }

  // Mount players panel inside sidebar
  createPlayerPanel(els.sidebarPlayers, gameState.players, gameState.myPlayerId, gameState.board);

  // Initialize local timer
  startLocalTimer();

  // Initialize socket event handlers
  wireSocketEvents();
  document.documentElement.classList.add('game-active-root');
  document.body.classList.add('game-active');
  toggleChat(true);

  // Emits active page start/reconnect request after listeners are mounted.
  if (globalState.socket?.connected) {
    requestGameJoin();
  }
}

/* ─── SOCKET LISTENER INTEGRATION ────────────────────────────────────────── */
/* ─── SOCKET LISTENER INTEGRATION ────────────────────────────────────────── */
function wireSocketEvents() {
  // Cleanup potential stale events
  clearGameSocketEvents();
  transport.beginScope('game-page');
  window.addEventListener('monotrade-command-unconfirmed', event => {
    if (event.detail?.roomCode === gameState.roomCode) showToast('Command result unconfirmed. Syncing before retry.', 5000);
  }, { signal: panelMediaController.signal });

  transport.on('connect', () => {
    diceRollController?.reset({ reconnected: true });
    requestGameJoin();
  });
  transport.on('disconnect', () => {
    synchronized = false;
    clearRollCooldown();
    joinRetryCount = 0;
    closeCardDrawModal();
    // Invalidate any in-flight roll before rejoining with a fresh snapshot.
    gameRenderGeneration += 1;
    cancelRollPresentation();
    closeTradeModal();
    closeAuction();
    hidePropertyCard();
    hideLiquidationModal();
    diceRollController?.handleDisconnect();
    updateActions();
  });

  // 0. room-joined (successful active game reconnect state synchronization)
  transport.on('room-joined', (data) => {
    if (data.roomCode !== gameState.roomCode) return;
    if (data.roomCode && data.reconnectToken) {
      saveReconnectToken(data.roomCode, data.reconnectToken);
    }
    if (data.player?.id) {
      gameState.myPlayerId = data.player.id;
      globalState.currentPlayer.id = data.player.id;
      if (data.player.isHost != null) globalState.currentPlayer.isHost = !!data.player.isHost;
    }
    if (data.gameState) {
      syncRollCooldown(data.rollReadyAt, data.serverTime ?? data.gameState.serverTime);
      if (!data.handoff && data.gameState.actionLog) {
        clearEvents();
        data.gameState.actionLog.forEach(log => {
          addEvent(log.message, log.type || 'info');
        });
      }
      updateLocalState(data.gameState);
      restorePendingTrades(data.pendingTrades);
      if (!data.handoff) {
        addEvent(`Reconnected to game successfully!`, 'system');
        showToast('Reconnected successfully!');
      }
    }
  });

  transport.on('error', (err) => {
    if (diceRollController?.state === DICE_ROLL_STATES.ROLL_REQUESTED) {
      diceRollController.reject({ message: err.message });
    }
    showToast(`❌ ${err.message || 'An error occurred'}`);
    addEvent(`❌ Error: ${err.message || 'An error occurred'}`, 'system');
    if (isRoomRecoveryError(err.message)) recoverOrRetry(err.message);
  });

  transport.on('command-ack', ack => {
    if (ack?.roomCode === gameState.roomCode && !ack.accepted && ack.duplicate && ack.reason) showToast(ack.reason);
  });

  transport.on('roll-rejected', (data) => {
    if (data?.rollReadyAt) syncRollCooldown(data.rollReadyAt, data.serverTime ?? data.gameState?.serverTime);
    diceRollController?.reject(data);
    if (data?.gameState) updateLocalState(data.gameState);
  });

  transport.on('room-error', (err) => {
    if (!synchronized && err.message?.startsWith('Reconnect denied')) {
      return recoverOrRetry(err.message);
    }
    showToast(`Error: ${err.message || 'Unable to rejoin room'}`);
    addEvent(`Error: ${err.message || 'Unable to rejoin room'}`, 'system');
    if (isRoomRecoveryError(err.message)) recoverOrRetry(err.message);
  });

  transport.on('player-reconnected', (data) => {
    const player = gameState.players.find(p => p.id === data.playerId);
    const pName = player?.name || 'A player';
    addEvent(`🔌 ${pName} has reconnected.`, 'system');
    addChatMessage(null, null, `🔌 ${pName} reconnected.`);
    updateLocalState(data.gameState);
  });

  // 1. game-started (initial transition state)
  transport.on('game-started', (data) => {
    if (data?.gameState?.roomCode !== gameState.roomCode) return;
    if (data?.roomCode && data?.reconnectToken) {
      saveReconnectToken(data.roomCode, data.reconnectToken);
    }
    addEvent('🎉 The game has begun! Dominate the board!', 'system');
    addChatMessage(null, null, '🎲 Game started — good luck everyone!');
    updateLocalState(data.gameState);
    if (isMyTurn()) {
      showToast("🎲 It's your turn!");
      SoundManager.playTurnStart();
    }
  });

  // 2. dice-rolled (authoritative rolling animation)
  transport.on('dice-rolled', async (data) => {
    const listenerGeneration = gameRenderGeneration;
    const { playerId, requestId, dice, result } = data;
    if (!synchronized || data.gameState?.roomCode !== gameState.roomCode) return;

    const accepted = playerId === gameState.myPlayerId
      ? diceRollController?.receiveResult(requestId)
      : diceRollController?.beginRemoteResult(requestId);
    if (accepted === false) return;
    if (playerId === gameState.myPlayerId) syncRollCooldown(data.rollReadyAt, data.serverTime ?? data.gameState.serverTime);
    const superseded = activeRollPresentation !== null;
    cancelRollPresentation();
    // A newer accepted roll begins from the preceding authoritative endpoint,
    // not an intermediate presentation tile.
    if (superseded && latestSnapshot) updateLocalState(latestSnapshot);
    const player = getPlayer(playerId);
    const presentation = {};
    activeRollPresentation = presentation;
    const isCurrent = () => activeRollPresentation === presentation
      && listenerGeneration === gameRenderGeneration
      && latestSnapshot === data.gameState;

    addEvent(
      `${player?.name || 'Player'} rolled ${dice[0]} and ${dice[1]} (${dice[0] + dice[1]})${dice[0] === dice[1] ? ', doubles' : ''}.`,
      'info',
    );

    const oldPosition = player?.position ?? 0;
    const finalPlayers = Array.isArray(data.gameState?.players)
      ? data.gameState.players
      : Object.values(data.gameState?.players || {});
    const finalPlayerState = finalPlayers.find(candidate => candidate.id === playerId);
    const movement = getRollMovement(oldPosition, dice, finalPlayerState?.position ?? result?.position ?? oldPosition, result?.events);
    rememberSnapshot(data.gameState);

    try {
      diceRollController?.transition(DICE_ROLL_STATES.ROLLING, { playerId, requestId });
      SoundManager.playDiceRoll();
      await withTimeout(rollDice(dice[0], dice[1]), 1200);
      if (!isCurrent()) return;

      if (result?.position !== undefined) {
        diceRollController?.transition(DICE_ROLL_STATES.CAMERA_FOCUS, { position: result.position });
        diceRollController?.transition(DICE_ROLL_STATES.PLAYER_MOVING, { playerId });

        await withTimeout(
          animateTokenMove(
            playerId,
            oldPosition,
            movement.toPosition,
            null,
            movement.teleportPosition,
            finalPlayerState?.inJail,
          ),
          5000,
        );
        if (!isCurrent()) return;
        SoundManager.playPawnArrival();
      }

      diceRollController?.transition(DICE_ROLL_STATES.RESOLVING_TILE, { playerId });
      updateLocalState(data.gameState);

      for (const event of result?.events || []) {
        if (event.type === 'pay-rent') {
          addEvent(`${player?.name || 'Player'} paid $${event.amount} rent to ${event.toPlayer} for ${event.property}.`, 'rent');
          SoundManager.playRentPaid();
        } else if (event.type === 'tax') {
          addEvent(`${player?.name || 'Player'} paid $${event.amount} in tax.`, 'rent');
          SoundManager.playRentPaid();
        } else if (event.type === 'go-to-jail') {
          SoundManager.playJail();
        }
      }
      const cardDrawEvent = result?.events?.find(event => event.type === 'card-drawn');
      if (cardDrawEvent && playerId === gameState.myPlayerId) {
        SoundManager.playCardDraw();
        showCardDrawModal(cardDrawEvent.cardType, cardDrawEvent.card);
      }
    } catch (error) {
      if (!isCurrent()) return;
      console.error('[game] Roll presentation failed:', error);
      updateLocalState(data.gameState);
      setDiceStatus('The result was applied, but its animation could not finish.');
    } finally {
      if (isCurrent()) {
        activeRollPresentation = null;
        diceRollController?.complete({ playerId, requestId });
        updateActions();
      }
    }
  });

  // 3. property-bought
  transport.on('property-bought', (data) => {
    const { playerId, result } = data;
    const player = getPlayer(playerId);
    addEvent(`🏠 ${player?.name || 'Player'} bought ${result.property} for $${result.price}`, 'purchase');
    SoundManager.playPurchase();
    updateLocalState(data.gameState);
  });

  // 5. auction events
  transport.on('auction-started', (data) => {
    closeCardDrawModal();
    const auction = data.gameState?.auction || data.auction || {};
    addEvent(`Auction opened for ${auction.property || 'Property'} - ${Math.round((auction.durationMs || 5000) / 1000)}s quick bidding.`, 'info');
    SoundManager.playAuctionOpen();
    updateLocalState(data.gameState);
  });

  transport.on('bid-placed', (data) => {
    const { playerId, bidder, result } = data;
    const pName = bidder || getPlayer(playerId)?.name || 'Player';
    const bid = result?.currentBid || data.amount || 0;
    const seconds = Math.round((result?.durationMs || 5000) / 1000);
    addEvent(`${pName} bid $${bid}. Auction timer reset to ${seconds}s.`, 'info');
    SoundManager.playBid();
    updateLocalState(data.gameState);
  });

  transport.on('auction-ended', (data) => {
    const { result } = data;
    if (result.result === 'sold') {
      addEvent(`🔨 Auction won by ${result.winner} for $${result.price}!`, 'purchase');
      SoundManager.playPurchase();
    } else {
      addEvent('🔨 Auction closed with no bids.', 'info');
    }
    updateLocalState(data.gameState);
  });

  transport.on('auction-update', (data) => {
    if (data.result?.passed) {
      addEvent(`${data.result.passed} passed the auction.`, 'info');
    }
    updateLocalState(data.gameState);
  });

  // 6. house building
  transport.on('house-built', (data) => {
    const { playerId, position, result } = data;
    const player = getPlayer(playerId);
    const space = gameState.board[position];
    const isHotel = result.houses === 5;
    addEvent(`🏗️ ${player?.name || 'Player'} built a ${isHotel ? '🏨 Hotel' : '🏠 House'} on ${space ? space.name : 'pos ' + position}`, 'purchase');
    SoundManager.playBuildHouse();
    updateLocalState(data.gameState);
  });

  transport.on('house-sold', (data) => {
    const { playerId, position, result } = data;
    const player = getPlayer(playerId);
    const space = gameState.board[position];
    addEvent(`💸 ${player?.name || 'Player'} sold a house on ${space ? space.name : 'pos ' + position} for $${result.refund}`, 'purchase');
    SoundManager.playRentPaid();
    updateLocalState(data.gameState);
  });

  // 7. mortgage events
  transport.on('property-mortgaged', (data) => {
    const { playerId, position, result } = data;
    const player = getPlayer(playerId);
    const space = gameState.board[position];
    addEvent(`🏦 ${player?.name || 'Player'} mortgaged ${space ? space.name : 'pos ' + position} for $${result.received}`, 'info');
    SoundManager.playRentPaid();
    updateLocalState(data.gameState);
  });

  transport.on('property-unmortgaged', (data) => {
    const { playerId, position, result } = data;
    const player = getPlayer(playerId);
    const space = gameState.board[position];
    addEvent(`🏦 ${player?.name || 'Player'} unmortgaged ${space ? space.name : 'pos ' + position} for $${result.cost}`, 'info');
    SoundManager.playPurchase();
    updateLocalState(data.gameState);
  });

  // 8. trade events
  transport.on('trade-proposed', (data) => {
    const { trade } = data;
    const sender = getPlayer(trade.fromId);
    showTradeProposal({ ...trade, endsAt: trade.endsAt ? trade.endsAt + (Number.isFinite(data.serverTime ?? data.gameState?.serverTime) ? Date.now() - (data.serverTime ?? data.gameState.serverTime) : 0) : undefined }, sender, gameState);
    addEvent(`🤝 Incoming trade proposal from ${sender?.name || 'Player'}`, 'info');
    SoundManager.playCardDraw();
  });

  transport.on('trade-sent', (data) => {
    const { trade } = data;
    const targetPlayer = getPlayer(trade.toId);
    showPendingTradeProposal({ ...trade, endsAt: trade.endsAt ? trade.endsAt + (Number.isFinite(data.serverTime ?? data.gameState?.serverTime) ? Date.now() - (data.serverTime ?? data.gameState.serverTime) : 0) : undefined }, targetPlayer, gameState);
  });

  transport.on('trade-resolved', (data) => {
    closeTradeModal(data.tradeId);
    const { accepted } = data;
    addEvent(accepted ? '✅ Trade accepted and completed!' : '❌ Trade offer declined.', 'system');
    if (accepted) {
      SoundManager.playTradeAccepted();
      showToast('Trade completed!');
    } else {
      SoundManager.playButtonClick();
      showToast('Trade declined.');
    }
    updateLocalState(data.gameState);
  });

  // 9. jail left
  transport.on('jail-left', (data) => {
    const { playerId, method } = data;
    const player = getPlayer(playerId);
    addEvent(`🔓 ${player?.name || 'Player'} left jail via ${method === 'pay' ? 'paying $50' : 'Jail Card'}`, 'info');
    SoundManager.playPurchase();
    updateLocalState(data.gameState);
  });

  // 10. turn changed
  transport.on('turn-changed', (data) => {
    clearRollCooldown();
    closeCardDrawModal();
    updateLocalState(data.gameState);
    if (isMyTurn()) {
      showToast("🎲 It's your turn!");
      SoundManager.playTurnStart();
    }
  });

  // 11. player bankrupt
  transport.on('player-bankrupt', (data) => {
    const { playerId } = data;
    const player = getPlayer(playerId);
    addEvent(`💀 ${player?.name || 'Player'} went bankrupt!`, 'bankrupt');
    if (playerId === gameState.myPlayerId && data.reason === 'quit' && !data.gameState.gameOver) {
      returnToLobby({ skipLeaveConfirm: true, forgetRoom: true });
      return;
    }
    SoundManager.playBankruptcy();
    showToast(`${player?.name || 'A player'} went bankrupt!`, 4000);
    updateLocalState(data.gameState);
  });

  // 12. player disconnected
  transport.on('player-disconnected', (data) => {
    const { playerId } = data;
    const player = getPlayer(playerId);
    addEvent(`🔌 ${player?.name || 'Player'} has disconnected.`, 'system');
    SoundManager.playButtonClick();
    updateLocalState(data.gameState);
  });

  transport.on('vote-kick-updated', (data) => {
    const text = `${data.startedByName || 'A player'} voted to kick ${data.targetName || 'Player'} (${data.yesVotes}/${data.requiredVotes})`;
    addEvent(text, 'system');
    showToast(text, 3000);
  });

  transport.on('vote-kick-resolved', (data) => {
    const text = data.passed
      ? `${data.targetName || 'Player'} was removed by vote.`
      : `Vote kick against ${data.targetName || 'Player'} expired.`;
    addEvent(text, 'system');
    showToast(text, 3500);
    if (data.gameState) updateLocalState(data.gameState);
  });

  transport.on('kicked', (data) => {
    const message = data?.message || 'You were removed from this room.';
    addEvent(message, 'system');
    showToast(message, 4000);
    if (gameState.roomCode) clearReconnectToken(gameState.roomCode);
    setTimeout(() => {
      returnToLobby({ skipLeaveConfirm: true, forgetRoom: true });
    }, 500);
  });

  // 13. game:over (authoritative victory celebration overlay mounting)
  transport.on('game:over', data => {
    updateLocalState(data.gameState);
    showGameOver(data);
  });

  // 14. game-state-update (full state sync)
  transport.on('game-state-update', (data) => {
    if ('rollReadyAt' in data) syncRollCooldown(data.rollReadyAt, data.serverTime ?? data.gameState?.serverTime);
    const snapshot = data.gameState || data;
    const firstSnapshot = !synchronized;
    updateLocalState(snapshot);
    if (firstSnapshot && synchronized) restorePendingTrades(data.pendingTrades);
    if (!document.querySelector('#board-center-recent-event > div')) {
      addEvent(`Game started with ${gameState.players.length} ${gameState.players.length === 1 ? 'player' : 'players'}`, 'system');
    }
  });

  // 15. in-game chat relay
  transport.on('chat-message', (data) => {
    addChatMessage(data.username, data.color, data.message, data.isPrivate, data.fromPlayerId, data.toPlayerId, data);
  });
  transport.endScope('game-page');
}

function showGameOver(data) {
    if (data.gameState?.roomCode !== gameState.roomCode) return;
    closeCardDrawModal();
    if (document.querySelector('.victory-overlay[open]')) return;
    const winnerPlayer = data.winner ? getPlayer(data.winner) : null;
    const winnerName = winnerPlayer ? winnerPlayer.name : 'No one';
    addEvent(`🏆 Game Over! ${winnerName} wins!`, 'system');
    
    // Celebration sound
    if (data.winner === gameState.myPlayerId) SoundManager.playVictory();
    
    // Mount victory overlay directly to body - ignores standard layout trees
    const cover = document.createElement('dialog');
    cover.className = 'game-dialog victory-overlay';
    cover.setAttribute('aria-labelledby', 'match-result');
    cover.addEventListener('cancel', event => event.preventDefault());
    
    const rankings = data.gameState.rankings || [];
    const matchDuration = data.gameState.matchDuration || 0;
    
    // The result dialog is personal to the authenticated local seat. The
    // winner's stats must not be presented as the viewer's own performance.
    const ownRanking = rankings.find(r => r.id === gameState.myPlayerId);
    const statsRanking = ownRanking || rankings.find(r => r.id === data.winner);
    const resultStats = {
      rentCollected: 0,
      propertiesBought: 0,
      moneySpent: 0,
      ...statsRanking?.stats
    };
    const statsTitle = ownRanking ? 'Your Match Statistics' : statsRanking ? "Winner's Match Statistics" : 'Match Statistics';

    cover.innerHTML = `
      <div class="victory-header">
        <div class="victory-trophy animate-bounce-in">🏆</div>
        <h1 class="victory-title" id="match-result">Game over</h1>
        <h2 class="victory-subtitle"></h2>
      </div>

      <div class="victory-container">
        <!-- Match Statistics Panel -->
        <div class="victory-card-panel">
          <div class="victory-panel-title">${statsTitle}</div>
          <div class="victory-stats-grid">
            <div class="victory-stat-item">
              <span class="victory-stat-val">${formatDuration(matchDuration)}</span>
              <span class="victory-stat-lbl">Duration</span>
            </div>
            <div class="victory-stat-item">
              <span class="victory-stat-val">${resultStats.propertiesBought}</span>
              <span class="victory-stat-lbl">Properties Bought</span>
            </div>
            <div class="victory-stat-item">
              <span class="victory-stat-val">$${resultStats.rentCollected.toLocaleString()}</span>
              <span class="victory-stat-lbl">Rent Collected</span>
            </div>
            <div class="victory-stat-item">
              <span class="victory-stat-val">$${resultStats.moneySpent.toLocaleString()}</span>
              <span class="victory-stat-lbl">Cash Spent</span>
            </div>
          </div>
        </div>

        <!-- Standings -->
        <div class="victory-card-panel">
          <div class="victory-panel-title">👥 Final Standings</div>
          <div class="victory-rankings-list">
            ${rankings.map(r => `
              <div class="victory-rank-row rank-${r.rank} ${r.isBankrupt ? 'eliminated' : ''}${r.id === gameState.myPlayerId ? ' victory-rank-self' : ''}">
                <span class="victory-rank-badge">${r.rank}</span>
                <span class="victory-rank-name"></span>
                <span class="victory-rank-networth">$${r.finalNetWorth.toLocaleString()}</span>
              </div>
            `).join('')}
          </div>
        </div>

        <!-- Action buttons -->
        <div class="victory-action-btns">
          <button class="action-btn primary" id="btn-victory-lobby" style="padding: 12px 40px; font-size: 14px;">Back to Lobby</button>
        </div>
      </div>
    `;

    cover.querySelector('.victory-subtitle').textContent = winnerPlayer ? winnerName + ' wins!' : 'The match has ended.';
    cover.querySelectorAll('.victory-rank-name').forEach((el, index) => {
      const ranking = rankings[index];
      el.textContent = ranking.name + (ranking.id === gameState.myPlayerId ? ' (You)' : '');
    });
    openGameDialog(cover);
    
    // Bind Back to Lobby button
    cover.querySelector('#btn-victory-lobby').addEventListener('click', () => {
      cover.close();
      returnToLobby();
    });

}

export function renderGame(roomCode) {
  render(document.getElementById('app'), roomCode);
}

export function destroyGame() {
  synchronized = false;
  clearRollCooldown();
  panelMediaController?.abort();
  document.querySelectorAll('dialog.game-dialog').forEach(dialog => dialog.close());
  gameRenderGeneration += 1;
  cancelRollPresentation();
  document.documentElement.classList.remove('game-active-root');
  document.body.classList.remove('game-active');
  document.body.removeAttribute('data-scene-paused');
  document.body.classList.remove('game-sidebar-open');
  clearInterval(timerInterval);
  hideLiquidationModal();
  closeTradeModal();
  closeAuction();
  hidePropertyCard();
  clearGameSocketEvents();
  diceRollController?.destroy();
  diceRollController = null;
  setRollCallback(null);
  destroyBoard();
  if (activeKeyDownHandler) {
    window.removeEventListener('keydown', activeKeyDownHandler);
    activeKeyDownHandler = null;
  }
}

function clearGameSocketEvents() {
  transport.clearScope('game-page');
}

let liquidationOverlay = null;

function showLiquidationModal(amountNeeded) {
  if (liquidationOverlay) {
    const textVal = liquidationOverlay.querySelector('.debt-amount-val');
    if (textVal) textVal.textContent = `$${amountNeeded.toLocaleString()}`;
    return;
  }

  liquidationOverlay = document.createElement('div');
  liquidationOverlay.className = 'liquidation-overlay-container visible';

  const card = document.createElement('div');
  card.className = 'prop-card';
  card.style.padding = '20px';
  card.style.textAlign = 'center';
  card.style.pointerEvents = 'auto';

  card.innerHTML = `
    <div style="font-size: 26px; margin-bottom: 6px;">!</div>
    <h2 style="color: #FF6B6B; margin: 0 0 8px 0; font-size: 1rem; font-weight: 800;">INSOLVENCY ALERT</h2>
    <p style="font-size: 0.82rem; color: rgba(255,255,255,0.9); line-height: 1.35; margin-bottom: 12px; text-align: left;">
      You have a negative balance of <strong class="debt-amount-val" style="color: #FF6B6B; font-size: 1.05rem;">$${amountNeeded.toLocaleString()}</strong>!
      <br/><br/>
      Click your owned tiles to mortgage properties or sell buildings. The board remains active while this alert is open.
    </p>
    <div style="display: flex; flex-direction: column; gap: 8px;">
      <button class="action-btn danger" id="btn-liquidate-bankruptcy" style="width: 100%; height: 38px; font-size: 12px; font-weight: 700; border: none; border-radius: 8px;">
        Declare Bankruptcy
      </button>
      <div style="font-size: 10px; color: rgba(255,255,255,0.4); margin-top: 2px;">
        This alert will automatically clear when your balance is positive.
      </div>
    </div>
  `;

  liquidationOverlay.appendChild(card);

  document.body.appendChild(liquidationOverlay);

  // Bind bankruptcy button
  card.querySelector('#btn-liquidate-bankruptcy').addEventListener('click', () => {
    if (confirm('Are you sure you want to declare bankruptcy? You will be eliminated, and all your properties will be returned to the bank.')) {
      transport.emit('declare-bankruptcy');
      hideLiquidationModal();
    }
  });
}

function hideLiquidationModal() {
  if (liquidationOverlay) {
    liquidationOverlay.remove();
    liquidationOverlay = null;
  }
}
