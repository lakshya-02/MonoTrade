const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

// In-memory HTTP fixture uses the actual component and shipped stylesheet hierarchy.
// No application globals, real room, microphone, or remote service are involved.
const fixture = 'http://monotrade-dice.test';
const source = path.resolve(__dirname, '../src');
const allowed = new Set([
  'components/dice.js', 'utils/diceOrientationMap.js', 'utils/dicePresentationTiming.js',
  'styles/index.css', 'styles/lobby.css', 'styles/game.css', 'styles/board.css',
  'styles/dice.css', 'styles/game-room.css', 'styles/tiles.css', 'styles/table-layout.css',
]);
async function mountDice(page) {
  await page.route(fixture + '/**', async route => {
    const file = new URL(route.request().url()).pathname.slice(1);
    if (!file) {
      return route.fulfill({ contentType:'text/html', body: `<!doctype html><html>
        <meta charset="utf-8"><link rel="stylesheet" href="/styles/index.css">
        <link rel="stylesheet" href="/styles/tiles.css"><link rel="stylesheet" href="/styles/table-layout.css">
        <body class="dark-theme game-active">
          <main class="game-page"><div class="game-layout"><section class="game-board-area">
            <div class="monopoly-board-wrapper"><div class="monopoly-board">
              <div class="board-center"><div id="board-dice-slot" class="board-center-dice"></div></div>
            </div></div>
          </section></div></main>
          <script type="module">
            import { createDice } from '/components/dice.js';
            createDice(document.querySelector('#board-dice-slot'));
          </script>
        </body></html>` });
    }
    if (!allowed.has(file)) return route.fulfill({ status:404, body:'' });
    return route.fulfill({
      contentType: file.endsWith('.css') ? 'text/css' : 'text/javascript',
      body: fs.readFileSync(path.join(source, file)),
    });
  });
  await page.setViewportSize({ width:1440, height:900 });
  await page.goto(fixture);
  await expect(page.locator('.die-perspective')).toHaveCount(2);
}
async function verifyRenderedValues(page, expected) {
  // Hit-test the browser's actual painted/visible face rather than trusting the
  // cube's authored transform, data attribute, accessibility label, or dice total.
  const results = await page.locator('.die-perspective').evaluateAll(dice => dice.map(die => {
    const box = die.getBoundingClientRect();
    const visible = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('.die-face');
    const faces = [...die.querySelectorAll('.die-face')].filter(face => getComputedStyle(face).display !== 'none');
    return { face: Number(visible?.dataset.val), pips: visible?.querySelectorAll('.die-dot.visible').length, count: faces.length };
  }));
  expect(results).toEqual(expected.map(value => ({ face:value, pips:value, count:1 })));
}
test('each authoritative die value has exactly one visible face and correct number of pips', async ({ page }) => {
  await mountDice(page);
  for (let value = 1; value <= 6; value += 1) {
    await page.evaluate(async v => {
      const dice = await import('/components/dice.js');
      dice.showDiceResult(v, 7-v);
    }, value);
    await verifyRenderedValues(page, [value, 7-value]);
    await expect(page.getByRole('img', { name: `First die: ${value}`, exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: `Second die: ${7-value}`, exact: true })).toBeVisible();
    await expect(page.locator('.dice-result')).toContainText('Total: 7');
  }
});

test('rolling dice settle to the newest result after overlap and cancellation', async ({ page }) => {
  await mountDice(page);
  await page.evaluate(async () => {
    const dice = await import('/components/dice.js');
    const old = dice.rollDice(2, 3);
    await new Promise(resolve => setTimeout(resolve, 100));
    const fresh = dice.rollDice(6, 1);
    await Promise.all([old, fresh]);
  });
  await verifyRenderedValues(page, [6, 1]);
  await expect(page.locator('.dice-result')).toContainText('Total: 7');
  await page.evaluate(async () => {
    const dice = await import('/components/dice.js');
    const pending = dice.rollDice(3, 4);
    await new Promise(resolve => setTimeout(resolve, 100));
    dice.cancelDiceAnimation();
    await pending;
  });
  await verifyRenderedValues(page, [3, 4]);
  await expect(page.locator('.dice-result')).toContainText('Total: 7');
  await page.evaluate(async () => {
    const dice = await import('/components/dice.js');
    const pending = dice.rollDice(1, 2);
    await new Promise(resolve => setTimeout(resolve, 100));
    dice.showDiceResult(5, 6);
    await pending;
  });
  await verifyRenderedValues(page, [5, 6]);
  await expect(page.locator('.dice-result')).toContainText('Total: 11');
  await page.evaluate(async () => {
    const dice = await import('/components/dice.js');
    dice.showDiceResult(2,5); // Reconnect snapshot replaces canceled roll.
  });
  await verifyRenderedValues(page, [2, 5]);
  expect(await page.locator('.die-cube').evaluateAll(dice => dice.every(die => !die.getAnimations().length))).toBe(true);
});

