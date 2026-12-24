// ─── Chat Component ─────────────────────────────────────────────────────────
// Inline embedded chat panel for the game sidebar.
// Replaces the old floating-widget approach with a clean, always-visible
// collapsible panel that integrates with the sidebar layout.
// ─────────────────────────────────────────────────────────────────────────────

import { getSocket, state as globalState } from '../main.js';
import { getPlayerAvatar, getPlayerColor, getTokenSvg, getTokenType } from '../utils/playerIdentity.js';

/* ── state ─────────────────────────────────────────────────────────────────── */
let chatExpanded = false;   // starts collapsed
let unreadCount  = 0;
let hasUnreadPrivate = false;
const MAX_MESSAGES = 120;

/* ── cached DOM refs ───────────────────────────────────────────────────────── */
let messageList  = null;
let inputField   = null;
let badgeEl      = null;
let bodyEl       = null;
let headerBtn    = null;
let chatStatus = null;
let pendingChat = null;
let pendingChatTimer = null;
let chatRoom = null;
let chatSeat = null;
let recipientField = null;
let rememberedRecipient = null;
let draftRevision = 0;
let deliverySocket = null;
let pickerEvents = null;
let closeEmojiPicker = null;
const uncertainAttempts = new Map();
const receivedChatIds = new Set();
const CHAT_RETRY_MS = 60000; // shorter than the server's 120s receipt lifetime
const MAX_CHAT_ATTEMPTS = 32;

