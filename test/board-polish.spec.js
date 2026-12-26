const {test,expect}=require('@playwright/test');
const baseURL=process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

async function practice(page,viewport={width:1440,height:900}) {
  await page.setViewportSize(viewport);
  await page.goto(baseURL);
  await page.locator('#username-input').fill('Board Polishing QA');
  await page.locator('#btn-practice').click();
  await expect(page.locator('.board-tile')).toHaveCount(40);
  await expect(page.locator('.player-token')).toHaveCount(2);
}
const tile=(page,pos)=>page.locator(`.board-tile[data-pos="${pos}"]`);

async function applyOwnerFixture(page, index, mortgaged=false) {
  return page.evaluate(async ({index,mortgaged})=>{
    const moduleURL=performance.getEntriesByType('resource').map(x=>x.name)
      .find(url=>url.includes('/src/components/board.js'));
    const {updateBoard}=await import(moduleURL);
    const copy=structuredClone(window.gameState);
    const owner=copy.players[index];
    copy.ownedProperties=index<0?{}:Object.fromEntries([6,16,26,31].map(pos=>[pos,{ownerId:owner.id,houses:pos===31&&mortgaged?0:1}]));
    copy.mortgagedProperties=mortgaged?[31]:[];
    updateBoard(copy);
    return index<0?null:{name:owner.name,seat:owner.matchSeat,token:document.querySelector(`.player-token[aria-label^="${owner.name},"] image`)?.getAttribute('href')};
  },{index,mortgaged});
}

test('city rectangles expose a persistent property-group color band, refined price and legible text',async({page})=>{
  await practice(page);
  const french=[31,32,34].map(pos=>tile(page,pos));
  for(const property of french){
    await expect(property).toHaveAttribute('data-group','green');
    await expect(property.locator('.tile-color-band')).toBeVisible();
    await expect(property.locator('.tile-price')).toBeVisible();
    await expect(property.locator('.tile-price')).toHaveCSS('font-variant-numeric',/\btabular-nums\b/);
    const geometry=await property.evaluate(el=>{
      const rect=el.getBoundingClientRect(),price=el.querySelector('.tile-price').getBoundingClientRect();
      const band=el.querySelector('.tile-color-band').getBoundingClientRect();
      return {radius:parseFloat(getComputedStyle(el).borderTopLeftRadius),rectangular:Math.max(rect.width,rect.height)/Math.min(rect.width,rect.height)>1.2,
        priceFits:price.width>0&&price.height>0&&price.left>=rect.left-.5&&price.top>=rect.top-.5&&price.right<=rect.right+.5&&price.bottom<=rect.bottom+.5,
        bandVisible:band.width>0&&band.height>0,color:getComputedStyle(el.querySelector('.tile-color-band')).backgroundColor};
    });
    expect(geometry.rectangular).toBe(true);expect(geometry.radius).toBeLessThanOrEqual(6);
    expect(geometry.priceFits).toBe(true);expect(geometry.bandVisible).toBe(true);
  }
  const color=async property=>property.locator('.tile-color-band').evaluate(el=>getComputedStyle(el).backgroundColor);
  expect(await color(french[0])).toEqual(await color(french[1]));
  expect(await color(french[0])).toEqual(await color(french[2]));
  expect(await color(french[0])).not.toEqual(await color(tile(page,23)));
  await expect(french[1]).toHaveAccessibleName(/Lyon.*300/);
});

