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
