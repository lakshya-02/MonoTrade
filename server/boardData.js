const BOARD = require('./board.json');

const COLOR_GROUPS = {
  brown: [1, 3],
  'light-blue': [6, 8, 9],
  pink: [11, 13, 14],
  orange: [16, 18, 19],
  red: [21, 23, 24],
  yellow: [26, 27, 29],
  green: [31, 32, 34],
  'dark-blue': [37, 39],
  railroad: [5, 15, 25, 35],
  utility: [12, 28],
};

module.exports = { BOARD, COLOR_GROUPS };
