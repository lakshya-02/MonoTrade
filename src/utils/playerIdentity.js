export const PLAYER_COLORS = [
  '#3b82f6',
  '#f97316',
  '#22c55e',
  '#ec4899',
  '#eab308',
  '#06b6d4'
];

export const PLAYER_AVATARS = [
  '\u{1F680}',
  '\u{1F6F8}',
  '\u{1F47E}',
  '\u{1F48E}',
  '\u{1F451}'
];

const TOKEN_TYPES = {
  rocket: 'rocket',
  ufo: 'ufo',
  robot: 'robot',
  diamond: 'diamond',
  crown: 'crown',
  '\u{1F680}': 'rocket',
  '\u{1F6F8}': 'ufo',
  '\u{1F47E}': 'robot',
  '\u{1F48E}': 'diamond',
  '\u{1F451}': 'crown'
};

const ICON_PATHS = {
  rocket: `<path d="M12 4c-3 2.2-4.8 6-4.8 10.4h9.6C16.8 10 15 6.2 12 4Z"/><path d="M8.4 14.4 6 18.4M15.6 14.4l2.4 4"/><circle cx="12" cy="9" r="1.45"/><path d="M9.5 19.5h5"/>`,
  ufo: `<path d="M5.2 12.2c1.4-2.6 12.2-2.6 13.6 0"/><path d="M3.8 13.1c1.2 3.2 15.2 3.2 16.4 0"/><path d="M8 16.2v2.4M12 16.8v2.8M16 16.2v2.4"/><path d="M8 14.2h.01M12 14.8h.01M16 14.2h.01"/>`,
  robot: `<rect x="7" y="7.2" width="10" height="9.6" rx="2"/><path d="M12 7.2V4.5"/><path d="M9.7 11.2h.01M14.3 11.2h.01"/><path d="M10 14.3h4"/><path d="M5.2 12h1.8M17 12h1.8"/>`,
  diamond: `<path d="M5.5 8.6h13L12 19.5 5.5 8.6Z"/><path d="m5.5 8.6 3-4h7l3 4"/><path d="M8.5 8.6 12 4.6l3.5 4"/><path d="m9 8.6 3 10.9 3-10.9"/>`,
  crown: `<path d="m5 8 4 3.6 3-5.6 3 5.6L19 8l-1.7 9H6.7L5 8Z"/><path d="M7 20h10"/>`
};

export function getTokenType(avatar) {
  return TOKEN_TYPES[avatar] || TOKEN_TYPES[String(avatar || '').toLowerCase()] || 'rocket';
}

export function getPlayerColorIndex(player, fallbackIndex = 0) {
  if (Number.isInteger(player?.colorIndex)) return player.colorIndex % PLAYER_COLORS.length;
  if (typeof player?.color === 'string') {
    const idx = PLAYER_COLORS.map(c => c.toLowerCase()).indexOf(player.color.toLowerCase());
    if (idx !== -1) return idx;
  }
  if (Number.isInteger(player?.color)) return player.color % PLAYER_COLORS.length;
  return fallbackIndex % PLAYER_COLORS.length;
}

export function getPlayerColor(player, fallbackIndex = 0) {
  if (typeof player?.color === 'string' && player.color.startsWith('#')) return player.color;
  return PLAYER_COLORS[getPlayerColorIndex(player, fallbackIndex)];
}

export function getPlayerAvatar(player) {
  if (typeof player?.avatar === 'string' && player.avatar) return player.avatar;
  if (typeof player?.emoji === 'string' && player.emoji) return player.emoji;
  if (Number.isInteger(player?.avatarIndex)) return PLAYER_AVATARS[player.avatarIndex] || PLAYER_AVATARS[0];
  return PLAYER_AVATARS[0];
}

export function getTokenSvg(avatar, accentColor = PLAYER_COLORS[0], options = {}) {
  const type = getTokenType(avatar);
  const className = options.className || 'token-svg token-svg--badge';
  const label = options.label || `${type} token`;
  const path = ICON_PATHS[type] || ICON_PATHS.rocket;
  const shineColor = options.shineColor || '#f8fafc';
  return `
    <svg class="${className}" viewBox="0 0 40 40" role="img" aria-label="${label}">
      <circle class="token-shadow" cx="20" cy="21.5" r="16.5" fill="#050816" opacity=".74"/>
      <circle class="token-base" cx="20" cy="19" r="16" fill="#111827"/>
      <circle cx="20" cy="19" r="14.1" fill="${accentColor}" opacity=".18"/>
      <path d="M8.2 17.5c2.6-7.6 11.4-11.8 19.2-8.9 4.2 1.5 7.2 4.6 8.5 8.3" fill="none" stroke="#ffffff" stroke-opacity=".18" stroke-width="3.2" stroke-linecap="round"/>
      <circle class="token-accent-ring" cx="20" cy="19" r="15.7" fill="none" stroke="${accentColor}" stroke-width="3.1"/>
      <circle cx="20" cy="19" r="11.2" fill="#111827" stroke="rgba(255,255,255,.2)" stroke-width="1.2"/>
      <g fill="none" stroke="${shineColor}" stroke-width="2.15" stroke-linecap="round" stroke-linejoin="round" transform="translate(8 7)">
        ${path}
      </g>
    </svg>
  `;
}
