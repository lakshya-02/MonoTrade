/**
 * lobby.js — Landing page & waiting room
 *
 * States:
 *   1. initial   – title + username + Create/Join buttons
 *   2. join      – room code input + Join button
 *   3. public    – browse open games
 *   4. waiting   – room info, player list, Start Game (host)
 */

import { clearReconnectToken, getReconnectToken, saveReconnectToken, state, navigate, leaveWaitingRoom } from '../main.js';
import { PLAYER_COLORS, PLAYER_AVATARS as AVATARS, getTokenSvg, getTokenType } from '../utils/playerIdentity.js';
import { createBoard, destroyBoard } from '../components/board.js';
import { createDiceRow } from '../components/dice.js';
import { createChat, addChatMessage, toggleChat, updateChatRecipients } from '../components/chat.js';
import { SoundManager } from '../audio/soundManager.js';

export function getAvatarSVG(avatar, color) {
  return getTokenSvg(avatar, color, { label: 'Player token' });
}

let isPublic = false;
let publicStart = null;
let lobbyTimer;

/* ── Internal lobby state ─────────────────────────────────────── */
let lobbyState = 'initial';
let errorMessage = '';
let copyFeedback = '';
let copyTimeout = null;
let connectionHint = '';
let pendingAction = null;
let joinTargetCode = '';
let rosterNotice = '';
let rosterNoticeRoom = '';
let leavingWaiting = false;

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
    const tokenName = getTokenType(avatar);
    return `
      <button class="lobby-emoji-btn"
              data-emoji="${avatar}"
              data-token-name="${tokenName}"
              type="button"
              aria-label="${tokenName}${unavailable ? ', already taken' : ''}"
              aria-pressed="${selected}"
              title="${tokenName}${unavailable ? ' (taken)' : ''}"
              ${unavailable ? 'disabled' : ''}
              ${compact ? 'data-compact' : ''}>
        ${getAvatarSVG(avatar, PLAYER_COLORS[index])}
        <span class="token-choice-label">${tokenName}</span>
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
  if (!state.lobbySettings || !roomCodeParam) {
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

    if (state.roomCode === code && lobbyState === 'waiting' && state.players.length > 0 && !state.gameStarted) {
      setupPage();
      return;
    }

    if (state.gameStarted && state.roomCode === code) {
      navigate('game/' + code);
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
    if (lobbyState === 'waiting' || state.gameStarted || state.roomCode && state.players.length) {
      state.players = [];
      state.roomCode = null;
      state.currentPlayer.isHost = false;
      state.socket?.disconnect().connect();
    }
    state.roomCode = null;
    state.players = [];
    state.currentPlayer.isHost = false;
    lobbyState = 'initial';
    state.gameStarted = false;
    isPublic = false;
    publicStart = null;
    pendingAction = null;
    joinTargetCode = '';
    rosterNotice = '';
    rosterNoticeRoom = '';
    errorMessage = '';
  }
  setupPage();
}

let sceneCleanup;
let sceneSync;
const wideRoom = matchMedia('(min-width: 610px)');
export function destroyLobby() {
  removeTable();
  sceneCleanup?.();
  sceneCleanup = null;
  removeSocketListeners();
  clearInterval(lobbyTimer);
  clearTimeout(copyTimeout);
  copyFeedback = '';
}

function buildLobbyHTML() {
  return `<main class="lobby-page" id="lobby-page">
    <video class="lobby-scene" muted loop playsinline disablepictureinpicture aria-hidden="true" preload="none"></video>
    <header class="lobby-tools">
      <button id="btn-how"><b>?</b> How to play</button>
      <button id="btn-sound" aria-label="Sound" aria-pressed="${!SoundManager.isMuted()}"></button>
    </header>
    <div class="lobby-stage">
      <div class="lobby-intro">
        <h1 class="lobby-title"><img src="/monotrade.svg" alt="" width="64" height="64">Mono<span>Trade</span></h1>
        <div class="lobby-home-intro">
          <p class="lobby-headline">Own the board.</p>
          <p class="lobby-tagline"><span class="lobby-night-kicker">Game night</span><span>A property-trading game for 2–5 players.</span></p>
          <p class="lobby-intro-detail">Buy cities, collect rent and make deals with your friends.</p>
          <img class="lobby-intro-art" src="/islands.svg#still" alt="" width="1440" height="820">
        </div>
      </div>
      <section id="lobby-card" class="lobby-card"></section><span id="room-join-announcer" class="sr-only" role="status" aria-live="polite"></span>
    </div>
    <dialog id="how" class="rules-guide" aria-labelledby="how-title">
      <header class="rules-guide-header"><span>Player guide</span><h2 id="how-title">Rules &amp; instructions</h2><p>Buy properties, collect rent and be the last player standing.</p></header>
      <div class="rules-guide-facts"><span><strong>$1,500</strong> default cash</span><span><strong>2–5</strong> players</span><span><strong>5 sec</strong> default bid</span></div>
      <ol class="rules-steps">
        <li class="rules-step"><span aria-hidden="true">01</span><div><strong>Roll &amp; move</strong><p>Roll the dice, follow the board and collect $200 when passing GO. Doubles give you another roll unless you go to jail. New rooms draw a tax bill on tax tiles and automatically end a ready turn after 15 seconds.</p></div></li>
        <li class="rules-step"><span aria-hidden="true">02</span><div><strong>Buy or auction</strong><p>Buy available properties or pass to auction. A valid bid resets the timer within the hard auction limit.</p></div></li>
        <li class="rules-step"><span aria-hidden="true">03</span><div><strong>Collect rent</strong><p>Earn rent when other players land on your properties. Select any board tile to inspect its deed and rent ladder.</p></div></li>
        <li class="rules-step"><span aria-hidden="true">04</span><div><strong>Trade &amp; build</strong><p>Use the trade panel to offer cash and properties. Complete a color group, then build evenly for higher rent.</p></div></li>
        <li class="rules-step"><span aria-hidden="true">05</span><div><strong>Jail &amp; cards</strong><p>Chance and Chest can change your turn. Leave jail by rolling doubles, paying the fee, or using a Get Out of Jail Free card.</p></div></li>
        <li class="rules-step"><span aria-hidden="true">06</span><div><strong>Stay solvent</strong><p>Sell buildings or mortgage eligible properties to raise cash. Mortgaged properties do not earn rent. The last player standing wins.</p></div></li>
      </ol>
      <form method="dialog"><button class="primary">Got it</button></form>
    </dialog>
  </main>`;
}

function setupPage() {
  sceneCleanup?.();
  document.getElementById('app').innerHTML = buildLobbyHTML();
  const howButton = document.getElementById('btn-how');
  const howDialog = document.getElementById('how');
  howButton.onclick = () => howDialog.showModal();
  howDialog.addEventListener('close', () => howButton.focus({ preventScroll: true }));
  const video = document.querySelector('.lobby-scene');
  // Mobile and desktop use different, aspect-correct silent edits. Assign a
  // source only when motion is wanted and the home scene is actually visible.
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const portraitScene = matchMedia('(max-width: 760px) and (orientation: portrait)');
  const connection = navigator.connection;
  const canPlayScene = () => motion.matches && lobbyState === 'initial'
    && !document.hidden && !connection?.saveData;
  video.muted = video.defaultMuted = true;
  const syncScene = () => {
    if (!canPlayScene()) {
      video.pause();
      video.classList.remove('ready');
      return;
    }
    const path = portraitScene.matches ? '/lobby-portrait.mp4?v=2' : '/lobby.mp4?v=2';
    if (video.getAttribute('src') !== path) {
      video.classList.remove('ready');
      video.src = path;
    }
    video.play().catch(() => { if (video.paused) video.classList.remove('ready'); });
  };
  video.onplaying = () => { if (canPlayScene() && !video.paused) video.classList.add('ready'); };
  video.onerror = () => video.classList.remove('ready');
  // Low-power and some Safari configurations can deny muted autoplay.
  // Keep the matching still until a trusted interaction lets us retry.
  const retryScene = event => { if (event.isTrusted && video.paused && canPlayScene()) syncScene(); };
  const lobbyPage = document.querySelector('.lobby-page');
  lobbyPage.addEventListener('click', retryScene, true);
  document.addEventListener('visibilitychange', syncScene);
  sceneSync = syncScene;
  motion.onchange = portraitScene.onchange = syncScene;
  connection?.addEventListener?.('change', syncScene);
  desktopTable.onchange = () => { if (lobbyState === 'waiting') refreshCard(); };
  wideRoom.onchange = () => {
    const settings = document.getElementById('room-settings');
    if (settings && !settings.contains(document.activeElement)) settings.open = wideRoom.matches;
  };
  sceneCleanup = () => { motion.onchange = portraitScene.onchange = wideRoom.onchange = desktopTable.onchange = null; document.removeEventListener('visibilitychange', syncScene); lobbyPage.removeEventListener('click', retryScene, true); connection?.removeEventListener?.('change', syncScene); sceneSync = null; video.onplaying = video.onerror = null; video.pause(); video.removeAttribute('src'); video.load(); };
  syncScene();
  const sound = document.getElementById('btn-sound');
  const updateSound = () => {
    const muted = SoundManager.isMuted();
    sound.setAttribute('aria-pressed', String(!muted));
    sound.title = muted ? 'Turn sound on' : 'Mute sound';
    sound.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M3 9h4l5-5v16l-5-5H3z"/><path d="${muted ? 'm16 10 5 5m-5 0 5-5' : 'M16 8q4 4 0 8M19 5q7 7 0 14'}"/></svg>`;
  };
  updateSound();
  document.querySelector('.lobby-page').addEventListener('click', SoundManager.onButtonClick, true);
  sound.onclick = () => {
    SoundManager.toggleMute();
    updateSound();
    SoundManager.playButtonClick();
  };
  refreshCard();
}

