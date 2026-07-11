// ─── Game Page Orchestrator ──────────────────────────────────────────────────
// Manages the active game board layout, syncs server-authoritative state,
// and coordinates other modular board components and modals.
// ─────────────────────────────────────────────────────────────────────────────

import { clearReconnectToken, getReconnectToken, saveReconnectToken, state as globalState, toggleTheme } from '../main.js';
import { transport } from '../network/transport.js';
import { createBoard, updateBoard, animateTokenMove, destroyBoard } from '../components/board.js';
import {
  createDice,
  rollDice,
  setDiceStatus,
  setRollButtonState,
  setRollCallback,
  showDiceResult,
} from '../components/dice.js';
import { BoardCameraController } from '../controllers/boardCameraController.js';
import { DiceRollController, DICE_ROLL_STATES } from '../controllers/diceRollController.js';
import { createPlayerPanel, updatePlayerPanel } from '../components/playerPanel.js';
import { createEventLog, addEvent, clearEvents } from '../components/eventLog.js';
import { createChat, addChatMessage, toggleChat, updateChatRecipients } from '../components/chat.js';
import { showTradeModal, showTradeProposal, closeTradeModal, showPendingTradeProposal } from '../components/tradeModal.js';
import { showAuctionModal, updateAuction, closeAuction } from '../components/auctionModal.js';
import { showPropertyCard, hidePropertyCard } from '../components/propertyCard.js';
import { SoundManager } from '../audio/soundManager.js';
import { showCardDrawModal } from '../components/cardModal.js';
import { getBrandLockup } from '../utils/brand.js';
import { showDeedToast } from '../components/deedToast.js';
import {
  GROUP_COLORS,
  getShortTileName,
  getPropertyActionState
} from '../utils/gameRulesView.js';
import {
  PLAYER_COLORS as SHARED_PLAYER_COLORS,
  getPlayerAvatar,
  getPlayerColor,
  getPlayerColorIndex,
  getTokenSvg
} from '../utils/playerIdentity.js';

/* ── Constants & Local State ────────────────────────────────────────────── */
const PLAYER_COLORS = SHARED_PLAYER_COLORS;
const PLAYER_AVATARS = ['🚀', '🛸', '👾', '💎', '👑'];
const TURN_DURATION = 90; // seconds

const uiIcon = (name) => `<span class="game-ui-icon game-ui-icon--${name}" aria-hidden="true"></span>`;

let gameState = {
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
  roomCode: null
};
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
let boardCameraController = null;
let diceRollController = null;
let gameRenderGeneration = 0;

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

