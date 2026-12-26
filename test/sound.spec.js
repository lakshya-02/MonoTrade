const { test, expect } = require('@playwright/test');

async function observeAudio(page) {
  await page.addInitScript(() => {
    const probe = window.audioProbe = { tones: 0, contexts: [], gains: [], loops: [], media: [] };
    const Context = window.AudioContext || window.webkitAudioContext;
    if (Context) {
      const osc = Context.prototype.createOscillator;
      Context.prototype.createOscillator = function (...args) {
        probe.tones++;
        return osc.apply(this, args);
      };
      const gain = Context.prototype.createGain;
      Context.prototype.createGain = function (...args) {
        if (!probe.contexts.includes(this)) probe.contexts.push(this);
        const node = gain.apply(this, args);
        probe.gains.push(node);
        return node;
      };
      const create = Context.prototype.createBufferSource;
      Context.prototype.createBufferSource = function (...args) {
        const context = this;
        const node = create.apply(this, args);
        const start = node.start.bind(node), stop = node.stop.bind(node);
        let record;
        node.start = function (when, offset, ...rest) {
          const result = start(when, offset, ...rest);
          if (node.loop) {
            record = {node, context, at: when || context.currentTime, offset: offset || 0, stopped: false};
            probe.loops.push(record);
          }
          return result;
        };
        node.stop = function (...a) {
          const result = stop(...a);
          if (record) record.stopped = true;
          return result;
        };
        return node;
      };
    }
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
      if (this.tagName === 'AUDIO' && !probe.media.includes(this)) probe.media.push(this);
      return play.apply(this, args);
    };
  });
}
const url = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const playback = page => page.evaluate(() => {
  const p = window.audioProbe;
  if (p.loops.length) {
    const active = p.loops.filter(loop => !loop.stopped);
    const last = p.loops.at(-1);
    return {
      kind: 'buffer', active: active.length, starts: p.loops.length,
      offset: last.offset, progress: last.offset + Math.max(0, last.context.currentTime-last.at),
      loopEnd: last.node.loopEnd, duration: last.node.buffer.duration,
      contextState: last.context.state, master: p.gains[0]?.gain.value,
      effects: p.gains[1]?.gain.value
    };
  }
  if (p.media.length) {
    const track = p.media[0];
    return {
      kind: 'media', active: p.media.filter(m => !m.paused).length, starts: p.media.length,
      offset: track.currentTime, progress: track.currentTime, loop: track.loop,
      duration: track.duration, master: track.volume, error: track.error?.code
    };
  }
  return {kind:'none', active:0, starts:0, progress:0};
});
const activeCount = page => playback(page).then(p => p.active);

test('lobby video stays silent and the sound button mutes effects across reload', async ({page}) => {
  await observeAudio(page);
  await page.goto(url);
  const webAudio = await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext));
  const sound = page.locator('#btn-sound');
  await page.locator('#btn-how').click();
  await page.keyboard.press('Escape');
  if (webAudio) await expect.poll(() => page.evaluate(() => window.audioProbe.tones)).toBeGreaterThan(0);
  await sound.click();
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.reload();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#btn-how').click();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.audioProbe.tones)).toBe(0);
  expect(await activeCount(page)).toBe(0);
  await sound.click();
  if (webAudio) await expect.poll(() => page.evaluate(() => window.audioProbe.tones)).toBeGreaterThan(0);
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lobby-scene')).toHaveJSProperty('muted', true);
});

