import { test, expect, open, tab } from './helpers.js';
test('custom wallpaper and transparent controls persist across sections',async({page})=>{
 await page.route('**/cloud-config.js',r=>r.fulfill({contentType:'text/javascript',body:'window.GYM_CLOUD_CONFIG={};'}));
 await open(page);
 const settings=page.locator('#page-today [data-open-settings]');
 await settings.click();
 await page.locator('[data-customize="appearance"]').click();
 const card=page.locator('[data-key="appearance"]');
 await page.locator('[data-customize-tab="background"]').click();
 await page.getByLabel('Glass surfaces',{exact:true}).check();
 await expect(page.getByLabel('Clear interface backgrounds')).toBeChecked();
 await page.getByLabel('Clear interface backgrounds').uncheck();
 await expect(card).toHaveCSS('background-image',/linear-gradient/);
 await page.getByLabel('Gradient wallpaper').check();
 await page.getByRole('checkbox',{name:'Third color'}).check();
 await page.getByLabel('End color').fill('#6e3377');
 await expect(page.locator('html')).toHaveCSS('background-image',/rgb\(110, 51, 119\)/);
 await page.getByRole('slider',{name:'Surface opacity'}).focus();
 await page.keyboard.press('Home');
 await expect(card).toHaveCSS('background-image','none');
 await expect(card).toHaveCSS('background-color',/0\)$/);
 await page.locator('[data-customize-tab="theme"]').click();
 await page.locator('[data-save-theme]').scrollIntoViewIfNeeded();
 expect((await page.locator('#page-settings .editor-top').boundingBox()).y).toBeLessThan(0);
 await page.reload();
 await page.locator('#loadingScreen').waitFor({state:'detached'});
 await expect(page.locator('html')).toHaveAttribute('data-clear-fill','');
 await tab(page,'stats');
 await expect(page.locator('html')).toHaveCSS('background-image',/rgb\(110, 51, 119\)/);
});