/* ── style injection (idempotent) ──────────────────────────────────────────── */
function injectStyles() {
  if (document.getElementById('chat-embedded-styles')) return;
  const style = document.createElement('style');
  style.id = 'chat-embedded-styles';
  style.textContent = `
    /* ── Embedded Chat Wrapper ──────────────────────────────────── */
    .chat-embedded {
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      border-top: 1px solid var(--glass-border);
      font-family: 'Inter', 'Segoe UI', system-ui, sans-serif;
      background: var(--bg-secondary);
      min-height: 0;
    }

    /* ── Header / Toggle Bar ─────────────────────────────────────── */
    .chat-header-bar {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 14px;
      cursor: pointer;
      user-select: none;
      transition: background 0.2s ease;
      flex-shrink: 0;
    }
    .chat-header-bar:hover {
      background: var(--bg-card-hover);
    }

    .chat-header-icon {
      font-size: 15px;
      line-height: 1;
    }

    .chat-header-title {
      flex: 1;
      font-size: 12px;
      font-weight: 600;
      color: var(--text-secondary);
      letter-spacing: 0.05em;
      text-transform: uppercase;
    }

    .chat-unread-badge {
      min-width: 18px;
      height: 18px;
      border-radius: 9px;
      background: #9dbeb8;
      color: #102e38;
      font-size: 10px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0 5px;
      box-shadow: 0 2px 8px rgba(157, 190, 184, 0.15);
      opacity: 0;
      transform: scale(0);
      transition: opacity 0.2s ease, transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
      pointer-events: none;
    }
    .chat-unread-badge.visible {
      opacity: 1;
      transform: scale(1);
    }

    .chat-chevron {
      font-size: 10px;
      color: var(--text-muted);
      transition: transform 0.3s cubic-bezier(0.25, 1, 0.5, 1);
      line-height: 1;
    }
    .chat-embedded.expanded .chat-chevron {
      transform: rotate(180deg);
    }

    /* ── Live dot animation ─────────────────────────────────────── */
    .chat-live-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #9dbeb8;
      box-shadow: 0 0 6px rgba(157, 190, 184, 0.15);
      flex-shrink: 0;
      animation: chatLivePulse 2s ease-in-out infinite;
    }
    @keyframes chatLivePulse {
      0%, 100% { opacity: 1; }
      50%       { opacity: 0.35; }
    }

    /* ── Collapsible Body ────────────────────────────────────────── */
    .chat-body {
      display: flex;
      flex-direction: column;
      overflow: hidden;
      max-height: 0;
      transition: max-height 0.35s cubic-bezier(0.4, 0, 0.2, 1),
                  opacity 0.3s ease;
      opacity: 0;
    }
    .chat-embedded.expanded .chat-body {
      max-height: 300px;
      opacity: 1;
    }

    /* ── Message List ────────────────────────────────────────────── */
    .chat-message-list {
      flex: 1;
      overflow-y: auto;
      padding: 8px 12px;
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-height: 120px;
      max-height: 200px;
      scrollbar-width: thin;
      scrollbar-color: var(--glass-border) transparent;
    }
    .chat-message-list::-webkit-scrollbar { width: 3px; }
    .chat-message-list::-webkit-scrollbar-thumb {
      background: var(--glass-border);
      border-radius: 2px;
    }

    /* ── Single Message ──────────────────────────────────────────── */
    .chat-msg {
      padding: 6px 8px;
      border-radius: 8px;
      transition: background 0.15s ease;
      animation: chatMsgIn 0.22s ease;
    }
    .chat-msg:hover { background: var(--bg-card-hover); }
    @keyframes chatMsgIn {
      from { opacity: 0; transform: translateY(5px); }
      to   { opacity: 1; transform: translateY(0); }
    }

    .chat-msg-header {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 2px;
    }
    .chat-msg-dot {
      width: 7px; height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .chat-msg-name {
      font-size: 11px;
      font-weight: 700;
      color: var(--text-primary);
    }
    .chat-msg-time {
      font-size: 9px;
      color: var(--text-muted);
      margin-left: auto;
    }
    .chat-msg-text {
      font-size: 12px;
      color: var(--text-secondary);
      line-height: 1.4;
      padding-left: 13px;
      word-break: break-word;
    }

    /* System messages */
    .chat-msg-system {
      text-align: center;
      padding: 4px 8px;
      animation: chatMsgIn 0.22s ease;
    }
    .chat-msg-system .chat-msg-text {
      padding-left: 0;
      font-size: 10px;
      color: var(--text-muted);
      font-style: italic;
    }

    /* Empty state */
    .chat-empty {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0;
      padding: 12px 8px;
      color: var(--text-muted);
      font-size: 12px;
      font-style: normal;
      text-align: center;
    }

    /* ── Input Area ──────────────────────────────────────────────── */
    .chat-input-row {
      padding: 8px 10px;
      border-top: 1px solid var(--glass-border);
      display: flex;
      gap: 6px;
      align-items: center;
      flex-shrink: 0;
    }
    .chat-input-field {
      flex: 1;
      height: 32px;
      padding: 0 12px;
      border-radius: 16px;
      border: 1px solid var(--glass-border);
      background: var(--bg-card);
      color: var(--text-primary);
      font-size: 12px;
      font-family: inherit;
      outline: none;
      transition: border-color 0.2s ease, background 0.2s ease;
    }
    .chat-input-field::placeholder { color: var(--text-muted); }
    .chat-input-field:focus {
      border-color: var(--accent-primary);
      background: var(--bg-card-hover);
    }
    .chat-send-btn {
      width: 32px; height: 32px;
      border-radius: 50%;
      border: none;
      background: #9dbeb8;
      color: #102e38;
      font-size: 14px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      transition: transform 0.15s ease, background 0.2s ease, box-shadow 0.2s ease;
    }
    .chat-send-btn:hover {
      background: #ffc2b4;
      transform: scale(1.1);
      box-shadow: 0 4px 14px rgba(157,190,184,0.15);
    }
    .chat-send-btn:active { transform: scale(0.92); }
    .chat-send-btn:disabled { opacity: 0.35; cursor: not-allowed; transform: none; }
    /* One transparent night composer in the waiting room and live game. */
    body.dark-theme #game-chat {
      --bg-secondary: #194350; --bg-card: #102e38; --bg-card-hover: #28565d;
      --glass-border: #6d9693; --text-primary: #fff8f0; --text-secondary: #fff8f0;
      --text-muted: #9dbeb8; --accent-primary: #ff8882;
      background: transparent; color: #fff8f0; border-color: #6d9693;
    }
    body.dark-theme #game-chat :is(.chat-body,.chat-message-list) {
      background: transparent; color: #fff8f0;
    }
    body.dark-theme #game-chat .chat-message-list {min-height: 44px; padding: 8px;}
    body.dark-theme #game-chat :is(.chat-recipient-row,.chat-input-row) {
      color: #9dbeb8; background: transparent; border-color: #6d969366;
      padding: 4px 6px; gap: 4px; flex-shrink: 0;
    }
    body.dark-theme #game-chat .chat-recipient-select,
    body.dark-theme #game-chat .chat-input-field {
      min-width: 0; height: 36px; margin: 0; padding: 0 8px;
      color: #fff8f0; background-color: transparent; border: 1px solid #6d9693; border-radius: 8px;
    }
    body.dark-theme #game-chat .chat-recipient-select {
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%239dbeb8' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E");
      background-repeat:no-repeat; background-size:16px; background-position:right 8px center;
      padding-right:28px; appearance:none;
    }
    body.dark-theme #game-chat .chat-input-field {width: 0; font-size: 13px; background:transparent;}
    body.dark-theme #game-chat .chat-input-field:focus {border-color:#ffc2b4; background:transparent;}
    body.dark-theme #game-chat .chat-input-field::placeholder {color: #9dbeb8;}
    body.dark-theme #game-chat .chat-recipient-select option {background: #102e38;color:#fff8f0;}
    body.dark-theme #game-chat .chat-send-btn {
      width: 36px; height: 36px; flex-shrink: 0; padding: 0; margin: 0;
      color: #9dbeb8; background: transparent; border: 1px solid #6d9693; border-radius: 8px; box-shadow:none;
      transition:background-color 120ms ease,border-color 120ms ease,color 120ms ease;
    }
    body.dark-theme #game-chat .chat-send-btn:enabled:hover {
      color:#fff8f0; background:#ff88821a; border-color:#ffc2b4; transform:none; box-shadow:none;
    }
    body.dark-theme #game-chat .chat-send-btn:active {transform:none;}
    /* The desktop waiting room has its own table styles. Keep the same
       transparent controls there without changing the lobby layout. */
    body.dark-theme #lobby-page #game-chat :is(.chat-input-field,.chat-recipient-select,.chat-input-row,.chat-recipient-row,.chat-emoji-toggle,.chat-send-btn) {
      background-color:transparent;
    }
    body.dark-theme #lobby-page #game-chat .chat-send-btn {
      color:#9dbeb8; border:1px solid #6d9693;
    }
    body.dark-theme #lobby-page #game-chat :is(.chat-send-btn,.chat-emoji-toggle):hover,
    body.dark-theme #lobby-page #game-chat .chat-emoji-toggle[aria-expanded="true"] {
      background-color:#ff88821a; border-color:#ffc2b4;
    }
    body.dark-theme #game-chat :is(.chat-input-field,.chat-recipient-select,.chat-send-btn):focus-visible {
      outline: 2px solid #ffc2b4; outline-offset: 1px;
    }
    body.dark-theme #game-chat .chat-header-title {color:#fff8f0;}
    body.dark-theme #game-chat .chat-msg-system .chat-msg-text {color:#9dbeb8;}
    body.dark-theme #game-chat .chat-msg-private-indicator {color:#ffc2b4;}
    body.dark-theme #game-chat .chat-send-status {color:#ffc2b4;}
    @media (pointer: coarse) {
      body.dark-theme #game-chat :is(.chat-input-field,.chat-send-btn,.chat-recipient-select) {height:44px;}
      body.dark-theme #game-chat .chat-send-btn {width:44px;}
    }
    #game-chat .chat-input-field { min-width: 0; width: 0; }
    #game-chat .chat-emoji-toggle {
      width: 36px; height: 36px; padding: 0; display: grid; place-items: center;
      flex: 0 0 auto; color: var(--text-primary, #fff8f0); font: 600 16px/1 system-ui;
      background: transparent; border: 1px solid var(--glass-border, #6d9693);
      border-radius: 8px; cursor: pointer;
    }
    #game-chat .chat-emoji-toggle[aria-expanded="true"], #game-chat .chat-emoji-toggle:hover {
      background: var(--bg-card-hover, #28565d); border-color: var(--accent-primary, #ff8882);
    }
    #game-chat .chat-emoji-picker {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(36px, 1fr)); gap: 5px;
      flex: 0 0 auto; padding: 6px 10px; background: var(--bg-card, #102e38);
      border-top: 1px solid var(--glass-border, #6d9693);
    }
    #game-chat .chat-emoji-picker[hidden] { display: none !important; }
    #game-chat .chat-emoji-picker button {
      min-width: 36px; min-height: 36px; padding: 3px; font-size: 18px; line-height: 1;
      background: var(--bg-secondary, #194350); color: var(--text-primary, #fff8f0);
      border: 1px solid var(--glass-border, #6d9693); border-radius: 9px; cursor: pointer;
    }
    #game-chat .chat-emoji-picker button:hover { background: var(--bg-card-hover, #28565d); }
    #game-chat :is(.chat-emoji-toggle, .chat-emoji-picker button):focus-visible {
      outline: 2px solid #ffc2b4; outline-offset: 2px;
    }
    @media (pointer: coarse) {
      #game-chat .chat-emoji-toggle { width: 44px; height: 44px; }
      #game-chat .chat-emoji-picker { grid-template-columns: repeat(auto-fit,minmax(44px,1fr)); }
      #game-chat .chat-emoji-picker button { min-width: 44px; min-height: 44px; }
    }


    /* ── Recipient Select ────────────────────────────────────────── */
    .chat-recipient-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      background: rgba(255, 255, 255, 0.02);
      border-top: 1px solid rgba(255,255,255,0.05);
      font-size: 11px;
      color: rgba(255,255,255,0.4);
      flex-shrink: 0;
    }
    .chat-recipient-label {
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .chat-recipient-select {
      flex: 1;
      height: 24px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 4px;
      color: #fff;
      font-size: 11px;
      font-family: inherit;
      padding: 0 4px;
      outline: none;
      cursor: pointer;
      transition: background 0.2s, border-color 0.2s;
    }
    .chat-recipient-select:focus {
      background: rgba(255, 136, 130, 0.12);
      border-color: rgba(255, 136, 130, 0.4);
    }
    .chat-recipient-select option {
      background: #102e38;
      color: #fff;
    }

    /* ── Private Messages ────────────────────────────────────────── */
    .chat-msg.chat-msg-private {
      background: rgba(255,136,130,0.10) !important;
      border-left: 3px solid #ff8882;
    }
    .chat-msg.chat-msg-private:hover {
      background: rgba(255,136,130,0.17) !important;
    }
    .chat-msg-private-indicator {
      font-size: 9px;
      font-weight: 750;
      color: #ff8882;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-left: 6px;
    }
  `;
  document.head.appendChild(style);
}