test('original soundtrack unlocks on a nonbutton gesture, resumes the same position and obeys sound settings', async ({page}) => {
  test.setTimeout(60000);
  await observeAudio(page);
  await page.goto(url);
  expect(await playback(page)).toMatchObject({kind:'none',active:0,starts:0});
  // A genuine nonbutton gesture previously never unlocked background music.
  await page.locator('.lobby-title').click();
  await expect.poll(() => playback(page).then(p => p.progress), {timeout:10000}).toBeGreaterThan(.08);
  const initial = await playback(page);
  expect(await page.evaluate(() => performance.getEntriesByType('resource').some(r => r.name.includes('harbour-lanterns')) || window.audioProbe.media.some(m => m.src.includes('harbour-lanterns')))).toBe(true);
  expect(initial.active).toBe(1);
  expect(initial.starts).toBe(1);
  if (initial.kind === 'buffer') {
    expect(initial.contextState).toBe('running');
    expect(initial.duration).toBeCloseTo(64,1);
    expect(initial.loopEnd).toBeCloseTo(64,1);
    expect(initial.effects).toBeCloseTo(.62,2);
    expect(initial.master).toBeCloseTo(.68,2);
  } else {
    expect(initial.loop).toBe(true);
    expect(initial.master).toBeCloseTo(.85*.8*.82,2);
  }
  const mute = page.locator('#btn-sound');
  await mute.click();
  await expect.poll(() => activeCount(page)).toBe(0);
  await mute.click();
  await expect.poll(() => activeCount(page)).toBe(1);
  expect((await playback(page)).offset).toBeGreaterThan(0);
  for (const hidden of [true, false]) {
    await page.evaluate(value => {
      Object.defineProperty(document, 'hidden', { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await expect.poll(() => activeCount(page)).toBe(hidden?0:1);
  }
  expect((await playback(page)).offset).toBeGreaterThan(0);
  if (initial.kind === 'buffer') {
    // A real suspended context models the browser's recovery path; it is not
    // an assertion about a physical iPhone or an operating-system interruption.
    await page.evaluate(() => window.audioProbe.contexts[0].suspend());
    await expect.poll(() => activeCount(page)).toBe(0);
    await page.locator('.lobby-title').click();
    await expect.poll(() => activeCount(page)).toBe(1);
    expect((await playback(page)).contextState).toBe('running');
  }
  const beforeGame=await playback(page);
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);
  await page.getByRole('button', { name: 'Room settings', exact: true }).click();
  const toggle=page.getByRole('checkbox', { name: 'Background music' });
  const volume=page.locator('[name=game-volume]');
  expect((await playback(page)).starts).toBe(beforeGame.starts);
  await expect(volume).toHaveValue('80');
  await volume.fill('65');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('monotrade_volume'))).toBe('65');
  await expect.poll(() => playback(page).then(p=>p.master)).toBeCloseTo(initial.kind==='buffer'?.85*.65:.85*.65*.82,2);
  await toggle.uncheck();
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.reload();
  await expect(page.locator('.player-token')).toHaveCount(2,{timeout:10000});
  await page.getByRole('button', { name: 'Room settings', exact: true }).click();
  await expect(toggle).not.toBeChecked();
  await expect(volume).toHaveValue('65');
  expect((await playback(page)).starts).toBe(0);
  await toggle.check();
  await expect.poll(() => playback(page).then(p=>p.progress), {timeout:10000}).toBeGreaterThan(.08);
  await volume.fill('0');
  await expect.poll(() => activeCount(page)).toBe(0);
  expect(await page.evaluate(()=>localStorage.getItem('monotrade_volume'))).toBe('65');
  await volume.fill('65');
  await expect.poll(() => activeCount(page)).toBe(1);
  await expect.poll(() => page.evaluate(()=>localStorage.getItem('monotrade_muted'))).toBe('false');
});

test('a fresh trusted gesture recovers a pending resume; stale attempts cannot restart muted or hidden music', async ({page}) => {
  await observeAudio(page);
  await page.goto(url);
  test.skip(await page.evaluate(() => !(window.AudioContext || window.webkitAudioContext)), 'No Web Audio context in this browser build');
  await page.locator('.lobby-title').click();
  await expect.poll(() => activeCount(page)).toBe(1);
  for (const mode of ['muted','hidden']) {
    await page.evaluate(async () => {
      const context=window.audioProbe.contexts[0];
      await context.suspend();
      const realResume=context.resume.bind(context);
      window.resumeCalls=0;
      // Controlled OS/autoplay interruption model: the first request remains
      // pending without starting audio. A new real gesture can unlock it.
      context.resume=()=>{
        if(++window.resumeCalls===1) return new Promise(resolve=>{window.finishOldResume=resolve;});
        context.resume=realResume;
        return realResume();
      };
    });
    await expect.poll(() => activeCount(page)).toBe(0);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(await page.evaluate(()=>window.resumeCalls)).toBe(1);
    await page.locator('.lobby-title').click();
    await expect.poll(() => activeCount(page),{timeout:5000}).toBe(1);
    expect(await page.evaluate(()=>window.resumeCalls)).toBeGreaterThan(1);
    expect((await playback(page)).contextState).toBe('running');
    const starts=(await playback(page)).starts;
    const hide = () => page.evaluate(value=>{
      Object.defineProperty(document,'hidden',{value,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    }, true);
    const show = () => page.evaluate(value=>{
      Object.defineProperty(document,'hidden',{value,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    }, false);
    if(mode==='muted') await page.locator('#btn-sound').click();
    else await hide();
    await expect.poll(()=>activeCount(page)).toBe(0);
    await page.evaluate(()=>window.finishOldResume());
    expect(await activeCount(page)).toBe(0);
    expect((await playback(page)).starts).toBe(starts);
    if(mode==='muted') await page.locator('#btn-sound').click();
    else await show();
    await expect.poll(()=>activeCount(page)).toBe(1);
    expect((await playback(page)).starts).toBe(starts+1);
  }
});
