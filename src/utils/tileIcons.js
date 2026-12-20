// Small enamel-style illustrations, drawn in a 32 × 26 frame.
const ink = '#24334b';
const gold = '#ffc447';
const cream = '#fff5d5';
const coral = '#ff6754';
const blue = '#54c5f7';
const jade = '#32c88b';
const path = (fill, d) => `<path fill="${fill}" d="${d}"/>`;
const line = d => path('none', d);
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
  France: path('#002395','M1 3H11V23H1Z') + path('#ed2939','M21 3H31V23H21Z'),
  Japan: dot('#bc002d',16,13,6),
};

function train(color) {
  return line('M11 19L6 24M21 19L26 24M10 23H22')
    + path(color, 'M6 17V7Q6 2 16 2T26 7V17Q26 21 22 21H10Q6 21 6 17Z')
    + path(cream, 'M9 6H23V12H9Z') + line('M16 6V12')
    + dot(gold,11,16,1.8) + dot(gold,21,16,1.8);
}

const special = {
  go: path(jade,'M2 8H16V2L30 13L16 24V18H2Z') + line('M7 13H17'),
  jail: path('#8594ac','M4 3H28V23H4Z') + path(ink,'M7 6H25V20H7Z')
    + path(cream,'M10 5H13V21H10ZM19 5H22V21H19Z') + dot(gold,16,15,4),
  'free-parking': path('#3686ef','M5 2H27V24H5Z')
    + path('#fff','M10 21V5H18A6 6 0 0 1 18 17H15V21ZM15 9V13H18A2 2 0 0 0 18 9Z'),
  'go-to-jail': path('#456ab8','M4 5L16 1L28 5Q28 19 16 25Q4 19 4 5Z')
    + path(gold,'M16 5L18 10L24 11L20 15L21 20L16 17L11 20L12 15L8 11L14 10Z'),
  'community-chest': path('#bf623b','M3 10Q3 4 9 4H23Q29 4 29 10V22H3Z')
    + path(gold,'M3 10H29V14H3ZM6 5H9V22H6ZM23 5H26V22H23Z')
    + path(cream,'M13 10H19V17H13Z'),
  chance: dot('#ed4f93',16,13,12) + '<path d="M12 9C12 3 23 5 20 10L16 14V15M16 20H16.1" fill="none" stroke="white" stroke-width="3.6"/>',
  tax: path(cream,'M5 2H23V23L18 20L14 23L10 20L5 23Z') + line('M9 7H18M9 11H15')
    + dot(coral,22,16,8) + line('M19 19L25 13M19 13H19.5M24 19H24.5'),
  'Luxury Tax': path('#ba73fb','M2 10L9 4H23L30 10L16 24Z') + path('#ffd8fc','M9 10L16 4L23 10L16 24Z') + line('M2 10H30'),
  utility: path(gold,'M16 2H25L18 11H25L10 25L13 15H6Z'),
  'Water Works': path(blue,'M16 1Q6 12 7 17A9 8 0 0 0 25 17Q26 12 16 1Z') + path(cream,'M11 17Q11 13 15 11L13 18Z'),
  railroad: train(coral),
  'Alpine Rail': train(jade),
  'Baltic Rail': train('#b390ec'),
  'Bullet Train': train(blue),
};

export function getTileIcon(space) {
  if (space.type === 'property' && flags[space.country]) {
    return `<svg class="board-svg-icon tile-art city-flag" viewBox="0 0 32 26" aria-hidden="true">
      <rect x="1" y="3" width="30" height="20" fill="white"/>
      ${flags[space.country]}
      <rect x="1" y="3" width="30" height="20" rx="1" fill="none" stroke="${ink}" stroke-width="1.4"/>
    </svg>`;
  }
  const art = special[space.name] ?? special[space.type] ?? special.chance;
  return `<svg class="board-svg-icon tile-art" viewBox="0 0 32 26" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${art}</svg>`;
}
