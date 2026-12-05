import {test,expect,open,tab} from './helpers.js';

test('reads an English nutrition label on device and reviews the values',async({page})=>{
  await open(page);await tab(page,'diet');
  await page.getByRole('tab',{name:'Scan',exact:true}).click();
  await page.getByRole('button',{name:'Nutrition label',exact:true}).click();
  const encoded=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=800;canvas.height=440;
    const c=canvas.getContext('2d');c.fillStyle='white';c.fillRect(0,0,800,440);c.fillStyle='black';c.font='38px Arial';
    ['Nutrition per 100 ml','Energy 200 kJ / 48 kcal','Fat 0 g','Carbohydrate 8 g','Protein 4 g'].forEach((line,i)=>c.fillText(line,30,65+i*65));
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('[data-package-file]').setInputFiles({name:'label.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')});
  await expect(page.locator('[data-package-status]')).toContainText('Check the values',{timeout:25000});
  await expect(page.locator('.sheet [name=kcal]')).toHaveValue('48');
  await expect(page.locator('.sheet [name=fat]'),await page.locator('[data-label-transcript] pre').textContent()).toHaveValue('0');
  await expect(page.getByLabel('Amount (ml)',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Crop and rescan'}).click();
  const photo=page.locator('.package-crop-photo');
  await expect(photo).toBeVisible();
  const box=await photo.boundingBox();
  await photo.click({position:{x:1,y:1}});
  await photo.click({position:{x:Math.floor(box.width)-2,y:Math.floor(box.height)-2}});
  await expect(page.locator('[data-package-status]')).toContainText('Check the values',{timeout:25000});
  await expect(page.locator('.sheet [name=kcal]')).toHaveValue('48');
});

test('reviews exact barcode products and records unknown macros separately from zero',async({page})=>{
  await page.route('https://world.openfoodfacts.org/**', route=>route.fulfill({json:{product:{
    product_name:'Fixture shake',nutrition_data_per:'100 ml',nutriments:{'energy-kcal_100g':50,fat_100g:0}
  }}}));
  await open(page);await tab(page,'diet');
  await page.getByRole('tab',{name:'Diary',exact:true}).click();
  await page.locator('[data-meal=Breakfast] [data-diet-action=add]').click();
  await page.locator('[data-food-query]').fill('036000291452');
  await page.getByRole('button',{name:'Look up barcode'}).click();
  await expect(page.getByLabel('Amount (ml)',{exact:true})).toBeVisible();
  await page.getByLabel('Amount (ml)',{exact:true}).fill('250');
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  await expect(page.locator('[data-meal=Breakfast]')).toContainText('125 kcal');
  const [row]=await page.evaluate(()=>JSON.parse(localStorage.getItem('dietDiary:guest')));
  expect(row).toMatchObject({name:'Fixture shake',protein:null,fat:0,portions:2.5,sourceId:'off:036000291452'});
});

test('retrying a barcode lookup after rate limiting preserves the manual draft',async({page})=>{
  let calls=0;
  await page.route('https://world.openfoodfacts.org/**',route=>route.fulfill(++calls===1?{status:429,body:''}:{json:{status:'failure'}}));
  await open(page);await tab(page,'diet');
  await page.getByRole('tab',{name:'Scan',exact:true}).click();
  await page.getByRole('button',{name:'Barcode',exact:true}).click();
  await page.locator('[name=food]').fill('Private food');
  await page.locator('[data-food-query]').fill('036000291452');
  await page.locator('[data-barcode]').click();
  await expect(page.locator('[data-food-source]')).toContainText('Too many');
  await page.locator('[data-barcode]').click();
  await expect(page.locator('[data-food-source]')).toContainText('Unknown product');
  await expect(page.locator('[name=food]')).toHaveValue('Private food');
});

test('BLS and recipe portions survive a reload with their nutrient snapshots',async({page})=>{
  await open(page);await tab(page,'diet');
  await page.getByRole('tab',{name:'Diary',exact:true}).click();
  const meal=page.locator('[data-meal=Breakfast]');
  await meal.locator('[data-diet-action=add]').click();
  await page.locator('[data-food-query]').fill('Vollkornbrot');
  await page.locator('[data-food-hit]').first().click();
  await page.getByLabel('Amount (g)',{exact:true}).fill('200');
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  await meal.getByRole('button',{name:'Save as recipe'}).click();
  await page.getByLabel('Recipe name').fill('Bread batch');
  await page.getByLabel('Cooked batch weight').fill('1500');
  await page.getByRole('button',{name:'Save recipe',exact:true}).click();
  await page.reload();await tab(page,'diet');
  await page.getByRole('tab',{name:'Diary',exact:true}).click();
  await meal.locator('[data-diet-action=add]').click();
  await page.getByRole('button',{name:/Saved meals/}).click();
  await page.getByRole('option',{name:'Bread batch'}).click();
  await page.getByLabel('Amount (g)',{exact:true}).fill('300');
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  await expect(meal).toContainText('Bread batch');
  const [base,recipe]=await page.evaluate(()=>JSON.parse(localStorage.getItem('dietDiary:guest')));
  expect(base.sourceId).toMatch(/^bls:/);
  expect(recipe.kcal*recipe.portions).toBeCloseTo(base.kcal*base.portions*.2);
});
