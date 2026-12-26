const { BOARD, COLOR_GROUPS } = require('./boardData');
const { randomInt } = require('node:crypto');
const TAX_RULES = require('./taxRules.json');
const { CHANCE_CARDS, COMMUNITY_CHEST_CARDS } = require('./cardData');

class GameEngine {
  constructor(roomCode, players, settings = {}) {
    this.roomCode = roomCode;
    this.board = settings.taxRuleVersion === 1
      ? BOARD.map(space => space.type === 'tax' && TAX_RULES[space.position]
          ? { ...space, ...TAX_RULES[space.position] } : space)
      : BOARD;
    this.colorGroups = COLOR_GROUPS;
    this.settings = settings;

    const startingMoney = typeof settings.startingMoney === 'number' ? settings.startingMoney : 1500;

    this.players = new Map();
    for (const p of players) {
      this.players.set(p.id, {
        id: p.id,
        name: p.username || p.name || 'Player',
        isBot: p.isBot === true,
        avatar: p.avatar,
        color: p.color,
        position: 0,
        money: startingMoney,
        properties: [],
        houses: {},
        hasJailFreeCard: false,
        inJail: false,
        jailTurns: 0,
        isBankrupt: false,
        missedTurns: 0,
        isConnected: true
      });
    }

    this.playerOrder = players.map(p => p.id);
    this.currentPlayerIndex = 0;
    this.turnPhase = 'waiting';
    this.doublesCount = 0;
    this.lastDiceRoll = [0, 0];

    this.chanceDeck = this.shuffleArray([...CHANCE_CARDS]);
    this.chanceDeckIndex = 0;
    this.communityChestDeck = this.shuffleArray([...COMMUNITY_CHEST_CARDS]);
    this.communityChestDeckIndex = 0;

    this.gameStarted = false;
    this.gameOver = false;
    this.endedAt = null;
    this.winner = null;
    this.pendingAction = null;
    this.auction = null;
    this.auctionDurationMs = ((settings.endTurnRuleVersion === 1 ? [4,5] : [5,6,10,15]).includes(settings.auctionSeconds) ? settings.auctionSeconds : 5) * 1000;
    this.trades = new Map();
    this.tradeIdCounter = 0;
    this.actionLog = [];
    this.mortgagedProperties = new Set();

    // Decoupled Match Stats and Ranks tracking
    this.startTime = Date.now();
    this.eliminatedOrder = [];
    this.stats = new Map();
    for (const p of players) {
      this.stats.set(p.id, {
        rentCollected: 0,
        rentPaid: 0,
        propertiesBought: 0,
        jailVisits: 0,
        moneySpent: 0
      });
    }
  }

