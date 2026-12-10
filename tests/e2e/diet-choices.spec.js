import { test, expect, open, tab, sheetAction } from './helpers.js';

test('Diet uses themed meal and recent-food pickers', async ({page}) => {
  await page.route('**/cloud-config.js', route => route.fulfill({
    contentType:'text/javascript', body:'window.GYM_CLOUD_CONFIG={};',
  }));
  await page.addInitScript(() => localStorage.setItem('dietDiary:guest',JSON.stringify([
    {id:'previous-oats',date:'2025-01-01',meal:'Breakfast',name:'Oats',portions:1,kcal:300,protein:12,carbs:50,fat:7}
  ])));
  await open(page);
  await tab(page,'diet');
  await expect(page.getByRole('tablist',{name:'Meals sections'}).getByRole('tab')).toHaveText(['Overview','Checklist']);
  await page.locator('[data-diet-goals]').click();
  await page.getByLabel('Energy (kcal)').fill('2200');
  await sheetAction(page,'Save goals');
  await expect(page.locator('.energy-summary')).toContainText('2,200');
  const breakfast = page.locator('[data-meal=Breakfast]');
  await breakfast.getByRole('button',{name:'Add food to Breakfast',exact:true}).click();
  await page.locator('[data-food-method=saved]').click();
  await page.getByRole('button',{name:/Recent foods/}).click();
  await page.getByRole('option',{name:'Oats',exact:true}).click();
  await expect(page.locator('.sheet-backdrop.open [name=food]')).toHaveValue('Oats');
  await sheetAction(page,'Log food');
  await expect(breakfast).toContainText('Oats');
});

test('water logging, undo and daily goal persist on Overview with compact tabs',async({page})=>{
  await open(page);await tab(page,'diet');
  const tabs=page.getByRole('tablist',{name:'Meals sections'});
  for(const width of [320,390,768]){
    await page.setViewportSize({width,height:800});
    const boxes=await tabs.getByRole('tab').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
    expect(boxes.every(b=>b.y===boxes[0].y && b.right<=width && b.height>=44)).toBe(true);
  }
  await page.getByRole('button',{name:'+ 250 ml',exact:true}).click();
  await page.getByLabel('Custom amount in ml').fill('330');
  await page.locator('[data-custom-water] button').click();
  await expect(page.locator('.water-total strong')).toHaveText('580');
  await page.getByRole('button',{name:/Undo last drink/}).click();
  await page.locator('[data-diet-goals]').first().click();
  await page.getByLabel('Water (ml)',{exact:true}).fill('2400');
  await sheetAction(page,'Save goals');
  await expect(page.getByRole('progressbar',{name:'Daily water goal'})).toHaveAttribute('max','2400');
  await page.getByRole('button',{name:'Previous day'}).click();
  await expect(page.locator('.water-total strong')).toHaveText('0');
  await page.reload();await tab(page,'diet');
  await expect(page.locator('.water-total strong')).toHaveText('250');
  await expect(page.getByRole('progressbar',{name:'Daily water goal'})).toHaveAttribute('max','2400');
});

test('Meals checklist keeps separate daily checks after reopening',async({page})=>{
  await open(page);await tab(page,'diet');
  const listTab=page.getByRole('tab',{name:'Checklist'});
  await listTab.click();
  await page.getByLabel('Daily checklist item').fill('Pack lunch');
  await page.locator('[data-add-check] button').click();
  const check=page.getByRole('checkbox',{name:'Pack lunch'});
  await check.check();
  await page.getByLabel('Previous day').click();await expect(check).not.toBeChecked();
  await page.reload();await tab(page,'diet');await listTab.click();await expect(check).toBeChecked();
  await page.getByLabel('Remove Pack lunch').click();await expect(check).toHaveCount(0);
});

test('barcode lookup updates its catalogue matches as the query changes', async ({page}) => {
  await open(page);
  await tab(page,'diet');
  await page.locator('[data-meal=Breakfast]').getByRole('button',{name:'Add food to Breakfast',exact:true}).click();
  await page.locator('[data-food-method=barcode]').click();
  const search = page.locator('[data-food-query]');
  const first = page.locator('[data-food-hit] b').first();
  for (const query of ['c', 'chicken', 'Vollkornbrot']) {
    await search.fill(query);
    await expect(first).toHaveText(new RegExp('^' + query, 'i'));
  }
});

