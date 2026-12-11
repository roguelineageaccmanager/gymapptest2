import {test,expect,openSignedIn,tab} from './helpers.js';

test('reads an English nutrition label on device and reviews the values',async({page})=>{
  await openSignedIn(page);await tab(page,'diet');
  await page.locator('[data-meal=Breakfast] [data-diet-action=add]').click();
  await page.getByRole('button',{name:'Nutrition label',exact:true}).click();
  const encoded=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=800;canvas.height=440;
    const c=canvas.getContext('2d');c.fillStyle='white';c.fillRect(0,0,800,440);c.fillStyle='black';c.font='38px Arial';
    ['Nutrition per 100 ml','Energy 200 kJ / 48 kcal','Fat 0 g','Carbohydrate 8 g','Protein 4 g'].forEach((line,i)=>c.fillText(line,30,65+i*65));
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('[data-package-file]').setInputFiles({name:'label.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')});
  await page.getByRole('button',{name:'Scan label',exact:true}).click();
  await expect(page.locator('[data-package-status]')).toContainText('Check the values',{timeout:25000});
  await expect(page.locator('.sheet [name=kcal]')).toHaveValue('48');
  await expect(page.locator('.sheet [name=fat]'),await page.locator('[data-label-transcript] pre').textContent()).toHaveValue('0');
  await expect(page.getByLabel('Amount (ml)',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Crop'}).click();
  const photo=page.locator('.package-crop-photo');
  await expect(photo).toBeVisible();
  const box=await photo.boundingBox();
  await photo.click({position:{x:1,y:1}});
  await photo.click({position:{x:Math.floor(box.width)-2,y:Math.floor(box.height)-2}});
  await page.getByRole('button',{name:'Scan label',exact:true}).click();
  await expect(page.locator('[data-package-status]')).toContainText('Check the values',{timeout:25000});
  await expect(page.locator('.sheet [name=kcal]')).toHaveValue('48');
});

test('reviews exact barcode products and records unknown macros separately from zero',async({page})=>{
  await page.route('https://world.openfoodfacts.org/**', route=>route.fulfill({json:{product:{
    product_name:'Fixture shake',nutrition_data_per:'100 ml',nutriments:{'energy-kcal_100g':50,fat_100g:0}
  }}}));
  await openSignedIn(page);await tab(page,'diet');
  await page.locator('[data-meal=Breakfast] [data-diet-action=add]').click();
  await page.locator('[data-food-method=barcode]').click();
  await page.locator('[data-food-query]').fill('036000291452');
  await page.getByRole('button',{name:'Look up barcode'}).click();
  await expect(page.getByLabel('Amount (ml)',{exact:true})).toBeVisible();
  await page.getByLabel('Amount (ml)',{exact:true}).fill('250');
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  await expect(page.locator('[data-meal=Breakfast]')).toContainText('125 kcal');
  const [row]=await page.evaluate(()=>JSON.parse(localStorage.getItem('dietDiary:' + JSON.parse(localStorage.getItem('gymSyncState')).accountId)));
  expect(row).toMatchObject({name:'Fixture shake',protein:null,fat:0,portions:2.5,sourceId:'off:036000291452'});
});

test('retrying a barcode lookup after rate limiting preserves the manual draft',async({page})=>{
  let calls=0;
  await page.route('https://world.openfoodfacts.org/**',route=>route.fulfill(++calls===1?{status:429,body:''}:{json:{status:'failure'}}));
  await openSignedIn(page);await tab(page,'diet');
  await page.locator('[data-meal=Breakfast] [data-diet-action=add]').click();
  await page.getByRole('button',{name:'Barcode',exact:true}).click();
  const scanner=page.getByRole('dialog',{name:'Scan barcode',exact:true});
  await scanner.locator('[name=food]').fill('Private food');
  await scanner.locator('[name=kcal]').fill('97');
  await scanner.locator('[data-food-query]').fill('036000291452');
  await scanner.locator('[data-barcode]').click();
  await expect(scanner.locator('[data-food-source]')).toContainText('Too many');
  await scanner.locator('[data-barcode]').click();
  await expect(scanner.locator('[data-food-source]')).toContainText('isn’t in Open Food Facts yet');
  await expect(scanner.locator('[name=food]')).toHaveValue('Private food');
  await expect(scanner.locator('[name=kcal]')).toHaveValue('97');
  await expect(scanner.locator('[data-barcode-label]')).toHaveCount(1);
});

test('BLS and recipe portions survive a reload with their nutrient snapshots',async({page})=>{
  await openSignedIn(page);await tab(page,'diet');
  const meal=page.locator('[data-meal=Breakfast]');
  await meal.locator('[data-diet-action=add]').click();
  await page.locator('[data-food-method=barcode]').click();
  await page.locator('[data-food-query]').fill('Vollkornbrot');
  await page.locator('[data-food-hit]').first().click();
  await page.getByLabel('Amount (g)',{exact:true}).fill('200');
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  await meal.getByRole('button',{name:'Save as recipe'}).click();
  await page.getByLabel('Recipe name').fill('Bread batch');
  await page.getByLabel('Cooked batch weight').fill('1500');
  await page.getByRole('button',{name:'Save recipe',exact:true}).click();
  await page.reload();await tab(page,'diet');
  await meal.locator('[data-diet-action=add]').click();
  await page.locator('[data-food-method=saved]').click();
  await page.getByRole('button',{name:/Saved meals/}).click();
  await page.getByRole('option',{name:'Bread batch'}).click();
  await page.getByLabel('Amount (g)',{exact:true}).fill('300');
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  await expect(meal).toContainText('Bread batch');
  const [base,recipe]=await page.evaluate(()=>JSON.parse(localStorage.getItem('dietDiary:' + JSON.parse(localStorage.getItem('gymSyncState')).accountId)));
  expect(base.sourceId).toMatch(/^bls:/);
  expect(recipe.kcal*recipe.portions).toBeCloseTo(base.kcal*base.portions*.2);
});

test('package picker on a narrow phone preserves manual values through an unreadable rescan',async({page})=>{
  await page.setViewportSize({width:320,height:760});
  await openSignedIn(page);await tab(page,'diet');
  await page.locator('[data-meal=Breakfast] [data-diet-action=add]').click();
  await page.getByRole('button',{name:'Nutrition label',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'Scan nutrition label'});
  await expect(sheet.locator('[data-package-file]')).toBeHidden();
  const encoded=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=300;c.height=100;
    return c.toDataURL('image/png').split(',')[1];
  });
  const image={name:'blank.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')};
  const picker=page.waitForEvent('filechooser');
  await sheet.getByRole('button',{name:'Choose photo'}).click();await (await picker).setFiles(image);
  await sheet.getByRole('button',{name:'Rotate'}).click();
  await sheet.locator('[name=protein]').fill('8');
  await sheet.getByRole('button',{name:'Scan label'}).click();
  await expect(sheet.locator('[data-package-status]')).toContainText('Could not read',{timeout:25000});
  await expect(sheet.locator('[name=protein]')).toHaveValue('8');
  const again=page.waitForEvent('filechooser');
  await sheet.getByRole('button',{name:'Replace photo'}).click();await (await again).setFiles(image);
  await expect(sheet.locator('[data-package-preview]')).toBeVisible();
  expect(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
});

