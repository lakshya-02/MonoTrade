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

  state.socket = io({
    path: '/api/socket',
    addTrailingSlash: false,
    transports: ['websocket'],
    reconnectionDelayMax: 5000,
    reconnectionDelay: 1000
  });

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

const routes = {
  lobby: {
    render: renderLobby,
    destroy: destroyLobby
  },
  game: {
    render: async (roomCode) => {
      state.gameStarted = true;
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
function applyTheme(dark) {
  const scheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="color-scheme"]').content = scheme;
  document.documentElement.style.colorScheme = scheme;
  document.body.classList.toggle('dark-theme', dark);
  document.body.classList.toggle('light-theme', !dark);
  document.querySelectorAll('.theme-switch').forEach(updateThemeButton);
}

export function initTheme() {
  const system = matchMedia('(prefers-color-scheme: dark)');
  const sync = () => {
    const saved = localStorage.getItem('monopoly_theme');
    applyTheme(saved ? saved === 'dark' : system.matches);
  };
  sync();
  system.addEventListener('change', sync);
  window.addEventListener('storage', event => {
    if (event.key === 'monopoly_theme' || event.key === null) sync();
  });
}

export function toggleTheme() {
  const dark = !document.body.classList.contains('dark-theme');
  applyTheme(dark);
  const theme = dark ? 'dark' : 'light';
  localStorage.setItem('monopoly_theme', theme);
  return theme;
}

function updateThemeButton(button) {
  const dark = document.body.classList.contains('dark-theme');
  button.setAttribute('aria-pressed', String(dark));
  button.title = dark ? 'Use light mode' : 'Use dark mode';
  button.innerHTML = `<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
    ${dark ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>'
      : '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z"/><path d="M18 3v5m-2.5-2.5h5"/>'}
  </svg>`;
}

export function createThemeSwitch() {
  const button = document.createElement('button');
  button.className = 'tool-btn theme-switch';
  button.setAttribute('aria-label', 'Dark mode');
  updateThemeButton(button);
  button.onclick = toggleTheme;
  return button;
}

// Start when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 0));
} else {
  setTimeout(boot, 0);
}
