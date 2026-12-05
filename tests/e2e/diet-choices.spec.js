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
  await page.getByRole('tab',{name:'Scan',exact:true}).click();
  await page.getByRole('button',{name:'Log to: Lunch',exact:true}).click();
  await page.getByRole('option',{name:'Dinner',exact:true}).click();
  await expect(page.getByRole('button',{name:'Log to: Dinner',exact:true})).toBeFocused();
  await expect(page.locator('#page-diet select')).toHaveCount(0);
  await page.getByRole('tab',{name:'Diary',exact:true}).click();
  const breakfast = page.locator('[data-meal=Breakfast]');
  await breakfast.getByRole('button',{name:'Add food',exact:true}).click();
  await page.getByRole('button',{name:/Recent foods/}).click();
  await page.getByRole('option',{name:'Oats',exact:true}).click();
  await expect(page.locator('.sheet-backdrop.open [name=food]')).toHaveValue('Oats');
  await sheetAction(page,'Log food');
  await expect(breakfast).toContainText('Oats');
});

test('water logging, undo and daily goal persist with compact tabs',async({page})=>{
  await open(page);await tab(page,'diet');
  const tabs=page.getByRole('tablist',{name:'Diet sections'});
  for(const width of [320,390,768]){
    await page.setViewportSize({width,height:800});
    const boxes=await tabs.getByRole('tab').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
    expect(boxes.every(b=>b.y===boxes[0].y && b.right<=width && b.height>=44)).toBe(true);
  }
  await tabs.getByRole('tab',{name:'Water'}).click();
  await page.getByRole('button',{name:'+ 250 ml',exact:true}).click();
  await page.getByLabel('Custom amount in ml').fill('330');
  await page.locator('[data-custom-water] button').click();
  await expect(page.locator('.water-total strong')).toHaveText('580');
  await page.getByRole('button',{name:/Undo last drink/}).click();
  await page.locator('[data-edit-water-goal]').click();
  await page.getByLabel('Goal (ml)',{exact:true}).fill('2400');
  await sheetAction(page,'Save');
  await expect(page.getByRole('progressbar',{name:'Daily water goal'})).toHaveAttribute('max','2400');
  await page.getByRole('button',{name:'Previous day'}).click();
  await expect(page.locator('.water-total strong')).toHaveText('0');
  await page.reload();await tab(page,'diet');await tabs.getByRole('tab',{name:'Water'}).click();
  await expect(page.locator('.water-total strong')).toHaveText('250');
  await expect(page.getByRole('progressbar',{name:'Daily water goal'})).toHaveAttribute('max','2400');
});