/* ── helpers ───────────────────────────────────────────────────────────────── */
function formatTime(date) {
  return `${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`;
}

function scrollToBottom() {
  if (!messageList) return;
  requestAnimationFrame(() => {
    messageList.scrollTop = messageList.scrollHeight;
  });
}

function syncBadge() {
  if (!badgeEl) return;
  if (unreadCount > 0) {
    let text = unreadCount > 99 ? '99+' : unreadCount;
    if (hasUnreadPrivate) {
      text = '🔒 ' + text;
      badgeEl.style.background = '#ff8882';
      badgeEl.style.boxShadow = '0 2px 8px rgba(255, 136, 130, 0.15)';
    } else {
      badgeEl.style.background = '#9dbeb8';
      badgeEl.style.boxShadow = '0 2px 8px rgba(157, 190, 184, 0.15)';
    }
    badgeEl.textContent = text;
    badgeEl.classList.add('visible');
  } else {
    badgeEl.classList.remove('visible');
  }
}

function setChatStatus(message) {
  if (!chatStatus) return;
  chatStatus.textContent = message;
  chatStatus.hidden = !message;
}

function markUncertain(attempt, message = 'Delivery not confirmed. Your draft is kept.') {
  if (!attempt || attempt !== pendingChat) return;
  clearTimeout(pendingChatTimer);
  attempt.uncertain = true;
  setChatStatus(message);
}