function buildStateContent() {
  const status = `<div role="status" class="lobby-status">${escapeHTML(connectionHint || (pendingAction ? 'Connecting…' : ''))}</div>
    ${errorMessage ? `<div role="alert" class="lobby-error">${escapeHTML(errorMessage)}</div>` : ''}`;
  if (lobbyState === 'waiting') return status + buildWaitingState();
  const home = lobbyState === 'initial';
  const browse = lobbyState === 'public';
  return `${home ? `<h2 class="lobby-home-heading">Take a seat</h2>` : `<div class="lobby-row"><button id="btn-back" aria-label="Back">←</button>
    <h2>${browse ? 'Public rooms' : 'Private room'}</h2></div>`}
    <label for="username-input">Your name</label>
    <input id="username-input" maxlength="15" placeholder="Enter a nickname" name="nickname" autocomplete="off" value="${escapeHTML(state.currentPlayer.name)}">
    ${browse ? '' : `<fieldset><legend>Choose your game piece</legend>
      <div class="token-options">${renderTokenButtons()}</div></fieldset>`}
    ${status}
    ${home ? `<div class="lobby-mode-grid" aria-label="Choose how to play">
      <button class="primary room-browser lobby-mode-card mode-public" id="btn-public-rooms" aria-label="Public Rooms"><span class="mode-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4a15 15 0 0 1 0 16M12 4a15 15 0 0 0 0 16"/></svg></span><span><strong>Public Room</strong><small>Find an open table</small></span><span class="mode-arrow" aria-hidden="true">&rarr;</span></button>
      <button class="lobby-mode-card mode-private" id="btn-private-rooms" aria-label="Private Room"><span class="mode-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></span><span><strong>Private Room</strong><small>Create or join with a code</small></span><span class="mode-arrow" aria-hidden="true">&rarr;</span></button>
      <button class="lobby-mode-card mode-practice" id="btn-practice" aria-label="Practice vs Pip"><span class="mode-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="7" width="14" height="12" rx="3"/><path d="M12 3v4M3 11h2M19 11h2M9 12v1M15 12v1M9 16h6"/></svg></span><span><strong>Practice vs Pip</strong><small>Play against the bot</small></span><span class="mode-arrow" aria-hidden="true">&rarr;</span></button>
    </div>` :
      browse ? `<p class="room-menu-note">Public tables start automatically 15 seconds after a second player joins.</p>
        <small>Standard rules · $1,500 · 90 sec per turn</small>
        <div id="public-list" class="room-menu-list" aria-live="polite">Finding rooms…</div>
        <button id="btn-create-public" class="primary">Create Public Room</button>` :
        `<div class="private-room-actions">
        <button id="btn-create-private" class="primary">Create Private Room</button>
        <div class="lobby-divider">Or join a friend</div>
        <label for="room-code-input">Room code</label>
        <input id="room-code-input" maxlength="6" autocomplete="off" placeholder="ABC123" value="${escapeHTML(joinTargetCode)}">
        <button id="btn-join-submit">Join Room</button></div>`}
  `;
}