test('energy labels fit beside compact macro bars and manual logging starts from a method choice', async ({page}) => {
  await open(page);
  await tab(page,'diet');
  for(const width of [320,540,900]){
    await page.setViewportSize({width,height:800});
    await expect(page.locator('.macro-track')).toHaveCount(3);
    expect((await page.locator('.energy-dial').boundingBox()).width).toBeLessThanOrEqual(216);
    const fits=await page.locator('.energy-dial').evaluateAll(meters=>meters.every(meter=>{
      const arc=meter.querySelector('svg').getBoundingClientRect();
      return [...meter.querySelectorAll('strong,b,small')].every(label=>{
        const text=document.createRange();
        text.selectNodeContents(label);
        const box=text.getBoundingClientRect();
        return box.left>=arc.left && box.right<=arc.right && box.top>=arc.top && box.bottom<=arc.bottom;
      });
    }));
    expect(fits).toBe(true);
  }
  await page.locator('[data-meal=Breakfast] [data-diet-action=add]').click();
  await expect(page.getByRole('button',{name:'Create food',exact:true})).toBeVisible();
  await expect(page.locator('[name=food]')).toHaveCount(0);
  await page.getByRole('button',{name:'Create food',exact:true}).click();
  await page.getByLabel('Name',{exact:true}).fill('Test peach');
  await page.getByLabel('Energy per serving (kcal)').fill('60');
  await sheetAction(page,'Log food');
  await expect(page.locator('[data-meal=Breakfast]')).toContainText('Test peach');
});

test('food backup exports from Settings and child-page Back returns there',async({page})=>{
  await open(page);
  await page.locator('#page-today [data-open-settings]').click();
  const settings=page.locator('#page-settings');
  await settings.getByText('Food backup',{exact:true}).click();
  const downloading=page.waitForEvent('download');
  await settings.getByRole('button',{name:'Export JSON'}).click();
  expect((await downloading).suggestedFilename()).toMatch(/^food-diary-.*\.json$/);
  await settings.locator('[data-customize=appearance]').click();
  await settings.getByRole('button',{name:'Back',exact:true}).click();
  await expect(settings.getByText('Food backup',{exact:true})).toBeVisible();
  expect(await page.locator('#page-diet [data-diet-import]').count()).toBe(0);
});

test('global rank rows show a username and score without friend-only metadata',async({page})=>{
  await open(page);
  const fields=await page.evaluate(async()=>{
    const {leaderboardRow}=await import('/js/ui/crew.js');
    const {replaceContent}=await import('/js/core/dom.js');
    const root=document.createElement('div');
    replaceContent(root,leaderboardRow({user_id:'test',username:'Example',globalOnly:true,rank_score:619},1,619,'rank',null,null));
    return {text:root.textContent,profile:!!root.querySelector('[data-view-profile]')};
  });
  expect(fields.text).toContain('Example');
  expect(fields.text).toContain('Diamond 4');
  expect(fields.profile).toBe(false);
});

test('switches food sheets under one dim layer even when history is slow', async ({page}) => {
  await open(page);
  await tab(page, 'diet');
  const root = page.locator('#sheetRoot');
  await page.getByRole('button', { name: 'Add food to Breakfast', exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'Add food', exact: true });
  await expect(menu).toBeVisible();
  await expect.poll(() => root.evaluate(el => getComputedStyle(el, '::before').opacity)).toBe('1');
  await root.evaluate(el => {
    const historyBack = history.back;
    history.back = () => {
      history.back = historyBack;
      setTimeout(() => historyBack.call(history), 300);
    };
    const dim = node => {
      const match = getComputedStyle(node).backgroundColor.match(/^rgba\(.+, ([\d.]+)\)$/);
      return match ? Number(match[1]) : 1;
    };
    const sample = () => {
      if (!el.sheetDimFrames) return;
      const style = getComputedStyle(el, '::before');
      const color = style.backgroundColor.match(/^rgba\(.+, ([\d.]+)\)$/);
      const screen = (color ? Number(color[1]) : 1) * Number(style.opacity);
      const remaining = [...el.querySelectorAll('.sheet-backdrop')]
        .reduce((light, panel) => light * (1 - dim(panel)), 1 - screen);
      el.sheetDimFrames.push(1 - remaining);
      requestAnimationFrame(sample);
    };
    el.sheetDimFrames = [];
    requestAnimationFrame(sample);
  });
  await menu.getByRole('button', { name: 'Favorite foods' }).click();
  const favorites = page.getByRole('dialog', { name: 'Favorite foods', exact: true });
  await expect(favorites).toBeVisible();
  await favorites.getByRole('button', { name: 'Back' }).click();
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name: 'Barcode', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Scan barcode' })).toBeVisible();
  const frames = await root.evaluate(el => {
    const values = el.sheetDimFrames;
    delete el.sheetDimFrames;
    return values;
  });
  expect(frames.length).toBeGreaterThan(10);
  expect(frames.every(alpha => Math.abs(alpha - .72) < .02)).toBe(true);
});
