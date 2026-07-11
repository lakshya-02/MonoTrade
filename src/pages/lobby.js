/**
 * lobby.js — Landing page & waiting room
 *
 * States:
 *   1. initial   – title + username + Create/Join buttons
 *   2. join      – room code input + Join button
 *   3. waiting   – room info, player list, Start Game (host)
 */

import { clearReconnectToken, getReconnectToken, saveReconnectToken, state, navigate, toggleTheme } from '../main.js';
import { PLAYER_COLORS as SHARED_PLAYER_COLORS, getTokenSvg } from '../utils/playerIdentity.js';

/* ── Emoji avatar options ─────────────────────────────────────── */
const AVATARS = ['🚀', '🛸', '👾', '💎', '👑'];

/* ── Player colours (match CSS vars) ──────────────────────────── */
const PLAYER_COLORS = SHARED_PLAYER_COLORS;
const AVATAR_NAMES = ['Rocket', 'UFO', 'Robot', 'Diamond', 'Crown'];

const AVATAR_MAP = {
  '🚀': 'rocket',
  '🛸': 'ufo',
  '👾': 'robot',
  '💎': 'diamond',
  '👑': 'crown'
};

export function getAvatarSVG(avatarStr, color = '#7c6ff7') {
  return getTokenSvg(avatarStr, color, { label: 'Player token' });
  const type = AVATAR_MAP[avatarStr] || avatarStr;
  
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

// getDiceLogoSVG replaced by spritesheet logo

/* ── Internal lobby state ─────────────────────────────────────── */
let lobbyState = 'initial'; // 'initial' | 'join' | 'waiting'
let errorMessage = '';
let copyFeedback = '';
let copyTimeout = null;
let connectionHint = '';
let pendingAction = null; // 'create' | 'join' | null
let joinTargetCode = '';

/** Normalize mixed server/client player identity fields */
function normalizePlayer(p = {}) {
  const name = (p.name || p.username || '').trim();
  const avatar = p.avatar || p.emoji || state.currentPlayer.emoji || '🚀';
  return {
    ...p,
    name: name || 'Player',
    username: name || p.username || 'Player',
    emoji: avatar,
    avatar,
    connected: p.connected !== false,
    isHost: !!p.isHost
  };
}

function normalizePlayers(list) {
  return (list || []).map(normalizePlayer);
}

function renderTokenButtons({ compact = false } = {}) {
  const taken = new Set(
    (state.players || [])
      .filter(player => player.id !== state.currentPlayer.id)
      .map(player => player.avatar || player.emoji),
  );

  return AVATARS.map((avatar, index) => {
    const selected = state.currentPlayer.emoji === avatar;
    const unavailable = taken.has(avatar);
    const tokenName = AVATAR_NAMES[index];
    const classes = [
      'lobby-emoji-btn',
      'lobby-emoji-btn-3d',
      selected ? 'lobby-emoji-btn--active' : '',
      unavailable ? 'lobby-emoji-btn--unavailable' : '',
    ].filter(Boolean).join(' ');

    return `
      <button class="${classes}"
              data-emoji="${avatar}"
              data-token-name="${tokenName}"
              type="button"
              aria-label="${tokenName}${unavailable ? ', already taken' : ''}"
              aria-pressed="${selected}"
              title="${tokenName}${unavailable ? ' (taken)' : ''}"
              ${unavailable ? 'disabled' : ''}
              ${compact ? 'style="width: 44px; height: 44px;"' : ''}>
        ${getAvatarSVG(avatar, '#7c6ff7')}
      </button>
    `;
  }).join('');
}

function isSocketReady() {
  return !!(state.socket && state.socket.connected);
}

function waitForSocket(timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    if (!state.socket) {
      reject(new Error('Not connected to server'));
      return;
    }
    if (state.socket.connected) {
      resolve();
      return;
    }
    const onConnect = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Unable to reach game server'));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Connection timed out. Is the server running?'));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      state.socket.off('connect', onConnect);
      state.socket.off('connect_error', onError);
    };
    state.socket.on('connect', onConnect);
    state.socket.on('connect_error', onError);
  });
}

/* ================================================================
   RENDER
   ================================================================ */
export function renderLobby(roomCodeParam) {
  if (!state.lobbySettings) {
    state.lobbySettings = {
      startingMoney: 1500,
      turnTimer: 90,
      soloMode: false
    };
  }

  // Always (re)bind listeners — destroyLobby clears them on every route change
  setupSocketListeners();
  connectionHint = isSocketReady() ? '' : 'Connecting to server…';

  if (roomCodeParam) {
    const code = String(roomCodeParam).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    joinTargetCode = code;

    if (state.roomCode === code && lobbyState === 'waiting' && state.players.length > 0) {
      // Fast-path: already in the waiting room for this code.
      const app = document.getElementById('app');
      app.innerHTML = buildLobbyHTML();
      bindLobbyEvents();
      initTiltEffect();
      return;
    }

    state.roomCode = code;

    if (state.currentPlayer.name) {
      // Auto join waiting room if username is cached
      lobbyState = 'waiting';
      errorMessage = '';
      emitJoinRoom(code);
    } else {
      // No name cached: pre-fill code input on Join page
      lobbyState = 'join';
      errorMessage = '';
    }
  } else {
    // No code param -> initial state (reset if we came from waiting room)
    if (lobbyState === 'waiting' || lobbyState === 'join') {
      if (!state.roomCode || lobbyState === 'waiting') {
        // Keep join form if user navigated back manually via hash clear
      }
      if (lobbyState === 'waiting' && !roomCodeParam) {
        state.roomCode = null;
        state.players = [];
        lobbyState = 'initial';
      }
    }
  }

  const app = document.getElementById('app');
  app.innerHTML = buildLobbyHTML();
  bindLobbyEvents();
  initTiltEffect();
}

