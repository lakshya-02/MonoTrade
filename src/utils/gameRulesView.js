export const GROUP_COLORS = {
  brown: '#a1624b',
  lightblue: '#67c7e8',
  'light-blue': '#67c7e8',
  pink: '#e85cae',
  orange: '#d98b32',
  red: '#d95858',
  yellow: '#d6b83f',
  green: '#35a56b',
  blue: '#4267d8',
  'dark-blue': '#4267d8',
  railroad: '#758294',
  utility: '#4aa3a3'
};

const PROPERTY_GROUPS = [
  ['brown', 'Brown'], ['lightblue', 'Light blue'], ['pink', 'Pink'],
  ['orange', 'Orange'], ['red', 'Red'], ['yellow', 'Yellow'],
  ['green', 'Green'], ['blue', 'Dark blue'], ['railroad', 'Railroads'], ['utility', 'Utilities']
];

export function getPortfolioGroup(tile) {
  if (!tile) return 'other';
  if (tile.type === 'railroad' || tile.type === 'utility') return tile.type;
  if (tile.group === 'light-blue') return 'lightblue';
  if (tile.group === 'dark-blue' || tile.group === 'darkblue') return 'blue';
  return PROPERTY_GROUPS.some(([id]) => id === tile.group) ? tile.group : 'other';
}
export function getPortfolioGroupLabel(group) {
  return PROPERTY_GROUPS.find(([id]) => id === group)?.[1] || 'Other';
}
export function sortPortfolioPositions(positions, board) {
  return [...positions].filter(pos => board[pos]).sort((a,b) => {
    const rank = pos => {
      const index = PROPERTY_GROUPS.findIndex(([id]) => id === getPortfolioGroup(board[pos]));
      return index < 0 ? PROPERTY_GROUPS.length : index;
    };
    return rank(a) - rank(b) || a - b;
  });
}

const SHORT_NAMES = {
  'GO': 'GO',
  'Community Chest': 'Chest',
  'Jail / Just Visiting': 'Jail',
  'Go to Jail': 'Go to jail',
  'Free Parking': 'Park',
  'Income Tax': 'Tax',
  'Luxury Tax': 'Tax',
  'Pacific Rail': 'Pacific',
  'Alpine Rail': 'Alpine',
  'Baltic Rail': 'Baltic',
  'Bullet Train': 'Bullet',
  'Rio de Janeiro': 'Rio',
  'Power Grid': 'Power',
  'Water Works': 'Water'
};

export function getShortTileName(space) {
  if (!space?.name) return '';
  if (SHORT_NAMES[space.name]) return SHORT_NAMES[space.name];
  const words = space.name.split(/\s+/).filter(Boolean);
  if (words.length <= 2 && space.name.length <= 12) return space.name;
  return words.slice(0, 2).join(' ');
}

export function getColorGroupPositions(board, group) {
  if (!group) return [];
  return (board || [])
    .filter(space => space?.group === group && space.type === 'property')
    .map(space => space.position);
}

export function getOwnedHouses(player, position) {
  return player?.houses ? (player.houses[position] || 0) : 0;
}

function ownsPosition(player, position) {
  return !!player?.properties?.includes(position);
}

function isMortgaged(state, position) {
  return !!state?.mortgagedProperties?.includes(position);
}

function ownsFullGroup(state, player, property) {
  const groupPositions = getColorGroupPositions(state?.board, property?.group);
  return groupPositions.length > 0 && groupPositions.every(pos => ownsPosition(player, pos));
}

function groupHasMortgage(state, property) {
  return getColorGroupPositions(state?.board, property?.group).some(pos => isMortgaged(state, pos));
}

function groupHasBuildings(state, player, property) {
  return getColorGroupPositions(state?.board, property?.group).some(pos => getOwnedHouses(player, pos) > 0);
}

