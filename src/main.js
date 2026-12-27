/**
 * main.js — SPA entry point with hash-based routing
 * 
 * Routes:
 *   #lobby   → Lobby / landing page (default)
 *   #game/ROOMCODE → Active game board
 */

import './styles/index.css';
// Load table and theme styles before the initial paint, not when the game module warms.
import './styles/tiles.css';
import './styles/table-layout.css';
import './styles/visual-theme.css';
import './styles/refine-lobby.css';
import './styles/refine-board.css';
import './styles/refine-chat.css';
import './styles/refine-settings.css';
import { createRoomSocket } from './network/roomSocket.js';
import { renderLobby, destroyLobby } from './pages/lobby.js';

/* ------------------------------------------------------------------ */
/*  Global State                                                       */
/* ------------------------------------------------------------------ */
function getOrCreatePlayerId() {
  if (typeof window === 'undefined') return 'server';
  let id = sessionStorage.getItem('monopoly_player_id');
  if (!id) {
    id = 'usr_' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15));
    sessionStorage.setItem('monopoly_player_id', id);
  }
  return id;
}

export const state = {
  socket: null,
  currentPlayer: {
    id: getOrCreatePlayerId(),
    name: (typeof window !== 'undefined' ? localStorage.getItem('monopoly_username') : '') || '',
    emoji: (typeof window !== 'undefined' ? localStorage.getItem('monopoly_emoji') : '') || '🚀',
    isHost: false,
    color: null
  },
  roomCode: null,
  chatReceiptProtocol: null,
  authenticatedRoom: null,
  players: [],
  gameStarted: false
};
if (typeof window !== 'undefined') window.state = state;

export function getSocket() {
  if (!state.socket && typeof window !== 'undefined') initSocket();
  return state.socket;
}

