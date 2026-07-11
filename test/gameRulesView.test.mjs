import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canBuildOnProperty,
  canMortgageProperty,
  getShortTileName
} from '../src/utils/gameRulesView.js';

const board = [
  { position: 0, name: 'GO', type: 'go' },
  { position: 1, name: 'Kochi Fort', type: 'property', price: 60, houseCost: 50, group: 'brown' },
  { position: 2, name: 'Community Chest', type: 'community-chest' },
  { position: 3, name: 'Jaipur Bazaar', type: 'property', price: 60, houseCost: 50, group: 'brown' }
];

test('property tile names are abbreviated without losing full labels', () => {
  assert.equal(getShortTileName(board[2]), 'Chest');
  assert.equal(getShortTileName(board[3]), 'Jaipur');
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
