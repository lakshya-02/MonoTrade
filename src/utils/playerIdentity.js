import tokens from '../../server/tokens.json' with { type: 'json' };

// Keep existing avatar IDs so returning players retain their saved selection.
export const PLAYER_COLORS = tokens.map(token => token.color);
export const PLAYER_AVATARS = tokens.map(token => token.id);

export function getTokenType(avatar) {
  return tokens.find(token => token.id === avatar)?.name || tokens[0].name;
}

export function getPlayerColorIndex(player, fallbackIndex = 0) {
  if (Number.isInteger(player?.colorIndex)) return player.colorIndex % PLAYER_COLORS.length;
  if (typeof player?.color === 'string') {
    const idx = PLAYER_COLORS.indexOf(player.color.toLowerCase());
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
  const index = PLAYER_COLORS.indexOf(accentColor);
  const token = tokens[index] || tokens.find(token => token.id === avatar) || tokens[0];
  return `
    <svg class="${className}" viewBox="0 0 64 64" role="img" aria-label="${label}">
      <image href="/pieces/pawn-${token.name.toLowerCase()}.webp" width="64" height="64"/>
    </svg>
  `;
}
