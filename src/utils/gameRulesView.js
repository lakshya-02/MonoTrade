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

const SHORT_NAMES = {
  'GO': 'GO',
  'Community Chest': 'Chest',
  'Jail / Just Visiting': 'Jail',
  'Go to Jail': 'Jail',
  'Free Parking': 'Park',
  'Income Tax': 'Tax',
  'Luxury Tax': 'Tax',
  'Indian Railways': 'Rail',
  'Konkan Rail': 'Konkan',
  'Delhi Metro': 'Metro',
  'Vande Bharat': 'Vande',
  'Kochi Marine': 'Marine',
  'Mumbai Bandra': 'Bandra',
  'Mumbai Point': 'Mumbai',
  'Bengaluru': 'Bluru',
  'Bengaluru Tech': 'Bluru',
  'Chandigarh': 'Chdgrh',
  'Kashmir Valley': 'Kashmir',
  'Andaman Isles': 'Andaman',
  'Jaipur Bazaar': 'Jaipur',
  'Kochi Fort': 'Kochi',
  'Power Grid': 'Power',
  'Water Works': 'Water',
  'Goa Panaji': 'Goa',
  'New Delhi': 'Delhi',
  'Ahmedabad': 'Ahmb',
  'Hyderabad': 'Hyd'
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