export function destroyLobby() {
  removeSocketListeners();
  if (copyTimeout) clearTimeout(copyTimeout);
  const page = document.getElementById('lobby-page');
  if (page) {
    if (page._tiltMouseMove) page.removeEventListener('mousemove', page._tiltMouseMove);
    if (page._tiltMouseLeave) page.removeEventListener('mouseleave', page._tiltMouseLeave);
  }
}

/* ================================================================
   HTML BUILDERS
   ================================================================ */
function buildLobbyHTML() {
  return `
    <div class="lobby-page" id="lobby-page">
      <!-- Animated background blobs & floating items -->
      <div class="lobby-bg">
        <div class="lobby-blob lobby-blob--1"></div>
        <div class="lobby-blob lobby-blob--2"></div>
        <div class="lobby-blob lobby-blob--3"></div>
        <div class="lobby-blob lobby-blob--4"></div>
        
        <!-- Ambient floating items -->
        <div class="floating-item float-item--1">✈️</div>
        <div class="floating-item float-item--2">⚡</div>
        <div class="floating-item float-item--3">❓</div>
        <div class="floating-item float-item--4">📦</div>
        <div class="floating-item float-item--5">💍</div>
        <div class="floating-item float-item--6">💰</div>
        <div class="floating-item float-item--7">💳</div>
      </div>

      <!-- Main card container -->
      <div class="lobby-container">
        <div class="lobby-card lobby-card--initial" id="lobby-card">
          ${buildStateContent()}
        </div>
      </div>
    </div>`;
}

function buildStateContent() {
  switch (lobbyState) {
    case 'initial': return buildInitialState();
    case 'join':    return buildJoinState();
    case 'waiting': return buildWaitingState();
    default:        return buildInitialState();
  }
}

/* ── State 1: Initial ─────────────────────────────────────────── */
function buildInitialState() {
  return `
    <div class="lobby-dashboard animate-fade-in" id="lobby-content">
      <!-- Left profile console -->
      <div class="lobby-panel-3d profile-console">
        <div class="panel-3d-inner">
          <div class="panel-header-3d">
            <span class="icon">👤</span> Player Profile
          </div>
          <div class="lobby-input-group">
            <label class="lobby-label" for="username-input">Enter Nickname</label>
            <input
              type="text"
              id="username-input"
              class="lobby-input input-3d"
              placeholder="Your nickname..."
              maxlength="15"
              autocomplete="off"
              value="${escapeHTML(state.currentPlayer.name)}"
            />
          </div>
          
          <div class="pedestal-section" style="margin-top: 16px;">
            <label class="lobby-label">Selected Token</label>
            <div class="token-pedestal-container">
              <div class="pedestal-glow"></div>
              <div class="pedestal-3d">
                <div class="pedestal-top"></div>
                <div class="pedestal-side"></div>
              </div>
              <div class="floating-token-3d animate-float" id="current-token-preview">
                ${getAvatarSVG(state.currentPlayer.emoji || '🚀', '#7c6ff7')}
              </div>
            </div>
          </div>

          <div class="lobby-emoji-picker" id="emoji-picker" style="margin-top: 10px;">
            <label class="lobby-label">Change Token</label>
            <div class="lobby-emoji-grid">
              ${renderTokenButtons()}
            </div>
          </div>
        </div>
      </div>

      <!-- Right action console -->
      <div class="lobby-panel-3d action-console">
        <div class="panel-3d-inner">
          <div class="lobby-logo">
            <div class="lobby-logo-mark" aria-hidden="true">🎲</div>
            <div class="lobby-logo-vector">
              <svg viewBox="0 0 300 60" width="240" height="48" role="img" aria-label="Monotrade">
                <defs>
                  <linearGradient id="logoGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stop-color="#a78bfa"/>
                    <stop offset="55%" stop-color="#7c6ff7"/>
                    <stop offset="100%" stop-color="#38bdf8"/>
                  </linearGradient>
                </defs>
                <text x="0" y="42" font-family="'Outfit', sans-serif" font-weight="950" font-size="34" fill="url(#logoGrad)" letter-spacing="2">MONOTRADE</text>
                <circle cx="265" cy="34" r="6" fill="#7c6ff7" />
              </svg>
            </div>
            <p class="lobby-subtitle">Real-time multiplayer property trading</p>
            <div class="lobby-connection ${isSocketReady() ? 'is-online' : 'is-offline'}" id="lobby-connection" style="margin-top: 14px;">
              <span class="lobby-connection-dot"></span>
              <span>${isSocketReady() ? 'Online' : (connectionHint || 'Connecting…')}</span>
            </div>
          </div>

          ${errorMessage ? `<p class="lobby-error animate-shake">${escapeHTML(errorMessage)}</p>` : ''}

          <div class="lobby-actions-3d" style="margin-top: 24px;">
            <button class="btn-3d btn-3d-primary" id="btn-create-private" type="button" ${pendingAction ? 'disabled' : ''}>
              <span class="btn-3d-front">${pendingAction === 'create' ? 'Creating room…' : 'Create Private Game ➔'}</span>
              <span class="btn-3d-depth"></span>
            </button>
            
            <div class="divider-3d"><span>OR</span></div>
            
            <button class="btn-3d btn-3d-secondary" id="btn-play-primary" type="button">
              <span class="btn-3d-front">Join with Code</span>
              <span class="btn-3d-depth"></span>
            </button>

            <button class="btn-3d btn-3d-tertiary" id="btn-all-rooms" type="button" title="Coming soon">
              <span class="btn-3d-front">👥 Public Rooms</span>
              <span class="btn-3d-depth"></span>
            </button>
          </div>
        </div>
      </div>
    </div>`;
}

