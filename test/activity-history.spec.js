const {test,expect}=require('@playwright/test');
const baseURL=process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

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
    const buy=page.getByRole('button',{name:/^Buy \$/});
    if(await buy.isVisible()) { await buy.click(); await expect(page.locator('.prop-overlay[open]')).toHaveCount(0); }
    const card=page.locator('.card-dismiss-hint');
    if(await card.isVisible()) await card.click();
  };
  await clearDecision();
  const open=page.getByRole('button',{name:'Game history',exact:true});
  await open.click();
  const dialog=page.getByRole('dialog',{name:'Game history'});
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#activity-history-list')).toContainText(await page.evaluate(()=>window.historyQALog.at(-1).message));
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await page.reload();
  await expect(page.locator('.player-token')).toHaveCount(2);
  await clearDecision();
  await open.click();
  await expect(dialog.locator('#activity-history-list li').first()).toBeVisible();
  await expect(dialog.locator('#activity-history-list')).not.toContainText('No game activity yet.');
});
