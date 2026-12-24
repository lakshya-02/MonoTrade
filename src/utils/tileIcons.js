// Country flags use the same frame on the board and deeds.
const ink = '#24334b';
const path = (fill, d) => `<path fill="${fill}" d="${d}"/>`;
const dot = (fill, x, y, r) => `<circle fill="${fill}" cx="${x}" cy="${y}" r="${r}"/>`;
// Flag artwork has a common 3:2 frame for legibility at board scale.
const flags = {
  Peru: path('#d91023', 'M1 3H11V23H1ZM21 3H31V23H21Z'),
  India: path('#ff9933','M1 3H31V10H1Z') + path('#138808','M1 16H31V23H1Z')
    + dot('#000080',16,13,3) + dot('white',16,13,2)
    + '<path stroke="#000080" stroke-width=".55" d="M13 13H19M16 10V16M14 11L18 15M18 11L14 15"/>',
  Brazil: path('#009c3b','M1 3H31V23H1Z') + path('#ffdf00','M3 13L16 5L29 13L16 21Z')
    + dot('#002776',16,13,4.6) + path('white','M12 11Q17 11 20 15L19 16Q16 12 12 12Z'),
  Italy: path('#009246','M1 3H11V23H1Z') + path('#ce2b37','M21 3H31V23H21Z'),
  Germany: path('#161616','M1 3H31V10H1Z') + path('#dd0000','M1 10H31V17H1Z') + path('#ffce00','M1 17H31V23H1Z'),
  Sweden: path('#006aa7','M1 3H31V23H1Z') + path('#fecc02','M10 3H14V11H31V15H14V23H10V15H1V11H10Z'),
  'United States': Array.from({ length: 7 }, (_, i) =>
    `<rect x="1" y="${3 + i * 40 / 13}" width="30" height="${20 / 13}" fill="#b22234"/>`).join('')
    + path('#3c3b6e','M1 3H14V13.77H1Z')
    + Array.from({ length: 9 }, (_, row) => Array.from({ length: row % 2 ? 5 : 6 }, (_, col) =>
      dot('white', 2.1 + col * 2 + (row % 2 ? 1 : 0), 3.9 + row * 1.14, 0.29)).join('')).join(''),
  France: path('#002395','M1 3H11V23H1Z') + path('#ed2939','M21 3H31V23H21Z'),
  Japan: dot('#bc002d',16,13,6),
};

// Broad color planes stay readable at tile size. Fine glints show on deeds.
const paint = (fill, d) => `<path stroke="none" fill="${fill}" d="${d}"/>`;
const shine = d => paint('#fff9', d);
const shade = d => paint('#15254d55', d);
const painted = {
  go: 'go', jail: 'jail', 'go-to-jail': 'police', 'free-parking': 'park',
  'community-chest': 'chest', railroad: 'train', chance: 'chance',
  tax: 'tax', 'Luxury Tax': 'gem', utility: 'power', 'Water Works': 'water',
};


// Tax characters are drawn for MonoTrade: an empty wallet and a glum gem.
// Their expressions are decorative; the authoritative tax value remains text.
function taxCharacter(luxury) {
  const coins = `<circle cx="25" cy="6.5" r="4.1" fill="#ffd174" stroke="#7b5127" stroke-width="1.2"/>
      <path d="M25 4.5v4" stroke="#a36a28" stroke-width="1.15" stroke-linecap="round"/>
      <path d="m21 2-2 1m11 9 2-1" stroke="#f3d38d" stroke-width="1.3" stroke-linecap="round"/>`;
  const face = `<g class="tax-face" fill="none">
      <ellipse cx="10.5" cy="18" rx="2.8" ry="3.2" fill="#fff8e7"/>
      <ellipse cx="18.5" cy="18" rx="2.8" ry="3.2" fill="#fff8e7"/>
      <circle cx="11.3" cy="18.7" r="1.5" fill="#233233"/>
      <circle cx="19.3" cy="18.7" r="1.5" fill="#233233"/>
      <path d="M7.8 14.4l4.9 1m3.9 0 4.6-1M12.5 24q2.5-3 5 0" stroke="#533b38" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M7.9 21.5q-1.8 3.5 0 4.4q1.8-.9 0-4.4" fill="#8ad9f0"/>
    </g>`;
  const body = luxury
    ? `<path d="M8 9h13l6 7-12 14L2 16Z" fill="#b18cde" stroke="#503c6b" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="m8 9 6 7-12 0m19-7-7 7 13 0M14 16l1 14" fill="none" stroke="#e5d2fa" stroke-width="1.4" stroke-linejoin="round"/>`
    : `<path d="m4 11 17-4 4 6" fill="#824d35" stroke="#563b2d" stroke-width="1.7" stroke-linejoin="round"/>
      <rect x="2" y="11" width="26" height="18" rx="4" fill="#c18c54" stroke="#604129" stroke-width="1.6"/>
      <path d="M4 14h22" stroke="#f0bb80" stroke-width="1.5"/>
      <path d="M24 19h5v5h-5a2.5 2.5 0 0 1 0-5" fill="#935c3a" stroke="#604129" stroke-width="1.2"/>
      <circle cx="25.4" cy="21.5" r=".9" fill="#ffce70"/>`;
  return `<svg class="board-svg-icon tile-art tax-character" viewBox="0 0 32 32" aria-hidden="true">${coins}${body}${face}</svg>`;
}

/** Full-tile artwork uses the same original flag geometry as the deed icon.
 * The 3:2 design stretches into the rectangular board card, without cropping
 * flag symbols; all city and price text stays in the normal DOM layer. */
export function getTileIcon(space, { fullFlag = false } = {}) {
  if (fullFlag && space.type === 'property' && Object.hasOwn(flags, space.country)) {
    return `<svg class="tile-flag-background" data-country="${space.country}" viewBox="1 3 30 20"
      preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect x="1" y="3" width="30" height="20" fill="white"/>
      ${flags[space.country]}
    </svg>`;
  }
  if (space.type === 'property' && flags[space.country]) {
    return `<svg class="board-svg-icon tile-art city-flag" viewBox="0 0 32 26" aria-hidden="true">
      <rect x="1" y="3" width="30" height="20" fill="white"/>
      ${flags[space.country]}
      ${shine('M1 3H31L1 12Z')}
      ${shade('M1 23Q22 22 31 17V23Z')}
      <rect x="1" y="3" width="30" height="20" rx="1" fill="none" stroke="${ink}" stroke-width="1.15"/>
    </svg>`;
  }
  if (space.type === 'tax') return taxCharacter(space.name === 'Luxury Tax');
  const art = painted[space.name] ?? painted[space.type] ?? 'chance';
  return `<svg class="board-svg-icon tile-art painted-piece" viewBox="0 0 32 32" aria-hidden="true">
    <image href="/pieces/${art}.webp" width="32" height="32"/>
  </svg>`;
}