test('theme library, Back navigation and separate calendar settings',async({page})=>{
  await page.route('**/cloud-config.js',r=>r.fulfill({contentType:'text/javascript',body:'window.GYM_CLOUD_CONFIG={};'}));
  await open(page);
  await page.locator('#page-today [data-open-settings]').click();
  await page.locator('[data-customize="appearance"]').click();
  await expect(page.locator('.preview-screen')).toBeVisible();
  await expect(page.locator('.theme-family').first().locator('[data-theme-set=ultra-white]')).toBeVisible();
  await expect(page.locator('.theme-family').last().locator('[data-theme-set=ultra-white-glass]')).toBeVisible();
  await page.locator('[data-theme-set="lagoon"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-wallpaper','');
  await expect(page.locator('.preview-screen')).toHaveCSS('background-image',/linear-gradient/);
  await page.locator('[data-theme-set="forest"]').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-wallpaper','');
  await page.locator('[data-customize-tab="background"]').click();
  await page.getByLabel('Clear interface backgrounds').check();
  await expect(page.locator('.preview-card')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await page.goBack();
  await page.locator('[data-customize="appearance"]').click();
  await page.locator('[data-customize-tab="calendar"]').click();
  await page.getByRole('radio',{name:'Boxes'}).click();
  await page.getByRole('slider',{name:'Calendar outline opacity'}).focus();
  await page.keyboard.press('End');
  await page.goBack();
  await page.goBack();
  await tab(page,'calendar');
  await expect(page.locator('.cal-cell:not(.empty,.logged,.bypass)').first()).toHaveCSS('border-top-width','1px');
  expect(await page.evaluate(()=>JSON.parse(localStorage.gymSettings).calendarOutline)).toBe(100);
  await page.locator('#page-stats [data-open-streak]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('workout progress advances along header and phone Back closes workout',async({page})=>{
  await page.route('**/cloud-config.js',r=>r.fulfill({contentType:'text/javascript',body:'window.GYM_CLOUD_CONFIG={};'}));
  await page.addInitScript(()=>localStorage.setItem('gymCustomWorkouts',JSON.stringify({Push:[{name:'Leg Press',sets:2,target:'8-12'}]})));
  await open(page);
  await page.evaluate(async()=>{const {openSession}=await import('/js/ui/session.js');const {ymd}=await import('/js/core/dates.js');openSession('Push',ymd(new Date()));});
  await page.locator('#sessionMain').click();
  await page.locator('#sheetRoot').getByRole('button',{name:'Start workout'}).click();
  const bar=page.locator('.session-top [role=progressbar]');
  await expect(bar).toHaveAttribute('aria-valuenow','0');
  const row=page.locator('.work-sets tr').filter({has:page.locator('input[type=checkbox]')}).first();
  await row.locator('input[type=number]').first().fill('40');
  await row.locator('input[type=number]').last().fill('8');
  await row.locator('label.check').click();
  await expect(bar).toHaveAttribute('aria-valuenow','50');
  const edge = await bar.evaluate(svg => {
    const header = svg.closest('header').getBoundingClientRect();
    const path = svg.querySelector('path').getBoundingClientRect();
    return {bottom: header.bottom - path.bottom, left:path.left - header.left, right:header.right - path.right};
  });
  for (const gap of Object.values(edge)) expect(Math.abs(gap - 1.5)).toBeLessThan(1);
  await expect(page.locator('.session-footer')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await page.evaluate(() => document.documentElement.setAttribute('data-glass-surfaces',''));
  const surfaces = await page.locator('#session').evaluate(session => {
    const footer = session.querySelector('.session-footer');
    const finish = session.querySelector('#sessionMain');
    const cancel = session.querySelector('#sessionCancel');
    const counter = session.querySelector('.ex-count');
    counter.closest('.ex-card').classList.add('complete');
    const style = getComputedStyle(counter);
    return {overlap:session.querySelector('.session-scroll').getBoundingClientRect().bottom > footer.getBoundingClientRect().top,
      sameGlass:getComputedStyle(finish).backgroundImage === getComputedStyle(cancel).backgroundImage && getComputedStyle(finish).fontSize === getComputedStyle(cancel).fontSize && finish.offsetHeight === cancel.offsetHeight,
      border:style.borderBottomWidth, shadow:style.boxShadow, fill:style.backgroundImage};
  });
  expect(surfaces).toEqual({overlap:true,sameGlass:true,border:'0px',shadow:'none',fill:'none'});
  await page.goBack();
  await expect(page.locator('#session')).toBeHidden();
});

test('stars and outlines are independent of Glass and Start stays readable', async ({page}) => {
  await page.route('**/cloud-config.js', route => route.fulfill({ contentType: 'text/javascript', body: 'window.GYM_CLOUD_CONFIG={};' }));
  await page.addInitScript(() => {
    if (localStorage.getItem('gymSettings')) return;
    localStorage.setItem('gymSettings', JSON.stringify({
      theme: { base: 'dark', preset: 'custom', color: '#acbac9' },
      backgroundColor: '#000000', selectedColor: '#acbac9', selectedTextColor: '#10212e',
      glassSurfaces: false, wallpaperGlass: false, clearBackgrounds: false,
    }));
    localStorage.setItem('gymCustomWorkouts', JSON.stringify({ Legs: [{ name: 'Leg Press', sets: 2, target: '8–12' }] }));
    localStorage.setItem('gymPlanSchedule', JSON.stringify({ [(new Date().getDay() + 6) % 7]: 'Legs' }));
  });
  await open(page);
  const root = page.locator('html');
  await page.locator('#page-today [data-open-settings]').click();
  await page.locator('[data-customize="appearance"]').click();
  await page.locator('[data-customize-tab="background"]').click();
  const glass = page.getByLabel('Glass surfaces', { exact: true });
  const clear = page.getByLabel('Clear interface backgrounds', { exact: true });
  const outlines = page.getByLabel('Keep outlines', { exact: true });
  const stars = page.getByLabel('Animated stars', { exact: true });
  await expect(glass).not.toBeChecked();
  await outlines.check();
  await expect(root).toHaveAttribute('data-keep-outlines', '');
  await expect(root).not.toHaveAttribute('data-glass-surfaces');
  await expect(stars).toBeHidden();
  await clear.check();
  await stars.check();
  await expect(root).toHaveAttribute('data-star-background', '');
  await outlines.uncheck();
  await expect(root).not.toHaveAttribute('data-keep-outlines');
  await expect(root).toHaveAttribute('data-star-background', '');
  await page.reload();
  await expect(root).toHaveAttribute('data-star-background', '');
  await expect(root).not.toHaveAttribute('data-glass-surfaces');
  expect(await page.locator('body').evaluate(body => getComputedStyle(body, '::before').backgroundImage)).toContain('radial-gradient');
  await expect(root).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  const start = page.getByRole('button', { name: 'Start workout', exact: true });
  await expect(start).toHaveCSS('background-color', 'rgb(172, 186, 201)');
  await expect(start).toHaveCSS('color', 'rgb(16, 33, 46)');
});
