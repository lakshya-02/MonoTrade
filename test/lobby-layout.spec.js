const { test, expect } = require('@playwright/test');
const { io } = require('socket.io-client');

const url = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
test.use({ reducedMotion: 'reduce' });

async function checkFit(page) {
  for (const [width, height] of [[1280,720], [653,848], [390,844], [360,640]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.locator('#lobby-page').evaluate(el => [
      el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight
    ]), { message: `Overflow at ${width}x${height}` }).toEqual([0, 0]);
  }
}

for (const visibility of ['private', 'public']) {
  test(`${visibility} waiting room fits one and five players`, async ({ page }) => {
    await page.goto(url);
    await page.locator('#username-input').fill('River');
    await page.locator(visibility==='public'?'#btn-public-rooms':'#btn-private-rooms').click();
    await page.locator('#btn-create-' + visibility).click();
    const roomCode = await page.locator('.lobby-room-code').innerText();
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.open-seat-count')).toHaveText('4 open seats');
    await checkFit(page);
    const guests = ['Archer', 'AlexandriaSmith', 'Juniper', 'Robin'].map(username => {
      const guest = io(url, { path: '/api/socket', addTrailingSlash: false, transports: ['websocket'] });
      guest.emit('join-room', { roomCode, username, playerId: username + roomCode });
      return guest;
    });
    try {
      await expect(page.locator('#player-list > div')).toHaveCount(5);
      await expect(page.locator('.open-seat-count')).toHaveText('Room full');
      for (const name of ['Archer', 'AlexandriaSmith', 'Juniper', 'Robin']) {
        await expect(page.locator('#player-list > div').filter({hasText: name})).toContainText('Joined');
      }
      await expect(page.locator('.room-join-notice')).toContainText('joined the room');
      await checkFit(page);
      await page.setViewportSize({ width: 320, height: 450 });
      if (visibility === 'private') {
        await page.locator('#room-settings summary').click();
        await page.locator('#setting-auction').selectOption('4');
        await expect(page.locator('#setting-auction')).toHaveValue('4');
      }
      await page.locator('#btn-leave-lobby').click();
      await expect(page.locator('#username-input')).toBeVisible();
    } finally {
      guests.forEach(g => g.disconnect());
    }
  });
}

test('IME candidate confirmation never submits a nickname or code', async ({ page }) => {
  await page.goto(url);
  const name = page.locator('#username-input');
  const code = page.locator('#room-code-input');
  await name.fill('さくら');
  async function compose(input) {
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
    await expect(input).toBeEnabled();
    await expect(page.locator('.lobby-error')).toHaveCount(0);
  }
  await compose(name);
  await page.locator('#btn-private-rooms').click();
  await compose(name);
  await compose(code);
  await code.press('Enter');
  await expect(page.locator('.lobby-error')).toContainText('enter a room code');
});
