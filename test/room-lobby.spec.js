const { test, expect } = require('@playwright/test');
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const sizes = [{width:1440,height:900},{width:390,height:844},{width:820,height:1180},{width:1280,height:720},{width:568,height:320},{width:393,height:852}];

async function seats(browser, count) {
  const contexts = await Promise.all(sizes.slice(0,count).map(viewport=>browser.newContext({viewport,reducedMotion:'reduce'})));
  const pages = await Promise.all(contexts.map(c=>c.newPage()));
  const errors = [];
  pages.forEach(p=>p.on('pageerror',err=>errors.push(err.message)));
  return { contexts,pages,errors, close:()=>Promise.all(contexts.map(c=>c.close())) };
}
async function enter(page,name) {
  await page.goto(baseURL);
  await page.locator('#username-input').fill(name);
}
test('six concurrent public entrants share one table and full server minute before gameplay',async({browser})=>{
  test.setTimeout(115000);
  const qa=await seats(browser,6);
  try {
    const names=qa.pages.map((_,i)=>'PublicQA'+i+'_'+Date.now().toString().slice(-5));
    await Promise.all(qa.pages.map((p,i)=>enter(p,names[i])));
    const before=Date.now();
    await Promise.all(qa.pages.map(p=>p.locator('#btn-public-rooms').click()));
    await Promise.all(qa.pages.map(p=>expect(p.locator('.lobby-room-code')).toBeVisible()));
    const codes=await Promise.all(qa.pages.map(p=>p.locator('.lobby-room-code').textContent()));
    expect(new Set(codes).size).toBe(1);
    await Promise.all(qa.pages.map(async p=>{
      await expect(p.locator('.room-roster-heading')).toContainText('6 / 6');
      await expect(p.locator('#public-countdown')).toContainText(/Starting in (60|5\d)s/);
      await expect(p.locator('#btn-start-game')).toHaveCount(0);
      await expect(p.locator('.monopoly-board')).toHaveCount(0);
    }));
    await qa.pages[0].screenshot({path:'output/public-six-lobby.png'});
    await Promise.all(qa.pages.map(p=>p.waitForURL(/#game\//,{timeout:75000})));
    expect(Date.now()-before).toBeGreaterThanOrEqual(59000);
    await Promise.all(qa.pages.map(p=>expect(p.locator('.player-token')).toHaveCount(6)));
    await expect(qa.pages[0].locator('.game-sidebar .player-card')).toHaveCount(6);
    expect(await qa.pages[0].locator('.game-sidebar .player-card').evaluateAll(cards=>cards.every(card=>{const count=card.querySelector('.pc-property-count');return count&&count.getBoundingClientRect().bottom<=card.getBoundingClientRect().bottom+1;}))).toBe(true);
    await qa.pages[0].screenshot({path:'output/public-six-game.png'});
    expect(qa.errors).toEqual([]);
  } finally {await qa.close();}
});
test('private join accepts a pasted invite URL and rejects an overlong code', async ({ browser }) => {
  const qa = await seats(browser, 2);
  try {
    const [host, guest] = qa.pages;
    await enter(host, 'InviteHost');
    await host.locator('#btn-private-rooms').click();
    await host.locator('#btn-create-private').click();
    await expect(host.locator('.lobby-room-code')).toBeVisible();
    const code = (await host.locator('.lobby-room-code').textContent()).trim();
    await enter(guest, 'InviteGuest');
    await guest.locator('#btn-private-rooms').click();
    const field = guest.locator('#room-code-input');
    await field.fill(code + 'Z');
    await guest.locator('#btn-join-submit').click();
    await expect(guest.locator('.lobby-error')).toContainText('six-character room code');
    await expect(guest.locator('#room-code-input')).toHaveValue(code + 'Z');
    await field.fill(new URL('/#lobby/' + code, baseURL).href);
    await expect(field).toHaveValue(code);
    await guest.locator('#btn-join-submit').click();
    await expect(guest.locator('.lobby-room-code')).toHaveText(code);
    await expect(host.locator('.room-roster-heading')).toContainText('2 /');
    expect(qa.errors).toEqual([]);
  } finally {
    await qa.close();
  }
});

test('private lobby exposes code and settings, rejects guest start and opens only on host action',async({browser})=>{
  test.setTimeout(60000);
  const qa=await seats(browser,4);
  try {
    const [host,...guests]=qa.pages;
    await enter(host,'PrivateHost');
    await host.locator('#btn-private-rooms').click();
    await host.locator('#btn-create-private').click();
    await expect(host.locator('.lobby-room-code')).toBeInViewport();
    const code=await host.locator('.lobby-room-code').textContent();
    await expect(host.locator('#btn-start-game')).toBeDisabled();
    await host.locator('#setting-capacity [data-value="4"]').click();
    await expect(host.locator('.room-roster-heading')).toContainText('1 / 4');
    await host.locator('#setting-starting-money [data-value="2500"]').click();
    await expect(host.locator('#setting-starting-money [data-value="2500"]')).toHaveAttribute('aria-pressed','true');
    await Promise.all(guests.map(async(p,i)=>{
      await p.goto(baseURL+'/#lobby/'+code);
      await p.locator('#username-input').fill('PrivateGuest'+i);
      await p.locator('#btn-join-submit').click();
      await expect(p.locator('.lobby-room-code')).toHaveText(code);
    }));
    await Promise.all(qa.pages.map(p=>expect(p.locator('.room-roster-heading')).toContainText('4 / 4')));
    for(const p of guests) {
      await expect(p.locator('#btn-start-game')).toHaveCount(0);
      await expect(p.locator('.rules-summary')).toContainText('$2500');
    }
    const guestError=await guests[0].evaluate(()=>new Promise(resolve=>{
      const socket=window.state.socket; socket.once('error',resolve); socket.emit('start-game',{roomCode:window.state.roomCode});
    }));
    expect(guestError.message).toMatch(/only the host/i);
    await expect(host.locator('.monopoly-board')).toHaveCount(0);
    await expect(host.locator('#btn-start-game')).toBeEnabled();
    await host.screenshot({path:'output/private-four-lobby.png'});
    await guests[0].screenshot({path:'output/private-phone-lobby.png'});
    await host.locator('#btn-start-game').click();
    await Promise.all(qa.pages.map(p=>p.waitForURL(/#game\//)));
    await Promise.all(qa.pages.map(p=>expect(p.locator('.player-token')).toHaveCount(4)));
    await expect(host.locator('.board-tile[data-pos="0"]')).toHaveAttribute('data-edge','top');
    await expect(host.locator('.board-tile[data-pos="1"]')).toHaveAttribute('data-edge','top');
    await host.screenshot({path:'output/private-four-game.png'});
    expect(qa.errors).toEqual([]);
  } finally {await qa.close();}
});