function completeAttempt(attempt, message = '') {
  uncertainAttempts.delete(attempt.id);
  if (attempt !== pendingChat) return;
  // A user may have edited the input or selected another recipient while in flight.
  if (inputField?.value === attempt.draft && draftRevision === attempt.revision
      && recipientField?.value === attempt.targetPlayerId) inputField.value = '';
  pendingChat = null;
  clearTimeout(pendingChatTimer);
  setChatStatus(message);
}

function handleChatResult(data) {
  const attempt = data?.chatId && uncertainAttempts.get(data.chatId);
  if (!attempt || attempt.roomCode !== globalState.roomCode
      || (data.roomCode && data.roomCode !== attempt.roomCode)) return;
  if (data.accepted === true) completeAttempt(attempt, 'Accepted earlier by the server.');
  else if (data.accepted === false) {
    // A rate-limit or seat rejection of the *retry* is not proof that the
    // initial send failed. Retain its ID so a later retry cannot duplicate it.
    if (attempt.sends > 1) {
      markUncertain(attempt, 'Retry rejected. Original delivery is still unconfirmed; your draft is kept.');
      return;
    }
    uncertainAttempts.delete(attempt.id);
    if (attempt !== pendingChat) return;
    pendingChat = null;
    clearTimeout(pendingChatTimer);
    setChatStatus(data.message || 'Message rejected. Your draft is kept.');
  } else markUncertain(attempt);
}

function handleChatDisconnect() {
  if (pendingChat?.roomCode === chatRoom && chatRoom === globalState.roomCode) {
    markUncertain(pendingChat, 'Disconnected before confirmation. Your draft is kept.');
  }
}

