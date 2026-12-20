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

// Original token artwork. The silhouettes also have to read at 24px on the board.
const TOKEN_ART = {
  rocket: `<g transform="rotate(40 32 32)">
    <path class="thruster" fill="#ff8c22" d="M24 45q-1 8 8 17 9-9 8-17z"/>
    <path fill="#ffed72" stroke="none" d="M28 47q0 5 4 10 4-5 4-10z"/>
    <path fill="#fc5256" d="M22 27Q8 31 10 51l14-8m18-16q14 4 12 24l-14-8"/>
    <path fill="#526486" d="M23 40h18l-2 8H25z"/>
    <path fill="#eaf9ff" d="M32 2C19 13 16 29 23 43h18C48 29 45 13 32 2Z"/>
    <path stroke="none" fill="#90b8db" d="M33 6q9 17 1 35h6q8-17-7-35"/>
    <path fill="#ff5454" d="M32 2q-6 5-9 13h18Q38 7 32 2Z"/>
    <circle fill="#11bcee" cx="32" cy="27" r="7.3"/>
    <path stroke="#fff" d="M28 27q0-3 3-4"/>
    <path fill="#ff5350" d="M32 37q-5 7 0 14 5-7 0-14Z"/>
  </g>`,
  ufo: `<g transform="rotate(-12 32 32)">
    <path fill="#6a56ce" d="m10 38 8 12q14 10 28 0l8-12Z"/>
    <ellipse cx="32" cy="36" rx="29" ry="11" fill="#ad89ff"/>
    <path fill="#82f0f8" d="M13 32Q15 9 32 9t19 23q-17 9-38 0Z"/>
    <path stroke="#fff" stroke-width="3.4" d="M20 23q2-6 8-8"/>
    <path fill="#64e573" d="M22 34c-7-19 25-19 20 0q-10 4-20 0Z"/>
    <path d="m27 27 1 2m9-2-1 2" stroke-width="3.6"/>
    <path stroke="#edeaff" d="M9 35l3-2"/>
    <g fill="#fff273" stroke="none" class="saucer-lamps">
      <circle cx="15" cy="39" r="2.5"/><circle cx="26" cy="42" r="2.5"/><circle cx="38" cy="42" r="2.5"/><circle cx="49" cy="39" r="2.5"/>
    </g>
  </g>`,
  robot: `<path d="M32 18V8"/><circle fill="#ff635c" cx="32" cy="7" r="4.5"/>
    <rect x="3" y="26" width="58" height="17" rx="6" fill="#ff9d34"/>
    <rect x="10" y="15" width="44" height="39" rx="12" fill="#effbff"/>
    <path stroke="none" fill="#92b6d7" d="M50 23v16q0 9-10 9H14q3 5 9 5h17q13 0 13-11V28Z"/>
    <rect x="16" y="22" width="32" height="22" rx="8" fill="#163652"/>
    <g fill="#5afbd8" stroke="none" class="bot-eyes"><rect x="21" y="28" width="5" height="9" rx="2.5"/><rect x="38" y="28" width="5" height="9" rx="2.5"/></g>
    <path d="M28 48h8M14 26v-2q0-3 4-4" stroke="#6083a6"/>
    <path d="M30 37q2 2 4 0" stroke="white" stroke-width="1.7"/>`,
  diamond: `<path fill="#3298fa" d="M4 25 16 10h32l12 15-28 32Z"/>
    <g stroke-width="1.9">
      <path fill="#9ffaff" d="m4 25 12-15 5 15 11-15 11 15 5-15 12 15Z"/>
      <path fill="#e1feff" d="M16 10h16L21 25Z"/><path fill="#50d8ff" d="M32 10h16l-5 15Z"/>
      <path fill="#57d9ff" d="m21 25 11 32 11-32Z"/><path fill="#5963dd" d="M43 25h17L32 57Z"/>
    </g>
    <path d="m10 26 11 13" stroke="#defdff"/>
    <path class="facet" d="m46 4 2.5 8L56 15l-7.5 2.5L46 26l-3-8.5-8-2.5 8-3Z" fill="white" stroke-width="1.6"/>`,
  crown: `<path fill="#ffb023" d="M5 18 21 30 32 10l11 20 16-12-7 32H12Z"/>
    <path stroke="none" fill="#ffe359" d="m9 23 13 10 10-18 10 18 10-6-8 17H14Z"/>
    <path stroke="#fffbb5" stroke-width="3.5" d="m14 31 2 8m12-12 4-7"/>
    <rect x="10" y="44" width="44" height="10" rx="4" fill="#ffb223"/>
    <path stroke="#fff192" d="M15 48h32"/>
    <g fill="#ffe257"><circle cx="6" cy="17" r="4"/><circle cx="58" cy="17" r="4"/><circle cx="32" cy="10" r="5"/></g>
    <path fill="#ff4763" d="m32 26 6 8-6 7-6-7Z"/><path d="m31 33 1-1" stroke="white"/>
  `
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
  const label = (options.label || `${type} token`).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  return `
    <svg class="${className}" viewBox="0 0 64 64" role="img" aria-label="${label}">
      <circle class="token-halo" cx="32" cy="32" r="29" fill="#fffaf0" stroke="${accentColor}" stroke-width="5"/>
      <g class="token-art" fill="none" stroke="#142f44" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
        ${TOKEN_ART[type] || TOKEN_ART.rocket}
      </g>
    </svg>
  `;
}
