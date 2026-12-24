const test = require('node:test');
const assert = require('node:assert/strict');
const { GameEngine } = require('../server/gameEngine');

const make = () => new GameEngine('RULES', [{id:'a',username:'A'}, {id:'b',username:'B'}, {id:'c',username:'C'}], {startingMoney:5000});

test('street rent follows base, full set, building and mortgage; normal rent paid once', () => {
  const e = make(), a = e.players.get('a'), b = e.players.get('b');
  a.properties = [1];
  assert.equal(e.calculateRent(e.board[1],7,'a'),2);
  a.properties.push(3);
  assert.equal(e.calculateRent(e.board[1],7,'a'),4);
  a.houses[1] = 1;
  assert.equal(e.calculateRent(e.board[1],7,'a'),10);
  a.houses[1] = 5;
  assert.equal(e.calculateRent(e.board[1],7,'a'),250);
  delete a.houses[1];
  b.position = 1;
  const before = b.money;
  const result = e.resolvePosition('b').find(x=>x.type==='pay-rent');
  assert.equal(result.amount,4);
  assert.equal(a.money,5004);
  assert.equal(b.money,before-4);
  assert.ok(e.mortgageProperty('a',1).success);
  assert.equal(e.calculateRent(e.board[1],7,'a'),0);
  const mortgaged = e.resolvePosition('b');
  assert.ok(mortgaged.some(x=>x.type==='mortgaged-property'));
  assert.equal(b.money,before-4);
});

test('railroad and utility rent, mortgage, crossing GO and tax preserve exact balances', () => {
  const e = make(), a = e.players.get('a'), b = e.players.get('b');
  a.properties = [5,15,25,35,12,28];
  assert.equal(e.calculateRent(e.board[5],8,'a'),200);
  assert.equal(e.calculateRent(e.board[12],8,'a'),80);
  e.mortgagedProperties.add(35);
  e.mortgagedProperties.add(28);
  assert.equal(e.calculateRent(e.board[5],8,'a'),100);
  assert.equal(e.calculateRent(e.board[12],8,'a'),32);
  assert.equal(e.calculateRent(e.board[35],8,'a'),0);
  b.position = 39;
  e.movePlayer('b',1);
  assert.equal(b.position,0);
  assert.equal(b.money,5200);
  e.resolvePosition('b');
  assert.equal(b.money,5200);
  b.position=4;
  assert.equal(e.resolvePosition('b').find(x=>x.type==='tax').amount,200);
  assert.equal(b.money,5000);
});

test('server building and selling require a whole set and even levels; mortgage proceeds and 10% interest', () => {
  const e = make(), a = e.players.get('a');
  a.properties = [1];
  assert.match(e.buildHouse('a',1).error,/all properties/i);
  a.properties.push(3);
  assert.match(e.buildHouse('b',1).error,/not own/i);
  const initial = a.money;
  assert.ok(e.buildHouse('a',1).success);
  assert.match(e.buildHouse('a',1).error,/evenly/i);
  assert.match(e.mortgageProperty('a',3).error,/sell all buildings/i);
  assert.ok(e.buildHouse('a',3).success);
  for (let level=2;level<=5;level++) {
    assert.equal(e.buildHouse('a',1).houses,level);
    assert.equal(e.buildHouse('a',3).houses,level);
  }
  assert.equal(a.money,initial-500);
  assert.match(e.buildHouse('a',1).error,/Maximum buildings/i);
  assert.equal(e.sellHouse('a',1).refund,25);
  assert.match(e.sellHouse('a',1).error,/evenly/i);
  assert.equal(e.sellHouse('a',3).refund,25);
  for(let level=4;level>=1;level--) { assert.ok(e.sellHouse('a',1).success); assert.ok(e.sellHouse('a',3).success); }
  assert.equal(a.money,initial-250);
  assert.equal(e.mortgageProperty('a',1).received,30);
  assert.match(e.buildHouse('a',3).error,/mortgaged/i);
  assert.equal(e.unmortgageProperty('a',1).cost,33);
  assert.equal(a.money,initial-253);
});

test('leading bid remains funded despite proposed building or unmortgage', () => {
  const e = make(), a = e.players.get('a');
  a.properties = [1,3,5];
  a.money = 200;
  e.mortgagedProperties.add(5);
  e.startAuction(6);
  assert.ok(e.placeBid('a',175).success);
  assert.match(e.buildHouse('a',1).error,/bid must remain funded/i);
  assert.match(e.unmortgageProperty('a',5).error,/bid must remain funded/i);
  assert.equal(a.money,200);
  assert.equal(e.resolveAuctionByTimeout().winnerId,'a');
  assert.equal(a.money,25);
});

test('jail release cannot override another turn; card is consumed once; bail debt blocks rolling until liquidation', () => {
  const e = make(), a = e.players.get('a'), b = e.players.get('b');
  e.goToJail('b'); b.money=10; b.hasJailFreeCard=true;
  e.pendingAction={type:'buy-decision',playerId:'a',position:1,price:60};
  assert.match(e.tryLeaveJail('b','pay').error,/own turn/i);
  assert.equal(b.money,10);
  assert.equal(e.pendingAction.playerId,'a');
  e.pendingAction=null;
  e.turnPhase='waiting';
  e.goToJail('a'); a.hasJailFreeCard=true;
  assert.ok(e.tryLeaveJail('a','card').success);
  assert.equal(a.hasJailFreeCard,false);
  assert.equal(a.inJail,false);
  assert.match(e.tryLeaveJail('a','card').error,/not in jail/i);
  e.goToJail('a'); a.money=10; a.properties=[1,3];
  assert.ok(e.tryLeaveJail('a','pay').success);
  assert.equal(e.turnPhase,'pending-action');
  assert.equal(e.pendingAction.amountNeeded,40);
  assert.match(e.rollDice().error,/during this phase/i);
  assert.ok(e.mortgageProperty('a',1).success);
  assert.equal(e.pendingAction.amountNeeded,10);
  assert.ok(e.mortgageProperty('a',3).success);
  assert.equal(e.pendingAction,null);
  assert.equal(e.turnPhase,'waiting');
  assert.equal(a.money,20);
});