function bindDeliverySocket() {
  const socket = getSocket();
  if (socket === deliverySocket) return;
  deliverySocket?.off('chat-result', handleChatResult);
  deliverySocket?.off('disconnect', handleChatDisconnect);
  deliverySocket = socket;
  socket?.on('chat-result', handleChatResult);
  socket?.on('disconnect', handleChatDisconnect);
}

function sendMessage() {
  if (!inputField) return;
  // Client-side convenience only. The server owns message size and safety.
  const text = inputField.value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, '').trim();
  if (!text) return;

  const targetPlayerId = recipientField?.value;
  if (!targetPlayerId) {
    setChatStatus('Choose an available recipient. Your draft is kept.');
    return;
  }
  const socket = getSocket();
  const roomCode = globalState.roomCode;
  if (!socket?.connected || !roomCode) {
    setChatStatus('Disconnected. Your message is still a draft.');
    return;
  }
  if (pendingChat && !pendingChat.uncertain) {
    setChatStatus('Waiting for delivery confirmation.');
    return;
  }

  // Never auto-resend on timeout/reconnect. An explicit repeat during the
  // server receipt window reuses its ID and is deduplicated at the server.
  const now = Date.now();
  const protocol = globalState.chatReceiptProtocol;
  const receiptSupported = protocol?.roomCode === roomCode && protocol?.socketId === socket.id;
  let attempt = [...uncertainAttempts.values()].reverse().find(previous =>
    previous.uncertain && previous.roomCode === roomCode
    && previous.text === text && previous.targetPlayerId === targetPlayerId);
  if (attempt && (!attempt.receiptSupported || !receiptSupported)) {
    setChatStatus('This connection cannot safely retry. Check the history before editing your draft to send again.');
    return;
  }
  if (attempt && now - attempt.createdAt > CHAT_RETRY_MS) {
    setChatStatus('Confirmation expired. Edit your draft to send a new message.');
    return;
  }
  if (!attempt) {
    if (uncertainAttempts.size >= MAX_CHAT_ATTEMPTS) {
      setChatStatus('Too many unconfirmed messages. Wait for confirmation; keep a copy before reloading.');
      return;
    }
    attempt = {
      id: globalThis.crypto?.randomUUID?.() || 'chat-' + Date.now() + '-' + Math.random().toString(36).slice(2),
      text, targetPlayerId, roomCode, createdAt: now, receiptSupported
    };
    uncertainAttempts.set(attempt.id, attempt);
  }
  attempt.draft = inputField.value;
  attempt.revision = draftRevision;
  attempt.uncertain = false;
  attempt.sends = (attempt.sends || 0) + 1;
  pendingChat = attempt;
  setChatStatus('Sending.');
  clearTimeout(pendingChatTimer);
  pendingChatTimer = setTimeout(() => markUncertain(attempt), 5000);
  socket.emit('send-chat', {
    roomCode, chatId: attempt.id, message: text,
    targetPlayerId: targetPlayerId === 'everyone' ? null : targetPlayerId
  });
  inputField.focus();
}

function updateEmptyState() {
  if (!messageList) return;
  const existing = messageList.querySelector('.chat-empty');
  const hasMessages = messageList.children.length > (existing ? 1 : 0);
  if (!hasMessages && !existing) {
    const empty = document.createElement('div');
    empty.className = 'chat-empty';
    empty.textContent = 'Say hi to the table';
    messageList.appendChild(empty);
  } else if (hasMessages && existing) {
    existing.remove();
  }
}

/* ── public API ────────────────────────────────────────────────────────────── */

/**
 * Mount the embedded inline chat panel inside a parent container
 * (typically the game sidebar).
 * @param {HTMLElement} container – parent element to append into
 */