function buildWaitingState() {
  const host = state.currentPlayer.isHost && !isPublic;
  const alone = state.currentPlayer.isHost && state.players.length === 1;
  const expanded = document.getElementById('room-settings')?.open ?? (wideRoom.matches && !isPublic);
  const settings = state.lobbySettings;
  const openSeats = Math.max(0, (settings.maxPlayers || 5) - state.players.length);
  const options = (values, current, format) => values.map(n =>
    `<option value="${n}" ${n === current ? 'selected' : ''}>${format(n)}</option>`).join('');
  const timerLabel = n => n >= 3600 ? 'Unlimited' : n + ' sec';
  return `<div class="lobby-row room-invite">
      <div><button type="button" id="btn-leave-lobby" class="lobby-back-btn" aria-label="Back to lobby">← Back to lobby</button><h2>${isPublic ? 'Public' : 'Private'} room</h2>
        <strong class="lobby-room-code">${escapeHTML(state.roomCode)}</strong></div>
      <button id="btn-copy-code">${copyFeedback === 'code' ? 'Copied!' : 'Copy code'}</button>
      <button id="btn-copy-link">${copyFeedback === 'link' ? 'Copied!' : 'Invite link'}</button>
    </div>
    <div class="waiting-grid">
    <div class="room-roster">
    <h3 class="room-roster-heading">Players <small>${state.players.length} / ${settings.maxPlayers}</small><span class="open-seat-count">${openSeats ? `${openSeats} open ${openSeats === 1 ? 'seat' : 'seats'}` : 'Room full'}</span></h3>
      ${rosterNoticeRoom === state.roomCode && rosterNotice ? `<p class="room-join-notice">${escapeHTML(rosterNotice)}</p>` : ''}
    <div id="player-list">${state.players.map(p => `
      <div class="lobby-player-card-3d lobby-row">
        ${getAvatarSVG(p.avatar, p.color)}
        <strong>${escapeHTML(p.name)}${p.id === state.currentPlayer.id ? ' (you)' : ''}</strong>
        <small>${!p.connected ? 'Offline' : p.isHost && !isPublic ? 'Host' : 'Joined'}</small>
        ${host && !p.isHost ? `<button class="btn-kick" aria-label="Remove ${escapeHTML(p.name)}" data-player-id="${escapeHTML(p.id)}" data-player-name="${escapeHTML(p.name)}">×</button>` : ''}
      </div>`).join('')}</div>
    <fieldset><legend>Choose your game piece</legend><div class="token-options">${renderTokenButtons({compact:true})}</div></fieldset>
    </div>
    <div class="room-controls">
    ${host || alone ? `<details id="room-settings" ${expanded ? 'open' : ''}><summary>Room settings</summary>
    <div class="room-fields">
    ${alone ? `<label class="room-privacy">Room privacy
      <select id="setting-privacy"><option value="private" ${!isPublic ? 'selected' : ''}>Private · invite only</option><option value="public" ${isPublic ? 'selected' : ''}>Public · listed</option></select>
      <small>Public rooms use standard rules and start automatically 15 seconds after a second player joins.</small>
    </label>` : ''}
    <label>Player limit
      <select id="setting-capacity">${options([2,3,4,5].filter(n => n >= state.players.length), settings.maxPlayers, n => n + ' players')}</select>
    </label>
    ${host ? `
      <label>Starting cash<select id="setting-starting-money">${options([1000,1500,2000,2500,5000], settings.startingMoney, n => '$' + n)}</select></label>
      <label>Turn timer<select id="setting-turn-timer">${options([30,60,90,120,99999], settings.turnTimer, timerLabel)}</select></label>
      <label>Auction timer<select id="setting-auction" aria-describedby="bid-note">${options(settings.endTurnRuleVersion === 1 ? [4,5] : [5,6,10,15], settings.auctionSeconds, timerLabel)}</select></label>
      <small id="bid-note">Valid bids reset the countdown, within the 15-second auction limit. ${settings.endTurnRuleVersion === 1 ? 'Once actions are complete, the turn ends automatically in 15 seconds.' : ''}</small>` : ''}
    </div></details>` : ''}
    ${host && alone ? `<label class="solo" for="setting-solo-mode"><input type="checkbox" id="setting-solo-mode" ${settings.soloMode ? 'checked' : ''}> Solo practice</label>` : ''}
    ${host ? '' : `<div class="rules-summary">Starting cash $${Number(settings.startingMoney)} · ${timerLabel(Number(settings.turnTimer))} per turn · ${settings.auctionSeconds}s per bid</div>`}
    </div></div>
    <div class="waiting-actions">
    ${host ? `<button class="primary" id="btn-start-game"></button>
    ${alone ? '<button id="btn-practice-bot">Practice vs Pip</button>' : ''}` :
    `<strong role="status" id="${isPublic ? 'public-countdown' : 'host-status'}">Waiting for host…</strong>`}
    </div>`;
}

