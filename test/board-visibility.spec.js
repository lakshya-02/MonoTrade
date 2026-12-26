const { test, expect } = require('@playwright/test');

test.use({ deviceScaleFactor: 2 });

test('all board edges and primary controls fit during viewport and browser-chrome resizing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173');
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);

  for (const [width,height] of [[1920,1080],[1536,720],[1366,768],[1280,720],[1280,600],[1024,600],[900,450],
    [844,390],[720,450],[600,600],[600,1000],[568,320],[390,844],[390,671],[390,650],[390,640],[360,640],[360,540],[320,450]]) {
    await page.setViewportSize({ width,height });
    const readInfo = () => page.evaluate(() => {
      const board = document.querySelector('.monopoly-board').getBoundingClientRect();
      const area = document.querySelector('.game-board-area').getBoundingClientRect();
      const footer = document.querySelector('.game-page > .sidebar-tab-header')?.getBoundingClientRect();
      const limit = Math.min(innerHeight, area.bottom, footer?.height>0 ? footer.top : innerHeight);
      const tiles = [...document.querySelectorAll('.board-tile')];
      const controls = [...document.querySelectorAll('.dice-roll-btn,.board-center-status,.game-back-btn,.game-inspect-btn')];
      return { boardBottom:board.bottom, boardWidth:board.width, limit, count:tiles.length, clipped:tiles.filter(tile => {
        const box = tile.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width/2, box.y + box.height/2);
        return box.width<=0 || box.height<=0 || box.top<0 || box.bottom>limit+1 ||
          box.left<0 || box.right>innerWidth+1 || (hit?.closest('.board-tile')!==tile && !hit?.closest('.player-token'));
      }).map(tile=>tile.dataset.pos), hiddenControls:controls.filter(control => {
        const box=control.getBoundingClientRect();
        return box.width>0 && (box.top<0 || box.bottom>innerHeight+1 || box.left<0 || box.right>innerWidth+1);
      }).map(control=>control.className), scrollExtent:[document.documentElement.scrollWidth-innerWidth,document.documentElement.scrollHeight-innerHeight] };
    });
    await expect.poll(async () => (await readInfo()).clipped, { message: `Tiles covered at ${width}×${height}` }).toEqual([]);
    const info = await readInfo();
    expect(info.count, `${width}×${height}`).toBe(40);
    expect(info.boardWidth, `Playable board at ${width}×${height}`).toBeGreaterThan(Math.min(220, width * .75, height * .58));
    expect(info.hiddenControls, `Primary controls at ${width}×${height}`).toEqual([]);
    expect(info.scrollExtent, `Page overflow at ${width}×${height}`).toEqual([0,0]);
    expect(info.boardBottom, `${width}×${height}`).toBeLessThanOrEqual(info.limit+1);
    expect(info.clipped, `Clipped or covered tiles at ${width}×${height}`).toEqual([]);
  }

  await page.setViewportSize({ width:844, height:390 });
  await page.addStyleTag({ content: 'body.game-active .game-page { --game-safe-left:44px; --game-safe-right:35px; --game-safe-bottom:20px; }' });
  await expect.poll(() => page.evaluate(() => {
    const board = document.querySelector('.monopoly-board').getBoundingClientRect();
    const footer = document.querySelector('.game-page > .sidebar-tab-header').getBoundingClientRect();
    const inspect = document.querySelector('.game-inspect-btn').getBoundingClientRect();
    return [board.left >= 44, board.bottom <= footer.top + 1, footer.bottom <= innerHeight - 20,
      footer.left >= 44, inspect.right <= innerWidth - 35];
  })).toEqual([true,true,true,true,true]);
});
