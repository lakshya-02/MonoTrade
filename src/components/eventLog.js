// ─── Event Log Component ───────────────────────────────────────
// Scrollable feed of game events with icons, colors, and animations.

import { getPlayerAvatar, getPlayerColor, getTokenSvg } from '../utils/playerIdentity.js';

const EVENT_TYPES = {
  info:     { icon: 'ℹ️',  color: '#4ECDC4' },
  purchase: { icon: '🏠', color: '#22c55e' },
  rent:     { icon: '💰', color: '#FFE66D' },
  card:     { icon: '🃏', color: '#A78BFA' },
  jail:     { icon: '⛓️', color: '#F97316' },
  bankrupt: { icon: '💀', color: '#FF6B6B' },
  system:   { icon: '⚙️', color: '#94a3b8' },
};

const EVENT_ICON_PATHS = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 10v6M12 7h.01"/>',
  purchase: '<path d="m4 11 8-7 8 7"/><path d="M6 10v10h12V10M10 20v-6h4v6"/>',
  rent: '<circle cx="12" cy="12" r="9"/><path d="M15 8.5h-4a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H9M12 6v12"/>',
  card: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  jail: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  bankrupt: '<path d="M5 19 19 5M6 6l12 12"/><circle cx="12" cy="12" r="9"/>',
  system: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
};

function getEventIconSvg(type) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EVENT_ICON_PATHS[type] || EVENT_ICON_PATHS.info}</svg>`;
}

const MAX_EVENTS = 50;

let eventListEl = null;
let styleInjected = false;

function injectStyles() {
  if (styleInjected) return;
  styleInjected = true;

  const style = document.createElement('style');
  style.textContent = `
    /* ── Event Log Panel ─────────────────────────── */
    .event-log-panel {
      background: rgba(15, 23, 42, 0.80);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 14px;
      display: flex;
      flex-direction: column;
      height: 100%;
      overflow: hidden;
      font-family: 'Inter', 'Segoe UI', sans-serif;
    }

    .event-log-header {
      padding: 12px 16px;
      font-size: 14px;
      font-weight: 700;
      color: #e2e8f0;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      letter-spacing: 0.3px;
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .event-log-list {
      flex: 1;
      overflow-y: auto;
      padding: 6px 0;
      scrollbar-width: thin;
      scrollbar-color: rgba(255,255,255,0.12) transparent;
    }

    .event-log-list::-webkit-scrollbar {
      width: 5px;
    }
    .event-log-list::-webkit-scrollbar-track {
      background: transparent;
    }
    .event-log-list::-webkit-scrollbar-thumb {
      background: rgba(255,255,255,0.12);
      border-radius: 4px;
    }

    /* ── Individual Event ─────────────────────────── */
    .event-entry {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 7px 14px;
      font-size: 12.5px;
      color: #cbd5e1;
      line-height: 1.45;
      animation: eventSlideIn 0.35s cubic-bezier(0.22, 1, 0.36, 1) forwards;
      opacity: 0;
      transform: translateX(-18px);
      border-left: 2px solid transparent;
      transition: background 0.2s;
    }

    .event-entry:hover {
      background: rgba(255, 255, 255, 0.03);
    }

    .event-entry .ev-icon {
      flex-shrink: 0;
      font-size: 13px;
      line-height: 1.45;
    }

    .event-entry .ev-time {
      flex-shrink: 0;
      font-size: 10.5px;
      color: #64748b;
      font-family: 'JetBrains Mono', 'Fira Code', monospace;
      min-width: 38px;
      padding-top: 1px;
    }

    .event-entry .ev-text {
      flex: 1;
      word-break: break-word;
    }

    @keyframes eventSlideIn {
      to {
        opacity: 1;
        transform: translateX(0);
      }
    }

    /* ── Empty state ──────────────────────────────── */
    .event-log-empty {
      color: #475569;
      font-size: 12px;
      text-align: center;
      padding: 24px 16px;
      font-style: italic;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Format current time as HH:MM
 */
function formatTime(date) {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * Create the event log panel and append it to the container.
 * @param {HTMLElement} container
 * @returns {HTMLElement} the panel element
 */
export function createEventLog(container) {
  injectStyles();

  const panel = document.createElement('div');
  panel.className = 'event-log-panel';

  // Header
  const header = document.createElement('div');
  header.className = 'event-log-header';
  header.textContent = '📋 Event Log';
  panel.appendChild(header);

  // List
  const list = document.createElement('div');
  list.className = 'event-log-list';
  panel.appendChild(list);

  // Empty state
  const empty = document.createElement('div');
  empty.className = 'event-log-empty';
  empty.textContent = 'No events yet — start playing!';
  list.appendChild(empty);

  eventListEl = list;
  container.appendChild(panel);
  return panel;
}

/**
 * Add an event entry to the log.
 * @param {string} text  – event description
 * @param {string} type  – one of: info, purchase, rent, card, jail, bankrupt, system
 */
export function addEvent(text, type = 'info') {
  if (!eventListEl) return;

  // Remove empty state if present
  const empty = eventListEl.querySelector('.event-log-empty');
  if (empty) empty.remove();

  const cfg = EVENT_TYPES[type] || EVENT_TYPES.info;
  const displayText = String(text).replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s]+/u, '');

  const entry = document.createElement('div');
  entry.className = 'event-entry';
  entry.style.borderLeftColor = cfg.color;

  // Icon
  const icon = document.createElement('span');
  icon.className = 'ev-icon';
  const eventPlayer = window.gameState?.players?.find(player =>
    player.name && displayText.includes(player.name),
  );
  icon.innerHTML = eventPlayer
    ? getTokenSvg(
      getPlayerAvatar(eventPlayer),
      getPlayerColor(eventPlayer, 0),
      { label: `${eventPlayer.name} token` },
    )
    : getEventIconSvg(type);
  icon.style.color = cfg.color;
  entry.appendChild(icon);

  // Timestamp
  const time = document.createElement('span');
  time.className = 'ev-time';
  time.textContent = formatTime(new Date());
  entry.appendChild(time);

  // Text
  const txt = document.createElement('span');
  txt.className = 'ev-text';
  txt.textContent = displayText;
  entry.appendChild(txt);

  eventListEl.appendChild(entry);

  // Auto-scroll
  eventListEl.scrollTop = eventListEl.scrollHeight;

  // Cap at MAX_EVENTS
  const entries = eventListEl.querySelectorAll('.event-entry');
  if (entries.length > MAX_EVENTS) {
    entries[0].remove();
  }

  const centerEventEl = document.getElementById('board-center-recent-event');
  if (centerEventEl) {
    const row = document.createElement('div');
    row.append(icon.firstElementChild.cloneNode(true), txt.cloneNode(true));
    centerEventEl.prepend(row);
    if (centerEventEl.childElementCount > 4) centerEventEl.lastElementChild.remove();
  }
}

export function clearEvents() {
  if (eventListEl) {
    eventListEl.replaceChildren();
  }
  const centerEventEl = document.getElementById('board-center-recent-event');
  if (centerEventEl) {
    centerEventEl.textContent = '';
  }
}