function handleCountdown({ startsAt, serverTime }) {
  publicStart = startsAt ? performance.now() + startsAt - (serverTime ?? Date.now()) : null;
  updateCountdown();
}

function updateCountdown() {
  const el = document.getElementById('public-countdown');
  if (!el) return;
  el.dataset.active = String(Boolean(publicStart));
  const seconds = Math.max(0, Math.ceil((publicStart - performance.now()) / 1000));
  el.textContent = !publicStart ? 'Waiting for another player…' : seconds ? `Starting in ${seconds}s` : 'Starting…';
}

function listRooms() {
  const list = document.getElementById('public-list');
  if (!list || !isSocketReady()) return;
  state.socket.timeout(4000).emit('list-public-rooms', (err, rooms) => {
    if (!list.isConnected) return;
    if (err) {
      list.textContent = 'Could not load rooms. Retrying…';
      return;
    }
    const html = rooms.map(({code, count, capacity}) =>
      `<button data-room-code="${escapeHTML(code)}">Room ${escapeHTML(code)} <small>${count}/${capacity} players</small> Join →</button>`
    ).join('') || 'No open rooms yet. Start one below.';
    if (list.innerHTML !== html) list.innerHTML = html;
  });
}

function submitOnEnter(input, submit) {
  input.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    submit();
  };
}