export function createChat(container) {
  injectStyles();
  chatExpanded = false;
  unreadCount = 0;
  hasUnreadPrivate = false;

  const sameSeat = chatRoom && chatRoom === globalState.roomCode && chatSeat === globalState.currentPlayer?.id;
  const savedDraft = sameSeat ? inputField?.value || '' : '';
  const savedStatus = sameSeat ? chatStatus?.textContent || '' : '';
  rememberedRecipient = sameSeat ? (rememberedRecipient ?? recipientField?.value ?? 'everyone') : null;
  if (!sameSeat) {
    clearTimeout(pendingChatTimer);
    pendingChat = null;
    uncertainAttempts.clear();
    receivedChatIds.clear();
    draftRevision = 0;
  }
  chatRoom = globalState.roomCode;
  chatSeat = globalState.currentPlayer?.id;
  bindDeliverySocket();
  pickerEvents?.abort();
  pickerEvents = new AbortController();
  const wrapper = document.createElement('div');
  wrapper.className = 'chat-embedded';
  wrapper.id = 'game-chat';

  // ── Header / toggle bar ──
  headerBtn = document.createElement('div');
  headerBtn.className = 'chat-header-bar';
  headerBtn.setAttribute('role', 'button');
  headerBtn.setAttribute('tabindex', '0');
  headerBtn.setAttribute('aria-expanded', 'false');
  headerBtn.setAttribute('aria-controls', 'chat-content');
  headerBtn.setAttribute('aria-label', 'Toggle chat');

  badgeEl = document.createElement('span');
  badgeEl.className = 'chat-unread-badge';
  badgeEl.id = 'chat-unread-badge';

  headerBtn.innerHTML = `
    <span class="chat-header-icon">💬</span>
    <span class="chat-header-title">Game Chat</span>
  `;
  headerBtn.appendChild(badgeEl);

  const liveDot = document.createElement('span');
  liveDot.className = 'chat-live-dot';
  headerBtn.appendChild(liveDot);

  const chevron = document.createElement('span');
  chevron.className = 'chat-chevron';
  chevron.textContent = '▼';
  headerBtn.appendChild(chevron);

  wrapper.appendChild(headerBtn);

  // ── Collapsible body ──
  bodyEl = document.createElement('div');
  bodyEl.className = 'chat-body';
  bodyEl.id = 'chat-content';
  bodyEl.inert = true;

  messageList = document.createElement('div');
  messageList.className = 'chat-message-list';
  messageList.id = 'chat-message-list';
  messageList.setAttribute('role', 'log');
  messageList.setAttribute('aria-live', 'polite');
  messageList.setAttribute('aria-label', 'Game chat messages');
  bodyEl.appendChild(messageList);

  // Recipient Select Row
  const recipientRow = document.createElement('div');
  recipientRow.className = 'chat-recipient-row';
  
  const recipientLabel = document.createElement('span');
  recipientLabel.className = 'chat-recipient-label';
  recipientLabel.textContent = 'To:';
  
  const recipientSelect = document.createElement('select');
  recipientSelect.className = 'chat-recipient-select';
  recipientSelect.id = 'chat-recipient';
  recipientSelect.setAttribute('aria-label', 'Send message to');
  recipientSelect.innerHTML = '<option value="everyone">Everyone</option>';
  recipientField = recipientSelect;
  recipientSelect.addEventListener('change', () => { draftRevision++; });
  
  recipientRow.appendChild(recipientLabel);
  recipientRow.appendChild(recipientSelect);
  bodyEl.appendChild(recipientRow);
  const reactions = document.createElement('div');
  reactions.className = 'chat-emoji-picker';
  reactions.id = 'chat-emoji-picker';
  reactions.hidden = true;
  reactions.setAttribute('role', 'group');
  reactions.setAttribute('aria-label', 'Board game emojis');
  for (const [emoji, label] of [
    ['\u{1f3b2}', 'Dice'], ['\u{1f3e0}', 'House'], ['\u{1f4b0}', 'Cash'],
    ['\u{1f91d}', 'Good deal'], ['\u{1f3c6}', 'Great game'], ['\u{1f44f}', 'Well played'],
    ['\u{1f914}', 'Thinking'], ['\u{1f602}', 'Laugh'], ['\u{1f44d}', 'Thumbs up']
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = emoji;
    button.title = label;
    button.setAttribute('aria-label', 'Insert ' + label + ' emoji');
    button.onclick = () => {
      const start = inputField.selectionStart ?? inputField.value.length;
      const end = inputField.selectionEnd ?? start;
      if (inputField.value.length - (end - start) + emoji.length > inputField.maxLength) return;
      inputField.setRangeText(emoji, start, end, 'end');
      draftRevision++;
      closeEmojiPicker?.();
      inputField.focus();
    };
    reactions.append(button);
  }
  bodyEl.append(reactions);

  // Input row
  const inputRow = document.createElement('div');
  inputRow.className = 'chat-input-row';

  inputField = document.createElement('input');
  inputField.type = 'text';
  inputField.className = 'chat-input-field';
  inputField.id = 'chat-input';
  inputField.setAttribute('aria-label', 'Chat message');
  inputField.placeholder = 'Message';
  inputField.maxLength = 200;
  inputField.autocomplete = 'off';
  inputField.value = savedDraft;
  inputField.addEventListener('input', () => { draftRevision++; });
  inputField.addEventListener('keydown', (e) => {
    // Safari can end composition before the confirming Enter reaches us.
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    sendMessage();
  });

  const sendBtn = document.createElement('button');
  sendBtn.className = 'chat-send-btn';
  sendBtn.id = 'chat-send-btn';
  sendBtn.title = 'Send message';
  sendBtn.setAttribute('aria-label', 'Send message');
  sendBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`;
  sendBtn.addEventListener('click', sendMessage);

  const emojiToggle = document.createElement('button');
  emojiToggle.type = 'button';
  emojiToggle.className = 'chat-emoji-toggle';
  emojiToggle.setAttribute('aria-label', 'Emoji picker');
  emojiToggle.setAttribute('aria-controls', reactions.id);
  emojiToggle.setAttribute('aria-expanded', 'false');
  emojiToggle.title = 'Choose an emoji';
  emojiToggle.innerHTML = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 14.5a4.5 4.5 0 0 0 8 0M9 9.5h.01M15 9.5h.01"/></svg>`;
  const closePicker = (restoreFocus = false) => {
    reactions.hidden = true;
    emojiToggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus && emojiToggle.isConnected) emojiToggle.focus();
  };
  closeEmojiPicker = closePicker;
  emojiToggle.addEventListener('click', () => {
    if (!reactions.hidden) return closePicker(true);
    reactions.hidden = false;
    emojiToggle.setAttribute('aria-expanded', 'true');
    reactions.querySelector('button')?.focus();
  });
  wrapper.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !reactions.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closePicker(true);
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!reactions.hidden && !reactions.contains(event.target) && !emojiToggle.contains(event.target)) closePicker();
  }, { signal: pickerEvents.signal });
  wrapper.addEventListener('focusout', event => {
    if (!reactions.hidden && event.relatedTarget && !reactions.contains(event.relatedTarget)
      && event.relatedTarget !== emojiToggle) closePicker();
  });
  inputRow.appendChild(emojiToggle);
  inputRow.appendChild(inputField);
  inputRow.appendChild(sendBtn);
  bodyEl.appendChild(inputRow);
  chatStatus = document.createElement('div');
  chatStatus.className = 'chat-send-status';
  chatStatus.setAttribute('role','status');
  chatStatus.style.cssText = 'font-size:12px;padding:2px 8px;overflow-wrap:anywhere';
  chatStatus.hidden = true;
  bodyEl.append(chatStatus);
  setChatStatus(savedStatus);

  wrapper.appendChild(bodyEl);
  container.appendChild(wrapper);

  // Empty state placeholder
  updateEmptyState();

  // Toggle on header click / Enter key
  const toggle = () => {
    chatExpanded = !chatExpanded;
    wrapper.classList.toggle('expanded', chatExpanded);
    headerBtn.setAttribute('aria-expanded', String(chatExpanded));
    bodyEl.inert = !chatExpanded;
    if (!chatExpanded) closeEmojiPicker?.();

    if (chatExpanded) {
      unreadCount = 0;
      hasUnreadPrivate = false;
      syncBadge();
      scrollToBottom();
      inputField?.focus({ preventScroll: true });
    }
  };

  headerBtn.addEventListener('click', toggle);
  headerBtn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
  });
}