/* ── State 2: Join form ───────────────────────────────────────── */
function buildJoinState() {
  return `
    <div class="lobby-dashboard animate-fade-in" id="lobby-content">
      <!-- Left profile console -->
      <div class="lobby-panel-3d profile-console">
        <div class="panel-3d-inner">
          <button class="lobby-back-btn back-btn-3d" id="btn-back" title="Back" style="position: absolute; top: 10px; left: 10px;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <div class="panel-header-3d" style="margin-left: 36px;">
            <span class="icon">👤</span> Player Profile
          </div>
          <div class="lobby-input-group">
            <label class="lobby-label" for="username-input">Nickname</label>
            <input
              type="text"
              id="username-input"
              class="lobby-input input-3d"
              placeholder="Nickname..."
              maxlength="15"
              autocomplete="off"
              value="${escapeHTML(state.currentPlayer.name)}"
            />
          </div>
          
          <div class="pedestal-section" style="margin-top: 16px;">
            <label class="lobby-label">Selected Token</label>
            <div class="token-pedestal-container">
              <div class="pedestal-glow"></div>
              <div class="pedestal-3d">
                <div class="pedestal-top"></div>
                <div class="pedestal-side"></div>
              </div>
              <div class="floating-token-3d animate-float" id="current-token-preview">
                ${getAvatarSVG(state.currentPlayer.emoji || '🚀', '#7c6ff7')}
              </div>
            </div>
          </div>

          <div class="lobby-emoji-picker" id="emoji-picker" style="margin-top: 10px;">
            <label class="lobby-label">Change Token</label>
            <div class="lobby-emoji-grid">
              ${renderTokenButtons()}
            </div>
          </div>
        </div>
      </div>

      <!-- Right action console (Join input) -->
      <div class="lobby-panel-3d action-console">
        <div class="panel-3d-inner">
          <div class="lobby-logo lobby-logo--small">
            <div class="lobby-logo-vector lobby-logo-vector--small">
              <svg viewBox="0 0 300 60" width="160" height="32">
                <text x="0" y="42" font-family="'Outfit', sans-serif" font-weight="950" font-size="34" fill="#ffffff" letter-spacing="2">MONOTRADE</text>
                <circle cx="265" cy="34" r="6" fill="#7c6ff7" />
              </svg>
            </div>
            <h1 class="lobby-title-3d lobby-title-3d--sm" style="margin-top: 10px;">JOIN A GAME</h1>
            <p class="lobby-subtitle">Enter the room code to play online</p>
          </div>

          <div class="lobby-input-group" style="margin: 24px auto; max-width: 320px;">
            <label class="lobby-label" for="room-code-input" style="text-align: center;">Room Code</label>
            <input
              type="text"
              id="room-code-input"
              class="lobby-input input-3d"
              placeholder="CODE"
              maxlength="6"
              autocomplete="off"
              style="text-transform:uppercase;letter-spacing:6px;text-align:center;font-family:'Courier New',monospace;font-size:1.6rem;font-weight:900;"
            />
          </div>

          ${errorMessage ? `<p class="lobby-error animate-shake">${escapeHTML(errorMessage)}</p>` : ''}
          ${connectionHint && !isSocketReady() ? `<p class="lobby-connection-hint">${escapeHTML(connectionHint)}</p>` : ''}

          <div class="lobby-actions-3d" style="margin-top: 10px;">
            <button class="btn-3d btn-3d-primary" id="btn-join-submit" type="button" ${pendingAction === 'join' ? 'disabled' : ''}>
              <span class="btn-3d-front">${pendingAction === 'join' ? 'Joining…' : 'Join Room ➔'}</span>
              <span class="btn-3d-depth"></span>
            </button>

            <button class="btn-3d btn-3d-secondary" id="btn-back-cancel" type="button">
              <span class="btn-3d-front">Cancel</span>
              <span class="btn-3d-depth"></span>
            </button>
          </div>
        </div>
      </div>
    </div>`;
}

