const { test, expect } = require('@playwright/test');

test('room privacy, capacity and game rules stay synchronized', async ({ page, context }) => {
  const url = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
  await page.goto(url);
  await page.locator('#username-input').fill('SettingsHost');
  await page.locator('#btn-private-rooms').click();
  await page.locator('#btn-create-private').click();
  await page.locator('#setting-capacity').selectOption('2');
  await expect(page.locator('h3')).toContainText('1 / 2');
  await page.locator('#setting-privacy').selectOption('public');
  await expect(page.locator('#public-countdown')).toBeVisible();
  await page.locator('#setting-privacy').selectOption('private');
  await expect(page.locator('#btn-start-game')).toBeVisible();
  const code = (await page.locator('.lobby-room-code').innerText()).trim();
  const guest = await context.newPage();
  await guest.goto(`${url}/#lobby/${code}`);
  await guest.locator('#username-input').fill('SettingsGuest');
  await guest.locator('#btn-join-submit').click();
  await expect(guest.locator('.lobby-room-code')).toHaveText(code);
  await expect(page.locator('#setting-privacy')).toHaveCount(0);
  await expect(guest.locator('h3')).toContainText('2 / 2');
  await page.locator('#setting-auction').selectOption('4');
  await expect(guest.locator('.rules-summary')).toContainText('4s per bid');
  await page.locator('#setting-starting-money').selectOption('2500');
  await expect(guest.locator('.rules-summary')).toContainText('$2500');
});
