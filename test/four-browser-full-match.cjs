// Manual end-to-end match: local built Node server only; four independent Playwright sessions.
// Run: node test/four-browser-full-match.cjs (optional MONOTRADE_QA_BASE).
const {chromium}=require('playwright'),{expect}=require('@playwright/test'),assert=require('node:assert/strict');
const base=process.env.MONOTRADE_QA_BASE || 'http://localhost:3340';
if (!['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname)) throw Error('Full match QA must use an isolated local backend.');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const pageErrors=[],pages=[],contexts=[],ids=[],names=[],active=new Set(),tag=Date.now().toString(36).slice(-5);
let state,rolls=0,auctions=0,debts=0,trades=0,reconnects=0;
const install=page=>page.evaluate(()=>{window.qaInbox={serial:0,events:[]};window.state.socket.onAny((name,data)=>{const box=window.qaInbox;box.events.push({n:++box.serial,name,data});if(box.events.length>240)box.events.shift()})});
const mark=i=>pages[i].evaluate(()=>window.qaInbox.serial);
const wait=async(i,n,event,timeout=12000)=>{
 await pages[i].waitForFunction(({n,event})=>window.qaInbox?.events.some(e=>e.n>n&&e.name===event),{n,event},{timeout});
 return pages[i].evaluate(({n,event})=>window.qaInbox.events.find(e=>e.n>n&&e.name===event).data,{n,event})
};
const emit=(i,event,data={})=>pages[i].evaluate(({event,data})=>{if(!window.state.socket.connected)throw Error('Socket not connected');window.state.socket.emit(event,data)},{event,data});
const marks=async is=>Object.fromEntries(await Promise.all(is.map(async i=>[i,await mark(i)])));
async function broadcast(event,action=null,is=[...active],timeout=14000){
 const m=await marks(is);if(action)await action();
 const packets=await Promise.all(is.map(i=>wait(i,m[i],event,timeout)));
 state=packets[0].gameState;
 for(const p of packets)assert.deepEqual(p.gameState,state);
 return packets;
}
async function trade(from,to,offer,request={}){
 const is=[...active],m=await marks(is);
 await emit(from,'propose-trade',{toPlayerId:ids[to],offer,request});
 const [sent,received]=await Promise.all([wait(from,m[from],'trade-sent'),wait(to,m[to],'trade-proposed')]);
 assert.equal(sent.trade.id,received.trade.id);
 const ms=await marks(is);
 await emit(to,'respond-trade',{tradeId:sent.trade.id,accepted:true});
 const [a,b,...pub]=await Promise.all([wait(from,ms[from],'trade-resolved'),wait(to,ms[to],'trade-resolved'),...is.map(i=>wait(i,ms[i],'game-state-update'))]);
 assert.ok(a.accepted&&b.accepted);
 state=pub[0].gameState;for(const packet of pub)assert.deepEqual(packet.gameState,state);
 for(const i of is.filter(i=>i!==from&&i!==to)){
  const leaked=await pages[i].evaluate(n=>window.qaInbox.events.some(e=>e.n>n&&['trade-proposed','trade-sent','trade-resolved'].includes(e.name)),m[i]);assert.equal(leaked,false);
 }
 trades++;
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const sizes=[[1440,900],[390,844],[768,1024],[1280,720]];
  for(let i=0;i<4;i++){
   const ctx=await browser.newContext({viewport:{width:sizes[i][0],height:sizes[i][1]},reducedMotion:'reduce'});
   contexts.push(ctx);const p=await ctx.newPage();pages.push(p);p.on('pageerror',e=>pageErrors.push(e.message));names.push('QA'+tag+'P'+i);
   // A Chance/Chest card can move a player onto an unowned property. A real player must acknowledge the card before clicking Auction.
   const card=p.locator('.card-modal-overlay[open]');
   await p.addLocatorHandler(card,async()=>{await card.getByRole('button',{name:'Continue',exact:true}).click();console.log('Acknowledged a drawn card in the game UI.');});
   if(i===0){
    await p.goto(base);await p.locator('#username-input').fill(names[i]);await p.locator('#btn-private-rooms').click();await p.locator('#btn-create-private').click();
    await expect(p.locator('.lobby-room-code')).toBeVisible();if(await p.locator('#setting-auction [data-value="4"]').isVisible())await p.locator('#setting-auction [data-value="4"]').click();
   }else{
    const room=(await pages[0].locator('.lobby-room-code').textContent()).trim();await p.goto(base+'/#lobby/'+room);await p.locator('#username-input').fill(names[i]);await p.locator('#btn-join-submit').click();
    await expect(p.locator('.lobby-room-code')).toBeVisible();
   }
   active.add(i);await install(p);
  }
  await expect(pages[0].locator('.room-roster-heading')).toContainText('4 /');
  const start=await broadcast('game-started',()=>pages[0].locator('#btn-start-game').click());
  for(let i=0;i<4;i++){
   await pages[i].waitForURL(/#game\//);await expect(pages[i].locator('.player-token')).toHaveCount(4);
   ids[i]=await pages[i].evaluate(()=>window.gameState.myPlayerId);
  }
  assert.equal(new Set(ids).size,4);assert.equal(state.playerOrder.length,4);
  console.log('Four isolated browser IDs created/joined/started through real lobby UI; four pawn tokens on each device.');
  // Refresh the guest before the first roll; verify exact seat and authoritative cash/position.
  const guestBefore=state.players[ids[1]];
  await pages[1].reload({waitUntil:'domcontentloaded'});await expect(pages[1].locator('.player-token')).toHaveCount(4);
  assert.equal(await pages[1].evaluate(()=>window.gameState.myPlayerId),ids[1]);
  const guestNow=await pages[1].evaluate(id=>window.gameState.players.find(p=>p.id===id),ids[1]);assert.equal(guestNow.money,guestBefore.money);assert.equal(guestNow.position,guestBefore.position);
  await install(pages[1]);reconnects++;console.log('Reloaded mobile guest restored original seat, money, position, all four tokens.');
  let budget=0;
  while(!state.gameOver&&budget++<300){
   const i=ids.indexOf(state.currentPlayerId),a=state.pendingAction;assert.ok(active.has(i));
   if(a?.type==='must-liquidate'){
    assert.ok(state.players[a.playerId].money<0);
    const living=[...active],m=await marks(living);
    await emit(i,'declare-bankruptcy');
    const eliminated=await wait(i,m[i],'player-bankrupt');assert.equal(eliminated.playerId,ids[i]);assert.equal(eliminated.gameState.players[ids[i]].isBankrupt,true);
    debts++;
    if(debts===3){
     const finals=await Promise.all(living.map(j=>wait(j,m[j],'game:over')));state=finals[0].gameState;for(const p of finals)assert.deepEqual(p.gameState,state);
     console.log('All four browsers, including previously eliminated spectators, received identical winner/rankings.');
    }else{
     const packets=await Promise.all([...active].map(j=>wait(j,m[j],'turn-changed')));
     state=packets[0].gameState;for(const p of packets)assert.deepEqual(p.gameState,state);
     await expect(pages[i]).toHaveURL(/#game\//);assert.equal(await pages[i].locator('#btn-practice').isVisible(),false);await expect.poll(()=>pages[i].evaluate(id=>window.gameState.players.find(p=>p.id===id)?.isBankrupt,ids[i])).toBe(true);console.log('Debt elimination',debts,'after',rolls,'rolls; eliminated client remained a spectator.');
    }
   }else if(a?.type==='buy-decision'){
    if(auctions&&i===0){await broadcast('property-bought',()=>emit(i,'buy-property'));continue;}
    const first=auctions===0;
    if(first){
      const visible=pages[i].locator('.prop-btn-danger,.game-action-bar button.danger').filter({visible:true}).first();
      await visible.waitFor({state:'visible'});await broadcast('auction-started',()=>visible.click());
    }else await broadcast('auction-started',()=>emit(i,'decline-property'));
    auctions++;
    if(first){
      await Promise.all([...active].map(j=>expect(pages[j].locator('#auction-modal-overlay')).toBeVisible()));
      const uiBid=async(j,amount)=>{await pages[j].locator('#auction-custom-input').fill(String(amount));await pages[j].locator('#auction-bid-btn').click()};
      await broadcast('bid-placed',()=>uiBid(0,10));const before=state.auction.endsAt;
      await sleep(250);await broadcast('bid-placed',()=>uiBid(1,20));assert.ok(state.auction.endsAt>before);
      const deadline=state.auction.endsAt,settled=await broadcast('auction-ended',null,[...active],15000);
      assert.equal(settled[0].result.winnerId,ids[1]);assert.equal(settled[0].result.price,20);assert.ok(state.serverTime>=deadline);
      await trade(1,0,{properties:[a.position]},{money:25});assert.ok(state.players[ids[0]].properties.includes(a.position));
      console.log('Competitive auction via actual bid UI; valid bid reset deadline, settlement and private property trade consistent across every active browser.');
      for(const j of [1,2,3])if(state.players[ids[j]].money>0)await trade(j,0,{money:state.players[ids[j]].money});
     }else{
      await broadcast('bid-placed',()=>emit(0,'place-bid',{amount:1}));
      const others=state.auction.participants.filter(p=>p.id!==ids[0]&&!p.passed).map(p=>ids.indexOf(p.id));
      for(let j=0;j<others.length;j++)await broadcast(j===others.length-1?'auction-ended':'auction-update',()=>emit(others[j],'pass-auction'));
      assert.ok(state.players[ids[0]].properties.includes(a.position));
     }
   }else if(state.turnPhase==='end-turn'){
    if(auctions&&i!==0&&state.players[ids[i]].money>0)await trade(i,0,{money:state.players[ids[i]].money});
    await broadcast('turn-changed',()=>emit(i,'end-turn'));
   }else{
    rolls++;assert.ok(rolls<=150);
    if(rolls===1){await expect(pages[i].locator('.dice-roll-btn')).toBeEnabled();await broadcast('dice-rolled',()=>pages[i].locator('.dice-roll-btn').click());}
    else{await sleep(650);await broadcast('dice-rolled',()=>emit(i,'roll-dice',{requestId:require('node:crypto').randomUUID()}));}
    if(rolls%10===0)console.log('Progress',JSON.stringify({rolls,auctions,debts,trades}));
   }
  }
  assert.equal(debts,3);assert.ok(state.gameOver);assert.equal(state.winner,ids[0]);assert.equal(state.rankings.length,4);
  assert.deepEqual(Object.values(state.players).filter(p=>!p.isBankrupt).map(p=>p.id),[ids[0]]);
  await Promise.all(pages.map(p=>expect(p.locator('.victory-overlay')).toBeVisible()));
  // All browsers share authoritative standings, but each sees their own stats.
  for (let i=0;i<pages.length;i++) {
    const own = state.rankings.find(r=>r.id===ids[i]);
    const result = pages[i].locator('.victory-overlay');
    await expect(result.getByText('Your Match Statistics')).toBeVisible();
    await expect(result.locator('.victory-rank-self .victory-rank-name')).toHaveText(own.name+' (You)');
    const metrics = await result.locator('.victory-stat-item .victory-stat-val').allTextContents();
    assert.equal(Number(metrics[1]), own.stats.propertiesBought);
    assert.equal(Number(metrics[2].replace(/[^0-9-]/g,'')), own.stats.rentCollected);
    assert.equal(Number(metrics[3].replace(/[^0-9-]/g,'')), own.stats.moneySpent);
  }
  console.log('Each result screen agrees with that seat’s authoritative personal stats.');
  console.log('COMPLETE FOUR-BROWSER MATCH TO DEBT WINNER',JSON.stringify({rolls,auctions,debts,trades,reconnects,rankings:state.rankings.length,pageErrors:pageErrors.length}));
  assert.deepEqual(pageErrors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