/* ── State 3: Waiting room ────────────────────────────────────── */
function buildWaitingState() {
  const inviteUrl = `${location.origin}/#lobby/${state.roomCode}`;
  const isHost = state.currentPlayer.isHost;
  const canStart = isHost && (state.players.length >= 2 || state.lobbySettings.soloMode);

  let startBtnText = '🚀 Start Game';
  if (isHost && state.players.length < 2 && state.lobbySettings.soloMode) {
    startBtnText = '🚀 Start Solo Play';
  } else if (isHost && state.players.length < 2) {
    startBtnText = `⏳ Need 2+ players (${state.players.length}/2)`;
  }

  return `
    <div class="lobby-dashboard lobby-dashboard--waiting animate-fade-in" id="lobby-content">
      <!-- Left panel: Players Console -->
      <div class="lobby-panel-3d players-console" style="flex: 1.35;">
        <div class="panel-3d-inner">
          <div class="panel-header-3d">
            <span class="icon">📡</span> Room Control Console
          </div>

          <!-- Room transmission station (3D Code Box) -->
          <div class="room-station-3d">
            <div class="station-screen">
              <div class="station-signal animate-pulse">TRANSMITTING SIGNAL</div>
              <span class="lobby-room-code">${state.roomCode || '------'}</span>
            </div>
            <div class="station-actions">
              <button class="btn-3d btn-3d-small btn-3d-primary" id="btn-copy-code" data-copy="${state.roomCode}">
                <span class="btn-3d-front">
                  ${copyFeedback === 'code' ? '✓ Copied' : '📋 Copy Code'}
                </span>
                <span class="btn-3d-depth"></span>
              </button>
              
              <button class="btn-3d btn-3d-small btn-3d-secondary" id="btn-copy-link">
                <span class="btn-3d-front">
                  ${copyFeedback === 'link' ? '✓ Copied Link' : '🔗 Copy Link'}
                </span>
                <span class="btn-3d-depth"></span>
              </button>
            </div>
          </div>

          <!-- Player grid -->
          <div class="lobby-players">
            <h4 class="lobby-players-title" style="margin-bottom: 16px;">
              <span>👤 Connected Crew</span>
              <span class="badge badge-primary">${state.players.length}/5</span>
            </h4>
            <div class="lobby-players-list stagger-children" id="player-list">
              ${state.players.map((p, i) => {
                const player = normalizePlayer(p);
                const isOffline = player.connected === false;
                const isSelf = player.id === state.currentPlayer.id;
                const pcolor = player.color || PLAYER_COLORS[i] || PLAYER_COLORS[0];
                return `
                  <div class="lobby-player-card-3d ${isSelf ? 'is-self' : ''} ${isOffline ? 'is-offline' : ''}" style="--player-color: ${pcolor}; opacity: ${isOffline ? 0.55 : 1};">
                    <div class="player-card-3d-front">
                      <div class="lobby-player-avatar" style="background: ${pcolor}22; border-color: ${pcolor};">
                        ${getAvatarSVG(player.emoji, pcolor)}
                      </div>
                      <div class="lobby-player-info">
                        <span class="lobby-player-name">${escapeHTML(player.name)}</span>
                        ${isOffline ? '<span class="lobby-player-offline">(offline)</span>' : ''}
                        <div class="badge-row" style="display: flex; gap: 4px; margin-top: 4px;">
                          ${player.isHost ? '<span class="badge badge-warning">Host</span>' : ''}
                          ${isSelf ? '<span class="badge badge-success">You</span>' : ''}
                        </div>
                      </div>
                      ${isHost && !isSelf ? `
                        <button class="btn-kick" data-player-id="${player.id}" data-player-name="${escapeHTML(player.name)}" title="Kick Player" type="button">✕</button>
                      ` : ''}
                    </div>
                    <div class="player-card-3d-depth"></div>
                  </div>
                `;
              }).join('')}

              ${state.players.length < 5 ? `
                <div class="lobby-player-card-3d is-empty">
                  <div class="player-card-3d-front" style="padding: 10px 18px;">
                    <div class="lobby-player-avatar lobby-player-avatar--empty" style="width: 40px; height: 40px;">?</div>
                    <span class="text-muted" style="font-size:0.85rem; margin-left: 8px;">Waiting for player…</span>
                  </div>
                  <div class="player-card-3d-depth"></div>
                </div>` : ''}
            </div>
          </div>
        </div>
      </div>

      <!-- Right panel: Settings Console -->
      <div class="lobby-panel-3d settings-console" style="flex: 0.85;">
        <div class="panel-3d-inner">
          <div class="panel-header-3d">
            <span class="icon">⚙️</span> Settings Panel
          </div>

          <div class="lobby-admin-panel-3d">
            ${isHost ? `
              <div class="settings-grid-3d">
                <div class="setting-row-3d">
                  <label class="lobby-label">Starting Cash</label>
                  <select id="setting-starting-money" class="select-3d">
                    <option value="1000" ${state.lobbySettings.startingMoney == 1000 ? 'selected' : ''}>$1,000</option>
                    <option value="1500" ${state.lobbySettings.startingMoney == 1500 ? 'selected' : ''}>$1,500 (Default)</option>
                    <option value="2000" ${state.lobbySettings.startingMoney == 2000 ? 'selected' : ''}>$2,000</option>
                    <option value="2500" ${state.lobbySettings.startingMoney == 2500 ? 'selected' : ''}>$2,500</option>
                    <option value="5000" ${state.lobbySettings.startingMoney == 5000 ? 'selected' : ''}>$5,000</option>
                  </select>
                </div>
                <div class="setting-row-3d">
                  <label class="lobby-label">Turn Timer</label>
                  <select id="setting-turn-timer" class="select-3d">
                    <option value="30" ${state.lobbySettings.turnTimer == 30 ? 'selected' : ''}>30 Seconds</option>
                    <option value="60" ${state.lobbySettings.turnTimer == 60 ? 'selected' : ''}>60 Seconds</option>
                    <option value="90" ${state.lobbySettings.turnTimer == 90 ? 'selected' : ''}>90 Seconds (Default)</option>
                    <option value="120" ${state.lobbySettings.turnTimer == 120 ? 'selected' : ''}>2 Minutes</option>
                    <option value="99999" ${state.lobbySettings.turnTimer == 99999 ? 'selected' : ''}>Unlimited</option>
                  </select>
                </div>
                <div class="setting-row-3d toggle-row">
                  <label class="lobby-label" style="margin-bottom: 0;">Solo Testing Mode</label>
                  <div class="toggle-container-3d">
                    <input type="checkbox" id="setting-solo-mode" ${state.lobbySettings.soloMode ? 'checked' : ''} />
                    <label for="setting-solo-mode" class="toggle-switch-3d"></label>
                  </div>
                </div>
              </div>
            ` : `
              <div class="settings-list-3d">
                <div class="setting-item-3d">
                  <span class="label">Starting Cash</span>
                  <span class="value">$${state.lobbySettings.startingMoney}</span>
                </div>
                <div class="setting-item-3d">
                  <span class="label">Turn Timer</span>
                  <span class="value">${state.lobbySettings.turnTimer >= 3600 ? 'Unlimited' : state.lobbySettings.turnTimer + 's'}</span>
                </div>
                ${state.lobbySettings.soloMode ? `
                  <div class="setting-item-3d highlighted">
                    <span class="label">Solo Mode</span>
                    <span class="value">Active</span>
                  </div>
                ` : ''}
              </div>
            `}
          </div>

          <!-- Compact Emoji picker -->
          <div class="lobby-emoji-picker" id="emoji-picker" style="margin-top: 20px; width: 100%;">
            <label class="lobby-label" style="font-size:0.8rem; margin-bottom: 8px; display: block;">Your Token</label>
            <div class="lobby-emoji-grid lobby-emoji-grid--sm" style="justify-content: flex-start;">
              ${renderTokenButtons({ compact: true })}
            </div>
          </div>

          <!-- Actions -->
          <div class="console-actions-3d" style="margin-top: 20px;">
            ${isHost ? `
              <button class="btn-3d btn-3d-primary ${canStart ? 'btn-3d-pulse' : ''}" id="btn-start-game" ${!canStart ? 'disabled' : ''}>
                <span class="btn-3d-front">${startBtnText}</span>
                <span class="btn-3d-depth"></span>
              </button>
            ` : `
              <div class="lobby-waiting-indicator-3d">
                <div class="spinner-3d"></div>
                <span>Waiting for host…</span>
              </div>
            `}
            
            <button class="btn-3d btn-3d-danger" id="btn-leave-lobby">
              <span class="btn-3d-front">🚪 Leave Lobby</span>
              <span class="btn-3d-depth"></span>
            </button>
          </div>
        </div>
      </div>
    </div>`;
}

