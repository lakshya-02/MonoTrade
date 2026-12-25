const { test, expect } = require('@playwright/test');
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

test('completed match identifies your own final standing and performance, including after refresh', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseURL);
  await page.locator('#username-input').fill('Results QA');
  await page.locator('#btn-practice').click();
  await expect(page.locator('.dice-roll-btn')).toBeEnabled();
  await page.getByRole('button', { name: 'Players', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#topbar-quit-btn').click();
  const results = page.getByRole('dialog', { name: 'Game over' });
  await expect(results).toBeVisible();
  await expect(results.getByText('Your Match Statistics')).toBeVisible();
  const ownStanding = results.locator('.victory-rank-row').filter({ hasText: 'Results QA' });
  await expect(ownStanding).toContainText('(You)');
  await expect(ownStanding.locator('.victory-rank-badge')).toHaveText('2');
  await results.screenshot({ path: 'output/result-summary-mobile.png' });
  await page.reload();
  await expect(results).toBeVisible();
  await expect(results.getByText('Your Match Statistics')).toBeVisible();
  await expect(ownStanding).toContainText('(You)');
  await results.getByRole('button', { name: 'Back to Lobby' }).click();
  await expect(page.locator('#btn-practice')).toBeVisible();
});