function bindInitialEvents() {
  const input = document.getElementById('username-input');
  input.oninput = () => {
    state.currentPlayer.name = input.value.trim();
    localStorage.setItem('monopoly_username', state.currentPlayer.name);
  };
  const ensureGuestName = () => {
    if (!input.value.trim()) input.value = 'Guest' + Math.floor(1000 + Math.random() * 9000);
  };
  const openMenu = mode => {
    lobbyState = mode;
    joinTargetCode = '';
    errorMessage = '';
    refreshCard();
  };
  if (lobbyState === 'public') {
    document.getElementById('btn-back').onclick = () => openMenu('initial');
    document.getElementById('btn-create-public').onclick = () => {
      ensureGuestName();
      emitCreateRoom('public');
    };
    document.getElementById('public-list').onclick = e => {
      const room = e.target.closest('[data-room-code]');
      if (room) { ensureGuestName(); emitJoinRoom(room.dataset.roomCode); }
    };
    listRooms();
    lobbyTimer = setInterval(listRooms, 5000);
    return;
  }
  document.getElementById('btn-practice').onclick = () => {
    ensureGuestName();
    emitCreateRoom('practice');
  };
  document.getElementById('btn-private-rooms').onclick = () => openMenu('join');
  document.getElementById('btn-public-rooms').onclick = () => openMenu('public');
  submitOnEnter(input, () => openMenu('public'));
}


