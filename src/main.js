/**
 * main.js — SPA entry point with hash-based routing
 * 
 * Routes:
 *   #lobby   → Lobby / landing page (default)
 *   #game/ROOMCODE → Active game board
 */

import './styles/index.css';
import { renderLobby, destroyLobby } from './pages/lobby.js';

/* ------------------------------------------------------------------ */
/*  Global State                                                       */
/* ------------------------------------------------------------------ */
function getOrCreatePlayerId() {
  if (typeof window === 'undefined') return 'server';
  let id = sessionStorage.getItem('monopoly_player_id');
  if (!id) {
    id = 'usr_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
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
  players: [],
  gameStarted: false
};
if (typeof window !== 'undefined') window.state = state;

export function getSocket() {
  return state.socket;
}

function readReconnectTokens() {
  try {
    return JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens') || '{}');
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

  // socket.io client is loaded globally via <script> in index.html
  if (typeof io === 'undefined') {
    console.warn('[main] socket.io client not loaded — retrying in 500ms');
    setTimeout(initSocket, 500);
    return;
  }

  state.socket = io({
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 5,
    reconnectionDelay: 1000
  });

  state.socket.on('connect', () => {
    console.log('[socket] connected:', state.socket.id, 'Player ID:', state.currentPlayer.id);
  });

  state.socket.on('disconnect', (reason) => {
    console.warn('[socket] disconnected:', reason);
  });

  state.socket.on('connect_error', (err) => {
    console.error('[socket] connection error:', err.message);
  });
}

/* ------------------------------------------------------------------ */
/*  Router                                                             */
/* ------------------------------------------------------------------ */
let currentPage = null;

const routes = {
  lobby: {
    render: renderLobby,
    destroy: destroyLobby
  },
  game: {
    render: async (roomCode) => {
      // Dynamic import — game page will be created in a later phase
      try {
        const { renderGame, destroyGame } = await import('./pages/game.js');
        routes.game.destroy = destroyGame;
        renderGame(roomCode);
      } catch (e) {
        console.error('[router] game module failed to load:', e);
        console.warn('[router] game module not found — showing placeholder');
        const app = document.getElementById('app');
        app.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:center;height:100%;flex-direction:column;gap:16px;">
            <h1 style="font-family:var(--font-heading);font-size:2rem;color:var(--accent-primary);">
              🎲 Game Loading…
            </h1>
            <p style="color:var(--text-secondary);">Room: ${roomCode || 'unknown'}</p>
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
  // Tear down previous page
  if (currentPage && routes[currentPage]) {
    try { routes[currentPage].destroy(); } catch (_) { /* ignore */ }
  }

  currentPage = page;

  if (routes[page]) {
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

  // PWA Service Worker Registration (Phase 7)
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js')
        .then((reg) => console.log('[PWA] Service Worker registered successfully:', reg.scope))
        .catch((err) => console.warn('[PWA] Service Worker registration failed:', err));
    });
  }

  // Listen for hash changes
  window.addEventListener('hashchange', () => routeTo(parseHash()));

  // Initial route
  routeTo(parseHash());
}

/* ── Theme Manager ────────────────────────────────────────────────── */
export function initTheme() {
  if (typeof window === 'undefined') return;
  const savedTheme = localStorage.getItem('monopoly_theme') || 'dark';
  if (savedTheme === 'dark') {
    document.body.classList.add('dark-theme');
    document.body.classList.remove('light-theme');
  } else {
    document.body.classList.remove('dark-theme');
    document.body.classList.add('light-theme');
  }
}

export function toggleTheme() {
  if (typeof window === 'undefined') return 'light';
  const hasDark = document.body.classList.toggle('dark-theme');
  if (hasDark) {
    document.body.classList.remove('light-theme');
  } else {
    document.body.classList.add('light-theme');
  }
  const newTheme = hasDark ? 'dark' : 'light';
  localStorage.setItem('monopoly_theme', newTheme);
  return newTheme;
}

// Start when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 0));
} else {
  setTimeout(boot, 0);
}
