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