function bindJoinEvents() {
  const nameInput = document.getElementById('username-input');
  const codeInput = document.getElementById('room-code-input');
  const btnJoin = document.getElementById('btn-join-submit');
  const btnCreate = document.getElementById('btn-create-private');
  btnCreate?.addEventListener('click', () => emitCreateRoom('private'));
  const btnBack = document.getElementById('btn-back');


  if (nameInput) {
    nameInput.addEventListener('input', () => {
      state.currentPlayer.name = nameInput.value.trim();
      localStorage.setItem('monopoly_username', state.currentPlayer.name);
    });
  }

  if (codeInput) {

    const normalizeCode = () => {
      joinTargetCode = codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    };
    codeInput.addEventListener('input', e => { if (!e.isComposing) normalizeCode(); });
    codeInput.addEventListener('compositionend', normalizeCode);
    if (state.currentPlayer.name) codeInput.focus();
    else nameInput.focus();
    for (const field of [nameInput, codeInput]) submitOnEnter(field, () => btnJoin.click());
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
    document.getElementById('btn-practice-bot')?.addEventListener('click', () => {
      if (isSocketReady()) state.socket.emit('start-game', { practiceOpponent: true });
    });
    btnStart.addEventListener('click', () => {
      if (state.socket) {
        state.socket.emit('start-game', { roomCode: state.roomCode });
      }
    });
  }

  // Bind settings controls if host
  if (state.currentPlayer.isHost) {
    const privacy = document.getElementById('setting-privacy');
    const capacity = document.getElementById('setting-capacity');
    const auction = document.getElementById('setting-auction');
    const startingMoneySelect = document.getElementById('setting-starting-money');
    const turnTimerSelect = document.getElementById('setting-turn-timer');
    const soloModeCheckbox = document.getElementById('setting-solo-mode');

    const onSettingChange = () => {
      state.lobbySettings.privateRoom = privacy?.value !== 'public';
      state.lobbySettings.maxPlayers = Number(capacity.value);
      state.lobbySettings.auctionSeconds = Number(auction?.value || 5);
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

      // Update just the start button without full re-render to avoid re-pop
      updateStartButton();
    };

    privacy?.addEventListener('change', onSettingChange);
    capacity?.addEventListener('change', onSettingChange);
    auction?.addEventListener('change', onSettingChange);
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
    btnLeaveLobby.addEventListener('click', async () => {
      if (leavingWaiting) return;
      leavingWaiting = true;
      btnLeaveLobby.disabled = true;
      const room = state.roomCode;
      const confirmed = await leaveWaitingRoom();
      if (confirmed) clearReconnectToken(room);
      // Clear local admission state before reconnecting, so any old room
      // packets cannot take this tab back into the room we just left.
      state.roomCode = null;
      state.players = [];
      state.lobbySettings = { startingMoney: 1500, turnTimer: 90, soloMode: false };
      state.gameStarted = false;
      isPublic = false;
      publicStart = null;
      state.currentPlayer.isHost = false;
      pendingAction = null;
      joinTargetCode = '';
      rosterNotice = '';
      rosterNoticeRoom = '';
      lobbyState = 'initial';
      errorMessage = '';
      if (!confirmed && state.socket) state.socket.disconnect().connect();
      history.replaceState(null, '', '#lobby');
      leavingWaiting = false;
      refreshCard();
    });
  }
}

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

  state.socket.on('public-countdown', handleCountdown);
  state.socket.on('connect', handleSocketConnect);
  state.socket.on('disconnect', handleSocketDisconnect);
  state.socket.on('room-created', handlePlayerJoined);
  state.socket.on('room-joined', handlePlayerJoined);
  state.socket.on('player-joined', handlePlayerFanout);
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

  state.socket.off('public-countdown', handleCountdown);
  state.socket.off('connect', handleSocketConnect);
  state.socket.off('disconnect', handleSocketDisconnect);
  state.socket.off('room-created', handlePlayerJoined);
  state.socket.off('room-joined', handlePlayerJoined);
  state.socket.off('player-joined', handlePlayerFanout);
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
  if (lobbyState === 'waiting' && state.roomCode && !pendingAction) {
    emitJoinRoom(state.roomCode, { silent: true });
  }
  refreshCard();
}

function handleSocketDisconnect() {
  connectionHint = 'Disconnected — reconnecting…';
  pendingAction = null;
  refreshCard();
}

function isWaitingRoomEvent(data) {
  return !leavingWaiting && !state.leavingWaiting && lobbyState === 'waiting' && !!state.roomCode
    && (!data?.roomCode || data.roomCode === state.roomCode);
}
function handlePlayerFanout(data) {
  if (!isWaitingRoomEvent(data)) return;
  if (!data?.players?.some(player => player.id === state.currentPlayer.id)) return;
  handlePlayerJoined(data);
}