/**
 * Append a new message to the chat panel.
 * @param {string|null} playerName  – null / empty for system messages
 * @param {string}      playerColor – hex colour
 * @param {string}      message
 */
/**
 * Append a new message to the chat panel.
 * @param {string|null} playerName  – null / empty for system messages
 * @param {string}      playerColor – hex colour
 * @param {string}      message
 * @param {boolean}     [isPrivate]  – true if private
 * @param {string}      [fromPlayerId]
 * @param {string}      [toPlayerId]
 */
export function addChatMessage(playerName, playerColor, message, isPrivate = false, fromPlayerId = null, toPlayerId = null, data = {}) {
  if (!messageList || chatRoom !== globalState.roomCode || (data.roomCode && data.roomCode !== chatRoom)) return;
  const echoId = data.chatId;
  // Scope deduplication to sender, since different seats can use the same ID.
  const receivedKey = echoId && fromPlayerId ? fromPlayerId + ':' + echoId : null;
  if (receivedKey && receivedChatIds.has(receivedKey)) return;
  if (receivedKey) {
    receivedChatIds.add(receivedKey);
    while (receivedChatIds.size > MAX_MESSAGES) receivedChatIds.delete(receivedChatIds.values().next().value);
  }
  // Old-server echoes have no ID; match only the active attempt as a compatible fallback.
  const attempt = echoId ? uncertainAttempts.get(echoId) : pendingChat;
  if (attempt && fromPlayerId === globalState.currentPlayer.id && attempt.roomCode === chatRoom
      && attempt.text === message
      && (attempt.targetPlayerId === 'everyone' ? !isPrivate : isPrivate && toPlayerId === attempt.targetPlayerId)) {
    completeAttempt(attempt);
  }

  // Remove empty state placeholder on first real message
  const emptyEl = messageList.querySelector('.chat-empty');
  if (emptyEl) emptyEl.remove();

  const msg = document.createElement('div');
  if (playerName) {
    msg.className = isPrivate ? 'chat-msg chat-msg-private' : 'chat-msg';
  } else {
    msg.className = 'chat-msg chat-msg-system';
  }

  if (playerName) {
    const hdr = document.createElement('div');
    hdr.className = 'chat-msg-header';

    const sender = window.gameState?.players?.find(player =>
      player.id === fromPlayerId || player.name === playerName,
    );
    const token = document.createElement('span');
    token.className = 'chat-msg-token';
    token.innerHTML = getTokenSvg(
      getPlayerAvatar(sender),
      getPlayerColor(sender, 0),
      { label: `${playerName} token` },
    );

    const dot = document.createElement('span');
    dot.className = 'chat-msg-dot';
    dot.style.background = playerColor || '#888';
    dot.style.boxShadow  = `0 0 5px ${playerColor || '#888'}66`;

    const name = document.createElement('span');
    name.className = 'chat-msg-name';
    name.textContent = playerName;
    // Keep sender text readable in both themes; token conveys player color.

    const time = document.createElement('span');
    time.className = 'chat-msg-time';
    time.textContent = formatTime(new Date());

    hdr.appendChild(token);
    hdr.appendChild(name);

    if (isPrivate) {
      const myId = globalState.currentPlayer?.id;
      const indicator = document.createElement('span');
      indicator.className = 'chat-msg-private-indicator';
      
      if (fromPlayerId === myId) {
        const recipient = window.gameState?.players?.find(p => p.id === toPlayerId);
        const recipientName = recipient ? recipient.name : 'someone';
        indicator.textContent = `🔒 to ${recipientName}`;
      } else {
        indicator.textContent = `🔒 (Private)`;
      }
      hdr.appendChild(indicator);
    }

    hdr.appendChild(time);
    msg.appendChild(hdr);
  }

  const text = document.createElement('div');
  text.className = 'chat-msg-text';
  text.dir = 'auto';
  text.textContent = message;
  msg.appendChild(text);

  messageList.appendChild(msg);

  // Cap history
  while (messageList.children.length > MAX_MESSAGES) {
    messageList.removeChild(messageList.firstChild);
  }

  scrollToBottom();

  // Unread badge when panel is collapsed
  if (!chatExpanded) {
    unreadCount++;
    if (isPrivate) {
      hasUnreadPrivate = true;
    }
    syncBadge();
  }
}