test('label camera cancel and photo picker return to meal review',async({page})=>{
  await openSignedIn(page);await tab(page,'diet');
  await page.locator('[data-meal=Lunch] [data-diet-action=add]').click();
  await page.getByRole('button',{name:'Nutrition label',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'Scan nutrition label'});
  await sheet.getByRole('button',{name:'Take photo'}).click();
  await page.getByRole('dialog',{name:'Food camera'}).getByRole('button',{name:'Cancel'}).click();
  const event=page.waitForEvent('filechooser');await sheet.getByRole('button',{name:'Choose photo'}).click();
  const encoded=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  await (await event).setFiles({name:'meal.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')});
  await expect(sheet.locator('[data-package-preview]')).toBeVisible();
  await expect(sheet.getByLabel('Selected package photo')).toBeVisible();
  await expect(sheet.locator('[name=food]')).toBeVisible();
});

test('German label scan reviews a selected serving column with decimal commas',async({page})=>{
  await openSignedIn(page);await tab(page,'diet');
  await page.locator('[data-meal=Lunch] [data-diet-action=add]').click();
  await page.getByRole('button',{name:'Nutrition label',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'Scan nutrition label'});
  const encoded=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=420;
    const c=canvas.getContext('2d');c.fillStyle='white';c.fillRect(0,0,canvas.width,canvas.height);c.fillStyle='black';c.font='30px Arial';
    [['Nährwerte','pro 100 g','Portion'],['Energie','405 kJ / 97 kcal','810 kJ / 194 kcal'],['Fett','4,5 g','9,0 g'],['davon gesättigt','2,9 g','5,8 g'],['Kohlenhydrate','3,0 g','6,0 g'],['davon Zucker','3,0 g','6,0 g'],['Eiweiß','11 g','22 g']].forEach((row,i)=>row.forEach((v,j)=>c.fillText(v,[20,340,750][j],45+i*54)));
    return canvas.toDataURL().split(',')[1];
  });
  await sheet.locator('[data-package-file]').setInputFiles({name:'two-column.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')});
  await sheet.getByRole('button',{name:'Scan label'}).click();
  await page.getByRole('option',{name:'portion',exact:true}).click({timeout:25000});
  for(const [name,value] of Object.entries({kcal:'194',fat:'9'}))
    await expect(sheet.locator('[name='+name+']')).toHaveValue(value);
  expect(['22','']).toContain(await sheet.locator('[name=protein]').inputValue());
  // Some OCR versions fuse the gram unit into a trailing 9. Never log that as 6.09 g.
  const carbs=await sheet.locator('[name=carbs]').inputValue();
  expect(['6','']).toContain(carbs);
  if(!carbs)await expect(sheet.locator('[data-label-transcript] pre')).toContainText(/Kohlenhydrate.*6[,.]09/);
});

