import { test, expect, open, tab, sheetAction } from './helpers.js';

test.beforeEach(async ({page}) => {
  // Exercise the device's accessibility preferences with the app override off.
  await page.addInitScript(() => localStorage.setItem('gymFullVisualEffects', 'false'));
});


test.beforeEach(async ({ page }) => {
  await page.route('**/cloud-config.js', route => route.fulfill({contentType:'text/javascript',body:'window.GYM_CLOUD_CONFIG={url:location.origin,anonKey:"mock"};'}));
  await page.route('**/rest/v1/**', route => route.fulfill({contentType:'application/json',body:'[]'}));
  await page.addInitScript(() => {
    if (localStorage.getItem('division-seed')) return;
    localStorage.setItem('division-seed', '1');
    localStorage.setItem('gymSettings', JSON.stringify({clearBackgrounds:true}));
    localStorage.setItem('bodyWeightLogs', JSON.stringify([{date:'2026-01-01',weight:80}]));
    localStorage.setItem('gymCustomWorkouts', JSON.stringify({Strength:[{name:'Barbell Bench Press',cat:'chest',sets:2,target:'8',rest:90}]}));
    localStorage.setItem('gymPlanSchedule', JSON.stringify({0:'Strength'}));
    localStorage.setItem('gymLogs', JSON.stringify({'2026-01-02':[{day:'Strength',exercises:[{name:'Barbell Bench Press',sets:[{w:'112',r:'1',done:true}],warmups:[{w:'999',r:'1',done:true}]}]}]}));
  });
});

test('division and LP agree in overall, muscle, exercise, calculator and profile without changing saved data', async ({ page }) => {
  await open(page);
  await page.evaluate(async () => {
    const { account } = await import('/js/cloud/sync.js');
    account.user = { id: '00000000-0000-4000-8000-000000000001' };
    account.ready = true;
    window.dispatchEvent(new CustomEvent('gym:account'));
  });
  await tab(page,'stats');
  const hero = page.locator('.strength-hero');
  await expect(hero.locator('h2')).toHaveText('Platinum 4');
  await expect(hero.locator('.rank-hero-lp')).toHaveText('80 LP');
  await expect(hero).not.toContainText(/LP to Platinum 3|muscle groups ranked/);
  await expect(hero.getByRole('progressbar')).toHaveAttribute('aria-valuenow','80');
  await expect(page.locator('.rank-coverage > div').first()).toHaveText('1 / 15Ranked muscles');
  const ladder = page.getByRole('button',{name:'Rank ladder'});
  await expect(ladder).toHaveCSS('color','rgb(73, 217, 208)');
  await expect(ladder).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(ladder).toHaveCSS('font-size','13px');
  const emblem = page.locator('.strength-hero .rank-emblem');
  await expect(emblem).toHaveClass(/rank-in-view/);
  const glint = () => emblem.evaluate(el => {
    const style = getComputedStyle(el,'::after');
    return [style.animationName,style.animationIterationCount,style.animationPlayState];
  });
  // Navigation pauses the glint while the panels move. It must resume afterward.
  await expect.poll(glint).toEqual(['rank-emblem-glint','infinite','running']);
  await expect(page.locator('html')).toHaveAttribute('data-no-backgrounds', '');
  const sheen = () => hero.evaluate(el => {
    const style = getComputedStyle(el, '::before');
    return [style.content, style.animationName, style.animationPlayState];
  });
  await expect.poll(sheen).toEqual(['""','rank-gradient-flow','running']);
  const duringScroll = await emblem.evaluate(el => {
    window.dispatchEvent(new Event('scroll'));
    return getComputedStyle(el, '::after').animationPlayState;
  });
  expect(duringScroll).toBe('paused');
  await expect.poll(glint).toEqual(['rank-emblem-glint','infinite','running']);

  await page.emulateMedia({reducedMotion:'reduce'});
  expect((await glint())[0]).toBe('none');
  expect((await sheen())[1]).toBe('none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  const before=await page.evaluate(()=>[localStorage.getItem('gymLogs'),localStorage.getItem('gymCustomWorkouts'),localStorage.getItem('gymPlanSchedule')]);
  await page.locator('[data-stats-tab=rank]').click();
  const chest=page.locator('[data-rank-muscle=chest]');
  await expect(chest.locator('summary')).toContainText('Platinum 4');
  await expect(chest.locator('summary')).toContainText('80 LP');
  await chest.locator('summary').click();
  await chest.locator('[data-strength-lift="Barbell Bench Press"]').click();
  await expect(page.locator('.strength-detail')).toContainText('Platinum 4');
  await expect(page.locator('.strength-detail')).toContainText('80 LP');
  await sheetAction(page,'Done');
  await page.locator('[data-stats-tab=rank]').click(); await page.locator('[data-open-calculator]').click();
  await page.locator('#rankCalculator [name=weight]').fill('128');
  await page.locator('#rankCalculator [name=reps]').fill('1');
  await page.getByRole('button',{name:'Calculate',exact:true}).click();
  await expect(page.locator('#rankCalculatorResult')).toContainText('Platinum 1');
  await expect(page.locator('#rankCalculatorResult')).toContainText('20 LP');
  await page.goBack();
  await ladder.click();
  await expect(page.locator('.rank-ladder')).toContainText('Platinum 4 → 1');
  await expect(page.locator('.rank-ladder .current')).toContainText('You · Platinum 4 · 80 LP');
  await expect(page.locator('.sheet-backdrop.open')).toContainText('100 LP per division');
  await sheetAction(page,'Done');
  await page.evaluate(async()=>{
    const {account}=await import('/js/cloud/sync.js'), {supabase}=await import('/js/cloud/client.js');
    const id='00000000-0000-4000-8000-000000000001';
    account.user={id};account.ready=true;account.profile={username:'rank_test'};
    supabase.auth.getSession=async()=>({data:{session:{user:{id},access_token:'test'}}});
    void (await import('/js/ui/profile.js')).openMemberProfile(id);
  });
  await expect(page.locator('.profile-stats')).toContainText('Platinum 4 · 80 LP');
  await page.goBack();
  expect(await page.evaluate(()=>[localStorage.getItem('gymLogs'),localStorage.getItem('gymCustomWorkouts'),localStorage.getItem('gymPlanSchedule')])).toEqual(before);
  await page.setViewportSize({width:320,height:650});
  await page.locator('[data-stats-tab=rank]').click();
  const lp = await hero.locator('.rank-hero-lp').boundingBox();
  const title = await hero.locator('h2').boundingBox();
  expect(lp.x).toBeGreaterThan(title.x + title.width);
  await expect(hero.locator('.rank-hero-lp')).toHaveCSS('font-size','20px');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:test.info().outputPath('rank-divisions.png'),animations:'disabled'});
});