/**
 * Programmatically open or close the chat panel.
 * @param {boolean} [open] – force state; omit to toggle
 */
export function toggleChat(open) {
  chatExpanded = open !== undefined ? open : !chatExpanded;
  const wrapper = document.getElementById('game-chat');
  if (wrapper) wrapper.classList.toggle('expanded', chatExpanded);
  if (headerBtn) headerBtn.setAttribute('aria-expanded', String(chatExpanded));
  if (bodyEl) bodyEl.inert = !chatExpanded;
  if (!chatExpanded) closeEmojiPicker?.();

  if (chatExpanded) {
    unreadCount = 0;
    hasUnreadPrivate = false;
    syncBadge();
    scrollToBottom();
  }
}

/**
 * Update the list of active players who can receive private messages.
 * @param {Array}  players    – list of player objects
 * @param {string} myPlayerId – the local player's ID
 */
export function updateChatRecipients(players, myPlayerId) {
  const select = document.getElementById('chat-recipient');
  if (!select) return;

  const currentVal = rememberedRecipient ?? select.value;
  rememberedRecipient = null;
  select.innerHTML = '<option value="everyone">Everyone</option>';

  players.forEach(p => {
    if (p.id !== myPlayerId && !p.isBot && !p.isBankrupt && p.isConnected !== false && p.connected !== false) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.name} (${getTokenType(p.avatar)})`;
      select.appendChild(opt);
    }
  });

  if (currentVal && Array.from(select.options).some(opt => opt.value === currentVal)) {
    select.value = currentVal;
  } else {
    // A disconnected private recipient must never silently turn a draft into a public message.
    const unavailable = new Option('Recipient unavailable — choose again', '');
    unavailable.disabled = true;
    select.prepend(unavailable);
    select.value = '';
  }
}