/* ================================================================
   EVENT BINDING
   ================================================================ */
function bindLobbyEvents() {
  // Emoji picker (delegated)
  document.querySelectorAll('.lobby-emoji-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;

      if (state.socket && state.roomCode && lobbyState === 'waiting') {
        btn.classList.add('is-pending');
        state.socket.emit('change-avatar', {
          roomCode: state.roomCode,
          playerId: state.currentPlayer.id,
          avatar: btn.dataset.emoji
        });
        return;
      }

      state.currentPlayer.emoji = btn.dataset.emoji;
      localStorage.setItem('monopoly_emoji', state.currentPlayer.emoji);
      // Refresh just the emoji grid active states
      document.querySelectorAll('.lobby-emoji-btn').forEach(b => {
        b.classList.toggle('lobby-emoji-btn--active', b.dataset.emoji === state.currentPlayer.emoji);
        b.setAttribute('aria-pressed', String(b.dataset.emoji === state.currentPlayer.emoji));
      });
      
      // Live preview update
      const preview = document.getElementById('current-token-preview');
      if (preview) {
        preview.innerHTML = getAvatarSVG(state.currentPlayer.emoji, '#7c6ff7');
      }
    });
  });

  // State-specific bindings
  switch (lobbyState) {
    case 'initial':
      bindInitialEvents();
      break;
    case 'join':
      bindJoinEvents();
      break;
    case 'waiting':
      bindWaitingEvents();
      break;
  }
}

function bindInitialEvents() {
  const nameInput = document.getElementById('username-input');
  const btnPlayPrimary = document.getElementById('btn-play-primary');
  const btnAllRooms = document.getElementById('btn-all-rooms');
  const btnCreatePrivate = document.getElementById('btn-create-private');

  if (nameInput) {
    nameInput.addEventListener('input', () => {
      state.currentPlayer.name = nameInput.value.trim();
      localStorage.setItem('monopoly_username', state.currentPlayer.name);
    });
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!validateName()) return;
        emitCreateRoom();
      }
    });
    nameInput.focus();
  }

  if (btnPlayPrimary) {
    btnPlayPrimary.addEventListener('click', () => {
      if (!validateName()) return;
      lobbyState = 'join';
      errorMessage = '';
      refreshCard();
    });
  }

  if (btnAllRooms) {
    btnAllRooms.addEventListener('click', () => {
      showError('Public matchmaking is coming soon! Create a private game or join with a room code.');
    });
  }

  if (btnCreatePrivate) {
    btnCreatePrivate.addEventListener('click', () => {
      if (!validateName()) return;
      emitCreateRoom();
    });
  }
}