function getRollAvailability() {
  if (!transport.isConnected()) {
    return { allowed: false, reason: 'Reconnecting to the game server.' };
  }
  if (!gameState.currentTurnPlayerId) {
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
  transport.emit('join-room', {
    roomCode: gameState.roomCode,
    code: gameState.roomCode,
    playerName: globalState.currentPlayer.name,
    username: globalState.currentPlayer.name,
    playerEmoji: globalState.currentPlayer.emoji,
    avatar: globalState.currentPlayer.emoji,
    playerId: globalState.currentPlayer.id,
    reconnectToken: getReconnectToken(gameState.roomCode)
  });
}

function showToast(text, duration = 3000) {
  // Reliable auto-dismiss with CSS fade-out (no stacked leftovers)
  document.querySelectorAll('.game-toast').forEach((el) => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 320);
  });

  const toast = document.createElement('div');
  toast.className = 'game-toast';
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
      <span class="portfolio-count" style="font-size: 10px; color: var(--accent-primary);">0</span>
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
        <div style="font-size: 20px; margin-bottom: 6px; opacity: 0.5;">🏦</div>
        <div style="font-size: 10px;">No properties owned yet.</div>
      </div>
    `;
    return;
  }

  const myProps = myPlayer.properties;
  countEl.textContent = myProps.length;
  listContainer.innerHTML = '';

  const sortedProps = [...myProps].sort((a, b) => a - b);
  sortedProps.forEach(pos => {
    const tile = state.board[pos];
    if (!tile) return;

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

function setTimerText(label) {
  const text = els.timerWrapper?.querySelector('.timer-text');
  if (text) text.textContent = label;
}

function updateTimerDisplay(seconds) {
  gameState.turnTimer = seconds;
  const text = els.timerWrapper?.querySelector('.timer-text');
  const fg = els.timerWrapper?.querySelector('.timer-fg');
  if (!text || !fg) return;

  text.textContent = seconds;

  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  // Scale the ring to the configured turn length, not a hardcoded 90s.
  const max = gameState.turnDuration || TURN_DURATION;
  const fraction = max > 0 ? Math.min(seconds, max) / max : 0;
  const offset = circumference * (1 - fraction);
  fg.style.strokeDashoffset = offset;

  fg.classList.remove('warning', 'critical');
  if (seconds <= 10) fg.classList.add('critical');
  else if (seconds <= 30) fg.classList.add('warning');
}

function startLocalTimer() {
  clearInterval(timerInterval);

  timerInterval = setInterval(() => {
    const now = Date.now();

    // Update player panels (for offline countdown display) once per second
    const secNow = Math.floor(now / 1000);
    if (secNow !== lastPanelSec) {
      updatePlayerPanel(gameState);
      lastPanelSec = secNow;
    }

    // No authoritative expiry means an Unlimited turn timer — show ∞ and
    // keep the ring full instead of a frozen "90".
    if (!gameState.turnExpiresAt) {
      setTimerText('∞');
      return;
    }

    let secondsLeft = Math.ceil((gameState.turnExpiresAt - now) / 1000);
    if (secondsLeft < 0) secondsLeft = 0;
    const max = gameState.turnDuration || TURN_DURATION;
    if (secondsLeft > max) secondsLeft = max;

    updateTimerDisplay(secondsLeft);

    if (secondsLeft <= 0) {
      clearInterval(timerInterval);
    }
  }, 250); // Tick 4 times a second for high responsiveness
}

/* ── UI Actions Visibility ──────────────────────────────────────────────── */
function updateActions() {
  if (!els.actionBtns) return;
  const my = isMyTurn();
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
  const canEnd = my && !isDebt && phase === 'end-turn';
  els.actionBtns.endTurn.disabled = !canEnd;
  els.actionBtns.endTurn.classList.toggle('hidden', !canEnd);

  // General buttons
  const canTrade = gameState.players.filter(p => !p.isBankrupt).length > 1;
  els.actionBtns.trade.disabled = !canTrade;
  els.actionBtns.trade.classList.toggle('hidden', !canTrade);

  if (els.actionBar) {
    const hasVisibleActions = Array.from(els.actionBar.children).some(btn => btn && !btn.classList.contains('hidden'));
    els.actionBar.classList.toggle('game-action-bar--empty', !hasVisibleActions);
  }

  if (els.voteKickBtn) {
    const opponents = gameState.players.filter(p => p.id !== gameState.myPlayerId && !p.isBankrupt);
    const canVoteKick = opponents.length > 0;
    els.voteKickBtn.classList.toggle('hidden', !canVoteKick);
    els.voteKickBtn.disabled = !canVoteKick;
    els.voteKickBtn.title = canVoteKick ? 'Start a vote kick' : 'Vote kick needs another active player';
  }

  if (els.hostControlsBtn) {
    const amHost = !!globalState.currentPlayer?.isHost || !!getMyPlayer()?.isHost;
    const hasOpponents = gameState.players.some(p => p.id !== gameState.myPlayerId && !p.isBankrupt);
    els.hostControlsBtn.classList.toggle('hidden', !(amHost && hasOpponents));
  }

  // Quit / Leave button state update
  if (els.quitBtn) {
    if (myPlayer && myPlayer.isBankrupt) {
      els.quitBtn.innerHTML = '🚪 Leave';
      els.quitBtn.textContent = 'Leave';
      els.quitBtn.classList.remove('game-command-btn--danger');
    } else {
      els.quitBtn.innerHTML = '🏳️ Surrender';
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
function updateLocalState(serverState, { deferBoard = false, deferOverlays = false } = {}) {
  if (!serverState) return;

  gameState.board = serverState.board || gameState.board;
  gameState.roomCode = serverState.roomCode || gameState.roomCode;
  gameState.phase = serverState.turnPhase;
  gameState.pendingAction = serverState.pendingAction;
  gameState.auction = serverState.auction;
  gameState.mortgagedProperties = serverState.mortgagedProperties || [];
  gameState.currentTurnPlayerId = serverState.currentPlayerId;

  // Capture the configured turn length so the timer ring scales correctly
  // for 60s / 120s / Unlimited lobby settings (the server treats >= 3600 as
  // Unlimited and leaves turnExpiresAt null).
  const cfgTimer = serverState.settings && typeof serverState.settings.turnTimer === 'number'
    ? serverState.settings.turnTimer
    : TURN_DURATION;
  gameState.turnDuration = cfgTimer >= 3600 ? null : cfgTimer;

  if (serverState.turnTimer !== undefined && serverState.turnTimer !== null) {
    gameState.turnExpiresAt = Date.now() + serverState.turnTimer * 1000;
  } else {
    gameState.turnExpiresAt = null;
  }

  // Transform players object map to array
  if (serverState.players) {
    const serverPlayers = Object.values(serverState.players);
    gameState.players = serverPlayers.map((p, idx) => {
      const colorIndex = getPlayerColorIndex(p, idx);
      const avatarIndex = PLAYER_AVATARS.indexOf(p.avatar);
      return {
        ...p,
        colorIndex: colorIndex !== -1 ? colorIndex : 0,
        avatarIndex: avatarIndex !== -1 ? avatarIndex : 0
      };
    });
  }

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
}

function showVoteKickModal() {
  const opponents = gameState.players.filter(p => p.id !== gameState.myPlayerId && !p.isBankrupt);
  if (opponents.length === 0) {
    showToast('Vote kick needs another active player');
    return;
  }

  const existing = document.querySelector('.vote-kick-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.className = 'vote-kick-overlay';
  overlay.innerHTML = `
    <div class="vote-kick-card" role="dialog" aria-modal="true" aria-label="Vote kick player">
      <div class="vote-kick-title">Vote kick</div>
      <div class="vote-kick-subtitle">Choose a player. A majority of active non-target players must vote yes.</div>
      <div class="vote-kick-list"></div>
      <div class="vote-kick-footer">
        <button type="button" class="vote-kick-close">Cancel</button>
      </div>
    </div>
  `;

  const list = overlay.querySelector('.vote-kick-list');
  opponents.forEach(player => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'vote-kick-player';
    item.innerHTML = `
      <span class="vote-kick-player-name">${player.name || 'Player'}</span>
      <span class="vote-kick-player-money">$${(player.money ?? 0).toLocaleString()}</span>
    `;
    item.addEventListener('click', () => {
      transport.emit('vote-kick', { targetPlayerId: player.id });
      addEvent(`Vote kick started against ${player.name || 'Player'}.`, 'system');
      overlay.remove();
    });
    list.appendChild(item);
  });

  overlay.querySelector('.vote-kick-close').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.appendChild(overlay);
}

function showGamepadControlsModal() {
  const existing = document.querySelector('.info-modal-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.className = 'info-modal-overlay animate-fade-in';
  overlay.innerHTML = `
    <div class="info-modal-card" role="dialog" aria-modal="true" aria-label="Game Controls">
      <div class="info-modal-title">🎮 Game Controls & Hotkeys</div>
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
          <p>Drag the board to pan. Click any tile to view its property card, mortgage it, or build houses.</p>
        </div>
      </div>
      <div class="info-modal-footer">
        <button type="button" class="info-modal-close">Awesome</button>
      </div>
    </div>
  `;
  overlay.querySelector('.info-modal-close').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.appendChild(overlay);
}

function showHelpModal() {
  const existing = document.querySelector('.info-modal-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.className = 'info-modal-overlay animate-fade-in';
  overlay.innerHTML = `
    <div class="info-modal-card" role="dialog" aria-modal="true" aria-label="How to Play">
      <div class="info-modal-title">ℹ️ How to Play Monotrade</div>
      <div class="info-modal-body" style="max-height: 320px; overflow-y: auto;">
        <div class="info-section">
          <h3>The Objective</h3>
          <p>Buy properties, collect rent, and trade with other players to build your monopoly. Force your opponents into bankruptcy to win the game!</p>
        </div>
        <div class="info-section">
          <h3>Turn Phases</h3>
          <p><strong>1. Roll Dice:</strong> Roll to move your token forward around the board.</p>
          <p><strong>2. Take Action:</strong> Buy unowned properties, bid in auctions, build houses/hotels on complete color groups, or pay rent if landing on another player's property.</p>
          <p><strong>3. End Turn:</strong> Pass the turn to the next player.</p>
        </div>
        <div class="info-section">
          <h3>Insolvency & Bankruptcy</h3>
          <p>If you owe more rent or tax than you can afford, you will enter insolvency. Click on your properties to mortgage them or sell buildings to raise cash. If you cannot raise enough cash, you must surrender and declare bankruptcy.</p>
        </div>
      </div>
      <div class="info-modal-footer">
        <button type="button" class="info-modal-close">Got It</button>
      </div>
    </div>
  `;
  overlay.querySelector('.info-modal-close').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.appendChild(overlay);
}

/* ══════════════════════════════════════════════════════════════════════════════
   MAIN PAGE MOUNTING
   ══════════════════════════════════════════════════════════════════════════ */

export function render(container, roomCode) {
  gameRenderGeneration += 1;
  boardCameraController?.destroy();
  diceRollController?.destroy();
  boardCameraController = null;
  diceRollController = null;
  injectStyles();
  document.documentElement.classList.add('game-active-root');
  document.body.classList.add('game-active');
  gameState.roomCode = roomCode;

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

  const quitBtn = document.createElement('button');
  quitBtn.className = 'game-command-btn game-command-btn--danger';
  quitBtn.id = 'topbar-quit-btn';
  quitBtn.innerHTML = '🏳️ Surrender';
  quitBtn.textContent = 'Surrender';
  els.quitBtn = quitBtn;
  quitBtn.addEventListener('click', () => {
    const my = getMyPlayer();
    if (my && my.isBankrupt) {
      location.hash = '#lobby';
      return;
    }
    if (confirm('Are you sure you want to surrender? All your properties will be returned to the bank, and you will be eliminated from the game.')) {
      transport.emit('declare-bankruptcy');
      location.hash = '#lobby';
    }
  });

  const voteKickBtn = document.createElement('button');
  voteKickBtn.className = 'game-command-btn vote-kick-btn';
  voteKickBtn.id = 'right-votekick-btn';
  voteKickBtn.textContent = 'Vote kick';
  voteKickBtn.addEventListener('click', showVoteKickModal);
  els.voteKickBtn = voteKickBtn;

  const roomSection = document.createElement('div');
  roomSection.className = 'topbar-room';
  roomSection.innerHTML = `Room: <span class="room-code-badge">${roomCode}</span>`;

  els.timerWrapper = createTimer();

  // Global Keyboard Shortcuts
  activeKeyDownHandler = (e) => {
    if (e.target.closest('input, select, textarea, [contenteditable]')) return;
    if (e.key === ' ') {
      e.preventDefault();
      if (isMyTurn()) {
        if (gameState.phase === 'waiting' || gameState.phase === 'rolling') {
          diceRollController?.request();
        } else if (gameState.phase === 'end-turn') {
          transport.emit('end-turn');
        }
      }
    } else if (e.key.toLowerCase() === 't') {
      const canTrade = gameState.players.filter(p => !p.isBankrupt).length > 1;
      if (canTrade) {
        e.preventDefault();
        showTradeModal(getMyPlayer(), gameState.players, gameState);
      }
    } else if (e.key.toLowerCase() === 'c') {
      const chatInput = document.getElementById('chat-input');
      if (chatInput) {
        e.preventDefault();
        const chatTab = document.querySelector('.sidebar-tab-btn[data-tab="chat"]');
        if (chatTab) chatTab.click();
        chatInput.focus();
      }
    }
  };
  window.addEventListener('keydown', activeKeyDownHandler);

  // === GAME LAYOUT ===
  const gameLayout = document.createElement('div');
  gameLayout.className = 'game-layout';

  // === RIGHT SIDEBAR HEADER (Brand & Tools) ===
  const rightHeader = document.createElement('div');
  rightHeader.className = 'right-sidebar-header';
  rightHeader.innerHTML = `
    <div class="left-sidebar-brand-row">
      ${getBrandLockup({ className: 'game-brand-lockup', compact: true })}
      <div class="left-sidebar-tools">
        <button class="tool-btn btn-gamepad" title="Game Controls">${uiIcon('gamepad')}</button>
        <button class="tool-btn btn-help" title="Rules & How to Play">${uiIcon('help')}</button>
        <button class="tool-btn btn-mute" title="Toggle Sound">${uiIcon('sound')}</button>
        <button class="tool-btn btn-zoom" title="Reset board view" aria-label="Reset board view">${uiIcon('search')}</button>
      </div>
    </div>
  `;
  rightHeader.querySelector('.btn-gamepad').addEventListener('click', showGamepadControlsModal);
  rightHeader.querySelector('.btn-help').addEventListener('click', showHelpModal);
  
  const toolMuteBtn = rightHeader.querySelector('.btn-mute');
  toolMuteBtn.addEventListener('click', () => {
    const nowMuted = SoundManager.toggleMute();
    toolMuteBtn.innerHTML = uiIcon(nowMuted ? 'sound-off' : 'sound');
    toolMuteBtn.classList.toggle('muted', nowMuted);
    toolMuteBtn.title = nowMuted ? 'Unmute sound' : 'Mute sound';
  });

  rightHeader.querySelector('.btn-zoom').addEventListener('click', () => {
    boardCameraController?.reset();
  });

  const hostControlsBtn = document.createElement('button');
  hostControlsBtn.className = 'game-command-btn host-controls-btn hidden';
  hostControlsBtn.type = 'button';
  hostControlsBtn.textContent = 'Host';
  hostControlsBtn.title = 'Host controls';
  hostControlsBtn.addEventListener('click', showVoteKickModal);
  els.hostControlsBtn = hostControlsBtn;

  const topbar = document.createElement('div');
  topbar.className = 'game-topbar';
  topbar.innerHTML = `
    <div class="topbar-turn">
      <div class="topbar-avatar" aria-hidden="true"></div>
      <div class="topbar-turn-copy">
        <div class="topbar-turn-label">Current turn</div>
        <div class="topbar-player-name">Synchronizing</div>
      </div>
    </div>
    <div class="topbar-brand">
      ${getBrandLockup({ className: 'game-brand-lockup game-brand-lockup--topbar', compact: true })}
    </div>
    <div class="topbar-controls"></div>
  `;
  els.topbarAvatar = topbar.querySelector('.topbar-avatar');
  els.topbarName = topbar.querySelector('.topbar-player-name');

  const topbarControls = topbar.querySelector('.topbar-controls');
  const topbarToolGroup = document.createElement('div');
  topbarToolGroup.className = 'topbar-tool-group';
  const gamepadBtn = rightHeader.querySelector('.btn-gamepad');
  const helpBtn = rightHeader.querySelector('.btn-help');
  const zoomBtn = rightHeader.querySelector('.btn-zoom');
  [gamepadBtn, helpBtn, toolMuteBtn, zoomBtn].forEach(btn => {
    btn.classList.add('topbar-icon-btn');
    topbarToolGroup.appendChild(btn);
  });
  topbarControls.appendChild(roomSection);
  topbarControls.appendChild(topbarToolGroup);
  topbarControls.appendChild(hostControlsBtn);
  topbarControls.appendChild(voteKickBtn);
  topbarControls.appendChild(quitBtn);
  topbarControls.appendChild(els.timerWrapper);

  // === SHARE GAME LINK ===
  const sharePanel = document.createElement('div');
  sharePanel.className = 'share-game-panel';
  const shareUrl = `${location.origin}${location.pathname}#lobby/${roomCode}`;
  sharePanel.innerHTML = `
    <div class="share-game-title">Share game link</div>
    <div class="share-game-row">
      <input class="share-game-url" readonly value="${shareUrl}" aria-label="Game invite link" />
      <button class="share-game-copy" type="button">${uiIcon('copy')} Copy</button>
    </div>
  `;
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

  // === BOARD AREA ===
  const boardArea = document.createElement('div');
  boardArea.className = 'game-board-area';

  // Wire board rendering with interactive board space tile clicks
  const boardRefs = createBoard(boardArea, gameState, (clickedSpace, tileEl) => {
    const propOwnership = gameState.ownedProperties[clickedSpace.position];
    const owner = propOwnership ? getPlayer(propOwnership.ownerId) : null;
    showPropertyCard(clickedSpace, owner, getMyPlayer(), gameState, { anchorEl: tileEl });
  });

  boardCameraController = new BoardCameraController({
    viewport: boardArea,
    board: boardRefs.boardWrapper,
  });

  // Float Zoom Controls
  const zoomControls = document.createElement('div');
  zoomControls.className = 'zoom-controls board-camera-controls';
  zoomControls.innerHTML = `
    <button id="btn-zoom-in" title="Zoom In">➕</button>
    <button id="btn-zoom-reset" title="Reset Zoom">1x</button>
    <button id="btn-zoom-out" title="Zoom Out">➖</button>
  `;
  zoomControls.querySelector('#btn-zoom-in').textContent = '+';
  zoomControls.querySelector('#btn-zoom-reset').innerHTML = `
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4 4v6h6"></path>
      <path d="M5.5 15a7 7 0 1 0 1-7.5L4 10"></path>
    </svg>
  `;
  zoomControls.querySelector('#btn-zoom-out').textContent = '-';
  zoomControls.querySelector('#btn-zoom-in').setAttribute('aria-label', 'Zoom in');
  zoomControls.querySelector('#btn-zoom-reset').setAttribute('aria-label', 'Reset board view');
  zoomControls.querySelector('#btn-zoom-reset').title = 'Reset board view';
  zoomControls.querySelector('#btn-zoom-out').setAttribute('aria-label', 'Zoom out');
  boardArea.appendChild(zoomControls);

  zoomControls.querySelector('#btn-zoom-in').addEventListener('click', () => {
    boardCameraController?.zoomBy(0.06);
  });
  zoomControls.querySelector('#btn-zoom-reset').addEventListener('click', () => {
    boardCameraController?.reset();
  });
  zoomControls.querySelector('#btn-zoom-out').addEventListener('click', () => {
    boardCameraController?.zoomBy(-0.06);
  });
  
  centerArea.appendChild(boardArea);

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
  els.actionBtns.endTurn.textContent = '⏭️ End Turn';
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
  topbarControls.insertBefore(els.actionBtns.trade, quitBtn);
  centerArea.appendChild(actionBar);

  // === SIDEBAR PANELS ===
  const sidebar = document.createElement('div');
  sidebar.className = 'game-sidebar';

  // Room controls live in the top bar so the right sidebar can stay focused
  // on players, properties, chat, and log.

  els.sidebarPlayers = document.createElement('div');
  els.sidebarPlayers.className = 'sidebar-players';
  sidebar.appendChild(els.sidebarPlayers);

  // Mount the owned properties portfolio panel inside right sidebar
  els.sidebarPortfolio = createPortfolio(sidebar);

  // Tabbed Subdivision for Chat & Event Log
  const tabContainer = document.createElement('div');
  tabContainer.className = 'sidebar-tabbed-panel';
  tabContainer.innerHTML = `
    <div class="sidebar-tab-header">
      <button class="sidebar-tab-btn active" data-tab="chat">💬 Chat</button>
      <button class="sidebar-tab-btn" data-tab="log">📜 Event Log</button>
    </div>
    <div class="sidebar-tab-content">
      <div class="sidebar-tab-pane active" id="tab-pane-chat"></div>
      <div class="sidebar-tab-pane" id="tab-pane-log"></div>
    </div>
  `;
  const tabBtns = tabContainer.querySelectorAll('.sidebar-tab-btn');
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      tabContainer.querySelectorAll('.sidebar-tab-pane').forEach(p => p.classList.remove('active'));
      
      btn.classList.add('active');
      const paneId = `tab-pane-${btn.getAttribute('data-tab')}`;
      tabContainer.querySelector(`#${paneId}`).classList.add('active');
    });
  });

  const chatPane = tabContainer.querySelector('#tab-pane-chat');
  const logPane = tabContainer.querySelector('#tab-pane-log');

  createChat(chatPane);
  createEventLog(logPane);
  sidebar.appendChild(tabContainer);

  const sidebarToggle = document.createElement('button');
  sidebarToggle.className = 'game-sidebar-toggle';
  sidebarToggle.type = 'button';
  sidebarToggle.textContent = 'Panel';
  sidebarToggle.setAttribute('aria-controls', 'game-sidebar-panel');
  sidebarToggle.setAttribute('aria-expanded', 'false');
  sidebar.id = 'game-sidebar-panel';
  sidebarToggle.addEventListener('click', () => {
    document.body.classList.toggle('game-sidebar-open');
    const isOpen = document.body.classList.contains('game-sidebar-open');
    sidebarToggle.textContent = isOpen ? 'Close panel' : 'Panel';
    sidebarToggle.setAttribute('aria-expanded', String(isOpen));
  });

  sidebar.addEventListener('click', (event) => {
    if (event.target.closest('button, input, select, textarea, .chat-message-list, .event-log-list')) return;
  });

  gameLayout.appendChild(centerArea);
  gameLayout.appendChild(sidebar);

  // Attach layout to page
  page.appendChild(topbar);
  page.appendChild(gameLayout);
  page.appendChild(sidebarToggle);

  // Clean container & mount
  container.innerHTML = '';
  container.appendChild(page);

  // === DUST MOUNTING THE DICE ===
  const diceSlot = page.querySelector('#board-dice-slot');
  if (diceSlot) {
    createDice(diceSlot);
    diceRollController = new DiceRollController({
      emitRoll: (payload) => {
        const emitted = transport.emit('roll-dice', payload);
        if (emitted) SoundManager.playDiceRoll();
        return emitted;
      },
      getAvailability: getRollAvailability,
      isConnected: () => transport.isConnected(),
      onStateChange: (state) => {
        refreshRollControl();
        if (state === DICE_ROLL_STATES.ROLL_REQUESTED) {
          boardCameraController?.lock('roll');
          setDiceStatus('Roll requested. Waiting for the server result.');
        }
      },
      onError: (message) => {
        boardCameraController?.unlock('roll');
        boardCameraController?.restore();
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
  SoundManager.playTurnStart();
}

/* ─── SOCKET LISTENER INTEGRATION ────────────────────────────────────────── */
/* ─── SOCKET LISTENER INTEGRATION ────────────────────────────────────────── */
function wireSocketEvents() {
  const listenerGeneration = gameRenderGeneration;
  // Cleanup potential stale events
  clearGameSocketEvents();
  transport.beginScope('game-page');

  transport.on('connect', () => {
    diceRollController?.reset({ reconnected: true });
    requestGameJoin();
  });
  transport.on('disconnect', () => {
    diceRollController?.handleDisconnect();
    refreshRollControl();
  });

  // 0. room-joined (successful active game reconnect state synchronization)
  transport.on('room-joined', (data) => {
    if (data.roomCode && data.reconnectToken) {
      saveReconnectToken(data.roomCode, data.reconnectToken);
    }
    if (data.player?.id) {
      gameState.myPlayerId = data.player.id;
      globalState.currentPlayer.id = data.player.id;
      if (data.player.isHost != null) globalState.currentPlayer.isHost = !!data.player.isHost;
    }
    if (data.gameState) {
      if (data.gameState.actionLog) {
        clearEvents();
        data.gameState.actionLog.forEach(log => {
          addEvent(log.message, log.type || 'info');
        });
      }
      updateLocalState(data.gameState);
      addEvent(`Reconnected to game successfully!`, 'system');
      showToast('Reconnected successfully!');
    }
  });

  transport.on('error', (err) => {
    if (diceRollController?.state === DICE_ROLL_STATES.ROLL_REQUESTED) {
      diceRollController.reject({ message: err.message });
      boardCameraController?.unlock('roll');
      boardCameraController?.restore();
    }
    showToast(`❌ ${err.message || 'An error occurred'}`);
    addEvent(`❌ Error: ${err.message || 'An error occurred'}`, 'system');
    if (err.message === 'Room not found.' || err.message === 'You are not in a room.') {
      setTimeout(() => {
        location.hash = '#lobby';
      }, 3000);
    }
  });

  transport.on('roll-rejected', (data) => {
    diceRollController?.reject(data);
    boardCameraController?.unlock('roll');
    boardCameraController?.restore();
    if (data?.gameState) updateLocalState(data.gameState);
  });

  transport.on('room-error', (err) => {
    showToast(`Error: ${err.message || 'Unable to rejoin room'}`);
    addEvent(`Error: ${err.message || 'Unable to rejoin room'}`, 'system');
    if (err.message === 'Room not found.' || err.message === 'You are not in a room.') {
      setTimeout(() => {
        location.hash = '#lobby';
      }, 3000);
    }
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
    const { playerId, requestId, dice, result } = data;
    const player = getPlayer(playerId);

    const accepted = playerId === gameState.myPlayerId
      ? diceRollController?.receiveResult(requestId)
      : diceRollController?.beginRemoteResult(requestId);
    if (accepted === false) {
      updateLocalState(data.gameState);
      return;
    }

    addEvent(
      `${player?.name || 'Player'} rolled ${dice[0]} and ${dice[1]} (${dice[0] + dice[1]})${dice[0] === dice[1] ? ', doubles' : ''}.`,
      'info',
    );

    const oldPosition = player?.position ?? 0;
    const rollTotal = dice[0] + dice[1];
    const expectedPosition = (oldPosition + rollTotal) % 40;
    const finalPlayers = Array.isArray(data.gameState?.players)
      ? data.gameState.players
      : Object.values(data.gameState?.players || {});
    const finalPlayerState = finalPlayers.find(candidate => candidate.id === playerId);
    const animationState = JSON.parse(JSON.stringify(gameState));

    boardCameraController?.lock('roll');
    try {
      diceRollController?.transition(DICE_ROLL_STATES.ROLLING, { playerId, requestId });
      if (playerId !== gameState.myPlayerId) SoundManager.playDiceRoll();
      await withTimeout(rollDice(dice[0], dice[1]), 1200);
      if (listenerGeneration !== gameRenderGeneration) return;

      updateLocalState(data.gameState, { deferBoard: true, deferOverlays: true });

      if (result?.position !== undefined) {
        diceRollController?.transition(DICE_ROLL_STATES.CAMERA_FOCUS, { position: result.position });
        boardCameraController?.focusPosition(result.position);
        diceRollController?.transition(DICE_ROLL_STATES.PLAYER_MOVING, { playerId });

        const teleported = result.position !== expectedPosition && result.position !== oldPosition;
        await withTimeout(
          animateTokenMove(
            playerId,
            oldPosition,
            teleported ? expectedPosition : result.position,
            animationState,
            teleported ? result.position : undefined,
            finalPlayerState?.inJail,
          ),
          5000,
        );
        if (listenerGeneration !== gameRenderGeneration) return;
      }

      diceRollController?.transition(DICE_ROLL_STATES.RESOLVING_TILE, { playerId });
      updateLocalState(data.gameState);

      const cardDrawEvent = result?.events?.find(event => event.type === 'card-drawn');
      if (cardDrawEvent) {
        SoundManager.playCardDraw();
        showCardDrawModal(cardDrawEvent.cardType, cardDrawEvent.card);
      }
    } catch (error) {
      console.error('[game] Roll presentation failed:', error);
      updateLocalState(data.gameState);
      setDiceStatus('The result was applied, but its animation could not finish.');
    } finally {
      boardCameraController?.restore();
      boardCameraController?.unlock('roll');
      diceRollController?.complete({ playerId, requestId });
      refreshRollControl();
    }
  });

  // 3. property-bought
  transport.on('property-bought', (data) => {
    const { playerId, result } = data;
    const player = getPlayer(playerId);
    addEvent(`🏠 ${player?.name || 'Player'} bought ${result.property} for $${result.price}`, 'purchase');
    SoundManager.playPurchase();
    updateLocalState(data.gameState);

    // Animated deed popup
    const space = gameState.board.find(s => s.name === result.property);
    showDeedToast({
      propertyName: result.property,
      group: space?.group || null,
      type: space?.type || 'property',
      price: result.price,
      ownerName: player?.name || 'Player',
      ownerColor: player?.color || '#4ECDC4',
    });
  });

  // 4. rent-paid
  transport.on('rent-paid', (data) => {
    const { payerId, ownerId, amount } = data;
    const payer = getPlayer(payerId);
    const owner = getPlayer(ownerId);
    addEvent(`💸 ${payer?.name || 'Player'} paid $${amount} rent to ${owner?.name || 'Player'}`, 'rent');
    SoundManager.playRentPaid();
    showToast(`$${amount} rent paid!`);
    updateLocalState(data.gameState);
  });

  // 5. auction events
  transport.on('auction-started', (data) => {
    const auction = data.gameState?.auction || data.auction || {};
    addEvent(`Auction opened for ${auction.property || 'Property'} - ${Math.round((auction.durationMs || 6000) / 1000)}s quick bidding.`, 'info');
    SoundManager.playCardDraw();
    updateLocalState(data.gameState);
  });

  transport.on('bid-placed', (data) => {
    const { playerId, bidder, result } = data;
    const pName = bidder || getPlayer(playerId)?.name || 'Player';
    const bid = result?.currentBid || data.amount || 0;
    const seconds = Math.round((result?.durationMs || 6000) / 1000);
    addEvent(`${pName} bid $${bid}. Auction timer reset to ${seconds}s.`, 'info');
    SoundManager.playBuildHouse();
    updateLocalState(data.gameState);
  });

  transport.on('auction-ended', (data) => {
    const { result } = data;
    if (result.result === 'sold') {
      addEvent(`🔨 Auction won by ${result.winner} for $${result.price}!`, 'purchase');
      SoundManager.playPurchase();

      // Deed toast for auction winner too
      const space = gameState.board.find(s => s.name === result.property);
      const winnerPlayer = gameState.players.find(p => p.name === result.winner);
      showDeedToast({
        propertyName: result.property || 'Property',
        group: space?.group || null,
        type: space?.type || 'property',
        price: result.price,
        ownerName: result.winner || 'Player',
        ownerColor: winnerPlayer?.color || '#A78BFA',
      });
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
    showTradeProposal(trade, sender, gameState);
    addEvent(`🤝 Incoming trade proposal from ${sender?.name || 'Player'}`, 'info');
    SoundManager.playCardDraw();
  });

  transport.on('trade-sent', (data) => {
    const { trade } = data;
    const targetPlayer = getPlayer(trade.toId);
    showPendingTradeProposal(trade, targetPlayer, gameState);
  });

  transport.on('trade-resolved', (data) => {
    closeTradeModal();
    const { accepted } = data;
    addEvent(accepted ? '✅ Trade accepted and completed!' : '❌ Trade offer declined.', 'system');
    if (accepted) {
      SoundManager.playVictory();
      showToast('Trade completed!');
    } else {
      SoundManager.playJail();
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
    SoundManager.playBankruptcy();
    showToast(`${player?.name || 'A player'} went bankrupt!`, 4000);
    updateLocalState(data.gameState);
  });

  // 12. player disconnected
  transport.on('player-disconnected', (data) => {
    const { playerId } = data;
    const player = getPlayer(playerId);
    addEvent(`🔌 ${player?.name || 'Player'} has disconnected.`, 'system');
    SoundManager.playJail();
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
      location.hash = '#lobby';
    }, 500);
  });

  // 13. game:over (authoritative victory celebration overlay mounting)
  transport.on('game:over', (data) => {
    const winnerPlayer = data.winner ? getPlayer(data.winner) : null;
    const winnerName = winnerPlayer ? winnerPlayer.name : 'No one';
    addEvent(`🏆 Game Over! ${winnerName} wins!`, 'system');
    
    // Celebration sound
    SoundManager.playVictory();
    
    // Mount victory overlay directly to body - ignores standard layout trees
    const cover = document.createElement('div');
    cover.className = 'victory-overlay animate-fade-in';
    
    const rankings = data.gameState.rankings || [];
    const matchDuration = data.gameState.matchDuration || 0;
    
    // Extract winner stats
    const winnerStats = rankings.find(r => r.id === data.winner)?.stats || {
      rentCollected: 0,
      rentPaid: 0,
      propertiesBought: 0,
      jailVisits: 0,
      moneySpent: 0
    };

    cover.innerHTML = `
      <div class="victory-header">
        <div class="victory-trophy animate-bounce-in">🏆</div>
        <h1 class="victory-title animate-glow">Victory!</h1>
        <h2 class="victory-subtitle">${winnerName} dominates the board!</h2>
      </div>

      <div class="victory-container">
        <!-- Match Statistics Panel -->
        <div class="victory-card-panel">
          <div class="victory-panel-title">🏆 Match Statistics</div>
          <div class="victory-stats-grid">
            <div class="victory-stat-item">
              <span class="victory-stat-val">${formatDuration(matchDuration)}</span>
              <span class="victory-stat-lbl">Duration</span>
            </div>
            <div class="victory-stat-item">
              <span class="victory-stat-val">${winnerStats.propertiesBought}</span>
              <span class="victory-stat-lbl">Properties Bought</span>
            </div>
            <div class="victory-stat-item">
              <span class="victory-stat-val">$${winnerStats.rentCollected.toLocaleString()}</span>
              <span class="victory-stat-lbl">Rent Collected</span>
            </div>
            <div class="victory-stat-item">
              <span class="victory-stat-val">$${winnerStats.moneySpent.toLocaleString()}</span>
              <span class="victory-stat-lbl">Cash Spent</span>
            </div>
          </div>
        </div>

        <!-- Standings -->
        <div class="victory-card-panel">
          <div class="victory-panel-title">👥 Final Standings</div>
          <div class="victory-rankings-list">
            ${rankings.map(r => `
              <div class="victory-rank-row rank-${r.rank} ${r.isBankrupt ? 'eliminated' : ''}">
                <span class="victory-rank-badge">${r.rank}</span>
                <span class="victory-rank-avatar">${r.avatar}</span>
                <span class="victory-rank-name" style="color: ${r.color || '#fff'}">${r.name}</span>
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

    document.body.appendChild(cover);
    
    // Bind Back to Lobby button
    cover.querySelector('#btn-victory-lobby').addEventListener('click', () => {
      cover.remove();
      location.hash = '#lobby';
    });

    updateLocalState(data.gameState);
  });

  // 14. game-state-update (full state sync)
  transport.on('game-state-update', (data) => {
    updateLocalState(data.gameState || data);
  });

  // 15. in-game chat relay
  transport.on('chat-message', (data) => {
    addChatMessage(data.username, data.color, data.message, data.isPrivate, data.fromPlayerId, data.toPlayerId);
  });
  transport.endScope('game-page');
}

export function renderGame(roomCode) {
  render(document.getElementById('app'), roomCode);
}

export function destroyGame() {
  gameRenderGeneration += 1;
  document.documentElement.classList.remove('game-active-root');
  document.body.classList.remove('game-active');
  document.body.classList.remove('game-sidebar-open');
  clearInterval(timerInterval);
  hideLiquidationModal();
  clearGameSocketEvents();
  boardCameraController?.destroy();
  diceRollController?.destroy();
  boardCameraController = null;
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
