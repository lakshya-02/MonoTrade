const {test,expect}=require('@playwright/test');
const url=process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
test('cinematic scene fits both orientations, plays through room setup and stops in a match',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(url);
  const video=page.locator('.lobby-scene');
  await expect(video).toHaveAttribute('src','/lobby-portrait.mp4?v=2');
  await expect(video).toHaveJSProperty('muted',true);
  await expect(video).toHaveJSProperty('playsInline',true);
  await expect(video).toHaveClass(/ready/,{timeout:15000});
  await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(0);
  await expect.poll(()=>video.evaluate(v=>v.videoWidth/v.videoHeight)).toBeCloseTo(9/16,2);
  await expect(page.locator('#btn-public-rooms')).toBeInViewport();
  await page.setViewportSize({width:844,height:390});
  await expect(video).toHaveAttribute('src','/lobby.mp4?v=2');
  await expect(video).toHaveClass(/ready/,{timeout:15000});
  await expect.poll(()=>video.evaluate(v=>v.videoWidth/v.videoHeight)).toBeCloseTo(16/9,2);
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  await expect(video).toHaveJSProperty('paused',true);
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});
  await expect(video).toHaveClass(/ready/);
  await page.setViewportSize({width:390,height:844});
  await expect(video).toHaveAttribute('src','/lobby-portrait.mp4?v=2');
  await page.locator('#username-input').fill('Cinematic QA');
  await page.locator('#btn-private-rooms').click();
  await expect(video).toHaveClass(/ready/);
  await page.locator('#btn-create-private').click();
  await expect(page.locator('.room-roster')).toBeVisible();
  await expect(video).toHaveClass(/ready/);
  await expect(video).toHaveJSProperty('paused',false);
  await page.getByRole('button',{name:'Back to lobby'}).click();
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);
  await expect(video).toHaveCount(0);
});
test('fresh reduced-motion home does not request either video and retains a still composition',async({page})=>{
  const movies=[];
  page.on('request',r=>{if(/\/lobby(?:-portrait)?\.mp4/.test(r.url())) movies.push(r.url());});
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(url);
  await expect(page.locator('.lobby-scene')).toHaveJSProperty('paused',true);
  await expect(page.locator('#btn-public-rooms')).toBeVisible();
  expect(await page.locator('.lobby-scene').getAttribute('src')).toBeNull();
  expect(movies).toEqual([]);
  const style=await page.locator('#lobby-page').evaluate(e=>getComputedStyle(e,'::before').backgroundImage);
  expect(style).toContain('lobby-portrait-poster.jpg');
});

test('blocked muted autoplay retains matching still and retries on a real lobby click',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(()=>{
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(...args){
      if(this.tagName==='VIDEO' && !window.cinemaGesture) return Promise.reject(new DOMException('Autoplay denied','NotAllowedError'));
      return play.apply(this,args);
    };
    document.addEventListener('click',event=>{if(event.isTrusted)window.cinemaGesture=true;},true);
  });
  await page.goto(url);
  const video=page.locator('.lobby-scene');
  await expect(video).toHaveJSProperty('paused',true);
  await expect(video).not.toHaveClass(/ready/);
  await page.locator('.lobby-title').click();
  await expect(video).toHaveClass(/ready/,{timeout:15000});
  await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(0);
});
