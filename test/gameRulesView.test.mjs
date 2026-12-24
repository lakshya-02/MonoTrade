import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canBuildOnProperty,
  canMortgageProperty,
  getShortTileName
} from '../src/utils/gameRulesView.js';

import { createRequire } from 'node:module';
import { getTileIcon } from '../src/utils/tileIcons.js';

const require = createRequire(import.meta.url);
const { BOARD: board, COLOR_GROUPS } = require('../server/boardData.js');
const { CHANCE_CARDS } = require('../server/cardData.js');

test('each city set uses one distinct country flag and all card destinations match the map', () => {
  assert.equal(board[27].name, 'Boston');
  const flags = new Set();
  for (const [group, positions] of Object.entries(COLOR_GROUPS)) {
    const first = board[positions[0]];
    if (first.type !== 'property') continue;
    const flag = getTileIcon(first);
    assert.match(flag, /city-flag/);
    for (const index of positions) {
      assert.equal(board[index].group, group);
      assert.equal(board[index].country, first.country);
      assert.equal(getTileIcon(board[index]), flag);
    }
    flags.add(flag);
  }
  assert.equal(flags.size, 8);
  for (const card of CHANCE_CARDS) {
    if (card.action.type === 'move-to') assert.ok(card.text.includes(board[card.action.position].name));
  }
});

test('property tile names are abbreviated without losing full labels', () => {
  assert.equal(getShortTileName(board[2]), 'Chest');
  assert.equal(getShortTileName(board[14]), 'Rio');
});

test('build action requires owning the full color set', () => {
  const player = { id: 'p1', money: 1500, properties: [1], houses: {} };
  const state = { board, mortgagedProperties: [] };

  const result = canBuildOnProperty(state, player, board[1]);

  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'Own full set');
});

test('build action follows the even building rule', () => {
  const player = { id: 'p1', money: 1500, properties: [1, 3], houses: { 1: 1, 3: 0 } };
  const state = { board, mortgagedProperties: [] };

  const result = canBuildOnProperty(state, player, board[1]);

  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'Build evenly');
});

test('mortgage action is blocked while any building exists in the color group', () => {
  const player = { id: 'p1', money: 1500, properties: [1, 3], houses: { 3: 1 } };
  const state = { board, mortgagedProperties: [] };

  const result = canMortgageProperty(state, player, board[1]);

  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'Sell buildings first');
});

test('portfolio ordering groups color sets before transportation and utilities without mutating player ownership', async () => {
  const { sortPortfolioPositions, getPortfolioGroup, getPortfolioGroupLabel } = await import('../src/utils/gameRulesView.js');
  const board = [];
  for (const tile of [
    {position:1,type:'property',group:'brown'},
    {position:5,type:'railroad',group:'railroad'},
    {position:6,type:'property',group:'light-blue'},
    {position:12,type:'utility',group:'utility'},
    {position:15,type:'railroad',group:'railroad'},
    {position:39,type:'property',group:'blue'}
  ]) board[tile.position] = tile;
  const owned = [12,39,5,6,1,15];
  assert.deepEqual(sortPortfolioPositions(owned, board), [1,6,39,5,15,12]);
  assert.deepEqual(owned, [12,39,5,6,1,15]);
  assert.equal(getPortfolioGroupLabel(getPortfolioGroup(board[6])), 'India');
  assert.equal(getPortfolioGroupLabel('yellow', 'United States'), 'United States');
  assert.equal(getPortfolioGroupLabel('yellow', 'Sweden'), 'Sweden');
  assert.equal(getPortfolioGroupLabel('railroad', 'France'), 'Railroads');
});