function bindJoinEvents() {
  const nameInput = document.getElementById('username-input');
  const codeInput = document.getElementById('room-code-input');
  const btnJoin = document.getElementById('btn-join-submit');
  const btnBack = document.getElementById('btn-back');
  const btnBackCancel = document.getElementById('btn-back-cancel');

  if (nameInput) {
    nameInput.addEventListener('input', () => {
      state.currentPlayer.name = nameInput.value.trim();
      localStorage.setItem('monopoly_username', state.currentPlayer.name);
    });
  }

  if (codeInput) {
    if (state.roomCode) {
      codeInput.value = state.roomCode;
    }
    codeInput.addEventListener('input', () => {
      codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });
    codeInput.focus();

    // Enter key to submit
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') emitJoinRoom(codeInput.value.trim());
    });
  }

  if (btnJoin) {
    btnJoin.addEventListener('click', () => {
      const code = codeInput?.value.trim();
      if (!code) {
        showError('Please enter a room code');
        return;
      }
      emitJoinRoom(code);
    });
  }

  const goBack = () => {
    lobbyState = 'initial';
    errorMessage = '';
    state.roomCode = null;
    location.hash = '#lobby';
    refreshCard();
  };

  if (btnBack) btnBack.addEventListener('click', goBack);
  if (btnBackCancel) btnBackCancel.addEventListener('click', goBack);
}

function bindWaitingEvents() {
  const btnCopyCode = document.getElementById('btn-copy-code');
  const btnCopyLink = document.getElementById('btn-copy-link');
  const btnStart = document.getElementById('btn-start-game');

  if (btnCopyCode) {
    btnCopyCode.addEventListener('click', () => {
      copyToClipboard(state.roomCode, 'code');
    });
  }

  if (btnCopyLink) {
    btnCopyLink.addEventListener('click', () => {
      const url = `${location.origin}/#lobby/${state.roomCode}`;
      copyToClipboard(url, 'link');
    });
  }

  if (btnStart) {
    btnStart.addEventListener('click', () => {
      if (state.socket) {
        state.socket.emit('start-game', {
          roomCode: state.roomCode,
          settings: state.lobbySettings
        });
      }
    });
  }

  // Bind settings controls if host
  if (state.currentPlayer.isHost) {
    const startingMoneySelect = document.getElementById('setting-starting-money');
    const turnTimerSelect = document.getElementById('setting-turn-timer');
    const soloModeCheckbox = document.getElementById('setting-solo-mode');

    const onSettingChange = () => {
      state.lobbySettings.startingMoney = Number(startingMoneySelect?.value || 1500);
      state.lobbySettings.turnTimer = Number(turnTimerSelect?.value || 90);
      state.lobbySettings.soloMode = soloModeCheckbox?.checked || false;

      // Emit to server to sync with other players in lobby
      if (state.socket) {
        state.socket.emit('update-lobby-settings', {
          roomCode: state.roomCode,
          settings: state.lobbySettings
        });
      }

      // Refresh start button state and layout
      refreshCard();
    };

    startingMoneySelect?.addEventListener('change', onSettingChange);
    turnTimerSelect?.addEventListener('change', onSettingChange);
    soloModeCheckbox?.addEventListener('change', onSettingChange);

    // Bind kick buttons
    document.querySelectorAll('.btn-kick').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const pId = btn.dataset.playerId;
        const pName = btn.dataset.playerName;
        if (confirm(`Are you sure you want to kick ${pName}?`)) {
          if (state.socket) {
            state.socket.emit('kick-player', { roomCode: state.roomCode, playerId: pId });
          }
        }
      });
    });
  }

  const btnLeaveLobby = document.getElementById('btn-leave-lobby');
  if (btnLeaveLobby) {
    btnLeaveLobby.addEventListener('click', () => {
      clearReconnectToken(state.roomCode);
      if (state.socket) {
        state.socket.disconnect();
        state.socket.connect();
      }
      state.roomCode = null;
      state.players = [];
      state.currentPlayer.isHost = false;
      lobbyState = 'initial';
      location.hash = '#lobby';
      refreshCard();
    });
  }
}

/* ── Interactive 2.5D tilt effect ────────────────────────────────── */
export function initTiltEffect() {
  const page = document.getElementById('lobby-page');
  if (!page) return;

  const handleMouseMove = (e) => {
    const panels = page.querySelectorAll('.lobby-panel-3d');
    const { clientX, clientY } = e;
    const { innerWidth, innerHeight } = window;
    
    const xOffset = clientX - innerWidth / 2;
    const yOffset = clientY - innerHeight / 2;
    
    // Subtle tilt angle
    const rx = -(yOffset / innerHeight) * 12;
    const ry = (xOffset / innerWidth) * 12;
    
    panels.forEach(panel => {
      panel.style.setProperty('--rx', `${rx}deg`);
      panel.style.setProperty('--ry', `${ry}deg`);
    });
  };

  const handleMouseLeave = () => {
    const panels = page.querySelectorAll('.lobby-panel-3d');
    panels.forEach(panel => {
      panel.style.setProperty('--rx', `0deg`);
      panel.style.setProperty('--ry', `0deg`);
    });
  };

  // Clean old ones to avoid duplicates
  if (page._tiltMouseMove) {
    page.removeEventListener('mousemove', page._tiltMouseMove);
  }
  if (page._tiltMouseLeave) {
    page.removeEventListener('mouseleave', page._tiltMouseLeave);
  }

  page.addEventListener('mousemove', handleMouseMove);
  page.addEventListener('mouseleave', handleMouseLeave);
  
  page._tiltMouseMove = handleMouseMove;
  page._tiltMouseLeave = handleMouseLeave;
}

/* ================================================================
   SOCKET LISTENERS
   ================================================================ */
let socketListenersAttached = false;

