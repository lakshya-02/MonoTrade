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

// Geographic outlines: Natural Earth, public-domain 1:110m Admin 0 Countries
// v5.1.2 (https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/).
// Simplified, latitude-scaled outlines; France and US show their mainland only.
const countryOutlines = {
  "United States": "M4.9 12.9L33.0 12.4L33.5 13.4L36.2 14.0L39.5 13.8L45.3 17.6L45.2 22.3L49.0 20.8L49.2 19.8L51.1 19.8L53.1 18.1L56.4 18.1L58.7 14.9L60.2 15.4L61.0 18.3L57.8 19.7L57.1 21.5L58.0 22.4L54.2 23.3L56.0 23.3L54.0 23.5L53.0 25.8L52.4 25.1L52.9 26.5L52.0 28.0L51.6 25.5L51.6 26.9L50.9 26.7L52.2 30.2L46.6 35.4L47.8 41.3L47.5 43.4L46.2 42.5L44.2 37.3L42.8 37.7L41.5 36.7L38.3 37.1L38.4 38.3L33.1 37.9L30.7 40.0L30.3 42.6L28.8 41.9L26.8 38.1L25.3 37.6L24.7 38.6L23.8 38.2L21.3 35.0L16.7 35.6L13.0 33.8L10.6 34.0L9.2 32.1L7.1 31.4L3.3 24.1L3.8 17.4L3.0 14.0L4.6 14.2L5.1 15.4Z",
  "Brazil": "M33.3 54.0L32.7 51.7L27.7 49.3L32.9 44.9L33.0 43.8L31.6 43.3L32.1 41.0L30.6 40.9L30.1 38.8L27.3 38.4L27.0 35.9L27.9 33.2L26.9 30.7L24.4 30.7L23.9 27.4L17.5 24.4L17.6 22.0L13.7 23.7L10.7 23.7L10.8 21.6L8.6 22.4L7.2 21.6L6.2 19.0L7.6 16.0L11.6 14.7L12.2 10.5L11.4 8.3L12.5 7.7L11.7 6.7L14.7 6.3L15.3 7.5L17.3 7.9L20.2 6.1L19.0 5.7L18.3 3.6L20.5 4.0L23.3 2.9L23.6 2.1L24.6 2.3L25.2 3.7L24.6 5.3L25.9 7.2L29.8 6.6L29.9 5.6L33.9 6.2L36.0 3.4L37.8 6.7L37.2 9.1L39.5 9.3L39.6 10.6L40.6 9.8L44.4 11.1L44.8 12.6L50.9 12.8L54.5 15.4L56.7 15.9L57.8 18.8L57.3 21.0L52.6 26.4L51.8 32.8L49.6 38.2L48.3 39.6L44.8 40.1L40.8 42.2L39.7 43.5L39.2 47.2Z",
  "Peru": "M46.5 14.1L44.0 13.9L38.0 16.8L37.4 20.7L35.7 21.5L35.0 23.2L37.7 27.5L37.1 28.7L39.0 28.9L40.0 30.4L42.5 30.5L44.8 28.8L44.6 33.1L47.5 33.0L50.0 37.5L49.2 42.9L48.1 44.3L48.6 45.4L47.9 46.4L49.1 48.7L46.6 53.3L45.1 54.0L42.3 52.4L42.1 51.2L29.3 43.5L28.1 41.1L28.6 40.3L18.7 22.3L14.5 19.3L15.4 18.0L14.0 15.3L14.9 13.3L17.2 11.5L16.8 14.4L19.1 14.5L20.3 15.9L21.9 14.8L24.1 10.4L27.5 9.3L30.6 6.3L31.4 4.4L31.1 2.3L31.8 2.0L35.9 5.4L37.5 8.4L43.9 8.3L46.1 9.6L44.2 12.5Z",
  "France": "M49.9 11.9L51.8 13.5L57.6 14.6L55.5 18.6L55.0 22.8L53.9 23.8L52.1 23.3L52.2 24.8L49.3 28.1L49.2 30.8L51.1 29.9L52.5 32.5L52.3 34.1L53.5 36.3L52.1 38.1L53.2 42.7L55.3 43.5L54.9 46.0L51.2 49.4L43.3 47.8L37.4 49.7L37.0 53.2L32.3 54.0L27.8 51.3L26.3 52.6L18.9 49.9L17.3 47.6L19.4 44.1L20.1 32.3L13.0 23.1L6.8 20.9L6.4 16.6L11.7 15.3L18.4 16.8L17.2 10.1L21.0 12.6L30.3 8.0L31.5 3.2L35.1 2.0L35.6 4.1L37.5 4.2L42.2 9.3L44.3 8.9L48.7 12.1Z",
  "India": "M57.1 15.7L56.8 17.9L55.5 17.5L53.3 18.9L51.5 24.0L50.2 23.6L49.9 27.0L49.1 27.4L48.2 24.4L47.4 25.6L46.4 24.6L48.5 21.9L44.3 21.3L44.2 20.0L42.0 19.1L41.4 20.4L42.6 21.4L41.1 22.8L42.2 23.3L42.5 28.1L39.2 28.4L38.4 31.0L35.9 32.3L31.0 36.9L31.0 37.8L27.7 39.0L26.9 49.5L26.0 49.6L25.3 51.0L25.8 51.6L24.2 52.2L22.9 54.0L21.3 52.2L16.0 38.8L14.5 28.7L10.7 29.6L8.5 27.3L9.3 26.6L8.8 25.9L6.8 24.3L7.9 23.0L11.7 23.0L10.2 19.0L9.1 18.2L11.0 16.2L13.0 16.3L19.0 8.1L17.6 7.2L16.4 4.2L17.2 3.4L21.8 3.6L23.5 2.0L25.3 4.2L25.8 6.7L25.8 7.7L24.5 7.4L25.0 9.5L29.1 12.0L27.3 14.7L36.2 18.6L41.1 19.2L41.2 16.4L42.3 16.0L42.4 17.9L44.0 18.6L48.0 18.4L47.4 16.6L52.3 13.7L53.8 14.2L55.0 13.4L55.8 14.6L55.2 15.4Z",
  "Sweden": "M20.8 40.8L23.0 36.0L23.6 31.6L22.5 29.6L22.4 24.6L23.5 21.1L25.3 21.1L25.9 19.6L25.2 18.3L30.8 6.1L32.5 6.1L32.9 4.0L36.2 4.6L36.4 2.2L37.5 2.0L42.5 6.4L43.2 13.7L40.2 14.8L38.5 17.4L38.8 19.8L32.7 26.1L31.4 31.4L34.3 36.1L32.7 40.4L30.9 41.3L29.3 51.2L27.2 50.8L26.2 53.8L24.2 54.0Z",
  "Germany": "M47.4 10.3L48.4 13.7L47.2 15.6L48.7 18.0L49.8 21.6L49.5 23.9L51.2 28.2L49.3 29.0L48.2 28.2L39.4 33.9L40.6 38.8L45.2 43.3L43.7 46.5L42.1 47.3L42.3 52.9L41.0 51.5L39.0 51.3L35.9 52.5L32.2 52.2L31.6 54.0L29.4 52.1L28.1 52.5L23.6 50.4L22.7 51.9L19.1 51.8L19.6 47.0L21.8 42.4L15.6 41.1L13.6 39.4L13.9 36.4L13.0 34.9L13.5 30.3L12.8 23.2L15.3 23.2L16.4 20.6L17.5 14.5L16.7 12.2L17.5 10.7L21.1 10.4L21.9 11.9L24.8 8.5L23.6 2.1L26.8 3.0L29.5 2.0L29.6 4.6L33.9 6.2L33.9 8.6L38.2 7.3L40.6 5.5L45.4 8.1Z",
  "Italy": "M24.1 3.1L26.3 3.8L26.8 2.9L30.3 2.0L31.1 3.7L36.3 5.0L35.9 7.4L36.8 9.6L33.9 8.8L31.0 10.6L30.7 14.5L31.9 17.0L35.3 19.5L37.1 23.6L41.1 27.6L44.0 27.5L44.9 28.6L43.8 29.6L52.8 35.5L52.5 38.2L50.5 35.9L47.4 35.1L45.9 38.3L48.5 40.1L48.1 42.7L46.5 43.0L44.6 47.2L43.1 47.6L44.6 42.4L42.1 37.0L35.7 31.4L33.0 31.0L26.9 25.6L24.4 22.7L23.3 17.8L18.5 15.6L13.3 19.0L13.7 16.8L11.7 16.2L10.8 12.3L12.0 10.8L11.1 7.6L12.7 8.6L14.4 8.4L16.4 6.7L17.1 7.5L18.8 7.3L19.6 5.3L22.3 6.0L23.9 5.1ZM39.8 46.4L42.5 46.0L41.2 49.9L41.8 51.5L41.0 54.0L31.3 49.1L31.8 46.5ZM17.9 32.8L19.7 31.3L21.8 34.8L21.3 41.3L19.7 41.0L18.2 42.7L16.9 41.4L15.9 32.5Z",
  "Japan": "M44.8 24.8L42.1 28.4L42.2 32.1L41.1 35.0L41.6 36.8L40.1 39.3L36.4 41.0L31.2 41.2L27.1 45.3L25.2 43.9L25.0 41.2L20.0 42.0L16.5 43.7L13.1 43.8L16.1 46.4L14.1 52.5L12.3 54.0L10.9 52.6L11.6 49.4L9.7 48.3L8.5 45.9L11.3 44.8L17.9 38.2L23.7 37.2L26.8 37.9L29.8 31.5L31.8 33.2L37.7 28.3L39.5 23.9L39.0 19.9L40.2 17.6L43.3 16.9L44.9 21.9ZM52.8 7.7L54.8 6.2L55.5 10.2L51.1 11.2L48.6 14.7L44.0 12.3L42.4 16.2L39.2 16.3L38.8 12.7L40.2 9.9L43.4 9.7L45.1 2.0L48.5 5.7ZM17.2 45.3L18.8 43.1L20.4 43.6L21.6 42.1L23.8 42.8L24.1 44.1L22.5 46.2L21.3 45.1L19.8 45.9L19.0 48.0L17.1 47.0Z",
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

export function getTileIcon(space, { countryMap = false } = {}) {
  if (countryMap && space.type === 'property' && Object.hasOwn(countryOutlines, space.country)) {
    return `<svg class="board-svg-icon tile-art country-map" viewBox="0 0 96 56" aria-hidden="true">
      <path fill="currentColor" stroke="currentColor" stroke-width=".65" stroke-linejoin="round" d="${countryOutlines[space.country]}"/>
      <g class="country-flag-accent" data-country="${space.country}" transform="translate(63 15)">
        <rect x="0" y="2" width="32" height="22" rx="2" fill="#f5f1e6"/>
        <rect x="1" y="3" width="30" height="20" fill="white"/>
        ${flags[space.country]}
        <rect x="1" y="3" width="30" height="20" rx="1" fill="none" stroke="#182f2c" stroke-width="1"/>
      </g>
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
