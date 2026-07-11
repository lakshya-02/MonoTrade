const BOARD = [
  // --- Bottom row (0-9) ---
  { position: 0, name: 'GO', type: 'go' },
  { position: 1, name: 'Kochi Fort', type: 'property', price: 60, rent: [2, 10, 30, 90, 160, 250], houseCost: 50, group: 'brown', groupSize: 2 },
  { position: 2, name: 'Community Chest', type: 'community-chest' },
  { position: 3, name: 'Jaipur Bazaar', type: 'property', price: 60, rent: [4, 20, 60, 180, 320, 450], houseCost: 50, group: 'brown', groupSize: 2 },
  { position: 4, name: 'Income Tax', type: 'tax', amount: 200 },
  { position: 5, name: 'Indian Railways', type: 'railroad', price: 200, rent: [25, 50, 100, 200], group: 'railroad', groupSize: 4 },
  { position: 6, name: 'Ahmedabad', type: 'property', price: 100, rent: [6, 30, 90, 270, 400, 550], houseCost: 50, group: 'light-blue', groupSize: 3 },
  { position: 7, name: 'Chance', type: 'chance' },
  { position: 8, name: 'Pune', type: 'property', price: 100, rent: [6, 30, 90, 270, 400, 550], houseCost: 50, group: 'light-blue', groupSize: 3 },
  { position: 9, name: 'Hyderabad', type: 'property', price: 120, rent: [8, 40, 100, 300, 450, 600], houseCost: 50, group: 'light-blue', groupSize: 3 },

  // --- Left column (10-19) ---
  { position: 10, name: 'Jail / Just Visiting', type: 'jail' },
  { position: 11, name: 'Chennai', type: 'property', price: 140, rent: [10, 50, 150, 450, 625, 750], houseCost: 100, group: 'pink', groupSize: 3 },
  { position: 12, name: 'Power Grid', type: 'utility', price: 150, group: 'utility', groupSize: 2 },
  { position: 13, name: 'Bengaluru', type: 'property', price: 140, rent: [10, 50, 150, 450, 625, 750], houseCost: 100, group: 'pink', groupSize: 3 },
  { position: 14, name: 'Mysuru', type: 'property', price: 160, rent: [12, 60, 180, 500, 700, 900], houseCost: 100, group: 'pink', groupSize: 3 },
  { position: 15, name: 'Konkan Rail', type: 'railroad', price: 200, rent: [25, 50, 100, 200], group: 'railroad', groupSize: 4 },
  { position: 16, name: 'Kolkata', type: 'property', price: 180, rent: [14, 70, 200, 550, 750, 950], houseCost: 100, group: 'orange', groupSize: 3 },
  { position: 17, name: 'Community Chest', type: 'community-chest' },
  { position: 18, name: 'Lucknow', type: 'property', price: 180, rent: [14, 70, 200, 550, 750, 950], houseCost: 100, group: 'orange', groupSize: 3 },
  { position: 19, name: 'Chandigarh', type: 'property', price: 200, rent: [16, 80, 220, 600, 800, 1000], houseCost: 100, group: 'orange', groupSize: 3 },

  // --- Top row (20-29) ---
  { position: 20, name: 'Free Parking', type: 'free-parking' },
  { position: 21, name: 'Goa Panaji', type: 'property', price: 220, rent: [18, 90, 250, 700, 875, 1050], houseCost: 150, group: 'red', groupSize: 3 },
  { position: 22, name: 'Chance', type: 'chance' },
  { position: 23, name: 'Kochi Marine', type: 'property', price: 220, rent: [18, 90, 250, 700, 875, 1050], houseCost: 150, group: 'red', groupSize: 3 },
  { position: 24, name: 'Mumbai Bandra', type: 'property', price: 240, rent: [20, 100, 300, 750, 925, 1100], houseCost: 150, group: 'red', groupSize: 3 },
  { position: 25, name: 'Delhi Metro', type: 'railroad', price: 200, rent: [25, 50, 100, 200], group: 'railroad', groupSize: 4 },
  { position: 26, name: 'Agra', type: 'property', price: 260, rent: [22, 110, 330, 800, 975, 1150], houseCost: 150, group: 'yellow', groupSize: 3 },
  { position: 27, name: 'Varanasi', type: 'property', price: 260, rent: [22, 110, 330, 800, 975, 1150], houseCost: 150, group: 'yellow', groupSize: 3 },
  { position: 28, name: 'Water Works', type: 'utility', price: 150, group: 'utility', groupSize: 2 },
  { position: 29, name: 'Amritsar', type: 'property', price: 280, rent: [24, 120, 360, 850, 1025, 1200], houseCost: 150, group: 'yellow', groupSize: 3 },

  // --- Right column (30-39) ---
  { position: 30, name: 'Go to Jail', type: 'go-to-jail' },
  { position: 31, name: 'New Delhi', type: 'property', price: 300, rent: [26, 130, 390, 900, 1100, 1275], houseCost: 200, group: 'green', groupSize: 3 },
  { position: 32, name: 'Mumbai Point', type: 'property', price: 300, rent: [26, 130, 390, 900, 1100, 1275], houseCost: 200, group: 'green', groupSize: 3 },
  { position: 33, name: 'Community Chest', type: 'community-chest' },
  { position: 34, name: 'Bengaluru Tech', type: 'property', price: 320, rent: [28, 150, 450, 1000, 1200, 1400], houseCost: 200, group: 'green', groupSize: 3 },
  { position: 35, name: 'Vande Bharat', type: 'railroad', price: 200, rent: [25, 50, 100, 200], group: 'railroad', groupSize: 4 },
  { position: 36, name: 'Chance', type: 'chance' },
  { position: 37, name: 'Kashmir Valley', type: 'property', price: 350, rent: [35, 175, 500, 1100, 1300, 1500], houseCost: 200, group: 'dark-blue', groupSize: 2 },
  { position: 38, name: 'Luxury Tax', type: 'tax', amount: 100 },
  { position: 39, name: 'Andaman Isles', type: 'property', price: 400, rent: [50, 200, 600, 1400, 1700, 2000], houseCost: 200, group: 'dark-blue', groupSize: 2 },
];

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
