const {test,expect}=require('@playwright/test');
const baseURL=process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const home=async page=>{
  await expect(page).toHaveURL(/\/(?:#lobby)?$/);
  await expect(page.locator('#btn-practice')).toBeVisible();
  await expect(page.locator('#btn-leave-lobby')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>({room:window.state.roomCode,started:window.state.gameStarted,players:window.state.players.length}))).toEqual({room:null,started:false,players:0});
};
const createPrivate=async page=>{
  await page.locator('#btn-private-rooms').click();
  await page.locator('#btn-create-private').click();
  await expect(page.locator('#btn-leave-lobby')).toBeVisible();
  return page.evaluate(()=>window.state.roomCode);
};
const joinRoom=async(page,room,name)=>{
  await page.goto(baseURL+'/#lobby/'+room);
  await page.locator('#username-input').fill(name);
  await page.locator('#btn-join-submit').click();
  await expect(page.locator('#btn-leave-lobby')).toBeVisible();
};

test('practice Back confirmation and history go home without stale room; deliberate same-tab reconnect still works',async({page})=>{
  await page.goto(baseURL);
  await page.locator('#username-input').fill('NavPractice');
  await page.locator('#btn-practice').click();
  await expect(page.locator('.dice-roll-btn')).toBeEnabled();
  const code=await page.evaluate(()=>window.gameState.roomCode);
  page.once('dialog',d=>d.dismiss());
  await page.locator('#game-back-btn').click();
  await expect(page).toHaveURL(new RegExp('#game/'+code+'$'));
  page.once('dialog',d=>d.accept());
  await page.locator('#game-back-btn').click();
  await home(page);
  // Previous entry is home, not the waiting room or the game.
  await page.goBack();
  await home(page);
  // Reopen using the original private tab credential, deliberately.
  await page.goto(baseURL+'/#game/'+code);
  await expect(page.locator('.dice-roll-btn')).toBeEnabled();
  await expect.poll(()=>page.evaluate(()=>window.gameState.roomCode)).toBe(code);
  await page.reload();
  await expect(page.locator('.dice-roll-btn')).toBeEnabled();
  page.once('dialog',d=>d.accept());
  await page.locator('#topbar-quit-btn').click();
  await expect(page.locator('#btn-victory-lobby')).toBeVisible();
  await page.locator('#btn-victory-lobby').click();
  await home(page);
});

test('private room host browser Back and guest arrow go home; old seat offline, copied link cannot reclaim it',async({browser})=>{
  const a=await browser.newPage(),b=await browser.newPage(), outsider=await browser.newPage();
  try {
    await a.goto(baseURL);await a.locator('#username-input').fill('NavHost');
    const code=await createPrivate(a);
    await joinRoom(b,code,'NavGuest');
    await expect(a.locator('#player-list .lobby-player-card-3d')).toHaveCount(2);
    await a.locator('#btn-start-game').click();
    await expect(a.locator('.dice-roll-btn')).toBeEnabled();
    await expect(b.locator('.player-token')).toHaveCount(2);
    const hostId=await a.evaluate(()=>window.gameState.myPlayerId);
    a.once('dialog',d=>d.accept());
    await a.goBack();
    await home(a);
    await expect.poll(()=>b.evaluate(id=>window.gameState.players.find(p=>p.id===id)?.isConnected,hostId)).toBe(false);
    await a.goForward();await home(a);
    await outsider.goto(baseURL+'/#game/'+code);
    await expect(outsider.getByRole('dialog',{name:'Unable to reconnect'})).toBeVisible();
    await expect(outsider.locator('.dice-roll-btn')).toBeDisabled();
    await a.goto(baseURL+'/#game/'+code);
    await expect(a.locator('.dice-roll-btn')).toBeEnabled();
    await expect.poll(()=>b.evaluate(id=>window.gameState.players.find(p=>p.id===id)?.isConnected,hostId)).toBe(true);
    b.once('dialog',d=>d.accept());
    await b.locator('#game-back-btn').click();
    await home(b);
  } finally {await Promise.all([a.close(),b.close(),outsider.close()]);}
});


test('waiting-room browser Back and Back button release seats immediately; host transfer and fresh home',async({browser})=>{
  const a=await browser.newPage(),b=await browser.newPage();
  try {
    await a.goto(baseURL);await a.locator('#username-input').fill('WaitingHost');
    const code=await createPrivate(a);
    await joinRoom(b,code,'WaitingGuest');
    await expect(a.locator('#player-list .lobby-player-card-3d')).toHaveCount(2);
    await a.goBack();
    await home(a);
    await expect(b.locator('#player-list .lobby-player-card-3d')).toHaveCount(1);
    await expect(b.locator('#btn-start-game')).toBeVisible();
    expect(await a.evaluate(code=>JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens')||'{}')[code],code)).toBeUndefined();
    await a.goForward();await home(a);
    await b.locator('#btn-leave-lobby').click();
    await home(b);
    expect(await b.evaluate(code=>JSON.parse(sessionStorage.getItem('monopoly_reconnect_tokens')||'{}')[code],code)).toBeUndefined();
    const fresh=await createPrivate(a);
    expect(fresh).not.toBe(code);
  } finally {await Promise.all([a.close(),b.close()]);}
});

test('public exit opens a fresh private room and late room fanout cannot reopen home',async({page})=>{
  await page.goto(baseURL);
  await page.locator('#username-input').fill('Fresh Room QA');
  await page.locator('#btn-public-rooms').click();
  await page.locator('#btn-create-public').click();
  const oldRoom=await page.locator('.lobby-room-code').innerText();
  const oldPlayers=await page.evaluate(()=>window.state.players);
  await page.locator('#btn-leave-lobby').click();
  await home(page);
  // Emulate late delivery of already-observed room events, not a fake join.
  await page.evaluate(({oldRoom,oldPlayers})=>{
    const socket=window.state.socket;
    for(const name of ['player-joined','player-left','player-status-changed','host-transferred','game-started']){
      for(const listener of socket.listeners(name)) listener({roomCode:oldRoom,players:oldPlayers});
    }
  },{oldRoom,oldPlayers});
  await home(page);
  const newRoom=await createPrivate(page);
  expect(newRoom).not.toBe(oldRoom);
  await expect(page.locator('#player-list > div')).toHaveCount(1);
  await page.locator('#btn-leave-lobby').click();
  await home(page);
});