test('ownership shows the same selected pawn, dark badge and color cue; transfer and loss update without stale markers',async({page})=>{
  await practice(page,{width:390,height:844});
  const property=tile(page,31),badge=property.locator('.tile-owner-badge');
  const owner=await applyOwnerFixture(page,0);
  await expect(badge).toBeVisible();
  await expect(badge.locator('image')).toHaveAttribute('href',owner.token);
  await expect(badge.locator('.tile-owner-label')).toHaveText(String(owner.seat));
  await expect(property.locator('.tile-owner-glow')).toHaveCSS('border-top-style','solid');
  await expect(property.locator('.tile-color-band')).toBeVisible();
  await expect(property).toHaveAccessibleName(new RegExp('Owned by '+owner.name));
  await expect(property.locator('.tile-houses .house-dot')).toHaveCount(1);
  // Every edge leaves the owner mark, name and building/price areas distinct.
  for(const pos of [6,16,26,31]) {
    const overlap=await tile(page,pos).evaluate(el=>{
      const hit=(a,b)=>{
        const x=el.querySelector(a).getBoundingClientRect(),y=el.querySelector(b).getBoundingClientRect();
        return Math.max(0,Math.min(x.right,y.right)-Math.max(x.left,y.left))*Math.max(0,Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top));
      };
      return [hit('.tile-owner-badge','.tile-price'),hit('.tile-owner-badge','.tile-name'),hit('.tile-houses','.tile-price')];
    });
    expect(overlap.every(area=>area<1), 'Overlap at tile '+pos+': '+JSON.stringify(overlap)).toBe(true);
  }
  const recipient=await applyOwnerFixture(page,1,true);
  await expect(badge.locator('image')).toHaveAttribute('href',recipient.token);
  await expect(badge.locator('.tile-owner-label')).toHaveText(String(recipient.seat));
  await expect(property).toHaveAccessibleName('Nice, France ($300) · Owned by '+recipient.name+' · Mortgaged');
  await expect(property.locator('.tile-houses .house-dot')).toHaveCount(0);
  await applyOwnerFixture(page,-1);
  await expect(badge).toBeHidden();
  await expect(property).not.toHaveAccessibleName(/Owned by/);
  await expect(property.locator('.tile-houses .house-dot')).toHaveCount(0);
  await expect(page.locator('.player-token')).toHaveCount(2);
  await page.getByRole('button',{name:'Inspect spaces'}).click();
  await expect(page.getByRole('dialog',{name:'Inspect spaces'}).locator('.board-inspector-card')).toHaveCount(40);
});

test('small portrait and short landscape keep tile captions, matching pawn numbers and readable dice',async({page})=>{
  await page.emulateMedia({ reducedMotion:'reduce' });
  await practice(page,{width:320,height:568});
  const board=page.getByRole('group',{name:'Game board'});
  const badges=board.locator('.player-token .pawn-seat');
  const roster=page.locator('.sidebar-players:visible .pawn-seat');
  const dice=board.locator('.die-face.display-face');
  const go=tile(page,0);
  for(const viewport of [{width:320,height:568},{width:844,height:390}]) {
    await page.setViewportSize(viewport);
    await expect(go.locator('.tile-name')).toBeVisible();
    await expect(go).toHaveClass(/current-pawn-space/);
    await expect(tile(page,1).locator('.tile-name-compact')).toHaveText('Cusco');
    await expect(tile(page,1).locator('.tile-name-compact')).toBeVisible();
    await expect(tile(page,28).locator('.tile-name-compact')).toBeVisible();
    expect((await badges.allTextContents()).sort()).toEqual(['1','2']);
    await expect(roster).toHaveText(['1','2']);
    const goBounds=await go.boundingBox();
    for(const badge of await badges.all()) {
      const pawn=await badge.boundingBox();
      expect(pawn.y).toBeGreaterThan(goBounds.y+goBounds.height);
      expect(pawn.width).toBeGreaterThanOrEqual(10);
    }
    for(const die of await dice.all()) {
      expect((await die.boundingBox()).width).toBeGreaterThan(45);
      expect((await die.locator('.die-dot.visible').boundingBox()).width).toBeGreaterThan(7);
    }
  }
  await board.getByRole('button',{name:'Roll',exact:true}).click();
  await expect(board.locator('.dice-total')).toHaveText(/^(?:[2-9]|1[0-2])$/);
  await expect(badges).toHaveCount(2);
});