export function canBuildOnProperty(state, player, property) {
  if (!state || !player || !property || property.type !== 'property') {
    return { allowed: false, reason: 'Not buildable' };
  }
  if (!ownsPosition(player, property.position)) {
    return { allowed: false, reason: 'Not owned' };
  }
  if (isMortgaged(state, property.position)) {
    return { allowed: false, reason: 'Mortgaged' };
  }
  if (!ownsFullGroup(state, player, property)) {
    return { allowed: false, reason: 'Own full set' };
  }
  if (groupHasMortgage(state, property)) {
    return { allowed: false, reason: 'Group mortgaged' };
  }
  const houses = getOwnedHouses(player, property.position);
  if (houses >= 5) {
    return { allowed: false, reason: 'Max buildings' };
  }
  const groupPositions = getColorGroupPositions(state.board, property.group);
  const mustBuildElsewhere = groupPositions.some(pos => pos !== property.position && getOwnedHouses(player, pos) < houses);
  if (mustBuildElsewhere) {
    return { allowed: false, reason: 'Build evenly' };
  }
  if ((player.money || 0) < (property.houseCost || 0)) {
    return { allowed: false, reason: 'Need cash' };
  }
  if (state.auction?.currentBidder === player.id && (player.money || 0) - (property.houseCost || 0) < state.auction.currentBid) {
    return { allowed: false, reason: 'Keep your highest bid funded' };
  }
  return { allowed: true, reason: '' };
}

export function canSellBuildingOnProperty(state, player, property) {
  if (!state || !player || !property || property.type !== 'property') {
    return { allowed: false, reason: 'Not sellable' };
  }
  const houses = getOwnedHouses(player, property.position);
  if (houses <= 0) {
    return { allowed: false, reason: 'No buildings' };
  }
  const groupPositions = getColorGroupPositions(state.board, property.group);
  const mustSellElsewhere = groupPositions.some(pos => pos !== property.position && getOwnedHouses(player, pos) > houses);
  if (mustSellElsewhere) {
    return { allowed: false, reason: 'Sell evenly' };
  }
  return { allowed: true, reason: '' };
}

export function canMortgageProperty(state, player, property) {
  if (!state || !player || !property || !property.price) {
    return { allowed: false, reason: 'Not mortgageable' };
  }
  if (!ownsPosition(player, property.position)) {
    return { allowed: false, reason: 'Not owned' };
  }
  if (isMortgaged(state, property.position)) {
    return { allowed: false, reason: 'Already mortgaged' };
  }
  if (property.type === 'property' && groupHasBuildings(state, player, property)) {
    return { allowed: false, reason: 'Sell buildings first' };
  }
  return { allowed: true, reason: '' };
}

export function canUnmortgageProperty(state, player, property) {
  if (!state || !player || !property || !property.price) {
    return { allowed: false, reason: 'Not mortgageable' };
  }
  if (!ownsPosition(player, property.position)) {
    return { allowed: false, reason: 'Not owned' };
  }
  if (!isMortgaged(state, property.position)) {
    return { allowed: false, reason: 'Not mortgaged' };
  }
  const cost = Math.floor(Math.floor(property.price / 2) * 1.1);
  if ((player.money || 0) < cost) {
    return { allowed: false, reason: 'Need cash' };
  }
  if (state.auction?.currentBidder === player.id && (player.money || 0) - cost < state.auction.currentBid) {
    return { allowed: false, reason: 'Keep your highest bid funded' };
  }
  return { allowed: true, reason: '' };
}

export function getPropertyActionState(state, player, property) {
  const houses = getOwnedHouses(player, property?.position);
  const mortgaged = isMortgaged(state, property?.position);
  return {
    houses,
    isHotel: houses === 5,
    mortgaged,
    build: canBuildOnProperty(state, player, property),
    sell: canSellBuildingOnProperty(state, player, property),
    mortgage: canMortgageProperty(state, player, property),
    unmortgage: canUnmortgageProperty(state, player, property)
  };
}

// Display the server-published range, never sample tax on the client.
export function formatTileAmount(space) {
  if (space?.type === 'tax' && Number.isFinite(space.taxMin) && Number.isFinite(space.taxMax)) return `$${space.taxMin}–${space.taxMax}`;
  const amount = space?.type === 'tax' ? space.amount : space?.price;
  return Number.isFinite(amount) ? `$${amount}` : '';
}