const { test, expect } = require('@playwright/test');

const url = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

const luminance = ([r, g, b]) => [r, g, b].map(channel => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);

function contrast(first, second) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function solidPaint(locator, pseudo = null) {
  return locator.evaluate((element, pseudo) => {
    // Let the browser resolve CSS Color 4, variables and alpha to sRGB pixels.
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const rgba = color => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const over = (top, bottom) => {
      const opacity = top[3] / 255;
      return bottom.map((value, index) => top[index] * opacity + value * (1 - opacity));
    };
    const layers = [];
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (style.backgroundImage !== 'none') {
        throw new Error('Contrast measurement needs a solid background under ' + element.outerHTML.slice(0, 90));
      }
      const color = rgba(style.backgroundColor);
      layers.push(color);
      if (color[3] === 255) break;
    }
    if (layers.at(-1)?.[3] !== 255) throw new Error('No opaque background for contrast measurement');
    const background = layers.reduceRight((under, layer) => over(layer, under), [0, 0, 0]);
    const style = getComputedStyle(element, pseudo);
    const color = rgba(style.color);
    color[3] *= Number(style.opacity);
    return { foreground: over(color, background), background };
  }, pseudo);
}

async function expectReadable(locator, label, pseudo = null) {
  const { foreground, background } = await solidPaint(locator, pseudo);
  expect(contrast(foreground, background), label + ' must reach WCAG AA for normal text').toBeGreaterThanOrEqual(4.5);
}

const focusPaint = locator => locator.evaluate(element => {
  const style = getComputedStyle(element);
  return JSON.stringify([style.outlineStyle, style.outlineWidth, style.outlineColor, style.borderColor, style.boxShadow]);
});

test('private admission keeps normal text, placeholder and focus clear on a compact phone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.getByRole('button', { name: 'Private Room', exact: true }).click();

  const name = page.getByRole('textbox', { name: 'Your name' });
  const code = page.getByRole('textbox', { name: 'Room code' });
  for (const [field, label] of [[name, 'Your name'], [code, 'Room code']]) {
    await expect(field).toBeVisible();
    await expect(field).toBeEnabled();
    await expect(field).toHaveCSS('font-style', 'normal');
    await expectReadable(field, label + ' example', '::placeholder');
    await expectReadable(field, label + ' entered value');

    // Compare the visible resting treatment with the treatment when focused.
    await field.evaluate(element => element.blur());
    const resting = await focusPaint(field);
    await field.focus();
    await expect(field).toBeFocused();
    await expect.poll(() => focusPaint(field), { message: label + ' gained a visible focus treatment' }).not.toBe(resting);
  }
  await name.fill('Contrast QA');
  await code.fill('ab12cd');
  await expect(name).toHaveValue('Contrast QA');
  await expect(code).toHaveValue('AB12CD');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('room settings distinguish choices, invite code is readable, and chat stays keyboard operable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(url);
  await page.getByRole('textbox', { name: 'Your name' }).fill('Lobby Contrast');
  await page.getByRole('button', { name: 'Private Room', exact: true }).click();
  await page.getByRole('button', { name: 'Create Private Room' }).click();
  const roomCode = page.locator('.lobby-room-code');
  await expect(roomCode).toHaveText(/^[A-Z0-9]{6}$/);
  await expect(roomCode).toBeInViewport({ ratio: 1 });
  await expectReadable(roomCode, 'Room code');
  await expect(page.getByRole('button', { name: 'Copy code' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Invite link' })).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.room-rule-note')).toHaveCSS('font-style', 'italic');

  const settings = page.locator('#room-settings .setting-options');
  await expect(settings).toHaveCount(5);
  for (const group of await settings.all()) {
    const label = await group.locator('legend').innerText();
    const selected = group.getByRole('button', { pressed: true });
    const other = group.getByRole('button', { pressed: false });
    await expect(selected).toHaveCount(1);
    const selectedPaint = await solidPaint(selected);
    await expectReadable(selected, label + ' selected');
    for (const option of await other.all()) {
      const unselectedPaint = await solidPaint(option);
      expect(contrast(unselectedPaint.foreground, unselectedPaint.background), label + ' unselected text').toBeGreaterThanOrEqual(4.5);
      expect(contrast(selectedPaint.background, unselectedPaint.background), label + ' selected surface').toBeGreaterThanOrEqual(3);
    }
  }

  const nextAuction = page.locator('#setting-auction').getByRole('button', { pressed: false }).first();
  const duration = await nextAuction.getAttribute('data-value');
  await nextAuction.click();
  await expect(page.locator('#setting-auction [data-value="' + duration + '"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#btn-start-game')).toBeInViewport({ ratio: 1 });

  const chat = page.locator('.pregame-chat');
  const header = chat.locator('.chat-header-bar');
  await expect(header).toHaveRole('button');
  await expect(header).toHaveAttribute('aria-expanded', 'true');
  await expect(header.locator('.chat-header-icon svg, svg.chat-header-icon').first()).toBeVisible();
  const emoji = chat.getByRole('button', { name: 'Emoji picker' });
  const input = chat.locator('#chat-input');
  await expect(input).toBeInViewport({ ratio: 1 });
  await input.fill('Hi ');
  await emoji.focus();
  await emoji.press('Enter');
  const dice = chat.getByRole('button', { name: 'Insert Dice emoji' });
  await expect(dice).toBeFocused();
  await dice.press('Enter');
  await expect(input).toHaveValue('Hi \u{1f3b2}');
  await expect(input).toBeFocused();
  await expect(emoji).toHaveAttribute('aria-expanded', 'false');
});

test('board maintains a legible Roll control, flag artwork and turn cues through desktop-to-phone resize', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url);
  await page.getByRole('textbox', { name: 'Your name' }).fill('Board Contrast');
  await page.getByRole('button', { name: 'Practice vs Pip' }).click();

  const board = page.locator('.monopoly-board');
  const roll = page.locator('.dice-roll-btn');
  const currentPlayer = page.locator('.player-card.is-turn');
  await expect(board.locator('.board-tile')).toHaveCount(40);
  await expect(board.locator('.player-token')).toHaveCount(2);
  await expect(board.locator('.city-flag[data-country]')).toHaveCount(22);
  await expect(roll).toBeEnabled();
  await expectReadable(roll, 'Roll action');
  await expect(currentPlayer).toHaveAttribute('aria-current', 'true');
  await expect(currentPlayer.locator('.turn-badge')).toHaveText('Your turn');
  await expect(currentPlayer.locator('.turn-badge')).toBeVisible();

  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await expect(board, viewport.width + 'px board').toBeInViewport({ ratio: 0.99 });
    await expect(roll).toBeInViewport({ ratio: 1 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  }
});