function setupSocketListeners() {
  if (!state.socket) {
    // Socket still booting — retry shortly so login/create never silently fails
    setTimeout(() => {
      if (!socketListenersAttached) setupSocketListeners();
    }, 200);
    return;
  }
  if (socketListenersAttached) return;
  socketListenersAttached = true;

  state.socket.on('connect', handleSocketConnect);
  state.socket.on('disconnect', handleSocketDisconnect);
  state.socket.on('room-created', handleRoomCreated);
  state.socket.on('room-joined', handlePlayerJoined);
  state.socket.on('player-joined', handlePlayerJoined);
  state.socket.on('player-left', handlePlayerLeft);
  state.socket.on('room-error', handleRoomError);
  state.socket.on('error', handleRoomError);
  state.socket.on('game-started', handleGameStarted);
  state.socket.on('player-status-changed', handlePlayerStatusChanged);
  state.socket.on('avatar-change-rejected', handleAvatarChangeRejected);
  state.socket.on('kicked', handleKicked);
  state.socket.on('lobby-settings-updated', handleLobbySettingsUpdated);
  state.socket.on('host-transferred', handleHostTransferred);
}

function removeSocketListeners() {
  if (!state.socket) {
    socketListenersAttached = false;
    return;
  }
  socketListenersAttached = false;

  state.socket.off('connect', handleSocketConnect);
  state.socket.off('disconnect', handleSocketDisconnect);
  state.socket.off('room-created', handleRoomCreated);
  state.socket.off('room-joined', handlePlayerJoined);
  state.socket.off('player-joined', handlePlayerJoined);
  state.socket.off('player-left', handlePlayerLeft);
  state.socket.off('room-error', handleRoomError);
  state.socket.off('error', handleRoomError);
  state.socket.off('game-started', handleGameStarted);
  state.socket.off('player-status-changed', handlePlayerStatusChanged);
  state.socket.off('avatar-change-rejected', handleAvatarChangeRejected);
  state.socket.off('kicked', handleKicked);
  state.socket.off('lobby-settings-updated', handleLobbySettingsUpdated);
  state.socket.off('host-transferred', handleHostTransferred);
}

function handleSocketConnect() {
  connectionHint = '';
  // Re-join waiting room after a network drop so lobby login stays durable
  if (lobbyState === 'waiting' && state.roomCode) {
    emitJoinRoom(state.roomCode, { silent: true });
  }
  refreshCard();
}

function handleSocketDisconnect() {
  connectionHint = 'Disconnected — reconnecting…';
  if (lobbyState === 'initial' || lobbyState === 'join' || lobbyState === 'waiting') {
    refreshCard();
  }
}

function handleRoomCreated(data) {
  pendingAction = null;
  state.roomCode = data.roomCode;
  saveReconnectToken(data.roomCode, data.reconnectToken);
  state.currentPlayer.isHost = true;
  state.currentPlayer.id = data.player?.id || state.currentPlayer.id;
  state.currentPlayer.color = data.player?.color || PLAYER_COLORS[0];
  state.currentPlayer.emoji = data.player?.avatar || state.currentPlayer.emoji;
  state.players = normalizePlayers(data.players || [{
    id: state.currentPlayer.id,
    name: state.currentPlayer.name,
    emoji: state.currentPlayer.emoji,
    isHost: true,
    connected: true
  }]);
  lobbyState = 'waiting';
  errorMessage = '';
  connectionHint = '';

  localStorage.setItem('monopoly_username', state.currentPlayer.name);
  localStorage.setItem('monopoly_emoji', state.currentPlayer.emoji);

  location.hash = `#lobby/${data.roomCode}`;
}

function handlePlayerJoined(data) {
  pendingAction = null;
  if (data.roomCode && data.reconnectToken) {
    saveReconnectToken(data.roomCode, data.reconnectToken);
  }
  state.players = normalizePlayers(data.players || state.players);
  
  // Update host status if we are in the players list
  const me = state.players.find(p => p.id === state.currentPlayer.id);
  if (me) {
    state.currentPlayer.isHost = !!me.isHost;
    state.currentPlayer.color = me.color;
    if (me.name) state.currentPlayer.name = me.name;
    if (me.emoji) state.currentPlayer.emoji = me.emoji;
  }

  // If this is the joining player, update state
  if (data.roomCode) {
    state.roomCode = data.roomCode;
  }
  if (lobbyState === 'join' || lobbyState === 'initial') {
    lobbyState = 'waiting';
  }
  errorMessage = '';
  connectionHint = '';

  localStorage.setItem('monopoly_username', state.currentPlayer.name);
  localStorage.setItem('monopoly_emoji', state.currentPlayer.emoji);

  // Active game already started — jump straight into the board
  if (data.gameState) {
    state.gameStarted = true;
    navigate(`game/${state.roomCode}`);
    return;
  }

  if (state.roomCode && location.hash !== `#lobby/${state.roomCode}`) {
    location.hash = `#lobby/${state.roomCode}`;
  } else {
    refreshCard();
  }
}

function handlePlayerLeft(data) {
  state.players = normalizePlayers(data.players || state.players.filter(p => p.id !== data.playerId));
  
  // Update host status if it got transferred to us
  const me = state.players.find(p => p.id === state.currentPlayer.id);
  if (me && me.isHost) {
    state.currentPlayer.isHost = true;
  }

  refreshCard();
}

function handlePlayerStatusChanged(data) {
  state.players = normalizePlayers(data.players || state.players);
  const me = state.players.find(p => p.id === state.currentPlayer.id);
  if (me) {
    state.currentPlayer.isHost = !!me.isHost;
    state.currentPlayer.color = me.color;
    state.currentPlayer.emoji = me.avatar || me.emoji;
    localStorage.setItem('monopoly_emoji', state.currentPlayer.emoji);
  }
  refreshCard();
}

