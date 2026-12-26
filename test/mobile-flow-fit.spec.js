const { test, expect } = require('@playwright/test');

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const portrait = { width: 390, height: 844 };

test.use({ viewport: portrait, hasTouch: true, reducedMotion: 'reduce' });

test('waiting room keeps the focused chat draft and Send visible as the viewport shrinks and grows', async ({ page }) => {
  await page.goto(baseURL);
  await page.locator('#username-input').fill('Mobile Host');
  await page.locator('#btn-private-rooms').tap();
  await page.locator('#btn-create-private').tap();
  await page.locator('#btn-room-chat').tap();
  const input = page.locator('#chat-input');
  const send = page.locator('#chat-send-btn');
  const draft = 'Ready for the first roll';
  await input.fill(draft);

  // Simulate browser chrome and keyboard-sized changes to the layout viewport.
  // A fill or tap after resizing would scroll the composer and mask clipping.
  for (const height of [756, 481, portrait.height]) {
    await page.setViewportSize({ ...portrait, height });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(draft);
    await expect(input).toBeInViewport({ ratio: 1 });
    await expect(send).toBeInViewport({ ratio: 1 });
  }

  await send.tap();
  await expect(page.getByText(draft, { exact: true })).toBeVisible();
  await page.locator('#btn-leave-lobby').tap();
  await expect(page.locator('#btn-practice')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.state.roomCode)).toBeNull();
});
