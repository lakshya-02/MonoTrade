const { test, expect } = require('@playwright/test');

test('bottom row remains fully visible and hit-testable above the footer during responsive resize', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173');
  await page.locator('#btn-practice').click();
  await expect(page.locator('.player-token')).toHaveCount(2);

  for (const [width,height] of [[1920,1080],[1536,720],[1366,768],[1280,600],[1024,600],[900,450],
    [844,390],[720,450],[600,600],[390,844],[390,640],[360,640],[360,540],[320,450]]) {
    await page.setViewportSize({ width,height });
    const readInfo = () => page.evaluate(() => {
      const board = document.querySelector('.monopoly-board').getBoundingClientRect();
      const area = document.querySelector('.game-board-area').getBoundingClientRect();
      const footer = document.querySelector('.game-page > .sidebar-tab-header')?.getBoundingClientRect();
      const limit = Math.min(innerHeight, area.bottom, footer?.height>0 ? footer.top : innerHeight);
      const bottom = [...document.querySelectorAll('.board-tile[data-edge="bottom"]')];
      return { boardBottom:board.bottom, limit, count:bottom.length, clipped:bottom.filter(tile => {
        const box = tile.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width/2, box.y + box.height/2);
        return box.width<=0 || box.height<=0 || box.top<0 || box.bottom>limit+1 ||
          box.left<0 || box.right>innerWidth+1 || hit?.closest('.board-tile')!==tile;
      }).map(tile=>tile.dataset.pos) };
    });
    await expect.poll(async () => (await readInfo()).clipped, { message: `Bottom tiles covered at ${width}×${height}` }).toEqual([]);
    const info = await readInfo();
    expect(info.count, `${width}×${height}`).toBe(10);
    expect(info.boardBottom, `${width}×${height}`).toBeLessThanOrEqual(info.limit+1);
    expect(info.clipped, `Clipped or covered bottom tiles at ${width}×${height}`).toEqual([]);
  }
});
