const { test, expect } = require('@playwright/test');

test('lobby video stays silent and the sound button mutes effects across reload', async ({page}) => {
  await page.addInitScript(() => {
    const create = AudioContext.prototype.createOscillator;
    window.tones = 0;
    AudioContext.prototype.createOscillator = function () {
      window.tones++;
      return create.call(this);
    };
  });
  await page.goto(process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173');
  const sound = page.locator('#btn-sound');
  await page.locator('.theme-switch').click();
  expect(await page.evaluate(() => window.tones)).toBeGreaterThan(0);
  await sound.click();
  await page.reload();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.theme-switch').click();
  expect(await page.evaluate(() => window.tones)).toBe(0);
  await sound.click();
  expect(await page.evaluate(() => window.tones)).toBeGreaterThan(0);
  await expect(page.locator('.lobby-scene')).toHaveJSProperty('muted', true);
});
