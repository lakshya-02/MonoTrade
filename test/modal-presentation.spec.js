const { test, expect } = require('@playwright/test');

test('deed, draw card and auction retain readable information and compact mobile actions', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173');
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);

  const tile = page.locator('.board-tile[data-pos="1"]');
  await tile.focus();
  await tile.press('Enter');
  const deed = page.getByRole('dialog', { name: /Cusco details/ });
  await expect(deed).toBeVisible();
  await expect(deed.locator('.prop-rent-label')).toHaveText('Rent schedule');
  await expect(deed.locator('.prop-deed-row')).toHaveCount(7);
  await expect(deed.locator('.prop-card')).toBeInViewport({ ratio: 1 });
  const deedCard = deed.locator('.prop-card');
  const dimensions = await deedCard.boundingBox();
  expect(dimensions.width).toBeLessThanOrEqual(322);
  expect(dimensions.height).toBeLessThanOrEqual(360);
  const rentRows = deed.locator('.prop-deed-row');
  expect(await rentRows.evaluateAll(rows => rows.map(row=>[row.querySelector('span').textContent.trim(),row.querySelector('strong').textContent.trim()]))).toEqual([
    ['Base rent','$2'], ['Full color set','$4'], ['1 house','$10'],
    ['2 houses','$30'], ['3 houses','$90'], ['4 houses','$160'], ['Hotel','$250']
  ]);
  await expect(deed.locator('.prop-deed-footer')).toContainText('$50');
  expect(await deed.locator('.prop-deed-box').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
  await page.keyboard.press('Escape');
  await expect(deed).toHaveCount(0);

  // Presentation fixtures use the real components, not room mutations.
  await page.evaluate(async () => {
    const { showCardDrawModal } = await import('/src/components/cardModal.js');
    showCardDrawModal('community-chest', 'Receive consultancy fee. Collect $25.');
  });
  const effect = page.locator('#draw-effect');
  await expect(effect).toHaveText('Receive consultancy fee. Collect $25.');
  const contrast = await effect.evaluate(el => {
    const luminance = value => {
      const values = value.match(/[\d.]+/g).slice(0, 3).map(x => Number(x) / 255)
        .map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
      return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
    };
    const ink = luminance(getComputedStyle(el).color);
    const paper = luminance(getComputedStyle(el.closest('.draw-front')).backgroundColor);
    return (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await expect(page.locator('.card-dismiss-hint')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.card-modal-overlay')).toHaveCount(0);

  await page.evaluate(async () => {
    const { showAuctionModal, closeAuction } = await import('/src/components/auctionModal.js');
    const state = window.gameState;
    const leader = state.players.find(p => p.id !== state.myPlayerId);
    window.closeAuctionPresentationFixture = closeAuction;
    showAuctionModal(state.board[1], state.players, state.myPlayerId, {
      currentBid: 10, currentBidder: leader.id,
      participants: state.players.map(p => ({ id: p.id, name: p.name, passed: false })),
      endsAt: Date.now() + 20000, durationMs: 20000
    });
  });
  const auction = page.getByRole('dialog', { name: 'Property auction' });
  await expect(auction.getByRole('timer')).toHaveText(/\d+s left/);
  await expect(auction.locator('#auction-bid-amount')).toHaveText('$10');
  await expect(auction.locator('#auction-quick-2')).toBeFocused();
  for (const [width, height] of [[360, 640], [844, 390], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await expect(auction).toBeInViewport({ ratio: 1 });
    await expect(auction.locator('#auction-bid-btn')).toBeInViewport();
    await expect(auction.locator('#auction-custom-input')).toBeEnabled();
    expect(await auction.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  }
  await page.evaluate(() => window.closeAuctionPresentationFixture());
  await expect(auction).toHaveCount(0);
});

test('compact deed retains current rent, ownership, building/mortgage and mandatory decision actions', async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173');
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);
  // Real component with a cloned authoritative state, no room commands.
  await page.evaluate(async()=>{
    const {showPropertyCard,hidePropertyCard}=await import('/src/components/propertyCard.js');
    const state=structuredClone(window.gameState);
    const me=state.players.find(p=>p.id===state.myPlayerId);
    me.properties=[1,3]; me.houses={1:2,3:2};
    state.ownedProperties={1:{ownerId:me.id,houses:2},3:{ownerId:me.id,houses:2}};
    state.pendingAction=null; state.mortgagedProperties=[];
    window.compactDeedFixture={state,me,showPropertyCard,hidePropertyCard};
    showPropertyCard(state.board[1],me,me,state);
  });
  const card=page.locator('.prop-card');
  await expect(card.locator('.active-rent')).toContainText('2 houses');
  await expect(card.locator('.active-rent')).toContainText('Current');
  await expect(card.locator('.active-rent')).toContainText('$30');
  await expect(card.locator('.prop-owner-info')).toHaveText('Owned by you');
  for(const name of ['Build $50','Sell house','Mortgage +$30','Close']){
    await expect(card.getByRole('button',{name,exact:true})).toBeVisible();
  }
  await expect(card.getByRole('button',{name:'Mortgage +$30',exact:true})).toBeDisabled();
  expect(await card.locator('.prop-actions').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
  for(const [width,height] of [[1440,900],[390,844],[320,450],[844,390]]){
    await page.setViewportSize({width,height});
    await expect(card).toBeInViewport({ratio:1});
    const geometry=await card.evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,over:el.scrollWidth-el.clientWidth}));
    expect(geometry.width).toBeLessThanOrEqual(322);
    expect(geometry.height).toBeLessThanOrEqual(430);
    expect(geometry.over).toBe(0);
    const close=card.getByRole('button',{name:'Close',exact:true});
    await close.scrollIntoViewIfNeeded();
    await expect(close).toBeInViewport({ratio:1});
  }
  await card.getByRole('button',{name:'Close',exact:true}).click();
  await expect(card).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{
    const {state,me,showPropertyCard}=window.compactDeedFixture;
    state.ownedProperties={}; me.properties=[]; me.houses={};
    state.pendingAction={type:'buy-decision',position:1,playerId:me.id};
    showPropertyCard(state.board[1],null,me,state);
  });
  await expect(card.getByRole('button',{name:'Buy $60',exact:true})).toBeEnabled();
  await expect(card.getByRole('button',{name:'Auction',exact:true})).toBeEnabled();
  await expect(card.getByRole('button',{name:'Close',exact:true})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(card).toBeVisible();
  await page.evaluate(()=>window.compactDeedFixture.hidePropertyCard());
});
