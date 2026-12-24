const {test,expect}=require('@playwright/test');
const baseURL=process.env.PLAYWRIGHT_BASE_URL||'http://localhost:5173';

test('trade ticket explains both sides, restores focus and accepts a real cash exchange on desktop and mobile',async({browser})=>{
  test.setTimeout(45000);
  const hostContext=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const guestContext=await browser.newContext({viewport:{width:360,height:640},reducedMotion:'reduce'});
  try {
    const host=await hostContext.newPage(),guest=await guestContext.newPage();
    await host.goto(baseURL);
    await host.locator('#username-input').fill('HostTradeQA');
    await host.locator('#btn-private-rooms').click();
    await host.locator('#btn-create-private').click();
    const code=(await host.locator('.lobby-room-code').textContent()).trim();
    await guest.goto(baseURL+'/#lobby/'+code);
    await guest.locator('#username-input').fill('GuestTradeQA');
    await guest.locator('#btn-join-submit').click();
    await expect(guest.locator('.lobby-room-code')).toHaveText(code);
    await expect(host.locator('.lobby-player-card-3d:not(.is-empty)')).toHaveCount(2);
    await host.locator('#btn-start-game').click();
    await Promise.all([host.waitForURL(/#game\//),guest.waitForURL(/#game\//)]);
    await expect(host.locator('.player-token')).toHaveCount(2);
    await expect(guest.locator('.player-token')).toHaveCount(2);
    const trigger=host.locator('.topbar-trade-btn');
    await trigger.focus();
    await host.keyboard.press('Enter');
    await host.getByRole('button',{name:'Close trade'}).focus();
    await host.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await trigger.click();
    await host.locator('.trade-player-card').click();
    await host.locator('#trade-offer-money').fill('75');
    await host.locator('#trade-request-money').fill('25');
    await expect(host.locator('#trade-send-btn')).toHaveCSS('background-color','rgb(255, 136, 130)');
    await expect(host.locator('.trade-ticket-give')).toContainText('$75');
    await expect(host.locator('.trade-ticket-get')).toContainText('$25');
    await expect(host.locator('.trade-ticket-balance')).toContainText('$1,450');
    await host.locator('#trade-send-btn').click();
    await expect(host.locator('#trade-pending-overlay')).toBeVisible();
    await expect(guest.locator('#trade-proposal-overlay')).toBeVisible();
    await expect(guest.locator('.trade-side').first()).toContainText('$25');
    await expect(guest.locator('.trade-side').last()).toContainText('$75');
    const fits=await guest.locator('#trade-proposal-overlay').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&el.scrollWidth<=el.clientWidth+1;
    });
    expect(fits).toBe(true);
    await expect(guest.locator('#trade-accept-btn')).toHaveCSS('background-color','rgb(255, 136, 130)');
    await host.getByLabel('Minimize trade').click();
    await expect(host.locator('.trade-body')).toBeHidden();
    await host.getByLabel('Restore trade').click();
    await expect(host.locator('.trade-body')).toBeVisible();
    await guest.locator('#trade-accept-btn').click();
    await expect(host.locator('.trade-overlay')).toHaveCount(0);
    await expect(guest.locator('.trade-overlay')).toHaveCount(0);
    await expect.poll(()=>guest.evaluate(()=>window.gameState.players.map(p=>p.money))).toEqual([1450,1550]);
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});
