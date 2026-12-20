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
const water = path(blue, 'M2 21Q9 18 16 21T30 21V24H2Z');
const arch = path(ink, 'M13 23V17Q16 12 19 17V23Z');
const sun = dot(gold, 24, 7, 5);
const palm = path('#b66939','M10 23L14 9H16L15 23Z')
  + path(jade,'M15 8Q18 -2 27 5L19 8Q28 8 25 16L16 11L7 17Q4 10 11 8L3 7Q7 -1 15 8Z');

const landmarks = {
  'Kochi Fort': sun + path(cream,'M4 21L14 4L26 21Z') + line('M14 3V22M7 15L26 13') + water,
  'Jaipur Bazaar': path('#eb866c','M4 23V10H9V6H13L16 2L19 6H23V10H28V23Z')
    + path(gold,'M4 11H28V14H4Z') + arch + line('M8 18V20M24 18V20M16 7V8'),
  Ahmedabad: path('#f9b153','M3 22V18H8V14H13V10H19V14H24V18H29V22Z')
    + path(cream,'M11 10V6L16 2L21 6V10Z') + path(blue,'M11 22L16 15L21 22Z'),
  Pune: path(coral,'M3 23V7H7V10H11V7H21V10H25V7H29V23Z')
    + path(gold,'M15 7V1L24 4L15 6Z') + arch + line('M8 15V17M24 15V17'),
  Hyderabad: path(cream,'M5 23V5L8 1L11 5V10H21V5L24 1L27 5V23Z')
    + path(gold,'M4 6H12V9H4ZM20 6H28V9H20Z') + arch,
  Chennai: path(coral,'M6 23L9 14H11L14 4H18L21 14H23L26 23Z')
    + path(gold,'M10 9H22V12H10ZM6 15H26V18H6Z') + dot(gold,16,4,3),
  Bengaluru: path(blue,'M4 23V11H13V3H22V14H28V23Z') + line('M8 15V18M17 7V9M17 14V16')
    + dot(jade,24,16,6) + line('M24 17V23'),
  Mysuru: path(cream,'M3 23V11H10V8H22V11H29V23Z')
    + path(coral,'M9 10Q8 5 16 1Q24 5 23 10ZM2 12L6 6L10 12ZM22 12L26 6L30 12Z') + arch,
  Kolkata: path(gold,'M3 18L8 4H11L21 9L25 4H27L30 18Z')
    + line('M3 17L10 8L16 17L23 9L29 17M2 18H30') + water,
  Lucknow: path('#f49f69','M4 23V9L16 2L28 9V23H22Q23 13 16 10Q9 13 10 23Z')
    + line('M2 9H9M23 9H30') + dot(gold,16,5,3),
  Chandigarh: path('#ffad56','M13 24V19L3 10Q2 6 6 7L11 10L9 4Q10 1 13 3L16 8L19 2Q22 0 22 5L21 10L28 6Q31 7 28 11L19 19V24Z'),
  'Goa Panaji': sun + palm + water,
  Jodhpur: path('#60b1eb','M2 23V13H8V6H12V9H16V3H24V13H30V23Z')
    + path(cream,'M5 23V17L10 13L15 17V23ZM19 23V16H25V23Z') + line('M20 7V9'),
  'Mumbai Bandra': sun + path(cream,'M2 17L12 3L26 17Z') + line('M12 2V21M2 17H30M6 17L12 7L19 17') + water,
  Agra: path(cream,'M3 23V7L5 4L7 7V17H10V11H22V17H25V7L27 4L29 7V23Z')
    + path('#b2ebef','M9 12Q7 7 16 1Q25 7 23 12Z') + arch,
  Varanasi: path(coral,'M4 21L7 8L11 3L15 8L17 21Z')
    + path(gold,'M9 21V12H18V15H23V18H28V21Z') + water,
  Amritsar: path(gold,'M4 21V12H10V9H22V12H28V21Z')
    + path('#ffe591','M9 10Q10 5 16 2Q22 5 23 10Z') + arch + water,
  'New Delhi': path('#f29755','M5 23V19H7V9H5V5H11V2H21V5H27V9H25V19H27V23H20V16A4 4 0 0 0 12 16V23Z')
    + line('M6 9H26'),
  Surat: path(blue,'M2 10L9 3H23L30 10L16 24Z') + path('#d6ffff','M2 10H30L23 3H9Z')
    + line('M9 10L16 3L23 10L16 24Z'),
  Nagpur: dot('#ff8b28',15,15,9) + path(jade,'M15 7Q18 0 27 2Q26 10 15 7Z')
    + path(cream,'M10 14Q10 10 14 10Z'),
  'Kashmir Valley': sun + path('#609cdf','M1 23L11 6L15 12L20 3L31 23Z')
    + path(cream,'M14 14L20 3L26 14L21 12L18 16Z') + path(jade,'M2 23L6 13L11 23Z'),
  'Andaman Isles': path(gold,'M2 22Q3 16 14 18T30 22Z') + palm + water,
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
  'Konkan Rail': train(jade),
  'Delhi Metro': train('#b390ec'),
  'Vande Bharat': train(blue),
};

export function getTileIcon(space) {
  const art = space.type === 'property'
    ? landmarks[space.name] ?? landmarks.Pune
    : special[space.name] ?? special[space.type] ?? special.chance;
  return `<svg class="board-svg-icon tile-art" viewBox="0 0 32 26" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${art}</svg>`;
}
