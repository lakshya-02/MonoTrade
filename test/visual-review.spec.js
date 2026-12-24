const {test,expect}=require('@playwright/test');
const baseURL=process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

test('review scene supports keyboard property inspection, mobile deed and non-color ownership', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto(baseURL);
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);
  const tile=page.locator('.board-tile[data-pos="1"]');
  await expect(tile).toHaveAccessibleName(/Cusco.*60/);
  await tile.focus();
  await expect(tile).toBeFocused();
  await tile.press('Enter');
  const deed=page.locator('.prop-card');
  await expect(deed).toBeVisible();
  await expect(deed).toHaveAttribute('data-placement','bottom-sheet');
  await expect(deed).toBeInViewport({ratio:1});
  await page.keyboard.press('Escape');
  await expect(deed).toHaveCount(0);
  // Render fixture through already-loaded board module (no server commands or
  // real game-state mutation). Assert visible ownership and accessible label.
  await page.evaluate(async()=>{
    const moduleURL=performance.getEntriesByType('resource').map(x=>x.name)
      .find(url=>url.includes('/src/components/board.js'));
    const {updateBoard}=await import(moduleURL);
    const authoritative=structuredClone(window.gameState);
    const copy=structuredClone(authoritative);
    copy.ownedProperties={1:{ownerId:copy.players[0].id,houses:1}};
    window.restoreVisualFixture=()=>updateBoard(authoritative);
    updateBoard(copy);
  });
  await expect(tile.locator('.tile-owner-glow')).toHaveClass(/owned/);
  await expect(tile.locator('.tile-owner-glow')).not.toHaveText('');
  await expect(tile).toHaveAccessibleName(/Owned by/);
  await expect(tile.locator('.tile-houses .house-dot')).toHaveCount(1);
  await page.evaluate(()=>window.restoreVisualFixture());
  await expect(tile.locator('.tile-owner-glow')).not.toHaveClass(/owned/);
  await expect(tile).not.toHaveAccessibleName(/Owned by/);
});
test('public room, private room and practice have visible back controls and selected game pieces', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto(baseURL);
  await page.locator('#username-input').fill('Piece QA');
  const pawn=page.locator('.lobby-emoji-btn').filter({hasText:'Violet'});
  await expect(pawn).toBeVisible();
  await pawn.click();
  await expect(pawn).toHaveAttribute('aria-pressed','true');
  await expect(pawn.locator('image')).toHaveAttribute('href','/pieces/pawn-violet.webp');
  await page.locator('#btn-public-rooms').click();

  const back=page.getByRole('button',{name:'Back to lobby'});
  await expect(back).toBeInViewport({ratio:1});
  await back.click();
  await expect(page.locator('#btn-public-rooms')).toBeVisible();
  await page.locator('#btn-private-rooms').click();
  await page.locator('#btn-create-private').click();
  await expect(back).toBeInViewport({ratio:1});
  await expect(page.locator('.lobby-emoji-btn[data-token-name="Violet"]')).toHaveAttribute('aria-pressed','true');
  await back.click();
  await expect(page.locator('#btn-practice')).toBeVisible();
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);
  await expect(page.locator('.player-token image[href="/pieces/pawn-violet.webp"]')).toHaveCount(1);
  await expect(back).toBeInViewport({ratio:1});
  page.once('dialog',dialog=>dialog.dismiss());
  await back.click();
  await expect(page).toHaveURL(/#game\//);
  await expect(page.locator('.monopoly-board')).toBeVisible();
  page.once('dialog',dialog=>dialog.accept());
  await back.click();
  await expect(page.locator('#btn-practice')).toBeVisible();
});
test('mobile inspector offers full-sized spaces and opens the existing deed', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto(baseURL);
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);
  const inspect=page.getByRole('button',{name:'Inspect spaces'});
  await expect(inspect).toBeInViewport({ratio:1});
  await inspect.click();
  const sheet=page.getByRole('dialog',{name:'Inspect spaces'});
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button',{name:'Close'})).toBeFocused();
  await expect(sheet.locator('.board-inspector-card')).toHaveCount(40);
  const dimensions=await sheet.locator('.board-inspector-card').evaluateAll(cards=>cards.map(card=>({w:card.offsetWidth,h:card.offsetHeight})));
  expect(dimensions.every(({w,h})=>w>=100&&h>=64)).toBe(true);
  await sheet.getByRole('button',{name:/Chicago/}).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.prop-card')).toBeVisible();
  await expect(page.locator('.prop-card')).toContainText('Chicago');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prop-card')).toHaveCount(0);
  await page.setViewportSize({width:844,height:390});
  await expect(inspect).toBeInViewport({ratio:1});
  await inspect.click();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});
