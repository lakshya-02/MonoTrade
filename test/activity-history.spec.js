const {test,expect}=require('@playwright/test');
const baseURL=process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
test.use({reducedMotion:'reduce'});

test('game history exposes saved server activity and remains accessible after refresh',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto(baseURL);
  await page.locator('#username-input').fill('HistoryQA');
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);
  const roll=page.locator('.dice-roll-btn');
  await expect(roll).toBeEnabled();
  await page.evaluate(()=>{ window.historyQALog=[]; window.state.socket.once('dice-rolled', data=>{ window.historyQALog=data.gameState?.actionLog || []; window.historyQAPlayer=data.playerId; const players=Array.isArray(data.gameState.players)?data.gameState.players:Object.values(data.gameState.players || {}); window.historyQAPosition=players.find(p=>p.id===data.playerId)?.position ?? data.result?.position; }); });
  await roll.click();
  await expect.poll(()=>page.evaluate(()=>window.historyQALog.length)).toBeGreaterThan(0);
  await expect.poll(()=>page.evaluate(()=>Number.isInteger(window.historyQAPosition))).toBe(true);
  await expect.poll(()=>page.evaluate(()=>window.gameState.players.find(p=>p.id===window.historyQAPlayer)?.position)).toBe(await page.evaluate(()=>window.historyQAPosition));
  const clearDecision = async () => {
    const card=page.locator('.card-dismiss-hint');
    if(await card.isVisible()) await card.click();
    const buy=page.getByRole('button',{name:/^Buy \$/});
    if(await buy.isVisible()) { await buy.click(); await expect(page.locator('.prop-overlay[open]')).toHaveCount(0); }
  };
  await clearDecision();
  const open=page.getByRole('button',{name:'Room settings',exact:true});
  const openHistory=async()=>{
    await expect(page.getByRole('button',{name:'Game history',exact:true})).toHaveCount(0);
    await open.click();
    const settings=page.getByRole('dialog',{name:'Room settings'});
    await expect(settings).toBeVisible();
    await settings.getByRole('button',{name:'Game history',exact:true}).click();
  };
  await openHistory();
  const dialog=page.getByRole('dialog',{name:'Game history'});
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#activity-history-list')).toContainText(await page.evaluate(()=>window.historyQALog.at(-1).message));
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await page.reload();
  await expect(page.locator('.player-token')).toHaveCount(2);
  await clearDecision();
  await openHistory();
  await expect(dialog.locator('#activity-history-list li').first()).toBeVisible();
  await expect(dialog.locator('#activity-history-list')).not.toContainText('No game activity yet.');
});

test('tall phone shows live seat ledger and server history without obscuring the board', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto(baseURL);
  await page.locator('#username-input').fill('MobileLedgerQA');
  await page.locator('#btn-practice').click();
  const roster=page.locator('.game-center-area .sidebar-players');
  await expect(roster.locator('.player-card')).toHaveCount(2);
  await expect(roster.locator('.is-turn .turn-badge')).toHaveText('Your turn');
  await expect(roster.locator('.pc-property-count')).toHaveText(['0 deeds','0 deeds']);
  const preview=page.getByRole('region',{name:'Recent game activity'});
  await expect(preview).toBeInViewport();
  const roll=page.locator('.dice-roll-btn');
  await page.evaluate(()=>{window.mobileHistoryRoll=false;window.state.socket.once('dice-rolled',()=>{window.mobileHistoryRoll=true;});});
  await roll.click();
  await expect.poll(()=>page.evaluate(()=>window.mobileHistoryRoll)).toBe(true);
  await expect(preview.locator('li').first()).not.toContainText('No game activity yet.');
  // The dice can settle before the pawn arrives and its mandatory Buy/Auction
  // deed opens. Wait for the actual presentation to finish, not just faces.
  await expect(roll).not.toHaveText('Rolling...');
  const card=page.locator('.card-dismiss-hint');
  if(await card.isVisible()) await card.click();
  const buy=page.getByRole('button',{name:/^Buy \$/});
  if(await buy.isVisible()) {await buy.click();await expect(page.locator('.prop-overlay[open]')).toHaveCount(0);}
  await expect(preview.getByRole('button',{name:'View history'})).toHaveCount(0);
  await page.getByRole('button',{name:'Players',exact:true}).click();
  const open=page.getByRole('button',{name:'Room settings',exact:true});
  await open.click();
  await page.getByRole('dialog',{name:'Room settings'}).getByRole('button',{name:'Game history',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Game history'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:360,height:640});
  await expect(preview).toBeHidden();
  await expect(page.locator('.monopoly-board')).toBeInViewport();
});