test('camera stays open during account sync and offers device capture after permission is denied', async ({page}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  });
  await openSignedIn(page);
  await tab(page, 'diet');
  await page.getByRole('button', { name: 'Add food to Lunch', exact: true }).click();
  await page.getByRole('button', { name: 'Nutrition label', exact: true }).click();
  await page.getByRole('button', { name: 'Take photo', exact: true }).click();
  const camera = page.getByRole('dialog', { name: 'Food camera' });
  await expect(camera.getByRole('button', { name: 'Open device camera' })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('gym:account')));
  await expect(camera).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await camera.getByRole('button', { name: 'Open device camera' }).click();
  const jpeg = await page.evaluate(() => document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]);
  await (await chooser).setFiles({ name: 'label.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
  await expect(page.getByRole('dialog', { name: 'Scan nutrition label' }).locator('[data-package-preview]')).toBeVisible();
});

test('Meals uses the Android system camera when its plugin is available', async ({page}) => {
  await openSignedIn(page);
  await tab(page, 'diet');
  await page.evaluate(() => {
    window.Capacitor = {
      isNativePlatform: () => true,
      isPluginAvailable: name => name === 'ProgressPhoto',
      Plugins: { ProgressPhoto: { takePicture: async () => ({ dataUrl: document.createElement('canvas').toDataURL('image/jpeg') }) } },
    };
  });
  await page.getByRole('button', { name: 'Add food to Lunch', exact: true }).click();
  await page.getByRole('button', { name: 'Nutrition label', exact: true }).click();
  await page.getByRole('button', { name: 'Take photo', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Scan nutrition label' }).locator('[data-package-preview]')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Food camera' })).toHaveCount(0);
});
