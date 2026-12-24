const {test,expect} = require('@playwright/test');
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

async function practice(page) {
  await page.setViewportSize({width:1440,height:900});
  await page.goto(baseURL);
  await page.locator('#username-input').fill('Chat polish QA');
  await page.locator('#btn-practice').click();
  await expect(page).toHaveURL(/#game\//);
  await expect(page.locator('.player-token')).toHaveCount(2);
  await expect(page.locator('#chat-input')).toBeVisible({timeout:10000});
}

async function holdChatEcho(page) {
  await page.evaluate(() => {
    const socket = window.state.socket;
    const original = socket.emit.bind(socket);
    window.chatPackets = [];
    socket.emit = (event,data,...args) => {
      if (event === 'send-chat') { window.chatPackets.push(structuredClone(data)); return socket; }
      return original(event,data,...args);
    };
    window.echoChat = (index, override={}) => {
      const p = window.chatPackets[index];
      for (const listener of socket.listeners('chat-message')) listener({
        roomCode:p.roomCode,username:'QA',color:'#49ae90',message:p.message,
        fromPlayerId:window.state.currentPlayer.id,toPlayerId:p.targetPlayerId,
        isPrivate:!!p.targetPlayerId,chatId:p.chatId,...override
      });
    };
    window.resultChat = (index, override={}) => {
      const p = window.chatPackets[index];
      for (const listener of socket.listeners('chat-result')) listener({
        roomCode:p.roomCode,chatId:p.chatId,accepted:false,message:'Recipient unavailable.',...override
      });
    };
  });
}

test('emoji picker is compact, keyboard accessible and preserves caret and draft', async({page})=>{
  await practice(page);
  const input=page.locator('#chat-input'), open=page.getByRole('button',{name:'Emoji picker'}), picker=page.locator('#chat-emoji-picker');
  await expect(open).toBeVisible();
  await expect(open).toHaveAttribute('aria-expanded','false');
  await expect(picker).toBeHidden();
  await input.fill('ab');
  await input.evaluate(el=>el.setSelectionRange(1,1));
  await open.focus();
  await open.press('Enter');
  const dice=page.getByRole('button',{name:'Insert Dice emoji'});
  await expect(picker).toBeVisible();
  await expect(dice).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await expect(picker).toBeHidden();
  await open.click();
  await dice.click();
  await expect(input).toHaveValue('a\u{1f3b2}b');
  await expect(input).toBeFocused();
  await expect(picker).toBeHidden();
  await open.click();
  await page.locator('.monopoly-board').click({position:{x:100,y:100}});
  await expect(picker).toBeHidden();
});

test('late server echo confirms timed-out draft and exact retry keeps same id', async({page})=>{
  await practice(page); await holdChatEcho(page);
  const input=page.locator('#chat-input'), status=page.locator('.chat-send-status');
  await input.fill('late message'); await input.press('Enter'); await input.press('Enter');
  expect(await page.evaluate(()=>window.chatPackets.length)).toBe(1);
  await expect(status).toContainText('Delivery not confirmed',{timeout:8000});
  await expect(input).toHaveValue('late message');
  await input.press('Enter');
  expect(await page.evaluate(()=>window.chatPackets.length)).toBe(2);
  const ids=await page.evaluate(()=>window.chatPackets.map(p=>p.chatId));
  expect(ids[0]).toBeTruthy(); expect(ids[1]).toBe(ids[0]);
  await page.evaluate(()=>window.echoChat(0));
  await expect(input).toHaveValue('');
  await expect(status).toBeHidden();
  await page.evaluate(()=>window.echoChat(1));
  await expect(page.getByText('late message',{exact:true})).toHaveCount(1);
});

test('unrelated rejection and wrong-room echo cannot clear newer draft; matching rejection is accurate', async({page})=>{
  await practice(page); await holdChatEcho(page);
  const input=page.locator('#chat-input'), status=page.locator('.chat-send-status');
  await input.fill('old draft'); await input.press('Enter');
  await page.evaluate(()=>window.resultChat(0,{chatId:'unrelated'}));
  await expect(status).toContainText('Sending');
  await page.evaluate(()=>window.echoChat(0,{roomCode:'ZZZZZZ'}));
  await expect(input).toHaveValue('old draft');
  await input.fill('new text');
  await page.evaluate(()=>window.resultChat(0));
  await expect(status).toContainText('Recipient unavailable.');
  await expect(input).toHaveValue('new text');
  await input.press('Enter');
  await page.evaluate(()=>window.echoChat(0));
  await expect(input).toHaveValue('new text');
  await page.evaluate(()=>window.echoChat(1));
  await expect(input).toHaveValue('');
  await expect(status).toBeHidden();
});

test('real practice chat confirms server echo for unicode', async({page})=>{
  await practice(page);
  const input=page.locator('#chat-input');
  await expect(page.locator('#chat-recipient option')).toHaveCount(1); // Pip has no chat socket.
  await expect(page.locator('#chat-recipient option').first()).toHaveText('Everyone');
  const pipReject = await page.evaluate(async()=>{
    const socket = window.state.socket;
    const bot = window.gameState.players.find(player=>player.isBot);
    const result = new Promise(resolve=>socket.once('chat-result',resolve));
    socket.emit('send-chat',{roomCode:window.gameState.roomCode,chatId:'qa-no-bot',targetPlayerId:bot.id,message:'Not a socket'});
    return await result;
  });
  expect(pipReject.accepted).toBe(false);
  expect(pipReject.chatId).toBe('qa-no-bot');
  await input.fill('QA \u{1f3b2}'); await input.press('Enter');
  await expect(input).toHaveValue('');
  await expect(page.getByText('QA \u{1f3b2}',{exact:true})).toHaveCount(1);
});


test('late echo clears unchanged draft without user retry; changed draft stays', async({page})=>{
  await practice(page); await holdChatEcho(page);
  const input=page.locator('#chat-input'), status=page.locator('.chat-send-status');
  await input.fill('delayed'); await input.press('Enter');
  await expect(status).toContainText('Delivery not confirmed',{timeout:8000});
  await page.evaluate(()=>window.echoChat(0));
  await expect(input).toHaveValue('');
  await expect(status).toBeHidden();
  expect(await page.evaluate(()=>window.chatPackets.length)).toBe(1);
  await input.fill('original'); await input.press('Enter');
  await input.fill('next draft');
  await page.evaluate(()=>window.echoChat(1));
  await expect(input).toHaveValue('next draft');
});

test('private waiting room picker and broadcast, private recipient isolation and actual server dedupe', async({browser})=>{
  test.setTimeout(60000); // three real seats plus lobby-to-game transition
  const contexts=await Promise.all(Array.from({length:3},()=>browser.newContext({viewport:{width:1440,height:900}})));
  try {
    const [host,guest,observer]=await Promise.all(contexts.map(c=>c.newPage()));
    await host.goto(baseURL);
    await host.locator('#username-input').fill('Chat Host QA');
    await host.locator('#btn-private-rooms').click();
    await host.locator('#btn-create-private').click();
    const code=(await host.locator('.lobby-room-code').textContent()).trim();
    for(const [page,name] of [[guest,'Chat Guest QA'],[observer,'Chat Observer QA']]){
      await page.goto(`${baseURL}/#lobby/${code}`);
      await page.locator('#username-input').fill(name);
      await page.locator('#btn-join-submit').click();
      await expect(page.locator('#chat-input')).toBeVisible();
    }
    await expect(host.getByRole('button',{name:'Emoji picker'})).toBeVisible();
    for(const page of [host,guest]) {
      await expect(page.locator('#chat-input')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      await expect(page.locator('.chat-message-list')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    }
    await expect(host.locator('#chat-emoji-picker')).toBeHidden();
    await host.getByRole('button',{name:'Emoji picker'}).click();
    await expect(host.getByRole('button',{name:'Insert House emoji'})).toBeVisible();
    await pageEscape(host);
    await host.locator('#chat-input').fill('Room broadcast');
    await host.locator('#chat-send-btn').click();
    for(const page of [host,guest,observer]) await expect(page.getByText('Room broadcast',{exact:true})).toHaveCount(1);
    await expect(host.locator('#chat-input')).toHaveValue('');
    const guestId=await guest.evaluate(()=>window.state.currentPlayer.id);
    await host.locator('#chat-recipient').selectOption(guestId);
    await host.locator('#chat-input').fill('Private invitation');
    await host.locator('#chat-send-btn').click();
    await expect(host.getByText('Private invitation',{exact:true})).toHaveCount(1);
    await expect(guest.getByText('Private invitation',{exact:true})).toHaveCount(1);
    await expect(observer.getByText('Private invitation',{exact:true})).toHaveCount(0);
    await expect(host.locator('#chat-input')).toHaveValue('');
    const result=await host.evaluate(async recipient=>{
      const s=window.state.socket;
      const once=event=>new Promise(resolve=>s.once(event,resolve));
      const payload={roomCode:window.state.roomCode,chatId:'qa-dedup-'+Date.now(),message:'One private broadcast',targetPlayerId:recipient};
      const echo=once('chat-message'); s.emit('send-chat',payload); await echo;
      const receipt=once('chat-result'); s.emit('send-chat',payload); return await receipt;
    },guestId);
    expect(result.accepted).toBe(true); expect(result.duplicate).toBe(true);
    await expect(guest.getByText('One private broadcast',{exact:true})).toHaveCount(1);
    await expect(observer.getByText('One private broadcast',{exact:true})).toHaveCount(0);
    // Compact waiting rooms intentionally have no chat table. Verify phone
    // private delivery through the actual in-game drawer instead.
    await host.locator('#btn-start-game').click();
    await Promise.all([host,guest,observer].map(page=>page.waitForURL(/#game\//)));
    await Promise.all([host,guest,observer].map(page=>expect(page.locator('.player-token')).toHaveCount(3)));
    await expect(host.locator('#chat-input')).toBeVisible();
    await guest.setViewportSize({width:390,height:844});
    await guest.locator('[data-tab="chat"]').click();
    await expect(guest.locator('#chat-input')).toBeVisible();
    await expect(guest.locator('#chat-input')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    const hostId=await host.evaluate(()=>window.state.currentPlayer.id);
    const phoneRecipient=guest.locator('#chat-recipient');
    // WebKit once painted this select while its inherited visibility remained hidden.
    await expect(phoneRecipient).toHaveCSS('visibility','visible');
    await expect(phoneRecipient).toBeInViewport({ratio:1});
    await phoneRecipient.selectOption(hostId,{timeout:5000});
    await guest.locator('#chat-input').fill('Mobile private reply');
    await guest.locator('#chat-send-btn').click();
    await expect(host.getByText('Mobile private reply',{exact:true})).toHaveCount(1);
    await expect(guest.locator('#chat-input')).toHaveValue('');
    await expect(observer.getByText('Mobile private reply',{exact:true})).toHaveCount(0);
  } finally { await Promise.all(contexts.map(c=>c.close())); }
});

async function pageEscape(page){ await page.keyboard.press('Escape'); await expect(page.locator('#chat-emoji-picker')).toBeHidden(); }


test('phone chat keeps emoji, sender input and send control visible without permanent rows', async({page})=>{
  await practice(page);
  for(const [width,height] of [[390,844],[844,390]]) {
    await page.setViewportSize({width,height});
    await page.locator('[data-tab="chat"]').click();
    const toggle=page.getByRole('button',{name:'Emoji picker'});
    await expect(toggle).toBeInViewport({ratio:1});
    await expect(page.locator('#chat-emoji-picker')).toBeHidden();
    await toggle.click();
    await expect(page.getByRole('button',{name:'Insert Cash emoji'})).toBeInViewport({ratio:1});
    await page.getByRole('button',{name:'Insert Cash emoji'}).click();
    await expect(page.locator('#chat-input')).toBeInViewport({ratio:1});
    await expect(page.locator('#chat-send-btn')).toBeInViewport({ratio:1});
    await expect(page.locator('#chat-emoji-picker')).toBeHidden();
    await page.locator('.drawer-header button').click();
  }
});


test('legacy room echoes still confirm but an unknown receipt capability cannot retry blindly', async({page})=>{
  await practice(page); await holdChatEcho(page);
  await page.evaluate(()=>{window.state.chatReceiptProtocol=null});
  const input=page.locator('#chat-input'), status=page.locator('.chat-send-status');
  await input.fill('legacy message'); await input.press('Enter');
  await expect(status).toContainText('Delivery not confirmed',{timeout:8000});
  await input.press('Enter');
  expect(await page.evaluate(()=>window.chatPackets.length)).toBe(1);
  await expect(status).toContainText('cannot safely retry');
  await page.evaluate(()=>window.echoChat(0,{chatId:undefined}));
  await expect(input).toHaveValue('');
  await expect(status).toBeHidden();
});

test('lightweight composer stays transparent and confirms real messages on desktop and phone', async({page})=>{
  await practice(page);
  async function checkComposer(expectEmpty) {
    for(const selector of ['#game-chat','.chat-body','.chat-message-list','.chat-input-row','.chat-recipient-row','#chat-input','#chat-recipient','.chat-emoji-toggle']) {
      await expect(page.locator(selector)).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    }
    await expect(page.locator('#chat-input')).toHaveAttribute('placeholder','Message');
    await expect(page.locator('#chat-input')).toBeInViewport({ratio:1});
    if(expectEmpty) {
      await expect(page.locator('.chat-empty')).toHaveText('Say hi to the table');
      await expect(page.locator('.chat-empty-icon')).toHaveCount(0);
    }
  }
  await checkComposer(true);
  await page.locator('#chat-input').fill('Desktop table chat');
  await page.locator('#chat-send-btn').click();
  await expect(page.getByText('Desktop table chat',{exact:true})).toHaveCount(1);
  await expect(page.locator('#chat-input')).toHaveValue('');
  await expect(page.locator('.chat-empty')).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});
  await page.locator('[data-tab="chat"]').click();
  await checkComposer(false);
  await page.locator('#chat-input').fill('Phone table chat');
  await page.locator('#chat-send-btn').click();
  await expect(page.getByText('Phone table chat',{exact:true})).toHaveCount(1);
  await expect(page.locator('#chat-input')).toHaveValue('');
});
