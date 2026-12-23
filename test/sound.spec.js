const { test, expect } = require('@playwright/test');

test('static lobby art stays silent and the sound button mutes effects across reload', async ({page}) => {
  await page.addInitScript(() => {
    window.tones = 0;
    if (!window.AudioContext) return;
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      window.tones++;
      return create.call(this);
    };
  });
  await page.goto(process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173');
  const webAudio = await page.evaluate(() => !!window.AudioContext);
  const sound = page.locator('#btn-sound');
  await page.locator('.theme-switch').click();
  if (webAudio) expect(await page.evaluate(() => window.tones)).toBeGreaterThan(0);
  await sound.click();
  await page.reload();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.theme-switch').click();
  expect(await page.evaluate(() => window.tones)).toBe(0);
  await sound.click();
  if (webAudio) expect(await page.evaluate(() => window.tones)).toBeGreaterThan(0);
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  // The revised lobby uses an original still SVG, not an autoplay video.
  await expect(page.locator('#lobby-page')).toBeVisible();
  const art = await page.locator('#lobby-page').evaluate(el => getComputedStyle(el, '::before').backgroundImage);
  expect(art).toContain('islands.svg');
  expect(await page.locator('#lobby-page video[autoplay]:not([muted])').count()).toBe(0);
});

test('music follows master mute, visibility and the saved room setting', async ({page}) => {
  await page.addInitScript(() => {
    if (!window.AudioContext) return;
    const create = AudioContext.prototype.createMediaElementSource;
    window.tracks = [];
    AudioContext.prototype.createMediaElementSource = function (media) {
      window.tracks.push(media);
      return create.call(this, media);
    };
  });
  const url = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
  await page.goto(url);
  test.skip(await page.evaluate(() => !window.AudioContext), 'This browser build lacks Web Audio');
  expect(await page.evaluate(() => window.tracks.length)).toBe(0);
  await page.locator('.theme-switch').click();
  await page.waitForFunction(() => window.tracks[0]?.currentTime > 0);
  const paused = () => page.evaluate(() => window.tracks[0]?.paused);
  await page.locator('#btn-sound').click();
  expect(await paused()).toBe(true);
  await page.locator('#btn-sound').click();
  await expect.poll(paused).toBe(false);
  for (const hidden of [true, false]) {
    await page.evaluate(value => {
      Object.defineProperty(document, 'hidden', { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await expect.poll(paused).toBe(hidden);
  }

  await page.locator('#btn-practice').click();
  await page.locator('.room-details').click();
  expect(await page.evaluate(() => window.tracks.map(track => track.loop))).toEqual([true]);
  const toggle = page.getByRole('checkbox', { name: 'Background music' });
  await toggle.uncheck();
  expect(await paused()).toBe(true);
  await page.reload();
  await page.locator('.room-details').click();
  await expect(toggle).not.toBeChecked();
  expect(await page.evaluate(() => window.tracks.length)).toBe(0);
  await toggle.check();
  await page.waitForFunction(() => window.tracks[0]?.currentTime > 0);
});