for (const viewport of [{width:1917,height:962},{width:1440,height:900},{width:390,height:844},{width:320,height:568}]) {
  test(`native-proportion national flags and all priced spaces share an edge baseline at ${viewport.width}px`,async({page})=>{
    await practice(page,viewport);
    const board=page.locator('.monopoly-board');
    await expect(tile(page,0)).toHaveAttribute('data-edge','top');
    await expect(tile(page,11)).toHaveAttribute('data-edge','right');
    await expect(tile(page,37)).toHaveAttribute('data-edge','left');
    const prices=await board.locator('.board-tile:has(.tile-price)').evaluateAll(tiles=>tiles.map(tile=>{
      const p=tile.querySelector('.tile-price').getBoundingClientRect();
      const t=tile.getBoundingClientRect();
      const edge=tile.dataset.edge;
      const inset={top:p.top-t.top,bottom:t.bottom-p.bottom,left:p.left-t.left,right:t.right-p.right}[edge];
      return {edge,type:tile.dataset.type,inset,inside:p.left>=t.left-.5&&p.right<=t.right+.5&&p.top>=t.top-.5&&p.bottom<=t.bottom+.5};
    }));
    expect(prices.every(p=>p.inside)).toBe(true);
    for(const edge of ['top','bottom','left','right']){
      const row=prices.filter(p=>p.edge===edge);
      expect(row.some(p=>p.type==='railroad')).toBe(true);
      expect(Math.max(...row.map(p=>p.inset))-Math.min(...row.map(p=>p.inset))).toBeLessThan(1.5);
    }
    const art=await board.locator('.board-tile[data-type=property]').evaluateAll(tiles=>tiles.map(tile=>{
      const svg=tile.querySelector('.city-flag');
      const rect=svg?.getBoundingClientRect(), box=tile.getBoundingClientRect();
      const label=tile.querySelector('.tile-name');
      const cssName=getComputedStyle(label),cssPrice=getComputedStyle(tile.querySelector('.tile-price'));
      const matrix=svg?.getScreenCTM();
      const sx=matrix&&Math.hypot(matrix.a,matrix.b),sy=matrix&&Math.hypot(matrix.c,matrix.d);
      const view=svg.viewBox.baseVal;
      const corners=matrix&&[[0,0],[view.width,0],[0,view.height],[view.width,view.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(matrix));
      const paint=corners&&{left:Math.min(...corners.map(p=>p.x)),right:Math.max(...corners.map(p=>p.x)),top:Math.min(...corners.map(p=>p.y)),bottom:Math.max(...corners.map(p=>p.y))};
      const overlap=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
      return {group:tile.dataset.group,country:svg?.getAttribute('data-country'),
        ratio:svg?svg.viewBox.baseVal.width/svg.viewBox.baseVal.height:null,
        proportional:!!matrix&&Math.abs(sx-sy)<.01,
        paintedInside:!!paint&&paint.left>=box.left-.5&&paint.right<=box.right+.5&&paint.top>=box.top-.5&&paint.bottom<=box.bottom+.5,
        paintCoverage:paint&&((paint.right-paint.left)*(paint.bottom-paint.top))/(box.width*box.height),
        flagLabelOverlap:paint&&overlap(paint,label.getBoundingClientRect()),
        flagPriceOverlap:paint&&overlap(paint,tile.querySelector('.tile-price').getBoundingClientRect()),
        inset:rect&&rect.width<box.width&&rect.height<box.height,
        flagFills:svg?.querySelectorAll('[fill]').length,
        silhouette:!!tile.querySelector('.country-map'),fullBleed:!!tile.querySelector('.tile-flag-background'),
        nameSize:parseFloat(cssName.fontSize),priceSize:parseFloat(cssPrice.fontSize),
        nameFits:label.scrollWidth<=label.clientWidth+1&&label.scrollHeight<=label.clientHeight+1};
    }));
    expect(art).toHaveLength(22);
    expect(new Set(art.map(a=>a.country)).size).toBe(8);
    const ratios={'Peru':1.5,'India':1.5,'Brazil':10/7,'Italy':1.5,'Germany':5/3,'United States':1.9,'France':1.5,'Japan':1.5};
    expect(art.every(a=>a.country&&a.proportional&&a.inset&&a.flagFills>=2&&!a.silhouette&&!a.fullBleed&&Math.abs(a.ratio-ratios[a.country])<.001)).toBe(true);
    expect(new Set(art.filter(a=>a.group==='green').map(a=>a.country)).size).toBe(1);
    expect(art.every(a=>a.nameSize>=a.priceSize&&a.nameFits)).toBe(true);
    expect(art.every(a=>a.paintedInside&&a.paintCoverage>(viewport.width>1000?.15:.075))).toBe(true);
    expect(art.every(a=>a.flagLabelOverlap<1&&a.flagPriceOverlap<1),'Flag and labels must not overlap: '+JSON.stringify(art.filter(a=>a.flagLabelOverlap>=1||a.flagPriceOverlap>=1))).toBe(true);
    await expect(tile(page,12).locator('image')).toHaveAttribute('href','/pieces/power.webp');
    await expect(tile(page,28).locator('image')).toHaveAttribute('href','/pieces/water.webp');
    await expect(tile(page,5).locator('image')).toHaveAttribute('href','/pieces/train.webp');
    await expect(tile(page,7).locator('.tile-price')).toHaveCount(0);
    await expect(board.locator('.board-tile[data-type=tax] svg.tax-character')).toHaveCount(2);
    await expect(board.locator('.board-tile[data-type=tax] svg.tax-character .tax-face')).toHaveCount(2);
    await expect(tile(page,32).locator('.tile-name')).toBeVisible();
  });
}

test('new rooms display the server tax range in game and deed views', async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(baseURL);
  await page.locator('#username-input').fill('TaxRangeQA');
  await page.locator('#btn-private-rooms').click();
  await page.locator('#btn-create-private').click();
  await expect(page.locator('.monopoly-board')).toHaveCount(0);
  await page.locator('#btn-practice-bot').click();
  await expect(tile(page,4).locator('.tile-price')).toHaveText('$150–250');
  await expect(tile(page,38).locator('.tile-price')).toHaveText('$50–150');
  await expect(page.locator('.player-token')).toHaveCount(2);
  await expect(tile(page,4)).toHaveAccessibleName('Income Tax ($150–250)');
  await tile(page,4).focus();
  await tile(page,4).press('Enter');
  const deed=page.getByRole('dialog',{name:'Income Tax details'});
  await expect(deed).toContainText('$150–250');
  await expect(deed).toContainText('game server');
  await page.keyboard.press('Escape');
  await expect(deed).toHaveCount(0);
});
test('wide started table presents every city and undistorted flag',async({page})=>{
  await page.setViewportSize({width:1917,height:962});
  await page.goto(baseURL);
  await page.locator('#username-input').fill('Wide flag QA');
  await page.locator('#btn-private-rooms').click();
  await page.locator('#btn-create-private').click();
  await expect(page.locator('.board-tile')).toHaveCount(0);
  await page.locator('#btn-practice-bot').click();
  await expect(page.locator('.game-page .board-tile svg.city-flag')).toHaveCount(22);
  const failures=await page.locator('.game-page .board-tile[data-type=property]').evaluateAll(tiles=>tiles.filter(tile=>{
    const name=tile.querySelector('.tile-name'),flag=tile.querySelector('.city-flag'),m=flag.getScreenCTM(),r=tile.getBoundingClientRect();
    return name.scrollWidth>name.clientWidth+1||name.scrollHeight>name.clientHeight+1||!m||
      Math.abs(Math.hypot(m.a,m.b)-Math.hypot(m.c,m.d))>.01||r.bottom>innerHeight+1;
  }).map(tile=>tile.dataset.pos));
  expect(failures).toEqual([]);
  // Resizing a fresh match must never create false mortgage badges.
  for (const [width,height] of [[1440,900],[1280,720],[1917,962]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(150);
    await expect(page.locator('.game-page .board-tile.mortgaged')).toHaveCount(0);
  }
});