  shuffleArray(arr) {
    const shuffled = [...arr];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  getCurrentPlayer() {
    return this.players.get(this.playerOrder[this.currentPlayerIndex]);
  }

  rollDice() {
    if (this.gameOver || this.pendingAction || this.auction || (this.turnPhase !== 'waiting' && this.turnPhase !== 'rolling')) {
      return { error: 'Cannot roll dice during this phase' };
    }

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const isDoubles = d1 === d2;
    this.lastDiceRoll = [d1, d2];

    const player = this.getCurrentPlayer();
    const events = [];

    if (player.inJail) {
      if (isDoubles) {
        player.inJail = false;
        player.jailTurns = 0;
        events.push({ type: 'left-jail', method: 'doubles' });
        this.addLog(`${player.name} rolled doubles and left jail!`, 'jail');
        this.movePlayer(player.id, d1 + d2);
        const positionEvents = this.resolvePosition(player.id);
        events.push(...positionEvents);
        this.turnPhase = this.pendingAction ? 'pending-action' : 'end-turn';
      } else {
        player.jailTurns++;
        if (player.jailTurns >= 3) {
          player.money -= 50;
          player.inJail = false;
          player.jailTurns = 0;
          events.push({ type: 'left-jail', method: 'forced-pay' });
          this.addLog(`${player.name} paid $50 after 3 turns in jail.`, 'jail');
          this.movePlayer(player.id, d1 + d2);
          const positionEvents = this.resolvePosition(player.id);
          events.push(...positionEvents);
          
          // Landing can already create a rent debt. Preserve its creditor and owed
          // amount: the negative balance accounts for both bail and the rent.
          if (player.money < 0 && this.pendingAction?.type !== 'must-liquidate') {
            this.pendingAction = {
              type: 'must-liquidate',
              playerId: player.id,
              amountNeeded: Math.abs(player.money),
              creditorId: null
            };
          }
          this.turnPhase = this.pendingAction ? 'pending-action' : 'end-turn';
        } else {
          events.push({ type: 'still-in-jail', turnsLeft: 3 - player.jailTurns });
          this.addLog(`${player.name} failed to roll doubles. Still in jail.`, 'jail');
          this.turnPhase = 'end-turn';
        }
      }

      return {
        dice: [d1, d2],
        isDoubles,
        position: player.position,
        events
      };
    }

    // Not in jail
    if (isDoubles) {
      this.doublesCount++;
      if (this.doublesCount >= 3) {
        this.goToJail(player.id);
        events.push({ type: 'go-to-jail', reason: 'three-doubles' });
        this.addLog(`${player.name} rolled doubles 3 times and goes to jail!`, 'jail');
        this.turnPhase = 'end-turn';
        return {
          dice: [d1, d2],
          isDoubles,
          position: player.position,
          events
        };
      }
    } else {
      this.doublesCount = 0;
    }

    this.movePlayer(player.id, d1 + d2);
    const positionEvents = this.resolvePosition(player.id);
    events.push(...positionEvents);

    if (this.pendingAction) {
      this.turnPhase = 'pending-action';
    } else if (isDoubles && !player.inJail) {
      this.turnPhase = 'rolling';
    } else {
      this.turnPhase = 'end-turn';
    }

    return {
      dice: [d1, d2],
      isDoubles,
      position: player.position,
      events
    };
  }

  movePlayer(playerId, steps) {
    const player = this.players.get(playerId);
    const oldPosition = player.position;
    player.position = (oldPosition + steps) % 40;

    if (player.position < oldPosition) {
      player.money += 200;
      this.addLog(`${player.name} passed GO and collected $200.`, 'info');
    }
  }

  movePlayerTo(playerId, position, collectGo = true) {
    const player = this.players.get(playerId);
    const oldPosition = player.position;

    if (collectGo && position < oldPosition && position !== oldPosition) {
      player.money += 200;
      this.addLog(`${player.name} passed GO and collected $200.`, 'info');
    }

    player.position = position;
  }

  resolvePosition(playerId) {
    const player = this.players.get(playerId);
    const space = this.board[player.position];
    const events = [];

    switch (space.type) {
      case 'property':
      case 'railroad':
      case 'utility': {
        const owner = this.getPropertyOwner(player.position);

        if (!owner) {
          this.pendingAction = {
            type: 'buy-decision',
            playerId: player.id,
            position: player.position,
            price: space.price
          };
          events.push({
            type: 'buy-decision',
            property: space.name,
            price: space.price
          });
          this.addLog(`${player.name} landed on ${space.name} (unowned, $${space.price}).`, 'info');
        } else if (owner.id !== player.id) {
          if (this.mortgagedProperties.has(player.position)) {
            events.push({ type: 'mortgaged-property', property: space.name });
            this.addLog(`${player.name} landed on ${space.name} (mortgaged).`, 'info');
          } else {
            const rent = this.calculateRent(space, this.lastDiceRoll[0] + this.lastDiceRoll[1], owner.id);
            this.payRentTo(player.id, owner.id, rent);

            events.push({
              type: 'pay-rent',
              property: space.name,
              amount: rent,
              toPlayer: owner.name
            });
            this.addLog(`${player.name} landed on ${space.name} and owes $${rent} rent to ${owner.name}.`, 'rent');

            if (player.money < 0) {
              events.push({ type: 'must-liquidate', amountNeeded: Math.abs(player.money), creditorId: owner.id });
            }
          }
        } else {
          events.push({ type: 'own-property', property: space.name });
          this.addLog(`${player.name} landed on their own property ${space.name}.`, 'info');
        }
        break;
      }

      case 'chance': {
        const cardEvents = this.drawCard('chance', playerId);
        events.push(...cardEvents);
        break;
      }

      case 'community-chest': {
        const cardEvents = this.drawCard('community-chest', playerId);
        events.push(...cardEvents);
        break;
      }

      case 'go-to-jail': {
        this.goToJail(playerId);
        events.push({ type: 'go-to-jail', reason: 'landed' });
        this.addLog(`${player.name} landed on Go To Jail!`, 'jail');
        break;
      }

      case 'tax': {
        // Sample only when the server resolves a landing, not on reads or refreshes.
        const amount = this.settings?.taxRuleVersion === 1 && space.taxStep === 10
          ? space.taxMin + randomInt(0, (space.taxMax - space.taxMin) / space.taxStep + 1) * space.taxStep
          : space.amount;
        player.money -= amount;
        events.push({ type: 'tax', name: space.name, amount });
        this.addLog(`${player.name} paid $${amount} for ${space.name}.`, 'rent');

        if (player.money < 0) {
          this.pendingAction = {
            type: 'must-liquidate',
            playerId: player.id,
            amountNeeded: Math.abs(player.money),
            creditorId: null
          };
          events.push({ type: 'must-liquidate', amountNeeded: Math.abs(player.money), creditorId: null });
        }
        break;
      }

      case 'go':
      case 'free-parking':
      case 'jail': {
        this.addLog(`${player.name} landed on ${space.name}.`, 'info');
        break;
      }

      default:
        break;
    }

    return events;
  }

  calculateRent(property, diceRoll, ownerId) {
    if (this.mortgagedProperties.has(property.position)) {
      return 0;
    }

    const owner = this.players.get(ownerId);

    if (property.type === 'railroad') {
      const railroadCount = owner.properties.filter(pos => {
        const space = this.board[pos];
        return space.type === 'railroad' && !this.mortgagedProperties.has(pos);
      }).length;
      return 25 * Math.pow(2, railroadCount - 1);
    }

    if (property.type === 'utility') {
      const utilityCount = owner.properties.filter(pos => {
        const space = this.board[pos];
        return space.type === 'utility' && !this.mortgagedProperties.has(pos);
      }).length;
      return utilityCount >= 2 ? diceRoll * 10 : diceRoll * 4;
    }

    // Property type
    const houseCount = owner.houses[property.position] || 0;

    if (houseCount > 0) {
      return property.rent[houseCount];
    }

    // Check if owner has full color set (doubles base rent)
    const group = this.colorGroups[property.group];
    if (group) {
      const ownsAll = group.every(pos =>
        owner.properties.includes(pos) && !this.mortgagedProperties.has(pos)
      );
      if (ownsAll) {
        return property.rent[0] * 2;
      }
    }

    return property.rent[0];
  }

  payRentTo(payerId, payeeId, amount) {
    const payer = this.players.get(payerId);
    const payee = this.players.get(payeeId);
    if (!payer || !payee) return;

    payer.money -= amount;

    // Track stats
    const payerStats = this.stats.get(payerId);
    if (payerStats) payerStats.rentPaid += amount;
    const payeeStats = this.stats.get(payeeId);
    if (payeeStats) payeeStats.rentCollected += amount;

    if (payer.money >= 0) {
      payee.money += amount;
    } else {
      this.pendingAction = {
        type: 'must-liquidate',
        playerId: payerId,
        amountNeeded: Math.abs(payer.money),
        creditorId: payeeId,
        amountOwed: amount
      };
    }
  }

  buyProperty(playerId, position) {
    const player = this.players.get(playerId);
    const decision = this.pendingAction;
    if (this.gameOver || !player || player.isBankrupt || player !== this.getCurrentPlayer()
      || decision?.type !== 'buy-decision' || decision.playerId !== playerId || decision.position !== position) {
      return { error: 'No matching purchase decision' };
    }
    const space = this.board[position];

    if (!space || (space.type !== 'property' && space.type !== 'railroad' && space.type !== 'utility')) {
      return { error: 'Not a purchasable property' };
    }

    if (this.getPropertyOwner(position)) {
      return { error: 'Property already owned' };
    }

    if (player.money < space.price) {
      return { error: 'Not enough money' };
    }

    player.money -= space.price;
    player.properties.push(position);

    // Track stats
    const pStats = this.stats.get(playerId);
    if (pStats) {
      pStats.propertiesBought++;
      pStats.moneySpent += space.price;
    }

    this.pendingAction = null;
    this.turnPhase = this.doublesCount > 0 ? 'rolling' : 'end-turn';
    this.addLog(`${player.name} bought ${space.name} for $${space.price}.`, 'purchase');

    return {
      success: true,
      property: space.name,
      price: space.price,
      remainingMoney: player.money
    };
  }

  startAuction(position) {
    const space = this.board[position];
    const participants = [];

    for (const [id, player] of this.players) {
      if (!player.isBankrupt) {
        participants.push({
          id: player.id,
          name: player.name,
          passed: false
        });
      }
    }

    const durationMs = this.auctionDurationMs;
    const now = Date.now();
    this.auction = {
      position,
      property: space.name,
      currentBid: 0,
      currentBidder: null,
      mode: 'open',
      durationMs,
      endsAt: now + durationMs,
      hardEndsAt: now + 15000,
      participants,
      currentTurnIndex: 0
    };

    this.pendingAction = null;
    this.turnPhase = 'auction';
    this.addLog(`Auction started for ${space.name}!`, 'info');

    return {
      success: true,
      property: space.name,
      participants: participants.map(p => p.name),
      currentBid: this.auction.currentBid,
      currentBidder: this.auction.currentBidder,
      position: this.auction.position,
      mode: this.auction.mode,
      durationMs: this.auction.durationMs,
      endsAt: this.auction.endsAt
    };
  }

  placeBid(playerId, amount) {
    if (!this.auction) {
      return { error: 'No active auction' };
    }

    const bidAmount = amount;
    if (!Number.isSafeInteger(bidAmount) || bidAmount <= 0) {
      return { error: 'Invalid bid amount' };
    }

    const participant = this.auction.participants.find(p => p.id === playerId);
    if (this.gameOver || Date.now() >= this.auction.endsAt) return { error: 'Auction closed' };
    if (!participant || participant.passed || this.auction.currentBidder === playerId) {
      return { error: 'Not a valid bidder' };
    }

    const player = this.players.get(playerId);
    if (bidAmount <= this.auction.currentBid) {
      return { error: 'Bid must be higher than current bid' };
    }

    if (bidAmount > player.money) {
      return { error: 'Not enough money for this bid' };
    }

    this.auction.currentBid = bidAmount;
    this.auction.currentBidder = playerId;
    if (this.auction.participants.every(p => p.passed || p.id === playerId)) {
      return this._resolveAuction();
    }
    this.auction.hardEndsAt ??= this.auction.endsAt;
    this.auction.endsAt = Math.min(this.auction.hardEndsAt, Date.now() + this.auction.durationMs);
    this.addLog(`${player.name} bid $${bidAmount} on ${this.auction.property}. Auction closes in ${Math.ceil((this.auction.endsAt - Date.now()) / 1000)}s.`, 'info');

    return {
      success: true,
      currentBid: bidAmount,
      bidder: player.name,
      bidderId: playerId,
      endsAt: this.auction.endsAt,
      durationMs: this.auction.durationMs
    };
  }

  passAuction(playerId) {
    if (!this.auction) {
      return { error: 'No active auction' };
    }

    const participant = this.auction.participants.find(p => p.id === playerId);
    if (this.gameOver || Date.now() >= this.auction.endsAt) return { error: 'Auction closed' };
    if (!participant || participant.passed || this.auction.currentBidder === playerId) {
      return { error: 'Not a valid bidder' };
    }

    participant.passed = true;
    const player = this.players.get(playerId);
    this.addLog(`${player.name} passed on the auction.`, 'info');

    const remaining = this.auction.participants.filter(p => !p.passed);

    if (!remaining.length || (remaining.length === 1 && remaining[0].id === this.auction.currentBidder)) {
      return this._resolveAuction();
    }

    return {
      success: true,
      passed: player.name,
      remainingBidders: remaining.length,
      endsAt: this.auction.endsAt,
      durationMs: this.auction.durationMs
    };
  }

  resolveAuctionByTimeout() {
    if (!this.auction) {
      return { error: 'No active auction' };
    }

    this.addLog(`Auction timer expired for ${this.auction.property}.`, 'info');
    return this._resolveAuction();
  }

  _advanceAuctionTurn() {
    const total = this.auction.participants.length;
    let next = (this.auction.currentTurnIndex + 1) % total;
    let loops = 0;

    while (this.auction.participants[next].passed && loops < total) {
      next = (next + 1) % total;
      loops++;
    }

    this.auction.currentTurnIndex = next;
  }

  _resolveAuction() {
    const winner = this.auction.currentBidder;
    const position = this.auction.position;
    const current = this.getCurrentPlayer();
    // A pending purchase after doubles must resume the same player's extra
    // roll, whether the deed sells or remains unsold. Explicit waiting is
    // still required when the former current player surrendered mid-auction.
    const nextPhase = this.auction.nextPhase || (this.doublesCount > 0 && current && !current.inJail && !current.isBankrupt ? 'rolling' : 'end-turn');

    const winnerPlayer = this.players.get(winner);
    if (!winnerPlayer || winnerPlayer.isBankrupt || winnerPlayer.money < this.auction.currentBid) {
      const property = this.auction.property;
      this.addLog(`No one bid on ${property}. Property remains unsold.`, 'info');
      this.auction = null;
      this.turnPhase = nextPhase;
      this.checkDeferredInsolvency();
      return { success: true, result: 'no-buyer', property, position };
    }

    winnerPlayer.money -= this.auction.currentBid;
    winnerPlayer.properties.push(this.auction.position);

    // Track stats
    const pStats = this.stats.get(winner);
    if (pStats) {
      pStats.propertiesBought++;
      pStats.moneySpent += this.auction.currentBid;
    }

    const property = this.auction.property;
    const bid = this.auction.currentBid;
    this.addLog(`${winnerPlayer.name} won the auction for ${property} at $${bid}.`, 'purchase');

    this.auction = null;
    this.turnPhase = nextPhase;
    this.checkDeferredInsolvency();

    return {
      success: true,
      result: 'sold',
      winner: winnerPlayer.name,
      winnerId: winner,
      property,
      position,
      price: bid
    };
  }

  buildHouse(playerId, position) {
    const player = this.players.get(playerId);
    if (!player || player.isBankrupt || this.gameOver) return { error: 'This player cannot manage properties.' };
    const space = this.board[position];

    if (!space || space.type !== 'property') {
      return { error: 'Not a buildable property' };
    }

    if (!player.properties.includes(position)) {
      return { error: 'You do not own this property' };
    }

    if (this.mortgagedProperties.has(position)) {
      return { error: 'Property is mortgaged' };
    }

    // Check full color set
    const group = this.colorGroups[space.group];
    if (!group) {
      return { error: 'Invalid property group' };
    }

    const ownsAll = group.every(pos => player.properties.includes(pos));
    if (!ownsAll) {
      return { error: 'Must own all properties in color group' };
    }

    // Check no mortgaged properties in group
    const hasMortgaged = group.some(pos => this.mortgagedProperties.has(pos));
    if (hasMortgaged) {
      return { error: 'Cannot build while any property in group is mortgaged' };
    }

    const currentHouses = player.houses[position] || 0;
    if (currentHouses >= 5) {
      return { error: 'Maximum buildings reached (hotel)' };
    }

    // Even building rule: cannot build on this property if any other in group has fewer houses
    for (const pos of group) {
      const otherHouses = player.houses[pos] || 0;
      if (pos !== position && otherHouses < currentHouses) {
        return { error: 'Must build evenly across color group' };
      }
    }

    const cost = space.houseCost;
    if (player.money < cost) {
      return { error: 'Not enough money' };
    }

    if (this.auction?.currentBidder === playerId && player.money - cost < this.auction.currentBid) return { error: 'The highest auction bid must remain funded.' };
    player.money -= cost;
    player.houses[position] = currentHouses + 1;

    const buildingType = player.houses[position] === 5 ? 'hotel' : 'house';
    this.addLog(`${player.name} built a ${buildingType} on ${space.name} for $${cost}.`, 'purchase');

    return {
      success: true,
      property: space.name,
      houses: player.houses[position],
      cost,
      remainingMoney: player.money
    };
  }

  sellHouse(playerId, position) {
    const player = this.players.get(playerId);
    if (!player || player.isBankrupt || this.gameOver) return { error: 'This player cannot manage properties.' };
    const space = this.board[position];

    if (!space || space.type !== 'property') {
      return { error: 'Not a property with buildings' };
    }

    if (!player.properties.includes(position)) {
      return { error: 'You do not own this property' };
    }

    const currentHouses = player.houses[position] || 0;
    if (currentHouses <= 0) {
      return { error: 'No buildings to sell' };
    }

    // Even building rule: cannot sell from this property if any other in group has more houses
    const group = this.colorGroups[space.group];
    for (const pos of group) {
      const otherHouses = player.houses[pos] || 0;
      if (pos !== position && otherHouses > currentHouses) {
        return { error: 'Must sell evenly across color group' };
      }
    }

    const refund = Math.floor(space.houseCost / 2);
    player.money += refund;
    player.houses[position] = currentHouses - 1;
    this.checkResolveLiquidation(playerId);

    if (player.houses[position] === 0) {
      delete player.houses[position];
    }

    this.addLog(`${player.name} sold a building on ${space.name} for $${refund}.`, 'purchase');

    return {
      success: true,
      property: space.name,
      houses: player.houses[position] || 0,
      refund,
      remainingMoney: player.money
    };
  }

  mortgageProperty(playerId, position) {
    const player = this.players.get(playerId);
    if (!player || player.isBankrupt || this.gameOver) return { error: 'This player cannot manage properties.' };
    const space = this.board[position];

    if (!player.properties.includes(position)) {
      return { error: 'You do not own this property' };
    }

    if (this.mortgagedProperties.has(position)) {
      return { error: 'Property is already mortgaged' };
    }

    // Check no houses in group
    if (space.type === 'property' && space.group) {
      const group = this.colorGroups[space.group];
      if (group) {
        for (const pos of group) {
          if ((player.houses[pos] || 0) > 0) {
            return { error: 'Must sell all buildings in color group before mortgaging' };
          }
        }
      }
    }

    const mortgageValue = Math.floor(space.price / 2);
    player.money += mortgageValue;
    this.mortgagedProperties.add(position);
    this.checkResolveLiquidation(playerId);

    this.addLog(`${player.name} mortgaged ${space.name} for $${mortgageValue}.`, 'info');

    return {
      success: true,
      property: space.name,
      received: mortgageValue,
      remainingMoney: player.money
    };
  }

  unmortgageProperty(playerId, position) {
    const player = this.players.get(playerId);
    if (!player || player.isBankrupt || this.gameOver) return { error: 'This player cannot manage properties.' };
    const space = this.board[position];

    if (!player.properties.includes(position)) {
      return { error: 'You do not own this property' };
    }

    if (!this.mortgagedProperties.has(position)) {
      return { error: 'Property is not mortgaged' };
    }

    const mortgageValue = Math.floor(space.price / 2);
    const unmortgageCost = Math.floor(mortgageValue * 1.1);

    if (player.money < unmortgageCost) {
      return { error: 'Not enough money to unmortgage' };
    }

    if (this.auction?.currentBidder === playerId && player.money - unmortgageCost < this.auction.currentBid) return { error: 'The highest auction bid must remain funded.' };
    player.money -= unmortgageCost;
    this.mortgagedProperties.delete(position);

    this.addLog(`${player.name} unmortgaged ${space.name} for $${unmortgageCost}.`, 'purchase');

    return {
      success: true,
      property: space.name,
      cost: unmortgageCost,
      remainingMoney: player.money
    };
  }

  proposeTrade(fromId, toId, offer, request) {
    if (this.gameOver) return { error: 'Game over' };
    const fromPlayer = this.players.get(fromId);
    const toPlayer = this.players.get(toId);

    if (!fromPlayer || !toPlayer) {
      return { error: 'Invalid player' };
    }

    if (fromPlayer.isBankrupt || toPlayer.isBankrupt) {
      return { error: 'Cannot trade with bankrupt player' };
    }
    if (!fromPlayer.isConnected || !toPlayer.isConnected) return { error: 'A trade participant is offline' };

    const offerProps = offer?.properties ?? [];
    const requestProps = request?.properties ?? [];
    const offerMoney = offer?.money ?? 0;
    const requestMoney = request?.money ?? 0;
    if (fromId === toId || !Number.isSafeInteger(offerMoney) || !Number.isSafeInteger(requestMoney)) {
      return { error: 'Invalid trade' };
    }
    for (const properties of [offerProps, requestProps]) {
      if (!Array.isArray(properties) || properties.length > 40 || !properties.every(p => Number.isSafeInteger(p) && p >= 0 && p < this.board.length)
        || new Set(properties).size !== properties.length) {
        return { error: 'Invalid trade properties' };
      }
    }

    // Validate offered properties belong to fromPlayer
    for (const pos of offerProps) {
      const posInt = parseInt(pos, 10);
      if (!fromPlayer.properties.includes(posInt)) {
        return { error: 'You do not own an offered property' };
      }
      
      // Enforce rule: cannot trade properties in a color group with houses
      const space = this.board[posInt];
      if (space && space.group) {
        const group = this.colorGroups[space.group];
        if (group && group.some(p => (fromPlayer.houses[p] || 0) > 0)) {
          return { error: 'Must sell all buildings in the color group before trading' };
        }
      }
    }

    // Validate requested properties belong to toPlayer
    for (const pos of requestProps) {
      const posInt = parseInt(pos, 10);
      if (!toPlayer.properties.includes(posInt)) {
        return { error: 'Requested property not owned by target player' };
      }

      // Enforce rule: cannot trade properties in a color group with houses
      const space = this.board[posInt];
      if (space && space.group) {
        const group = this.colorGroups[space.group];
        if (group && group.some(p => (toPlayer.houses[p] || 0) > 0)) {
          return { error: 'Must sell all buildings in the color group before trading' };
        }
      }
    }

    // Validate money
    if (offerMoney < 0 || requestMoney < 0) {
      return { error: 'Invalid money amount' };
    }

    if (offerMoney > 0 && offerMoney > fromPlayer.money) {
      return { error: 'Not enough money to offer' };
    }

    if (requestMoney > 0 && requestMoney > toPlayer.money) {
      return { error: 'Target player does not have enough money' };
    }

    if (!offerProps.length && !requestProps.length && !offerMoney && !requestMoney) {
      return { error: 'A trade needs cash or property' };
    }
    for (const trade of this.trades.values()) {
      if (trade.status === 'pending' && [fromId, toId].some(id => id === trade.fromId || id === trade.toId)) {
        return { error: 'Finish the pending trade first' };
      }
    }
    const tradeId = this.tradeIdCounter++;
    const trade = {
      id: tradeId,
      tradeId,
      fromId,
      toId,
      offer: {
        properties: offerProps,
        money: offerMoney
      },
      request: {
        properties: requestProps,
        money: requestMoney
      },
      status: 'pending'
    };

    for (const [id, old] of this.trades) {
      if (this.trades.size < 100) break;
      if (old.status !== 'pending') this.trades.delete(id);
    }
    this.trades.set(tradeId, trade);

    return {
      success: true,
      tradeId,
      trade
    };
  }

  respondTrade(playerId, tradeId, accepted) {
    if (this.gameOver) return { error: 'Game over' };
    if (typeof accepted !== 'boolean' || !Number.isSafeInteger(tradeId)) return { error: 'Invalid trade response' };
    const trade = this.trades.get(tradeId);
    if (!trade) {
      return { error: 'Trade not found' };
    }

    if (trade.status !== 'pending') {
      return { error: 'Trade is no longer pending' };
    }

    const fromPlayer = this.players.get(trade.fromId);
    const toPlayer = this.players.get(trade.toId);

    // Only players involved in the trade can respond
    if (trade.toId !== playerId && trade.fromId !== playerId) {
      return { error: 'You are not part of this trade' };
    }

    if (accepted && trade.toId !== playerId) return { error: 'Only the recipient can accept a trade' };
    if (!accepted) {
      trade.status = 'rejected';
      return { success: true, result: 'rejected' };
    }

    const invalid = error => {
      trade.status = 'invalid';
      return { error };
    };
    if (!fromPlayer || !toPlayer || fromPlayer.isBankrupt || toPlayer.isBankrupt
        || !fromPlayer.isConnected || !toPlayer.isConnected) return invalid('A trade participant is no longer eligible');
    if (trade.endsAt != null && Date.now() >= trade.endsAt) return invalid('Trade has expired');

    const offerProps = trade.offer?.properties || [];
    const requestProps = trade.request?.properties || [];
    const offerMoney = Number(trade.offer?.money || 0);
    const requestMoney = Number(trade.request?.money || 0);

    // Re-validate before executing
    for (const pos of offerProps) {
      const posInt = parseInt(pos, 10);
      if (!fromPlayer.properties.includes(posInt)) {
        return invalid('Trade is no longer valid - offered property not owned');
      }

      // Check buildings again
      const space = this.board[posInt];
      if (space && space.group) {
        const group = this.colorGroups[space.group];
        if (group && group.some(p => (fromPlayer.houses[p] || 0) > 0)) {
          return invalid('Must sell all buildings in the color group before trading');
        }
      }
    }

    for (const pos of requestProps) {
      const posInt = parseInt(pos, 10);
      if (!toPlayer.properties.includes(posInt)) {
        return invalid('Trade is no longer valid - requested property not owned');
      }

      // Check buildings again
      const space = this.board[posInt];
      if (space && space.group) {
        const group = this.colorGroups[space.group];
        if (group && group.some(p => (toPlayer.houses[p] || 0) > 0)) {
          return invalid('Must sell all buildings in the color group before trading');
        }
      }
    }

    if (offerMoney > 0 && offerMoney > fromPlayer.money) {
      return invalid('Trade is no longer valid - not enough money');
    }

    if (requestMoney > 0 && requestMoney > toPlayer.money) {
      return invalid('Trade is no longer valid - target player does not have enough money');
    }

    const leader = this.auction?.currentBidder;
    if ((leader === trade.fromId && fromPlayer.money - offerMoney + requestMoney < this.auction.currentBid)
      || (leader === trade.toId && toPlayer.money - requestMoney + offerMoney < this.auction.currentBid)) {
      return invalid('The highest bid must remain funded until the auction closes');
    }

    // Liens belong to the spaces and remain until the new owner pays them off.
    for (const pos of offerProps) {
      const posInt = parseInt(pos, 10);
      fromPlayer.properties = fromPlayer.properties.filter(p => p !== posInt);
      toPlayer.properties.push(posInt);
    }

    for (const pos of requestProps) {
      const posInt = parseInt(pos, 10);
      toPlayer.properties = toPlayer.properties.filter(p => p !== posInt);
      fromPlayer.properties.push(posInt);
    }

    // Swap money
    fromPlayer.money -= offerMoney;
    fromPlayer.money += requestMoney;
    toPlayer.money += offerMoney;
    toPlayer.money -= requestMoney;

    this.checkResolveLiquidation(trade.fromId);
    this.checkResolveLiquidation(trade.toId);

    trade.status = 'accepted';
    this.addLog(`${toPlayer.name} accepted the trade from ${fromPlayer.name}.`, 'system');

    return { success: true, result: 'accepted' };
  }

  drawCard(type, playerId) {
    const player = this.players.get(playerId);
    const events = [];
    let card;

    if (type === 'chance') {
      card = this.chanceDeck[this.chanceDeckIndex];
      this.chanceDeckIndex = (this.chanceDeckIndex + 1) % this.chanceDeck.length;
    } else {
      card = this.communityChestDeck[this.communityChestDeckIndex];
      this.communityChestDeckIndex = (this.communityChestDeckIndex + 1) % this.communityChestDeck.length;
    }

    events.push({ type: 'card-drawn', cardType: type, card: card.text });
    this.addLog(`${player.name} drew: "${card.text}"`, 'card');

    switch (card.action.type) {
      case 'move-to': {
        this.movePlayerTo(playerId, card.action.position, true);
        const positionEvents = this.resolvePosition(playerId);
        events.push(...positionEvents);
        break;
      }

      case 'collect': {
        player.money += card.action.amount;
        events.push({ type: 'collect', amount: card.action.amount });
        this.addLog(`${player.name} collected $${card.action.amount}.`, 'info');
        break;
      }

      case 'pay': {
        player.money -= card.action.amount;
        events.push({ type: 'pay', amount: card.action.amount });
        this.addLog(`${player.name} paid $${card.action.amount}.`, 'info');

        if (player.money < 0) {
          this.pendingAction = {
            type: 'must-liquidate',
            playerId: player.id,
            amountNeeded: Math.abs(player.money),
            creditorId: null
          };
          events.push({ type: 'must-liquidate', amountNeeded: Math.abs(player.money), creditorId: null });
        }
        break;
      }

      case 'pay-each': {
        const amount = card.action.amount;
        let totalPaid = 0;
        for (const [id, otherPlayer] of this.players) {
          if (id !== playerId && !otherPlayer.isBankrupt) {
            player.money -= amount;
            otherPlayer.money += amount;
            totalPaid += amount;
          }
        }
        events.push({ type: 'pay-each', amountEach: amount, total: totalPaid });
        this.addLog(`${player.name} paid $${amount} to each player (total $${totalPaid}).`, 'info');

        if (player.money < 0) {
          this.pendingAction = {
            type: 'must-liquidate',
            playerId: player.id,
            amountNeeded: Math.abs(player.money),
            creditorId: null
          };
          events.push({ type: 'must-liquidate', amountNeeded: Math.abs(player.money), creditorId: null });
        }
        break;
      }

      case 'collect-each': {
        const amount = card.action.amount;
        let totalCollected = 0;
        for (const [id, otherPlayer] of this.players) {
          if (id !== playerId && !otherPlayer.isBankrupt) {
            otherPlayer.money -= amount;
            player.money += amount;
            totalCollected += amount;
          }
        }
        events.push({ type: 'collect-each', amountEach: amount, total: totalCollected });
        this.addLog(`${player.name} collected $${amount} from each player (total $${totalCollected}).`, 'info');
        break;
      }

      case 'jail': {
        this.goToJail(playerId);
        events.push({ type: 'go-to-jail', reason: 'card' });
        break;
      }

      case 'jail-free': {
        player.hasJailFreeCard = true;
        events.push({ type: 'jail-free-card' });
        this.addLog(`${player.name} received a Get Out of Jail Free card.`, 'card');
        break;
      }

      case 'go-back': {
        const newPosition = (player.position - card.action.spaces + 40) % 40;
        player.position = newPosition;
        events.push({ type: 'go-back', spaces: card.action.spaces, newPosition });
        this.addLog(`${player.name} moved back ${card.action.spaces} spaces.`, 'info');
        const positionEvents = this.resolvePosition(playerId);
        events.push(...positionEvents);
        break;
      }

      case 'repairs': {
        let totalCost = 0;
        for (const [pos, count] of Object.entries(player.houses)) {
          if (count === 5) {
            totalCost += card.action.perHotel;
          } else {
            totalCost += count * card.action.perHouse;
          }
        }
        player.money -= totalCost;
        events.push({ type: 'repairs', cost: totalCost });
        this.addLog(`${player.name} paid $${totalCost} for repairs.`, 'info');

        if (player.money < 0) {
          this.pendingAction = {
            type: 'must-liquidate',
            playerId: player.id,
            amountNeeded: Math.abs(player.money),
            creditorId: null
          };
          events.push({ type: 'must-liquidate', amountNeeded: Math.abs(player.money), creditorId: null });
        }
        break;
      }

      case 'nearest-railroad': {
        const nearestRR = this.findNearestRailroad(player.position);
        this.movePlayerTo(playerId, nearestRR, true);
        const rrSpace = this.board[nearestRR];
        const rrOwner = this.getPropertyOwner(nearestRR);

        if (!rrOwner) {
          this.pendingAction = {
            type: 'buy-decision',
            playerId: player.id,
            position: nearestRR,
            price: rrSpace.price
          };
          events.push({ type: 'buy-decision', property: rrSpace.name, price: rrSpace.price });
        } else if (rrOwner.id !== player.id) {
          if (this.mortgagedProperties.has(nearestRR)) {
            events.push({ type: 'mortgaged-property', property: rrSpace.name });
          } else {
            const normalRent = this.calculateRent(rrSpace, 0, rrOwner.id);
            const doubleRent = normalRent * 2;
            this.payRentTo(player.id, rrOwner.id, doubleRent);
            events.push({ type: 'pay-rent', property: rrSpace.name, amount: doubleRent, toPlayer: rrOwner.name, doubled: true });
            this.addLog(`${player.name} landed on ${rrSpace.name} and owes $${doubleRent} (double rent) to ${rrOwner.name}.`, 'rent');

            if (player.money < 0) {
              events.push({ type: 'must-liquidate', amountNeeded: Math.abs(player.money), creditorId: rrOwner.id });
            }
          }
        }
        break;
      }

      case 'nearest-utility': {
        const nearestUtil = this.findNearestUtility(player.position);
        this.movePlayerTo(playerId, nearestUtil, true);
        const utilSpace = this.board[nearestUtil];
        const utilOwner = this.getPropertyOwner(nearestUtil);

        if (!utilOwner) {
          this.pendingAction = {
            type: 'buy-decision',
            playerId: player.id,
            position: nearestUtil,
            price: utilSpace.price
          };
          events.push({ type: 'buy-decision', property: utilSpace.name, price: utilSpace.price });
        } else if (utilOwner.id !== player.id) {
          if (this.mortgagedProperties.has(nearestUtil)) {
            events.push({ type: 'mortgaged-property', property: utilSpace.name });
          } else {
            const diceSum = this.lastDiceRoll[0] + this.lastDiceRoll[1];
            const rent = diceSum * 10;
            this.payRentTo(player.id, utilOwner.id, rent);
            events.push({ type: 'pay-rent', property: utilSpace.name, amount: rent, toPlayer: utilOwner.name, multiplied: true });
            this.addLog(`${player.name} landed on ${utilSpace.name} and owes $${rent} (10x dice) to ${utilOwner.name}.`, 'rent');

            if (player.money < 0) {
              events.push({ type: 'must-liquidate', amountNeeded: Math.abs(player.money), creditorId: utilOwner.id });
            }
          }
        }
        break;
      }

      default:
        break;
    }

    return events;
  }

  goToJail(playerId) {
    const player = this.players.get(playerId);
    player.position = 10;
    player.inJail = true;
    player.jailTurns = 0;
    this.doublesCount = 0;
    this.addLog(`${player.name} went to jail!`, 'jail');

    // Track stats
    const pStats = this.stats.get(playerId);
    if (pStats) {
      pStats.jailVisits++;
    }
  }

  tryLeaveJail(playerId, method) {
    const player = this.players.get(playerId);
    if (this.gameOver || !player || player.isBankrupt || player !== this.getCurrentPlayer()
        || this.pendingAction || this.auction || !['waiting','rolling'].includes(this.turnPhase)) {
      return { error: 'Jail release is only available before rolling on your own turn.' };
    }

    if (!player.inJail) {
      return { error: 'Player is not in jail' };
    }

    if (method === 'pay') {
      player.money -= 50;
      player.inJail = false;
      player.jailTurns = 0;
      this.addLog(`${player.name} paid $50 bail to leave jail.`, 'jail');
      
      if (player.money < 0) {
        this.pendingAction = {
          type: 'must-liquidate',
          playerId: player.id,
          amountNeeded: Math.abs(player.money),
          creditorId: null,
          resumePhase: 'waiting'
        };
        this.turnPhase = 'pending-action';
      }
      return { success: true, method: 'pay' };
    }

    if (method === 'card') {
      if (!player.hasJailFreeCard) {
        return { error: 'No Get Out of Jail Free card' };
      }
      player.hasJailFreeCard = false;
      player.inJail = false;
      player.jailTurns = 0;
      this.addLog(`${player.name} used a Get Out of Jail Free card.`, 'jail');
      return { success: true, method: 'card' };
    }

    return { error: 'Invalid method. Use "pay" or "card".' };
  }

  endTurn() {
    const currentPlayer = this.getCurrentPlayer();

    // If doubles were rolled and not in jail, player gets another turn
    if (this.doublesCount > 0 && !currentPlayer.inJail && !currentPlayer.isBankrupt) {
      this.turnPhase = 'rolling';
      return {
        extraTurn: true,
        currentPlayer: currentPlayer.name,
        reason: 'doubles'
      };
    }

    // Advance to next non-bankrupt player
    this.doublesCount = 0;
    let attempts = 0;
    do {
      this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.playerOrder.length;
      attempts++;
    } while (
      this.players.get(this.playerOrder[this.currentPlayerIndex]).isBankrupt &&
      attempts < this.playerOrder.length
    );

    // Check win condition
    const activePlayers = this.playerOrder.filter(
      id => !this.players.get(id).isBankrupt
    );

    if (activePlayers.length === 0 || (!this.settings.soloMode && activePlayers.length <= 1)) {
      this.gameOver = true;
      this.endedAt ??= Date.now();
      this.winner = activePlayers[0] || null;
      const winnerPlayer = this.winner ? this.players.get(this.winner) : null;
      this.addLog(`Game Over! ${winnerPlayer ? winnerPlayer.name : 'No one'} wins!`, 'system');
      return {
        gameOver: true,
        winner: winnerPlayer
          ? { id: winnerPlayer.id, name: winnerPlayer.name }
          : null
      };
    }

    // Handle disconnected players
    const nextPlayer = this.getCurrentPlayer();
    if (!nextPlayer.isConnected && activePlayers.some(id => this.players.get(id).isConnected)) {
      nextPlayer.missedTurns = (nextPlayer.missedTurns || 0) + 1;
      this.turnPhase = 'waiting';
      return this.endTurn();
    }

    // If the previous player quit mid-auction, the next player still owes a roll.
    if (this.auction) this.auction.nextPhase = 'waiting';
    this.turnPhase = this.auction ? 'auction' : 'waiting';
    this.pendingAction = null;
    this.checkDeferredInsolvency();

    return {
      extraTurn: false,
      currentPlayer: nextPlayer.name,
      currentPlayerId: nextPlayer.id
    };
  }

  // Birthday/card payments to another player are settled immediately. If that
  // charge made a noncurrent player's balance negative, they must raise cash
  // before their next roll; the recipient has already been paid.
  checkDeferredInsolvency() {
    if (this.turnPhase !== 'waiting' || this.pendingAction || this.gameOver) return;
    const player = this.getCurrentPlayer();
    if (!player || player.isBankrupt || player.money >= 0) return;
    this.pendingAction = {
      type: 'must-liquidate',
      playerId: player.id,
      amountNeeded: -player.money,
      creditorId: null,
      amountOwed: 0,
      resumePhase: 'waiting',
    };
    this.turnPhase = 'pending-action';
    this.addLog(`${player.name} must raise $${-player.money} before rolling.`, 'info');
  }

  checkBankruptcy(playerId) {
    const player = this.players.get(playerId);

    // Calculate total asset value
    let totalAssets = player.money;

    for (const pos of player.properties) {
      const space = this.board[pos];

      // Houses/hotels (sell at half cost)
      const houses = player.houses[pos] || 0;
      if (houses > 0 && space.houseCost) {
        totalAssets += houses * Math.floor(space.houseCost / 2);
      }

      // Mortgage value (if not already mortgaged)
      if (!this.mortgagedProperties.has(pos)) {
        totalAssets += Math.floor(space.price / 2);
      }
    }

    return totalAssets >= 0;
  }

  checkResolveLiquidation(playerId) {
    const player = this.players.get(playerId);
    if (player && this.pendingAction?.type === 'must-liquidate' && this.pendingAction.playerId === playerId) {
      if (player.money < 0) {
        this.pendingAction.amountNeeded = Math.abs(player.money);
        return;
      }
      if (this.pendingAction.creditorId && this.pendingAction.amountOwed) {
        const creditor = this.players.get(this.pendingAction.creditorId);
        if (creditor) {
          creditor.money += this.pendingAction.amountOwed;
          this.addLog(`${player.name} paid $${this.pendingAction.amountOwed} rent to ${creditor.name}.`, 'rent');
        }
      }
      const resumePhase = this.pendingAction.resumePhase;
      this.pendingAction = null;
      this.turnPhase = resumePhase === 'waiting' ? 'waiting' : this.doublesCount > 0 ? 'rolling' : 'end-turn';
      this.addLog(`${player.name} resolved debt and can now continue.`);
    }
  }

  bankruptPlayer(playerId, creditorId = null) {
    const player = this.players.get(playerId);
    if (!player || player.isBankrupt) return;

    player.isBankrupt = true;
    if (this.pendingAction?.creditorId === playerId) this.pendingAction.creditorId = null;
    this.eliminatedOrder.push(playerId);
    for (const trade of this.trades.values()) {
      if (trade.status === 'pending' && (trade.fromId === playerId || trade.toId === playerId)) {
        trade.status = 'invalid';
      }
    }
    if (this.auction) {
      const participant = this.auction.participants.find(p => p.id === playerId);
      if (participant) participant.passed = true;
      if (this.auction.currentBidder === playerId) {
        this.auction.currentBidder = null;
        this.auction.currentBid = 0;
      }
    }

    this.addLog(`${player.name} is bankrupt!`);

    const creditor = this.players.get(creditorId);
    if (creditor && !creditor.isBankrupt) {
      // Transfer all assets to creditor

      // Transfer properties
      for (const pos of player.properties) {
        creditor.properties.push(pos);

        // Transfer houses
        if (player.houses[pos]) {
          creditor.houses[pos] = player.houses[pos];
        }
      }

      // Transfer remaining money (pre-rent cash)
      let amountOwed = 0;
      if (this.pendingAction && this.pendingAction.type === 'must-liquidate' && this.pendingAction.playerId === playerId && this.pendingAction.creditorId === creditorId) {
        amountOwed = this.pendingAction.amountOwed || 0;
      }
      
      const preRentMoney = player.money + amountOwed;
      if (preRentMoney > 0) {
        creditor.money += preRentMoney;
        this.addLog(`Transferred remaining $${preRentMoney} cash from ${player.name} to ${creditor.name}.`);
      }

      // Transfer jail-free card
      if (player.hasJailFreeCard) {
        creditor.hasJailFreeCard = true;
      }

      this.addLog(`${player.name}'s assets transferred to ${creditor.name}.`);
    } else {
      // Return properties to bank - unmortgage and remove houses
      for (const pos of player.properties) {
        this.mortgagedProperties.delete(pos);
        delete player.houses[pos];
      }
    }

    // Clear player's assets
    player.properties = [];
    player.houses = {};
    player.money = 0;
    player.hasJailFreeCard = false;
    if (this.pendingAction && this.pendingAction.playerId === playerId) {
      this.pendingAction = null;
      this.turnPhase = 'end-turn';
    }

    // Check win condition
    const activePlayers = this.playerOrder.filter(
      id => !this.players.get(id).isBankrupt
    );

    if (activePlayers.length === 0 || (!this.settings.soloMode && activePlayers.length <= 1)) {
      this.gameOver = true;
      this.endedAt ??= Date.now();
      this.winner = activePlayers[0] || null;
      const winnerPlayer = this.winner ? this.players.get(this.winner) : null;
      this.addLog(`Game Over! ${winnerPlayer ? winnerPlayer.name : 'No one'} wins!`, 'system');
    }
  }

  handleDisconnect(playerId) {
    const player = this.players.get(playerId);
    if (player) {
      player.isConnected = false;
      this.addLog(`${player.name} disconnected.`, 'system');
    }
  }

  handleReconnect(playerId) {
    const player = this.players.get(playerId);
    if (player) {
      player.isConnected = true;
      player.missedTurns = 0;
      if (this.pendingAction?.type === 'must-liquidate' && this.pendingAction.playerId === playerId) {
        delete this.pendingAction.missedDeadlines;
      }
      this.addLog(`${player.name} reconnected.`, 'system');
    }
  }

  getState() {
    return this.getGameState();
  }

  getGameState() {
    const players = {};
    for (const [id, player] of this.players) {
      players[id] = { ...player };
    }

    const activePlayers = this.playerOrder.filter(id => !this.players.get(id).isBankrupt);
    let rankings = null;
    let matchDuration = 0;
    
    if (this.gameOver) {
      matchDuration = this.startTime ? (this.endedAt || Date.now()) - this.startTime : 0;
      rankings = [
        ...activePlayers,
        ...([...this.eliminatedOrder].reverse())
      ].map((id, index) => {
        const player = this.players.get(id);
        const stats = this.stats.get(id) || { rentCollected: 0, rentPaid: 0, propertiesBought: 0, jailVisits: 0, moneySpent: 0 };
        return {
          rank: index + 1,
          id,
          name: player.name,
          avatar: player.avatar,
          color: player.color,
          isBankrupt: player.isBankrupt,
          finalNetWorth: player.money + player.properties.reduce((sum, pos) => sum + (this.board[pos].price || 0), 0),
          stats
        };
      });
    }

    return {
      roomCode: this.roomCode,
      board: this.board,
      players,
      playerOrder: this.playerOrder,
      currentPlayerIndex: this.currentPlayerIndex,
      currentPlayerId: this.playerOrder[this.currentPlayerIndex],
      turnPhase: this.turnPhase,
      doublesCount: this.doublesCount,
      lastDiceRoll: this.lastDiceRoll,
      gameStarted: this.gameStarted,
      gameOver: this.gameOver,
      winner: this.winner,
      rankings,
      matchDuration,
      pendingAction: this.pendingAction,
      auction: this.auction,
      serverTime: Date.now(),
      turnExpiresAt: this.turnExpiresAt || null,
      endTurnReadyAt: this.endTurnReadyAt || null,
      turnTimer: this.turnExpiresAt ? Math.max(0, Math.ceil((this.turnExpiresAt - Date.now()) / 1000)) : null,
      mortgagedProperties: Array.from(this.mortgagedProperties),
      actionLog: this.actionLog,
      settings: this.settings || {}
    };
  }

  getPlayerState(playerId) {
    const gameState = this.getGameState();
    const player = this.players.get(playerId);

    return {
      ...gameState,
      isCurrentPlayer: this.playerOrder[this.currentPlayerIndex] === playerId,
      myPlayer: player ? { ...player } : null
    };
  }

  addLog(message, type = 'info') {
    this.actionLog.push({
      message,
      type,
      timestamp: Date.now()
    });

    if (this.actionLog.length > 100) {
      this.actionLog = this.actionLog.slice(-100);
    }
  }

  getPropertyOwner(position) {
    for (const [id, player] of this.players) {
      if (player.properties.includes(position)) {
        return player;
      }
    }
    return null;
  }

  findNearestRailroad(position) {
    const railroads = [5, 15, 25, 35];
    for (const rr of railroads) {
      if (rr > position) {
        return rr;
      }
    }
    return railroads[0]; // Wrap around to first railroad
  }

  findNearestUtility(position) {
    const utilities = [12, 28];
    for (const util of utilities) {
      if (util > position) {
        return util;
      }
    }
    return utilities[0]; // Wrap around to first utility
  }
}

module.exports = { GameEngine };
