/**
 * main.js — SPA entry point with hash-based routing
 * 
 * Routes:
 *   #lobby   → Lobby / landing page (default)
 *   #game/ROOMCODE → Active game board
 */

import './styles/index.css';
import { io } from 'socket.io-client';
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

/* ------------------------------------------------------------------ */
/*  Socket Initialisation                                              */
/* ------------------------------------------------------------------ */
function initSocket() {
  if (state.socket) return;

  state.socket = io({
    path: '/api/socket',
    addTrailingSlash: false,
    transports: ['websocket'],
    reconnectionDelayMax: 5000,
    reconnectionDelay: 1000
  });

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
  for (const event of ['room-created','room-joined','game-started']) {
    state.socket.on(event, data => {
      if (!data?.roomCode) return;
      // Retries are safe only on a socket whose room handshake advertises receipts.
      state.chatReceiptProtocol = data.chatReceiptProtocol === 1 ? { roomCode: data.roomCode, socketId: state.socket.id } : null;
      saveCommandSequence(data.roomCode, data.lastCommandSequence || 0);
      if (data.reconnectToken) {
        saveReconnectToken(data.roomCode, data.reconnectToken);
        if (event === 'room-joined' && getReconnectToken(data.roomCode) === data.reconnectToken) {
          emit('confirm-reconnect-token', { roomCode: data.roomCode, token: data.reconnectToken });
        }
      }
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
    const receipt = data?.commandReceipt;
    if (receipt?.found) forgetMutation(receipt.commandId);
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
    state.chatReceiptProtocol = null;
    for (const id of pendingById.keys()) forgetMutation(id);
  });
  state.socket.emit = function(event, data, ...rest) {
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
    console.log('[socket] connected:', state.socket.id, 'Player ID:', state.currentPlayer.id);
  });

  state.socket.on('disconnect', (reason) => {
    if (reason !== 'io client disconnect') console.warn('[socket] disconnected:', reason);
  });

  state.socket.on('connect_error', (err) => {
    console.error('[socket] connection error:', err.message);
  });
}

/* ------------------------------------------------------------------ */
/*  Router                                                             */
/* ------------------------------------------------------------------ */
let currentPage = null;
let routeGeneration = 0;

const routes = {
  lobby: {
    render: renderLobby,
    destroy: destroyLobby
  },
  game: {
    render: async (roomCode) => {
      state.gameStarted = true;
      const generation = routeGeneration;
      try {
        const { renderGame, destroyGame } = await import('./pages/game.js');
        if (generation !== routeGeneration || currentPage !== 'game') return;
        routes.game.destroy = destroyGame;
        renderGame(roomCode);
      } catch (e) {
        if (generation !== routeGeneration || currentPage !== 'game') return;
        console.error('[router] game module failed to load:', e);
        console.warn('[router] game module not found — showing placeholder');
        const app = document.getElementById('app');
        app.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:center;height:100%;flex-direction:column;gap:16px;">
            <h1 style="font-family:var(--font-heading);font-size:2rem;color:var(--accent-primary);">
              🎲 Game Loading…
            </h1>
            <p style="color:var(--text-secondary);">Room: ${String(roomCode || 'unknown').replace(/[^a-z0-9]/gi, '')}</p>
            <button onclick="location.hash='#lobby'"
              style="padding:10px 28px;border-radius:12px;background:var(--accent-primary);color:#0d0b14;font-weight:600;border:none;cursor:pointer;">
              Back to Lobby
            </button>
          </div>`;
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

function routeTo({ page, param }) {
  if (currentPage === 'game' && page !== 'game') {
    const live = window.gameState;
    const self = live?.players?.find(player => player.id === live.myPlayerId);
    if (state.gameStarted && !document.querySelector('.game-recovery-dialog[open]') && self && !self.isBankrupt && live.phase !== 'ended' &&
        !window.confirm('Leave this match and return to the lobby? You can reconnect for a limited time. This is not surrender.')) {
      history.replaceState(null, '', '#game/' + live.roomCode);
      return;
    }
  }
  routeGeneration += 1;
  // Tear down previous page
  if (currentPage && routes[currentPage]) {
    try { routes[currentPage].destroy(); } catch (_) { /* ignore */ }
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
  location.hash = '#' + path;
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
