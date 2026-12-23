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
      background: #FF6B6B;
      color: #fff;
      font-size: 10px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0 5px;
      box-shadow: 0 2px 8px rgba(255, 107, 107, 0.4);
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
      background: #4ECDC4;
      box-shadow: 0 0 6px rgba(78, 205, 196, 0.6);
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
      gap: 6px;
      padding: 24px;
      color: var(--text-muted);
      font-size: 12px;
      font-style: italic;
      animation: chatMsgIn 0.22s ease;
    }
    .chat-empty-icon { font-size: 28px; opacity: 0.5; }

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
      background: #4ECDC4;
      color: #0d0b14;
      font-size: 14px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      transition: transform 0.15s ease, background 0.2s ease, box-shadow 0.2s ease;
    }
    .chat-send-btn:hover {
      background: #5ee0d6;
      transform: scale(1.1);
      box-shadow: 0 4px 14px rgba(78,205,196,0.35);
    }
    .chat-send-btn:active { transform: scale(0.92); }
    .chat-send-btn:disabled { opacity: 0.35; cursor: not-allowed; transform: none; }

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
      background: rgba(78, 205, 196, 0.08);
      border-color: rgba(78, 205, 196, 0.4);
    }
    .chat-recipient-select option {
      background: #1e1b29;
      color: #fff;
    }

    /* ── Private Messages ────────────────────────────────────────── */
    .chat-msg.chat-msg-private {
      background: rgba(230, 78, 205, 0.07) !important;
      border-left: 3px solid #E64ECD;
    }
    .chat-msg.chat-msg-private:hover {
      background: rgba(230, 78, 205, 0.12) !important;
    }
    .chat-msg-private-indicator {
      font-size: 9px;
      font-weight: 750;
      color: #E64ECD;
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
      badgeEl.style.background = '#E64ECD';
      badgeEl.style.boxShadow = '0 2px 8px rgba(230, 78, 205, 0.4)';
    } else {
      badgeEl.style.background = '#FF6B6B';
      badgeEl.style.boxShadow = '0 2px 8px rgba(255, 107, 107, 0.4)';
    }
    badgeEl.textContent = text;
    badgeEl.classList.add('visible');
  } else {
    badgeEl.classList.remove('visible');
  }
}

function sendMessage() {
  if (!inputField) return;
  const text = inputField.value.trim();
  if (!text) return;

  const select = document.getElementById('chat-recipient');
  const targetPlayerId = select?.value;
  if (!targetPlayerId) return;

  const socket = getSocket();
  if (socket) {
    socket.emit('send-chat', { 
      message: text,
      targetPlayerId: targetPlayerId === 'everyone' ? null : targetPlayerId
    });
  }

  inputField.value = '';
  inputField.focus();
}

function updateEmptyState() {
  if (!messageList) return;
  const existing = messageList.querySelector('.chat-empty');
  const hasMessages = messageList.children.length > (existing ? 1 : 0);
  if (!hasMessages && !existing) {
    const empty = document.createElement('div');
    empty.className = 'chat-empty';
    empty.innerHTML = `<div class="chat-empty-icon">💬</div><span>No messages yet…</span>`;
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

  const wrapper = document.createElement('div');
  wrapper.className = 'chat-embedded';
  wrapper.id = 'game-chat';

  // ── Header / toggle bar ──
  headerBtn = document.createElement('div');
  headerBtn.className = 'chat-header-bar';
  headerBtn.setAttribute('role', 'button');
  headerBtn.setAttribute('tabindex', '0');
  headerBtn.setAttribute('aria-expanded', 'false');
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

  messageList = document.createElement('div');
  messageList.className = 'chat-message-list';
  messageList.id = 'chat-message-list';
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
  
  recipientRow.appendChild(recipientLabel);
  recipientRow.appendChild(recipientSelect);
  bodyEl.appendChild(recipientRow);
  const reactions = document.createElement('div');
  reactions.className = 'chat-reactions';
  reactions.setAttribute('aria-label', 'Board game emojis');
  for (const [emoji, label] of [['🎲','Dice'], ['🏠','House'], ['🏨','Hotel'],['🚆','Railway'], ['💰','Cash'], ['🤝','Trade'], ['🏆','Win'], ['😂','Laugh']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = emoji;
    button.title = label;
    button.setAttribute('aria-label', 'Insert ' + label + ' emoji');
    button.onclick = () => {
      if (inputField.value.length + emoji.length > inputField.maxLength) return;
      const start = inputField.selectionStart ?? inputField.value.length;
      const end = inputField.selectionEnd ?? start;
      inputField.setRangeText(emoji, start, end, 'end');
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
  inputField.placeholder = 'Say something…';
  inputField.maxLength = 200;
  inputField.autocomplete = 'off';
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
  sendBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`;
  sendBtn.addEventListener('click', sendMessage);

  inputRow.appendChild(inputField);
  inputRow.appendChild(sendBtn);
  bodyEl.appendChild(inputRow);

  wrapper.appendChild(bodyEl);
  container.appendChild(wrapper);

  // Empty state placeholder
  updateEmptyState();

  // Toggle on header click / Enter key
  const toggle = () => {
    chatExpanded = !chatExpanded;
    wrapper.classList.toggle('expanded', chatExpanded);
    headerBtn.setAttribute('aria-expanded', String(chatExpanded));

    if (chatExpanded) {
      unreadCount = 0;
      hasUnreadPrivate = false;
      syncBadge();
      scrollToBottom();
      setTimeout(() => inputField && inputField.focus(), 350);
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
export function addChatMessage(playerName, playerColor, message, isPrivate = false, fromPlayerId = null, toPlayerId = null) {
  if (!messageList) return;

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

  const currentVal = select.value;
  select.innerHTML = '<option value="everyone">Everyone</option>';

  players.forEach(p => {
    if (p.id !== myPlayerId && !p.isBankrupt && p.isConnected !== false) {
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