function readCommandSequences() {
  try {
    const value = JSON.parse(sessionStorage.getItem('monopoly_command_sequences') || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch (_) { return {}; }
}

function latestCommandSequence(roomCode) {
  const current = Number(readCommandSequences()[roomCode]);
  return Number.isSafeInteger(current) && current > 0 ? current : 0;
}

function saveCommandSequence(roomCode, sequence) {
  if (!roomCode || !Number.isSafeInteger(sequence) || sequence < 0) return;
  const sequences = readCommandSequences();
  sequences[roomCode] = Math.max(latestCommandSequence(roomCode), sequence);
  sessionStorage.setItem('monopoly_command_sequences', JSON.stringify(sequences));
}

function readReconnectTokens() {
  try {
    const value = JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens') || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch (_) {
    return {};
  }
}

export function getReconnectToken(roomCode) {
  if (!roomCode) return null;
  return readReconnectTokens()[roomCode] || null;
}

export function saveReconnectToken(roomCode, token) {
  if (!roomCode || !token) return;
  const tokens = readReconnectTokens();
  tokens[roomCode] = token;
  sessionStorage.setItem('monopoly_reconnect_tokens', JSON.stringify(tokens));
}

export function clearReconnectToken(roomCode) {
  if (!roomCode) return;
  const tokens = readReconnectTokens();
  delete tokens[roomCode];
  sessionStorage.setItem('monopoly_reconnect_tokens', JSON.stringify(tokens));
}

let seatRecovery;

function stopSeatRecovery() {
  clearTimeout(seatRecovery?.timer);
  seatRecovery = null;
}

export function requestSeatReconnect(roomCode) {
  const token = getReconnectToken(roomCode);
  if (!token || roomCode !== state.roomCode || !state.socket?.connected) return false;
  const now = Date.now();
  const socketId = state.socket.id;
  if (seatRecovery?.roomCode !== roomCode || seatRecovery.socketId !== socketId) {
    stopSeatRecovery();
    seatRecovery = { roomCode, socketId, until: now + 90000, nextAttempt: now };
  }
  clearTimeout(seatRecovery.timer);
  if (now >= seatRecovery.until) {
    stopSeatRecovery();
    state.socket.io.engine.close();
    return true;
  }
  if (now < seatRecovery.nextAttempt) {
    seatRecovery.timer = setTimeout(() => requestSeatReconnect(roomCode), seatRecovery.nextAttempt - now);
    return true;
  }
  seatRecovery.nextAttempt = now + 4000;
  const { id: playerId, name: username, emoji: avatar } = state.currentPlayer;
  state.socket.emit('join-room', { roomCode, playerId, username, avatar, reconnectToken: token });
  seatRecovery.timer = setTimeout(() => requestSeatReconnect(roomCode), 4000);
  return true;
}

let snapshotTimer;

export function requestBoardSnapshot(retry = false) {
  const { socket, roomCode, authenticatedRoom } = state;
  if (!socket?.connected || !state.gameStarted || !roomCode ||
      authenticatedRoom?.socketId !== socket.id || authenticatedRoom.roomCode !== roomCode) return;
  clearTimeout(snapshotTimer);
  socket.emit('get-game-state', { roomCode });
  snapshotTimer = setTimeout(() => {
    if (state.authenticatedRoom !== authenticatedRoom || state.roomCode !== roomCode) return;
    if (document.hidden) return;
    if (retry) socket.io.engine.close();
    else requestBoardSnapshot(true);
  }, 5000);
}

/* ------------------------------------------------------------------ */
/*  Socket Initialisation                                              */
/* ------------------------------------------------------------------ */
function initSocket() {
  if (state.socket) return;

  state.socket = createRoomSocket();

  // Attach a stable mutation identifier; server still validates membership and rules.
  const mutations = new Set([
    'start-game', 'change-avatar', 'kick-player', 'vote-kick', 'update-lobby-settings',
    'roll-dice', 'buy-property', 'decline-property', 'place-bid', 'auction-bid',
    'pass-auction', 'auction-pass', 'build-house', 'sell-house', 'mortgage-property',
    'unmortgage-property', 'propose-trade', 'respond-trade', 'end-turn',
    'pay-jail-fee', 'use-jail-card', 'declare-bankruptcy'
  ]);
  const emit = state.socket.emit.bind(state.socket);
  const pending = new Map();
  const pendingById = new Map();
  let connectedAt = Date.now();
  let rolloverTimer;
  let rolloverAt;
  let rolloverRunning = false;
  let waitingSends;
  const hasInFlightCommand = () => [...pendingById.values()].some(entry => !entry.uncertain);

  function scheduleRollover(at) {
    clearTimeout(rolloverTimer);
    rolloverAt = at;
    rolloverTimer = setTimeout(rollover, Math.max(0, Math.ceil(at - Date.now())));
  }

  async function rollover() {
    if (rolloverRunning || !rolloverAt) return;
    if (Date.now() < rolloverAt) return scheduleRollover(rolloverAt);
    const { socket, roomCode, authenticatedRoom } = state;
    const socketId = socket.id;
    const reconnectToken = getReconnectToken(roomCode);
    const stillCurrent = () => socket.connected && state.roomCode === roomCode && state.authenticatedRoom === authenticatedRoom;
    if (!state.gameStarted || !stillCurrent() || authenticatedRoom?.socketId !== socketId || !reconnectToken) return;
    if (hasInFlightCommand()) return scheduleRollover(Date.now() + 1000);
    rolloverRunning = true;
    const { id: playerId, name: username, emoji: avatar } = state.currentPlayer;
    const handedOff = await socket.handoff({ roomCode, playerId, username, avatar, reconnectToken }, stillCurrent, () => {
      if (hasInFlightCommand()) return false;
      waitingSends = [];
      return true;
    });
    const sends = waitingSends;
    waitingSends = undefined;
    rolloverRunning = false;
    if (handedOff) {
      for (const args of sends || []) socket.emit(...args);
    } else if (stillCurrent()) {
      if (sends) {
        // The replacement may have committed even if its reply was lost.
        socket.io.engine.close();
      } else {
        scheduleRollover(Date.now() + 2000);
      }
    }
  }

  for (const event of ['room-created','room-joined','game-started']) {
    state.socket.on(event, data => {
      if (!data?.roomCode) return;
      if (seatRecovery?.roomCode === data.roomCode) stopSeatRecovery();
      state.authenticatedRoom = { roomCode: data.roomCode, socketId: state.socket.id };
      if (data.handoff) connectedAt = Date.now();
      if (data.connectionLifetimeMs) {
        // Leave time for a fresh handshake and stagger the two ends of a match.
        const lead = Math.min(60000, data.connectionLifetimeMs / 5);
        scheduleRollover(connectedAt + data.connectionLifetimeMs - lead - Math.random() * lead / 6);
        rollover();
      }
      // Retries are safe only on a socket whose room handshake advertises receipts.
      state.chatReceiptProtocol = data.chatReceiptProtocol === 1 ? { roomCode: data.roomCode, socketId: state.socket.id } : null;
      saveCommandSequence(data.roomCode, data.lastCommandSequence || 0);
      if (data.reconnectToken) {
        saveReconnectToken(data.roomCode, data.reconnectToken);
        if (event === 'room-joined' && getReconnectToken(data.roomCode) === data.reconnectToken) {
          emit('confirm-reconnect-token', { roomCode: data.roomCode, token: data.reconnectToken });
        }
      }
      // Start fetching the board while an authenticated waiting lobby is visible.
      if (event !== 'game-started' && currentPage === 'lobby') warmGameModule();

      // Rejoining is an authoritative resync; don't retain previous-socket drafts.
      if (event === 'room-joined') {
        for (const [id, entry] of pendingById) if (entry.roomCode === data.roomCode) forgetMutation(id);
      }
    });
  }
  function forgetMutation(id) {
    const entry = pendingById.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pendingById.delete(id);
    if (pending.get(entry.key) === id) pending.delete(entry.key);
  }
  function markUnconfirmed(id) {
    const entry = pendingById.get(id);
    if (!entry) return;
    entry.uncertain = true;
    if (state.socket.connected && entry.roomCode === state.roomCode) {
      window.dispatchEvent(new CustomEvent('monotrade-command-unconfirmed', {
        detail: { roomCode: entry.roomCode, canSync: state.gameStarted }
      }));
      if (state.gameStarted) emit('get-game-state', { commandId: id });
    }
  }
  state.socket.on('game-state-update', data => {
    if (data?.gameState?.roomCode === state.roomCode) clearTimeout(snapshotTimer);
    const receipt = data?.commandReceipt;
    if (receipt?.found) forgetMutation(receipt.commandId);
  });
  state.socket.on('room-left', data => {
    if (state.authenticatedRoom?.roomCode === data?.roomCode) state.authenticatedRoom = null;
  });
  state.socket.on('command-ack', ack => {
    const known = pendingById.has(ack?.commandId);
    forgetMutation(ack?.commandId);
    if (known && !ack.accepted && state.gameStarted && ack.roomCode === state.roomCode) {
      // Rehydrate a pending deed/auction or balance after rejection. Never
      // replay a failed mutation automatically.
      emit('get-game-state');
    }
  });
  state.socket.on('disconnect', () => {
    clearTimeout(snapshotTimer);
    clearTimeout(rolloverTimer);
    rolloverAt = undefined;
    waitingSends = undefined;
    // An expired heartbeat can queue a packet just before the disconnect event.
    state.socket.sendBuffer.length = 0;
    stopSeatRecovery();
    state.chatReceiptProtocol = null;
    state.authenticatedRoom = null;
    for (const id of pendingById.keys()) forgetMutation(id);
  });
  state.socket.emit = function(event, data, ...rest) {
    if (waitingSends && (mutations.has(event) || event === 'send-chat' || event === 'leave-room')) {
      // These commands have never been sent. Keep their order during the switch.
      if (waitingSends.length < 16) waitingSends.push([event, data, ...rest]);
      return state.socket;
    }
    if (event === 'send-chat') {
      if (!state.socket.connected || !state.roomCode) return state.socket;
      return emit(event, { ...(data || {}), roomCode: state.roomCode }, ...rest);
    }
    if (!mutations.has(event)) return emit(event, data, ...rest);
    // Don't queue a mutation that could become stale while disconnected.
    if (!state.socket.connected) return state.socket;
    const payload = data && typeof data === 'object' ? { ...data } : {};
    if (state.roomCode) payload.roomCode ||= state.roomCode;
    // Coalesce an identical repeat click until a receipt is received. Explicit
    // command IDs (e.g. a deliberate protocol retry) are preserved unchanged.
    const key = event + ':' + JSON.stringify(payload);
    if (!payload.commandId && pending.has(key)) {
      const entry = pendingById.get(pending.get(key));
      if (!entry?.uncertain) return state.socket;
      // A manual repeat of an unconfirmed intent uses its exact original
      // payload, ID and sequence. No automatic mutation retries.
      entry.uncertain = false;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => markUnconfirmed(entry.payload.commandId), 5000);
      return emit(event, entry.payload, ...rest);
    }
    payload.commandId ||= globalThis.crypto?.randomUUID?.() || 'cmd-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    const roomCode = payload.roomCode || state.roomCode;
    payload.commandSeq ??= pendingById.get(payload.commandId)?.sequence ?? latestCommandSequence(roomCode) + 1;
    saveCommandSequence(roomCode, payload.commandSeq);
    if (pendingById.size >= 128) forgetMutation(pendingById.keys().next().value);
    forgetMutation(payload.commandId);
    pending.set(key, payload.commandId);
    pendingById.set(payload.commandId, { key, payload, roomCode, sequence: payload.commandSeq, uncertain: false, timer: setTimeout(() => markUnconfirmed(payload.commandId), 5000) });
    return emit(event, payload, ...rest);
  };

  state.socket.on('connect', () => {
    connectedAt = Date.now();
    console.log('[socket] connected:', state.socket.id, 'Player ID:', state.currentPlayer.id);
  });

  state.socket.on('disconnect', (reason) => {
    if (reason !== 'io client disconnect') console.warn('[socket] disconnected:', reason);
  });

  state.socket.on('connect_error', (err) => {
    console.error('[socket] connection error:', err.message);
  });

  state.socket.on('room-error', data => {
    if (seatRecovery && !data?.message?.startsWith('Reconnect denied')) stopSeatRecovery();
  });

  let lastResume = -Infinity;
  function resumeConnection(event) {
    if (document.hidden || navigator.onLine === false) return;
    // Network quality estimates also change during ordinary asset downloads.
    if (event.type === 'change' && state.socket.connected && !seatRecovery) return;
    if (event.type !== 'online' && Date.now() - lastResume < 1500) return;
    lastResume = Date.now();
    rollover();
    const { socket, roomCode, authenticatedRoom } = state;
    if (!socket.connected) {
      socket.connect();
    } else if (roomCode && authenticatedRoom?.socketId === socket.id && authenticatedRoom.roomCode === roomCode) {
      // Engine.IO checks the wall-clock heartbeat on emit, even after suspension.
      if (state.gameStarted) requestBoardSnapshot();
    } else if (roomCode) {
      if (seatRecovery && Date.now() >= seatRecovery.until) stopSeatRecovery();
      requestSeatReconnect(roomCode);
    }
  }
  document.addEventListener('visibilitychange', resumeConnection);
  document.addEventListener('resume', resumeConnection);
  window.addEventListener('pageshow', resumeConnection);
  window.addEventListener('online', resumeConnection);
  navigator.connection?.addEventListener?.('change', resumeConnection);
}

/* ------------------------------------------------------------------ */
/*  Router                                                             */
/* ------------------------------------------------------------------ */
let currentPage = null;
let routeGeneration = 0;

let gameModulePromise = null;
function loadGameModule() {
  if (!gameModulePromise) {
    gameModulePromise = import('./pages/game.js').catch(error => {
      gameModulePromise = null;
      throw error;
    });
  }
  return gameModulePromise;
}

function warmGameModule() {
  // A failed speculative request is not a failed navigation. The route can
  // still try once more or offer an explicit reload of the saved seat.
  void loadGameModule().catch(() => {});
}

function showGameRouteLoading(roomCode) {
  const app = document.getElementById('app');
  app.innerHTML = `
    <section id="game-route-loading" style="display:grid;place-content:center;gap:20px;min-height:100dvh;padding:24px;text-align:center;background:var(--night-base,#102e38);color:var(--night-ink,#f4f7f2)">
      <div role="status" aria-live="polite" aria-atomic="true" style="display:grid;gap:12px;max-width:420px;margin:auto">
        <h1 style="font-size:clamp(1.5rem,4vw,2.25rem);color:var(--night-action,#ff8882)">Opening your game</h1>
        <p id="game-route-message" style="line-height:1.5">Loading the board and reconnecting your seat. This may take a moment.</p>
      </div>
      <p style="font:600 0.8rem Inter,sans-serif;letter-spacing:0.12em;opacity:.75">Room ${String(roomCode || '').replace(/[^a-z0-9]/gi, '')}</p>
      <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:12px">
        <button type="button" class="btn-primary" id="game-route-reload" hidden style="display:none">Reload and reconnect</button>
        <button type="button" class="btn-secondary" id="game-route-back">Back to Lobby</button>
      </div>
    </section>`;
  const title = app.querySelector('#game-route-loading h1');
  const message = app.querySelector('#game-route-message');
  const reload = app.querySelector('#game-route-reload');
  reload.addEventListener('click', () => location.reload());
  app.querySelector('#game-route-back').addEventListener('click', () => returnToLobby({ skipLeaveConfirm: true }));
  return (heading, explanation) => {
    title.textContent = heading;
    message.textContent = explanation;
    reload.hidden = false;
    reload.style.removeProperty('display');
  };
}

const routes = {
  lobby: {
    render: renderLobby,
    destroy: destroyLobby
  },
  game: {
    render: async (roomCode) => {
      state.gameStarted = true;
      state.roomCode = roomCode;
      const generation = routeGeneration;
      let showRecovery = showGameRouteLoading(roomCode);
      let cleanupGame = null;
      const stillHere = () => generation === routeGeneration && currentPage === 'game';
      const timer = setTimeout(() => {
        if (stillHere()) showRecovery('The board is taking a little longer', 'You can keep waiting or reload to reclaim your saved seat.');
      }, 8000);
      routes.game.destroy = () => clearTimeout(timer);
      try {
        const { renderGame, destroyGame } = await loadGameModule();
        if (!stillHere()) return;
        cleanupGame = destroyGame;
        routes.game.destroy = destroyGame;
        renderGame(roomCode);
      } catch (error) {
        if (!stillHere()) return;
        console.error('[router] game module failed to load:', error);
        if (cleanupGame) {
          // Rendering may have already replaced the loading panel before failing.
          try { cleanupGame(); } catch (cleanupError) {
            console.warn('[router] partial game cleanup failed:', cleanupError);
          }
          routes.game.destroy = () => {};
          showRecovery = showGameRouteLoading(roomCode);
        }
        showRecovery('The board could not open', 'Reload to try reconnecting to the same room. If the error persists, use a hard refresh in your browser. Your saved seat has not been removed.');
      } finally {
        clearTimeout(timer);
      }
    },
    destroy: () => {}
  }
};
function parseHash() {
  const hash = location.hash.replace(/^#\/?/, '') || 'lobby';
  const parts = hash.split('/');
  return { page: parts[0], param: parts.slice(1).join('/') };
}

function routeTo({ page, param, skipLeaveConfirm = false, forgetRoom = false, explicitHome = false, waitingLeaveHandled = false }) {
  // Browser Back from a joined waiting room also means explicit departure.
  // A reload at the room route does not enter this path and retains its seat.
  if (!waitingLeaveHandled && currentPage === 'lobby' && page === 'lobby' && !param
      && state.roomCode && !state.gameStarted && state.players.some(p => p.id === state.currentPlayer.id)) {
    const code = state.roomCode;
    const generation = routeGeneration;
    leaveWaitingRoom().then(confirmed => {
      if (generation !== routeGeneration || currentPage !== 'lobby' || state.roomCode !== code
          || parseHash().page !== 'lobby' || parseHash().param) return;
      if (confirmed) clearReconnectToken(code);
      history.replaceState(null, '', '#lobby');
      history.pushState(null, '', '#lobby');
      routeTo({ page: 'lobby', param: '', waitingLeaveHandled: true });
    });
    return;
  }
  const leavingGame = currentPage === 'game' && page !== 'game';
  if (leavingGame) {
    // A preloaded or not-yet-rendered module may still expose a previous game.
    const live = window.gameState?.roomCode === state.roomCode ? window.gameState : null;
    const self = live?.players?.find(player => player.id === live.myPlayerId);
    if (!skipLeaveConfirm && state.gameStarted && !document.querySelector('.game-recovery-dialog[open]') && self && !self.isBankrupt && live.phase !== 'ended' &&
        !window.confirm('Leave this match and return to the lobby? You can reconnect for a limited time. This is not surrender.')) {
      history.replaceState(null, '', '#game/' + live.roomCode);
      return;
    }
    // The preceding history entry may be the old waiting-room URL. Leaving
    // a game means home, not a fresh join attempt into that room.
    page = 'lobby';
    param = '';
    history.replaceState(null, '', '#lobby');
    // Browser Back leaves the game entry in forward history; truncate it.
    if (!explicitHome) history.pushState(null, '', '#lobby');
    const oldRoom = state.roomCode || live?.roomCode;
    if (forgetRoom || live?.phase === 'ended' || self?.isBankrupt) clearReconnectToken(oldRoom);
  }
  routeGeneration += 1;
  // Tear down previous page
  if (currentPage && routes[currentPage]) {
    try { routes[currentPage].destroy(); } catch (_) { /* ignore */ }
  }

  if (leavingGame) {
    // Teardown first, then detach the old socket before listeners for home
    // can interpret its late room events as a new room admission.
    state.roomCode = null;
    state.players = [];
    state.gameStarted = false;
    state.currentPlayer.isHost = false;
    state.chatReceiptProtocol = null;
    state.lobbySettings = null;
    state.socket?.disconnect();
    state.socket?.connect();
  }
  currentPage = page;

  if (Object.hasOwn(routes, page)) {
    routes[page].render(param);
  } else {
    // Unknown route → fallback to lobby
    navigate('lobby');
  }
}

/**
 * Navigate to a route programmatically.
 * @param {string} path  e.g. 'lobby' or 'game/ABC123'
 */
export function navigate(path) {
  // The waiting room is a stage of this match, not a separate destination
  // that browser Back should reopen after the game starts.
  if (path.startsWith('game/') && currentPage === 'lobby' && location.hash.startsWith('#lobby/')) {
    history.replaceState(null, '', '#' + path);
    routeTo(parseHash());
    return;
  }
  location.hash = '#' + path;
}

// Wait for the server's explicit waiting-seat removal before resetting the
// transport. On connectivity failure still leave home using disconnect grace.
export async function leaveWaitingRoom() {
  const roomCode = state.roomCode;
  const socket = state.socket;
  if (!roomCode || !socket?.connected) return false;
  state.leavingWaiting = true;
  return new Promise(resolve => {
    const finish = (confirmed) => {
      clearTimeout(timer);
      socket.off('room-left', onLeft);
      socket.off('disconnect', onDisconnect);
      socket.off('error', onError);
      state.leavingWaiting = false;
      resolve(confirmed);
    };
    const onLeft = (message) => { if (message?.roomCode === roomCode) finish(true); };
    const onDisconnect = () => finish(false);
    const onError = message => { if (message?.roomCode === roomCode && /active match/i.test(message.message)) finish(false); };
    const timer = setTimeout(() => finish(false), 2000);
    socket.on('room-left', onLeft);
    socket.once('disconnect', onDisconnect);
    socket.on('error', onError);
    socket.emit('leave-room', { roomCode });
  });
}

export function returnToLobby({ skipLeaveConfirm = false, forgetRoom = false } = {}) {
  if (currentPage !== 'game') {
    navigate('lobby');
    return;
  }
  // Do not leave the abandoned game as the immediately previous browser entry.
  history.replaceState(null, '', '#lobby');
  routeTo({ page: 'lobby', param: '', skipLeaveConfirm, forgetRoom, explicitHome: true });
}

/* ------------------------------------------------------------------ */
/*  Bootstrap                                                          */
/* ------------------------------------------------------------------ */
function boot() {
  initTheme();
  initSocket();

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js')
      .catch(err => console.warn('[PWA] Service worker registration failed:', err));
  }

  // Listen for hash changes
  window.addEventListener('hashchange', () => routeTo(parseHash()));

  // Initial route
  routeTo(parseHash());
  // Keep the initial menu interactive; fetch the lazy board during idle time.
  // The explicit room admission also warms it if the player acts immediately.
  if (currentPage === 'lobby' && !navigator.connection?.saveData) {
    const warm = () => { if (currentPage === 'lobby') warmGameModule(); };
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(warm, { timeout: 1500 });
    else setTimeout(warm, 500);
  }
}

/* ── Theme Manager ────────────────────────────────────────────────── */
export function initTheme() {
  document.querySelector('meta[name="color-scheme"]').content = 'dark';
  document.documentElement.style.colorScheme = 'dark';
  document.body.classList.remove('light-theme');
  document.body.classList.add('dark-theme');
}

// Start when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 0));
} else {
  setTimeout(boot, 0);
}
