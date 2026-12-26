const {test,expect}=require('@playwright/test');
const {io}=require('socket.io-client');
const url=process.env.PLAYWRIGHT_BASE_URL||'http://localhost:5173';

test('private match lobby fits one window including start, settings and chat at laptop sizes',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:1371,height:952});
  await page.goto(url);
  await page.locator('#username-input').fill('CompactHost');
  await page.locator('#btn-private-rooms').click();
  await page.locator('#btn-create-private').click();
  await expect(page.locator('.pregame-grid')).toBeVisible();
  const roomCode=await page.locator('.lobby-room-code').innerText();
  async function expectDesktopFit(){
    for(const [width,height] of [[1371,952],[1366,768],[1280,720],[1270,625],[1024,600]]){
      await page.setViewportSize({width,height});
      await expect.poll(()=>page.evaluate(()=>{
        const lobby=document.querySelector('#lobby-page');
        const selectors=['#btn-leave-lobby','#btn-copy-code','#btn-copy-link','#btn-start-game','#chat-input','#chat-send-btn','.pregame-chat','.room-roster','.room-controls'];
        const buttons=[...document.querySelectorAll('.pregame-grid .setting-buttons button')];
        const elements=[...selectors.map(s=>document.querySelector(s)),...buttons].filter(Boolean);
        return lobby.scrollHeight<=lobby.clientHeight+1&&
          lobby.scrollWidth<=lobby.clientWidth+1&&
          elements.every(el=>{
            const r=el.getBoundingClientRect();
            return r.width>0&&r.height>0&&r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;
          });
      }),{message:`Match lobby fits ${width}×${height}`}).toBe(true);
      await expect(page.locator('#chat-input')).toBeInViewport({ratio:1});
      await expect(page.locator('#btn-start-game')).toBeInViewport({ratio:1});
      await expectUtilityClearance();
    }
  }
  async function expectUtilityClearance() {
    await expect.poll(() => page.evaluate(() => {
      const card = document.querySelector('#lobby-card').getBoundingClientRect();
      const buttons = [...document.querySelectorAll('.lobby-tools button')].map(button => button.getBoundingClientRect());
      return Math.round(card.top - Math.max(...buttons.map(button => button.bottom)));
    })).toBeGreaterThanOrEqual(10);
  }
  await expectDesktopFit();
  await page.locator('#setting-auction [data-value="4"]').click();
  await expect(page.locator('#setting-auction [data-value="4"]')).toHaveAttribute('aria-pressed','true');
  await page.locator('#chat-input').fill('Compact window test');
  await page.locator('#chat-send-btn').click();
  await expect(page.getByText('Compact window test',{exact:true})).toBeVisible();
  const guests=['Guest1','Guest2','Guest3','Guest4','Guest5'].map(username=>{
    const socket=io(url,{path:'/api/socket',addTrailingSlash:false,transports:['websocket']});
    socket.emit('join-room',{roomCode,username,playerId:username+roomCode});
    return socket;
  });
  try{
    await expect(page.locator('#player-list > div')).toHaveCount(6);
    await expect(page.locator('#btn-start-game')).toBeEnabled();
    await expectDesktopFit();
    await page.setViewportSize({width:390,height:844});
    await expectUtilityClearance();
    await page.addStyleTag({content:'#lobby-page {--lobby-safe-top:32px;--lobby-safe-right:24px}'});
    await expectUtilityClearance();
    const sound = await page.locator('#btn-sound').evaluate(button => {
      const bounds = button.getBoundingClientRect();
      return { contentTop: bounds.top + button.closest('#lobby-page').scrollTop, right: bounds.right };
    });
    expect(sound.contentTop).toBeGreaterThanOrEqual(32);
    expect(sound.right).toBeLessThanOrEqual(390 - 24);
    const pageSize=await page.locator('#lobby-page').evaluate(el=>({x:el.scrollWidth-el.clientWidth,y:el.scrollHeight-el.clientHeight}));
    expect(pageSize.x).toBe(0);
    expect(pageSize.y).toBeGreaterThan(0); // no tiny/crammed fixed desktop panel on phones
    await page.locator('#btn-start-game').scrollIntoViewIfNeeded();
    await expect(page.locator('#btn-start-game')).toBeInViewport({ratio:1});
    await page.locator('#btn-leave-lobby').click();
    await expect(page.locator('#username-input')).toBeVisible();
  }finally{guests.forEach(socket=>socket.disconnect())}
});
