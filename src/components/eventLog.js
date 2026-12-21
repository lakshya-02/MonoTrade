import { getPlayerAvatar, getPlayerColor, getTokenSvg } from '../utils/playerIdentity.js';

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

export function addEvent(text, type = 'info') {
  const feed = document.getElementById('board-center-recent-event');
  if (!feed) return;
  const displayText = String(text).replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s]+/u, '');

  const row = document.createElement('div');
  const eventPlayer = window.gameState?.players?.find(player =>
    player.name && displayText.includes(player.name),
  );
  row.innerHTML = eventPlayer
    ? getTokenSvg(
      getPlayerAvatar(eventPlayer),
      getPlayerColor(eventPlayer, 0),
      { label: `${eventPlayer.name} token` },
    )
    : getEventIconSvg(type);
  const message = document.createElement('span');
  message.textContent = displayText;
  row.append(message);
  feed.prepend(row);
  if (feed.childElementCount > 4) feed.lastElementChild.remove();
}

export function clearEvents() {
  document.getElementById('board-center-recent-event')?.replaceChildren();
}
