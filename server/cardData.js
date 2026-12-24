const { BOARD } = require('./boardData');

const CHANCE_CARDS = [
  { id: 'chance-1', type: 'chance', text: 'Advance to GO (Collect $200)', action: { type: 'move-to', position: 0 } },
  { id: 'chance-2', type: 'chance', text: `Advance to ${BOARD[39].name} (Collect $200 if you pass GO).`, action: { type: 'move-to', position: 39 } },
  { id: 'chance-3', type: 'chance', text: `Advance to ${BOARD[13].name}. If you pass GO, collect $200.`, action: { type: 'move-to', position: 13 } },
  { id: 'chance-4', type: 'chance', text: 'Advance to the nearest Railroad. If unowned, you may buy it. If owned, pay owner twice the rental.', action: { type: 'nearest-railroad', payMultiplier: 2 } },
  { id: 'chance-5', type: 'chance', text: 'Advance to the nearest Railroad. If unowned, you may buy it. If owned, pay owner twice the rental.', action: { type: 'nearest-railroad', payMultiplier: 2 } },
  { id: 'chance-6', type: 'chance', text: 'Advance to the nearest Utility. If unowned, you may buy it. If owned by another player, pay them 10 times the dice total from this roll.', action: { type: 'nearest-utility', multiplier: 10 } },
  { id: 'chance-7', type: 'chance', text: 'Bank pays you dividend of $50.', action: { type: 'collect', amount: 50 } },
  { id: 'chance-8', type: 'chance', text: 'Get Out of Jail Free.', action: { type: 'jail-free' } },
  { id: 'chance-9', type: 'chance', text: 'Go Back 3 Spaces.', action: { type: 'go-back', spaces: 3 } },
  { id: 'chance-10', type: 'chance', text: 'Go to Jail. Go directly to Jail, do not pass GO, do not collect $200.', action: { type: 'jail' } },
  { id: 'chance-11', type: 'chance', text: 'Make general repairs on all your property. For each house pay $25. For each hotel pay $100.', action: { type: 'repairs', perHouse: 25, perHotel: 100 } },
  { id: 'chance-12', type: 'chance', text: 'Pay poor tax of $15.', action: { type: 'pay', amount: 15 } },
  { id: 'chance-13', type: 'chance', text: `Take a trip to ${BOARD[5].name}. If you pass GO, collect $200.`, action: { type: 'move-to', position: 5 } },
  { id: 'chance-14', type: 'chance', text: `Take a walk in ${BOARD[31].name}. Advance token to ${BOARD[31].name}.`, action: { type: 'move-to', position: 31 } },
  { id: 'chance-15', type: 'chance', text: 'You have been elected Chairman of the Board. Pay each player $50.', action: { type: 'pay-each', amount: 50 } },
  { id: 'chance-16', type: 'chance', text: 'Your building loan matures. Collect $150.', action: { type: 'collect', amount: 150 } },
];

const COMMUNITY_CHEST_CARDS = [
  { id: 'cc-1', type: 'community-chest', text: 'Advance to GO (Collect $200)', action: { type: 'move-to', position: 0 } },
  { id: 'cc-2', type: 'community-chest', text: 'Bank error in your favor. Collect $200.', action: { type: 'collect', amount: 200 } },
  { id: 'cc-3', type: 'community-chest', text: "Doctor's fees. Pay $50.", action: { type: 'pay', amount: 50 } },
  { id: 'cc-4', type: 'community-chest', text: 'From sale of stock you get $50.', action: { type: 'collect', amount: 50 } },
  { id: 'cc-5', type: 'community-chest', text: 'Get Out of Jail Free.', action: { type: 'jail-free' } },
  { id: 'cc-6', type: 'community-chest', text: 'Go to Jail. Go directly to Jail, do not pass GO, do not collect $200.', action: { type: 'jail' } },
  { id: 'cc-7', type: 'community-chest', text: 'Holiday fund matures. Receive $100.', action: { type: 'collect', amount: 100 } },
  { id: 'cc-8', type: 'community-chest', text: 'Income tax refund. Collect $20.', action: { type: 'collect', amount: 20 } },
  { id: 'cc-9', type: 'community-chest', text: 'It is your birthday. Collect $10 from every player.', action: { type: 'collect-each', amount: 10 } },
  { id: 'cc-10', type: 'community-chest', text: 'Life insurance matures. Collect $100.', action: { type: 'collect', amount: 100 } },
  { id: 'cc-11', type: 'community-chest', text: 'Hospital fees. Pay $100.', action: { type: 'pay', amount: 100 } },
  { id: 'cc-12', type: 'community-chest', text: 'School fees. Pay $50.', action: { type: 'pay', amount: 50 } },
  { id: 'cc-13', type: 'community-chest', text: 'Receive consultancy fee. Collect $25.', action: { type: 'collect', amount: 25 } },
  { id: 'cc-14', type: 'community-chest', text: 'You are assessed for street repairs. $40 per house. $115 per hotel.', action: { type: 'repairs', perHouse: 40, perHotel: 115 } },
  { id: 'cc-15', type: 'community-chest', text: 'You have won second prize in a beauty contest. Collect $10.', action: { type: 'collect', amount: 10 } },
  { id: 'cc-16', type: 'community-chest', text: 'You inherit $100.', action: { type: 'collect', amount: 100 } },
];

module.exports = { CHANCE_CARDS, COMMUNITY_CHEST_CARDS };