function handlePlayerJoined(data) {
  // A delayed lobby broadcast or join reply cannot reopen a departed room.
  if (leavingWaiting || state.leavingWaiting || (!pendingAction && (!state.roomCode || lobbyState !== 'waiting'))) return;
  if (state.roomCode && data?.roomCode && data.roomCode !== state.roomCode) return;
  const priorRoom = state.roomCode;
  const priorIds = new Set(state.players.map(player => player.id));
  const practice = pendingAction === 'practice' && data.roomCode && data.visibility === 'private';
  if (data.roomCode) {
    if ('visibility' in data) isPublic = data.visibility === 'public';
    if ('startsAt' in data) handleCountdown(data);
    if (data.settings) state.lobbySettings = { startingMoney: 1500, turnTimer: 90, soloMode: false, ...data.settings };
  }
  pendingAction = null;
  if (data.roomCode && data.reconnectToken) {
    saveReconnectToken(data.roomCode, data.reconnectToken);
  }
  state.players = normalizePlayers(data.players || state.players);
  const room = data.roomCode || priorRoom;
  if (room !== rosterNoticeRoom) { rosterNoticeRoom = room; rosterNotice = ''; }
  if (priorRoom === room) {
    const joined = state.players.filter(player => player.id !== state.currentPlayer.id && !priorIds.has(player.id));
    if (joined.length) {
      rosterNotice = `${joined.map(player => player.name).join(', ')} joined the room`;
      const announcer = document.getElementById('room-join-announcer');
      if (announcer) announcer.textContent = rosterNotice;
    }
  }
  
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
  lobbyState = 'waiting';
  errorMessage = '';
  connectionHint = '';

  localStorage.setItem('monopoly_username', state.currentPlayer.name);
  localStorage.setItem('monopoly_emoji', state.currentPlayer.emoji);

  if (practice && me?.isHost) {
    state.socket.emit('start-game', { practiceOpponent: true });
    return;
  }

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
  if (!isWaitingRoomEvent(data)) return;
  const departed = state.players.find(p => p.id === data.playerId);
  state.players = normalizePlayers(data.players || state.players.filter(p => p.id !== data.playerId));
  if (departed) { rosterNoticeRoom = state.roomCode; rosterNotice = departed.name + ' left the room'; const announcer = document.getElementById('room-join-announcer'); if (announcer) announcer.textContent = rosterNotice; }
  
  // Update host status if it got transferred to us
  const me = state.players.find(p => p.id === state.currentPlayer.id);
  if (me && me.isHost) {
    state.currentPlayer.isHost = true;
  }

  refreshCard();
}

function handlePlayerStatusChanged(data) {
  if (!isWaitingRoomEvent(data)) return;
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
  if (!isWaitingRoomEvent(data)) return;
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
  if (leavingWaiting || state.leavingWaiting || !state.roomCode || data?.roomCode !== state.roomCode || lobbyState !== 'waiting') return;
  if (data?.roomCode && data?.reconnectToken) {
    saveReconnectToken(data.roomCode, data.reconnectToken);
  }
  state.gameStarted = true;
  navigate(`game/${state.roomCode || data?.roomCode}`);
}

function handleKicked(data) {
  if (!isWaitingRoomEvent(data)) return;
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
  if (!isWaitingRoomEvent(data)) return;
  if (data.settings) {
    isPublic = data.visibility === 'public';
    state.lobbySettings = data.settings;
    refreshCard();
  }
}