function handleAvatarChangeRejected(data) {
  state.players = normalizePlayers(data.players || state.players);
  const me = state.players.find(player => player.id === state.currentPlayer.id);
  if (me) state.currentPlayer.emoji = me.avatar || me.emoji;
  showError(data?.message || 'That token is no longer available.');
}

function handleRoomError(data) {
  pendingAction = null;
  const msg = data?.message || data?.error || 'Something went wrong';
  // Failed auto-join from invite should not leave an empty waiting room
  if (lobbyState === 'waiting' && state.players.length === 0) {
    lobbyState = 'join';
  }
  showError(msg);
}

function handleGameStarted(data) {
  if (data?.roomCode && data?.reconnectToken) {
    saveReconnectToken(data.roomCode, data.reconnectToken);
  }
  state.gameStarted = true;
  navigate(`game/${state.roomCode || data?.roomCode}`);
}

function handleKicked(data) {
  alert(data.message || 'You have been kicked by the host.');
  clearReconnectToken(state.roomCode);
  
  state.roomCode = null;
  state.players = [];
  state.currentPlayer.isHost = false;
  lobbyState = 'initial';
  pendingAction = null;
  
  location.hash = '#lobby';
  refreshCard();
}

function handleLobbySettingsUpdated(data) {
  if (data.settings) {
    state.lobbySettings = data.settings;
    refreshCard();
  }
}

function handleHostTransferred(data) {
  state.players = normalizePlayers(data.players || state.players);
  const me = state.players.find(p => p.id === state.currentPlayer.id);
  state.currentPlayer.isHost = !!me?.isHost;
  if (data.newHostId === state.currentPlayer.id) {
    errorMessage = 'Host left. You are now the host.';
  }
  refreshCard();
}

/* ================================================================
   ACTIONS
   ================================================================ */
async function emitCreateRoom() {
  if (!validateName()) return;
  if (pendingAction) return;
  pendingAction = 'create';
  errorMessage = '';
  refreshCard();

  try {
    await waitForSocket();
    state.socket.emit('create-room', {
      // Send both naming styles so older/newer server handlers always work
      playerName: state.currentPlayer.name,
      username: state.currentPlayer.name,
      playerEmoji: state.currentPlayer.emoji,
      avatar: state.currentPlayer.emoji,
      playerId: state.currentPlayer.id,
      settings: { ...(state.lobbySettings || {}), privateRoom: true }
    });
  } catch (err) {
    pendingAction = null;
    showError(err.message || 'Not connected to server');
  }
}

async function emitJoinRoom(code, options = {}) {
  const silent = !!options.silent;
  if (silent) {
    if (!state.currentPlayer.name) return;
  } else if (!validateName()) {
    return;
  }
  const cleanCode = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (!cleanCode) {
    if (!silent) showError('Please enter a room code');
    return;
  }

  if (!silent) {
    if (pendingAction) return;
    pendingAction = 'join';
    errorMessage = '';
    refreshCard();
  }

  try {
    await waitForSocket();
    state.roomCode = cleanCode;
    joinTargetCode = cleanCode;
    state.socket.emit('join-room', {
      roomCode: cleanCode,
      code: cleanCode,
      playerName: state.currentPlayer.name,
      username: state.currentPlayer.name,
      playerEmoji: state.currentPlayer.emoji,
      avatar: state.currentPlayer.emoji,
      playerId: state.currentPlayer.id,
      reconnectToken: getReconnectToken(cleanCode)
    });
  } catch (err) {
    pendingAction = null;
    if (!silent) showError(err.message || 'Not connected to server');
  }
}

/* ================================================================
   HELPERS
   ================================================================ */
function refreshCard() {
  const card = document.getElementById('lobby-card');
  if (card) {
    const isWaiting = lobbyState === 'waiting';
    card.className = isWaiting ? 'lobby-card glass-card lobby-card--waiting animate-scale-in' : 'lobby-card lobby-card--initial animate-scale-in';
    card.innerHTML = buildStateContent();
    bindLobbyEvents();
    initTiltEffect();
  }
}

function validateName() {
  const nameInput = document.getElementById('username-input');
  if (nameInput) {
    state.currentPlayer.name = nameInput.value.trim();
    localStorage.setItem('monopoly_username', state.currentPlayer.name);
  }
  const name = state.currentPlayer.name;
  if (!name || name.length < 1) {
    showError('Please enter your name');
    return false;
  }
  if (name.length > 15) {
    showError('Name must be 15 characters or less');
    return false;
  }
  return true;
}

function showError(msg) {
  errorMessage = msg;
  refreshCard();
  // Auto clear after 4s
  setTimeout(() => {
    if (errorMessage === msg) {
      errorMessage = '';
      const errEl = document.querySelector('.lobby-error');
      if (errEl) errEl.remove();
    }
  }, 4000);
}

function copyToClipboard(text, type) {
  navigator.clipboard.writeText(text).then(() => {
    copyFeedback = type;
    refreshCard();
    if (copyTimeout) clearTimeout(copyTimeout);
    copyTimeout = setTimeout(() => {
      copyFeedback = '';
      refreshCard();
    }, 2000);
  }).catch(() => {
    // Fallback
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    copyFeedback = type;
    refreshCard();
    if (copyTimeout) clearTimeout(copyTimeout);
    copyTimeout = setTimeout(() => {
      copyFeedback = '';
      refreshCard();
    }, 2000);
  });
}

function escapeHTML(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}