test('reduced motion displays the actual face immediately without animations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' });
  await mountDice(page);
  await page.evaluate(async () => {
    const dice = await import('/components/dice.js');
    await dice.rollDice(4,6);
  });
  await verifyRenderedValues(page, [4,6]);
  await expect(page.locator('.dice-result')).toContainText('Total: 10');
  expect(await page.locator('.die-cube').evaluateAll(dice => dice.every(die => !die.getAnimations().length))).toBe(true);
});

test('rolling and settled dice share one ivory face and dark pip palette', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'no-preference' });
  await mountDice(page);
  const colors = () => page.locator('.die-face').evaluateAll(faces => faces.map(face => {
    const css = getComputedStyle(face);
    const pip = getComputedStyle(face.querySelector('.die-dot.visible'));
    return {face: css.backgroundImage, border: css.borderTopColor, radius: css.borderTopLeftRadius, pip: pip.backgroundColor};
  }));
  const settled = await colors();
  await page.evaluate(async () => {
    const dice = await import('/components/dice.js');
    window.pendingPaletteRoll = dice.rollDice(2, 5);
  });
  await expect(page.locator('.die-cube[data-pending-face]')).toHaveCount(2);
  const rolling = await colors();
  expect(new Set(rolling.map(JSON.stringify)).size).toBe(1);
  expect(new Set(settled.map(JSON.stringify)).size).toBe(1);
  expect(rolling).toEqual(settled);
  await page.evaluate(() => window.pendingPaletteRoll);
  await verifyRenderedValues(page, [2,5]);
  expect(await colors()).toEqual(settled);
});

test('roll keeps the same camera, moves only cube transforms, and settles within a bounded interval', async ({ page }) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await mountDice(page);
  const camera=()=>page.locator('.die-perspective').evaluateAll(nodes=>nodes.map(node=>{
    const style=getComputedStyle(node);
    return {transform:style.transform,perspective:style.perspective,filter:style.filter};
  }));
  const initial=await camera();
  const motion=await page.evaluate(async()=>{
    const dice=await import('/components/dice.js');
    const start=performance.now();
    window.qaRoll=dice.rollDice(4,6).then(()=>performance.now()-start);
    return [...document.querySelectorAll('.die-cube')].map(cube=>{
      const animation=cube.getAnimations()[0];
      const keyframes=animation.effect.getKeyframes();
      const timing=animation.effect.getTiming();
      return {duration:timing.duration,delay:timing.delay,keys:[...new Set(keyframes.flatMap(frame=>Object.keys(frame).filter(k=>!['offset','computedOffset','easing','composite'].includes(k))))]};
    });
  });
  expect(motion).toHaveLength(2);
  for(const die of motion){
    expect(die.keys).toEqual(['transform']);
    // Preserve a readable toss without holding the board for the old 760 ms.
    expect(die.duration).toBeGreaterThanOrEqual(350);
    expect(die.duration+die.delay).toBeLessThanOrEqual(550);
  }
  await expect(page.locator('.die-cube[data-pending-face]')).toHaveCount(2);
  expect(await camera()).toEqual(initial);
  expect(initial.every(c=>c.filter==='none')).toBe(true);
  await page.waitForTimeout(160);
  const rollingFaces=await page.locator('.die-cube').evaluateAll(cubes=>cubes.map(cube=>{
    const faces=[...cube.querySelectorAll('.die-face')].filter(face=>getComputedStyle(face).display!=='none');
    const rect=faces[0]?.getBoundingClientRect();
    return {count:faces.length,width:rect?.width||0,height:rect?.height||0,hidden:faces[0]?.getAttribute('aria-hidden')};
  }));
  // No edge-on sliver/disappearing dice in Safari's rolling presentation.
  expect(rollingFaces.every(face=>face.count===1&&face.width>35&&face.height>35&&face.hidden==='true')).toBe(true);
  const elapsed=await page.evaluate(()=>window.qaRoll);
  expect(elapsed).toBeLessThan(1100);
  expect(await camera()).toEqual(initial);
  await verifyRenderedValues(page,[4,6]);
  expect(await page.locator('.die-cube').evaluateAll(nodes=>nodes.every(n=>!n.getAnimations().length&&getComputedStyle(n).willChange==='auto'))).toBe(true);
});