function handleHostTransferred(data) {
  if (!isWaitingRoomEvent(data)) return;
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
async function emitCreateRoom(mode) {
  if (!validateName()) return;
  if (pendingAction) return;
  // A previous failed invite is not membership in the room we are creating.
  if (lobbyState !== 'waiting') { state.roomCode = null; state.players = []; }
  pendingAction = mode;
  errorMessage = '';
  refreshCard();

  try {
    await waitForSocket();
    state.socket.emit('create-room', {
      visibility: mode === 'public' ? 'public' : 'private',
      // Send both naming styles so older/newer server handlers always work
      playerName: state.currentPlayer.name,
      username: state.currentPlayer.name,
      playerEmoji: state.currentPlayer.emoji,
      avatar: state.currentPlayer.emoji,
      playerId: state.currentPlayer.id,
      settings: state.lobbySettings || {}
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
const desktopTable = matchMedia('(min-width: 1101px) and (min-height: 590px)');

function roomMessage(data) {
  if (data.roomCode && data.roomCode !== state.roomCode) return;
  addChatMessage(data.username, data.color, data.message, data.isPrivate, data.fromPlayerId, data.toPlayerId, data);
}

function removeTable() {
  const table = document.querySelector('.room-table');
  if (!table) return;
  state.socket?.off('chat-message', roomMessage);
  table.remove();
  destroyBoard();
  document.body.classList.remove('game-active');
}

function renderTable(card) {
  if (lobbyState !== 'waiting' || !desktopTable.matches) return removeTable();
  let table = document.querySelector('.room-table');
  if (!table) {
    table = document.createElement('div');
    table.className = 'room-table';
    table.innerHTML = `<aside class="room-left"><div class="room-share"></div>
      <section class="left-chat-panel"><h2>Chat</h2></section></aside>
      <div class="game-board-area"></div>`;
    card.before(table);
    document.body.classList.add('game-active');
    createChat(table.querySelector('.left-chat-panel'));
    toggleChat(true);
    state.socket.on('chat-message', roomMessage);
  }
  updateChatRecipients(state.players, state.currentPlayer.id);
  table.querySelector('.room-share').replaceChildren(card.querySelector('.room-invite'));
  const area = table.querySelector('.game-board-area');
  area.replaceChildren();
  destroyBoard();
  const { boardEl, centerEl } = createBoard(area, { players: state.players, settings: state.lobbySettings });
  boardEl.querySelectorAll('.board-tile').forEach(tile => { tile.disabled = true; });
  centerEl.querySelector('.board-center-status').remove();
  const slot = centerEl.querySelector('.board-center-dice');
  slot.append(createDiceRow().row, card.querySelector('.waiting-actions > :first-child'));
  const feed = centerEl.querySelector('.board-center-event');
  for (const player of state.players.slice(-3).reverse()) {
    const line = document.createElement('div');
    line.textContent = player.name + (player.connected ? ' joined the room' : ' is offline');
    feed.append(line);
  }
}

function refreshCard() {
  const card = document.getElementById('lobby-card');
  if (!card) return;
  clearInterval(lobbyTimer);
  const active = card.contains(document.activeElement) ? document.activeElement : null;
  card.innerHTML = buildStateContent();
  renderTable(card);
  sceneSync?.();
  card.querySelectorAll('.lobby-emoji-btn').forEach(btn => {
    btn.onclick = () => {
      const avatar = btn.dataset.emoji;
      if (lobbyState === 'waiting') {
        if (isSocketReady()) state.socket.emit('change-avatar', { roomCode: state.roomCode, playerId: state.currentPlayer.id, avatar });
        return;
      }
      state.currentPlayer.emoji = avatar;
      localStorage.setItem('monopoly_emoji', avatar);
      card.querySelectorAll('.lobby-emoji-btn').forEach(b => {
        b.setAttribute('aria-pressed', String(b === btn));
      });
    };
  });
  if (lobbyState === 'waiting') {
    bindWaitingEvents();
    updateStartButton();
    if (isPublic) {
      updateCountdown();
      lobbyTimer = setInterval(updateCountdown, 500);
    }
  } else if (lobbyState === 'join') bindJoinEvents();
  else bindInitialEvents();
  if (pendingAction) card.querySelectorAll('button, input').forEach(el => el.disabled = true);
  if (active?.id) document.getElementById(active.id)?.focus({preventScroll: true});
  if (active?.dataset.emoji) card.querySelector('[aria-pressed="true"]')?.focus({preventScroll: true});
}

function updateStartButton() {
  const button = document.getElementById('btn-start-game');
  if (!button) return;
  const solo = state.players.filter(player => player.connected).length < 2;
  button.disabled = !isSocketReady() || (solo && !state.lobbySettings.soloMode);
  button.textContent = !solo ? 'Start Game' : state.lobbySettings.soloMode ? 'Start Solo Play' : 'Waiting for another player…';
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
  (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => {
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
  return String(str).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}
