import { test, expect, open, tab, sheetAction } from './helpers.js';

test.beforeEach(async ({page}) => {
  // Exercise the device's accessibility preferences with the app override off.
  await page.addInitScript(() => localStorage.setItem('gymFullVisualEffects', 'false'));
});

test.beforeEach(async ({ page }) => { await page.route('**/cloud-config.js', route => route.fulfill({ contentType: 'text/javascript', body: 'window.GYM_CLOUD_CONFIG = {url:"",anonKey:""};' })); });
test('pending account confirmation preserves the weight field; confirmed ownership clears its draft', async ({ page }) => {
  await open(page); await tab(page, 'stats'); await page.locator('[data-stats-tab=analytics]').click();
  await page.locator('#weightInput').fill('81');
  await page.evaluate(async () => {
    const { account } = await import('/js/cloud/sync.js'); account.user = { id: 'pending-account' }; account.ready = false;
    (await import('/js/ui/stats.js')).renderStats();
  });
  await expect(page.locator('#weightInput')).toBeFocused(); await expect(page.locator('#weightInput')).toHaveValue('81');
  await page.evaluate(async () => { (await import('/js/cloud/sync.js')).account.ready = true; (await import('/js/ui/stats.js')).renderStats(); });
  await expect(page.locator('[data-stats-tab=rank]')).toHaveAttribute('aria-selected','true'); await expect(page.locator('#weightInput')).toHaveCount(0);
  await page.locator('[data-stats-tab=analytics]').click(); await expect(page.locator('#weightInput')).toHaveValue('');
});
async function seed(page) {
  await page.addInitScript(() => {
    localStorage.setItem('bodyWeightLogs', JSON.stringify([{ date: '2026-01-01', weight: 80 }, { date: '2026-02-01', weight: 81 }]));
    const moves = [['Barbell Bench Press', 80], ['Barbell Row', 80], ['Overhead Press', 48], ['Barbell Curl', 32], ['Triceps Pushdown', 40], ['Meow Curls', 20], ['Back Squat', 120], ['Romanian Deadlift', 80], ['Standing Calf Raise', 80], ['Hip Thrust', 120], ['Hip Abduction', 10], ['Cable Crunch', 32], ['Good Morning', 64]];
    localStorage.setItem('gymCustomWorkouts', JSON.stringify({Strength:moves.map(([name])=>({name,sets:2,reps:'8',rest:180}))}));
    localStorage.setItem('gymPlanSchedule', JSON.stringify({0:'Strength'}));
    localStorage.setItem('gymLogs', JSON.stringify({ '2026-01-05': [{ day: 'Push', exercises: [{ name: 'Barbell Bench Press', sets: [{ w: '70', r: '6', done: true }] }] }], '2026-01-10': [{ day: 'Strength', time: '2026-01-10T12:00:00Z', duration: 3600, exercises: moves.map(([name, w]) => ({ name, sets: [{ w: String(w), r: '8', done: true }] })) }] }));
  });
}
test('ranked bodygraph opens muscle and exercise history, with real ranks and keyboard access', async ({ page }) => {
  await seed(page); await open(page); await tab(page, 'stats');
  await expect(page.locator('[data-stats-tab=rank]')).toHaveAttribute('aria-selected','true');
  await page.locator('[data-stats-tab=rank]').click();
  await expect(page.locator('[data-rank-muscle=chest] summary')).toContainText('Gold');
  await expect(page.locator('.rank-body')).toHaveCount(2);
  await expect(page.locator('.rank-body [data-region=brachialis]')).toHaveCount(1);
  await expect(page.locator('.rank-body [data-region=trapezius]').first()).toHaveAttribute('data-muscle','traps');
  await expect(page.locator('.muscle-rank-card')).toHaveCount(15);
  await expect(page.locator('[data-rank-muscle=hips] summary')).toContainText('Glutes');
  await expect(page.locator('.rank-body [data-muscle=hips]').first()).toHaveAccessibleName(/Glutes/);
  await expect(page.locator('[data-rank-muscle=hips] [data-strength-lift="Hip Abduction"]')).toHaveCount(1);
  // Unranked muscles fold into one line; tapping one on the body opens it there.
  await expect(page.locator('[data-unranked-fold] [data-rank-muscle=adductors]')).toHaveCount(1);
  await page.locator('.rank-body [data-muscle=adductors]').first().dispatchEvent('click');
  await expect(page.locator('[data-rank-muscle=adductors]')).toBeVisible();
  await expect(page.locator('[data-rank-muscle=adductors]')).toHaveAttribute('open', '');
  await expect(page.locator('[data-score-chart-wait]')).toContainText('after 3 workouts');
  expect(await page.locator('.rank-body').evaluateAll(els=>els.map(el=>el.getAttribute('viewBox')))).toEqual(['-65 -15 1130 2090','-65 -15 1130 2090']);
  expect(await page.locator('.body-outline').evaluateAll(els=>els.every(el=>!el.hasAttribute('transform')))).toBe(true);
  expect(await page.locator('.body-outline path').first().evaluate(p=>p.getBBox().height)).toBeGreaterThan(2000);
  await expect(page.locator('.bodygraph-panel [data-rank-info]')).toHaveCount(0);
  const rankedRegions = await page.locator('.muscle-rank-score').evaluateAll(scores =>
    scores.filter(score => score.textContent.includes('LP')).length);
  await page.locator('.bodygraph-figures').screenshot({ path: test.info().outputPath('bodymap.png'), animations:'disabled' });
  await page.screenshot({ path: test.info().outputPath('bodygraph.png'), animations: 'disabled', fullPage: true });
  await page.screenshot({ path: test.info().outputPath('bodygraph-phone.png'), animations: 'disabled' });
  await page.locator('[data-stats-tab=rank]').click(); await expect(page.locator('.strength-hero h2')).toContainText('Gold');
  await expect(page.locator('.rank-coverage > div').first()).toHaveText(`${rankedRegions} / 15Ranked muscles`);
  await expect(page.locator('#stats-panel > [data-open-calculator]:last-child')).toContainText('Rank calculator');
  expect(await page.locator('.strength-hero').evaluate(el=>getComputedStyle(el,'::before').animationName)).toBe('rank-gradient-flow');
  await page.locator('.strength-hero').getByRole('button',{name:'Rank ladder'}).click();
  await expect(page.getByRole('dialog',{name:'Rank ladder'})).toBeVisible();
  await expect(page.locator('.rank-ladder .current')).toHaveAttribute('aria-current','true');
  await expect(page.locator('.rank-ladder .current')).toContainText('You · Gold');
  await page.locator('.rank-ladder .current').scrollIntoViewIfNeeded();
  await expect(page.locator('.rank-ladder .current')).toHaveClass(/rank-in-view/);
  expect(await page.locator('.rank-ladder .current').evaluate(el=>getComputedStyle(el,'::before').animationPlayState)).toBe('running');
  await sheetAction(page,'Done');
  await page.emulateMedia({reducedMotion:'reduce'});expect(await page.locator('.strength-hero').evaluate(el=>getComputedStyle(el,'::before').animationName)).toBe('none');await page.emulateMedia({reducedMotion:'no-preference'});
  await page.screenshot({ path: test.info().outputPath('your-rank.png'), animations: 'disabled' });
  await page.locator('[data-stats-tab=rank]').click();
  await page.locator('.rank-body [data-muscle=chest]').first().focus(); await page.keyboard.press('Enter');
  await expect(page.locator('[data-rank-muscle=chest]')).toHaveAttribute('open', '');
  await page.locator('[data-rank-muscle=chest] [data-strength-lift]').click();
  await expect(page.locator('.strength-detail')).toContainText('Barbell Bench Press');
  await expect(page.locator('.strength-detail')).toContainText('101.3');
  const firstPoint = page.locator('.strength-detail [data-chart-point]:not([data-lift-timeline] *)').first(); await firstPoint.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('.strength-detail [data-chart-selection-output]:not([data-lift-timeline] *)')).toContainText('84 kg');
  await sheetAction(page, 'Done');
  await page.locator('[data-stats-tab=analytics]').click(); await expect(page.locator('#weightInput')).toBeVisible();
  await page.locator('#strengthSearch').fill('Meow'); await expect(page.locator('.strength-lift-list [data-strength-lift]')).toHaveCount(1);
  await expect(page.locator('.analytics-overview, [data-stats-metric], [data-stats-range]')).toHaveCount(0);
  await expect(page.locator('#weightCard')).toBeVisible();
  await expect(page.locator('.strength-exercises')).toContainText('Your exercises');
  await page.screenshot({ path: test.info().outputPath('analytics.png'), animations: 'disabled', fullPage: true });
});
test('analytics shows month comparison, weekly volume, records and an e1RM chart per exercise', async ({ page }) => {
  await seed(page); await open(page); await tab(page, 'stats'); await page.locator('[data-stats-tab=analytics]').click();
  await expect(page.locator('#monthCard [data-month-metric=workouts]')).toBeVisible();
  await expect(page.locator('#volumeCard [data-volume-mode=sets]')).toHaveAttribute('aria-selected', 'true');
  await page.locator('#volumeCard [data-volume-mode=volume]').click();
  await expect(page.locator('#volumeCard [data-volume-mode=volume]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#recordsCard [data-e1rm-show="Barbell Bench Press"]')).toContainText('80 kg × 8');
  await page.locator('#recordsCard [data-e1rm-show="Barbell Bench Press"]').click();
  await expect(page.locator('#e1rmPick')).toHaveValue('Barbell Bench Press');
  await expect(page.locator('#e1rmCard [data-chart-point]')).toHaveCount(2);
  await expect(page.locator('[data-weight-average]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('fixed rank colors ignore old customizations, guide stays ordered and calculator leaves history alone', async ({ page }) => {
  await seed(page); await page.addInitScript(()=>localStorage.setItem('gymSettings',JSON.stringify({rankColors:{gold:'#ff3344'},statsFinish:'flat'})));
  await open(page); await tab(page,'stats'); await page.locator('[data-stats-tab=rank]').click();
  await expect(page.locator('[data-rank-colors]')).toHaveCount(0); await expect(page.locator('.bodygraph-legend')).toHaveCount(0);
  await expect(page.locator('[data-rank-muscle=chest]')).toHaveCSS('--rank-color','#ffd34f');
  await expect(page.locator('.bodygraph-panel [data-rank-info]')).toHaveCount(0);
  await page.reload(); await page.locator('#loadingScreen').waitFor({state:'detached'}); await tab(page,'stats');
  await expect(page.locator('[data-stats-tab=rank]')).toHaveAttribute('aria-selected','true');
  await page.locator('[data-stats-tab=rank]').click(); await page.locator('[data-open-calculator]').click();
  const before = await page.evaluate(() => localStorage.getItem('gymLogs'));
  await page.locator('[data-pick-rank-exercise]').click(); await page.locator('#rankExerciseSearch').fill('Barbell Bench'); await page.locator('[data-rank-choice="Barbell Bench Press"]').click();
  await page.locator('#rankCalculator [name=weight]').fill('80');
  await page.getByRole('button', { name: 'Calculate rank', exact: true }).click();
  await expect(page.locator('#rankCalculatorResult')).toContainText('Gold');
  expect(await page.evaluate(() => localStorage.getItem('gymLogs'))).toBe(before);
  await page.screenshot({ path: test.info().outputPath('calculator.png'), animations: 'disabled' });
});
test('empty state and light customized surfaces stay usable at narrow phone widths', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gymSettings', JSON.stringify({ theme: { base: 'light', preset: 'ocean' }, buttonColor: '#ddeeff', textColor: '#112233', buttonTextColor: '#223344', selectedColor: '#aaccff', selectedTextColor: '#112233' })));
  await open(page); await tab(page, 'stats'); await page.setViewportSize({ width: 320, height: 700 }); await page.locator('[data-stats-tab=rank]').click();
  await expect(page.locator('.muscle-rank-card').first()).toContainText('Unranked');
  await expect(page.locator('.muscle-rank-card').first()).toHaveCSS('background-color', 'rgb(221, 238, 255)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('[data-stats-tab=rank]').click(); await page.locator('[data-open-calculator]').click(); await expect(page.locator('#rankCalculator')).toBeVisible();
});


test('body color saves across reload and presets change the body without recoloring ranks', async ({ page }) => {
  await seed(page); await open(page); await tab(page, 'stats');
  await page.locator('[data-stats-tab=rank]').click();
  const rankFill = await page.locator('[data-muscle=chest] path').first().evaluate(el=>getComputedStyle(el).fill);
  await page.locator('.page.active [data-open-settings]').click();
  await page.locator('[data-customize="appearance"]').click();
  await page.locator('[data-theme-set=crimson]').click();
  await expect(page.locator('html')).toHaveCSS('--body-color', '#70404c');
  await page.locator('[data-color-group="Workout, streak and bodygraph"] summary').click();
  await page.locator('[data-body-color]').fill('#563849');
  await page.locator('[data-body-color]').dispatchEvent('change');
  await page.reload(); await expect(page.locator('#loadingScreen')).toHaveCount(0);
  await tab(page, 'stats'); await page.locator('[data-stats-tab=rank]').click();
  await expect(page.locator('.body-outline').first()).toHaveCSS('fill', 'rgb(86, 56, 73)');
  expect(await page.locator('[data-muscle=chest]').first().getAttribute('data-muscle-color')).toBe((await import('../../js/domain/ranks.js')).RANKS.find(r=>r.id==='gold').color);
  expect(rankFill).not.toBe('rgb(86, 56, 73)');
  await page.screenshot({path:test.info().outputPath('body-color.png'),fullPage:false});
});


test.describe('desktop rank calculator', () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1036, height: 887 } });
  test('the calculator arrow reveals the fields above the bottom navigation', async ({ page }) => {
    await seed(page);
    await open(page);
    await tab(page, 'stats');
    const arrow = page.locator('[data-open-calculator] svg');
    await arrow.evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - innerHeight + 100));
    await arrow.click();
    const form = page.locator('#rankCalculator');
    await expect(page.getByRole('dialog', { name: 'Rank calculator' })).toBeVisible();
    await expect.poll(async () => {
      const [submit, nav] = await Promise.all([
        form.getByRole('button', { name: 'Calculate rank' }).boundingBox(),
        page.locator('#bottomNav').boundingBox(),
      ]);
      return submit.y + submit.height - nav.y;
    }).toBeLessThan(0);
    await expect(page.locator('#page-stats')).toHaveClass(/active/);
  });

  test('opening the rank calculator survives an immediate Stats refresh on desktop', async ({ page }) => {
    await seed(page);
    await open(page);
    await tab(page, 'stats');
    const dialog = page.getByRole('dialog', { name: 'Rank calculator' });
    await page.evaluate(async () => {
      const { renderStats } = await import('/js/ui/stats.js');
      document.querySelector('[data-open-calculator] svg').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      renderStats();
    });
    await expect(dialog).toBeVisible();
    await expect(page.locator('#page-stats')).toHaveClass(/active/);
    await page.evaluate(() => history.back());
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#page-stats')).toHaveClass(/active/);
    await page.locator('[data-open-calculator]').press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-open-calculator]')).toBeFocused();
  });
});

test('remove from Stats persists, recalculates ranks, preserves workouts and can be restored',async({page})=>{
 await seed(page);await open(page);const original=await page.evaluate(()=>({logs:localStorage.getItem('gymLogs'),workouts:localStorage.getItem('gymCustomWorkouts')}));
 await tab(page,'stats');await page.locator('[data-stats-tab=analytics]').click();await page.locator('#strengthSearch').fill('Bench');await page.locator('#stats-panel [data-strength-lift="Barbell Bench Press"]').click();await sheetAction(page,'Remove from Stats');
 await expect(page.locator('#stats-panel [data-strength-lift="Barbell Bench Press"]')).toHaveCount(0);await page.reload();await tab(page,'stats');await page.locator('[data-stats-tab=rank]').click();await expect(page.locator('[data-rank-muscle=chest] summary')).toContainText('Unranked');
 await page.locator('[data-stats-tab=analytics]').click();await page.locator('[data-hidden-stats]').click();await page.getByRole('button',{name:'Restore Barbell Bench Press',exact:true}).click();await expect(page.locator('#stats-panel [data-strength-lift="Barbell Bench Press"]')).toHaveCount(1);
 expect(await page.evaluate(()=>({logs:localStorage.getItem('gymLogs'),workouts:localStorage.getItem('gymCustomWorkouts')}))).toEqual(original);
});

test('switching the weekly split moves the old row setup to history only', async ({page}) => {
  await page.addInitScript(() => {
    const set = w => ({w:String(w),r:'8',done:true});
    const twoArm = {name:'Plate-Loaded Row',sets:2,target:'8'};
    const oneArm = {name:'Single-Arm Plate-Loaded Row',unilateral:true,sets:4,target:'8'};
    localStorage.setItem('bodyWeightLogs', JSON.stringify([{date:'2026-01-01',weight:80}]));
    localStorage.setItem('gymCustomWorkouts', JSON.stringify({Pull:[oneArm],Old:[twoArm]}));
    localStorage.setItem('gymPlanSchedule', JSON.stringify({0:'Old'}));
    localStorage.setItem('gymLogs', JSON.stringify({'2026-01-02':[{day:'Pull',exercises:[
      {...twoArm,sets:[set(150)]},{...oneArm,sets:[set(30),set(35)]},
    ]}]}));
  });
  const twoArm = '[data-strength-lift="Plate-Loaded Row"]';
  const oneArm = '[data-strength-lift="Single-Arm Plate-Loaded Row"]';
  const midBack = page.locator('[data-rank-muscle=midback]');
  await open(page);
  const original = await page.evaluate(() => localStorage.getItem('gymLogs'));
  await tab(page,'stats');
  await page.locator('[data-stats-tab=rank]').click();
  await expect(midBack.locator(twoArm)).toHaveCount(1);
  await expect(midBack.locator(oneArm)).toHaveCount(0);
  await tab(page,'plan');
  await page.locator('#page-plan [data-day="0"]').click();
  await page.getByRole('option',{name:'Pull',exact:true}).click();
  await expect(page.locator('#page-plan [data-day="0"]')).toContainText('Pull');
  await tab(page,'stats');
  await expect(midBack.locator(twoArm)).toHaveCount(0);
  await expect(midBack.locator(oneArm)).toHaveCount(1);
  await page.locator('[data-stats-tab=analytics]').click();
  const results = page.locator('#strengthExerciseResults');
  await expect(results.locator(twoArm)).toContainText('History only');
  await expect(results.locator(oneArm)).toContainText(' LP');
  await results.locator(twoArm).click();
  await expect(page.locator('.strength-detail')).toContainText('Recent rep sessions');
  expect(await page.evaluate(() => localStorage.getItem('gymLogs'))).toBe(original);
});

test('a completed pulldown earns confirmed strength without a weigh-in', async ({page}) => {
  await page.addInitScript(() => {
    const name = 'Single-Arm Plate-Loaded Pulldown';
    const done = (w, r) => ({w, r, done:true});
    localStorage.setItem('gymCustomWorkouts', JSON.stringify({Pull:[{name,sets:4,target:'8',unilateral:true}]}));
    localStorage.setItem('gymPlanSchedule', JSON.stringify({0:'Pull'}));
    localStorage.setItem('gymLogs', JSON.stringify({'2026-01-02':[{day:'Pull',exercises:[
      {name,target:'8',unilateral:true,sets:[done('40','8'),done('40','8')]},
    ]}]}));
  });
  await open(page);
  await tab(page,'stats');
  await expect(page.locator('.strength-hero h2')).toContainText('Gold 1');
  await page.locator('[data-stats-tab=rank]').click();
  const lats = page.locator('[data-rank-muscle=lats]');
  await expect(lats.locator('summary')).toContainText('20 LP');
  await lats.locator('summary').click();
  const lift = lats.locator('[data-strength-lift="Single-Arm Plate-Loaded Pulldown"]');
  await expect(lift).toContainText('Gold 1');
  await expect(lift).toContainText('40 kg/side × 8');
  await lift.click();
  await expect(page.locator('.strength-detail')).toContainText('STRENGTH RANK');
});

test.describe('setup rank isolation offline',()=>{
 test.use({serviceWorkers:'allow'});
 test('grouped attachment rank details reopen offline without changing logged sets',async({page,context})=>{
  await page.addInitScript(()=>{
   if(localStorage.getItem('gymLogs'))return;
   const entry=(attachment,w)=>({name:'Cable Lateral Raise',attachment,target:'8',sets:[{w:String(w),r:'8',done:true}]});
   localStorage.setItem('bodyWeightLogs',JSON.stringify([{date:'2026-01-01',weight:80}]));
   localStorage.setItem('gymCustomWorkouts',JSON.stringify({Handles:[{...entry('handle',30),sets:2}],Cuffs:[{...entry('cuff',10),sets:2}]}));
   localStorage.setItem('gymPlanSchedule',JSON.stringify({0:'Handles',1:'Cuffs'}));
   localStorage.setItem('gymLogs',JSON.stringify({'2026-01-02':[{day:'Handles',exercises:[entry('handle',30)]},{day:'Cuffs',exercises:[entry('cuff',10)]}]}));
  });
  await open(page);const original=await page.evaluate(()=>localStorage.getItem('gymLogs'));
  await tab(page,'stats');await page.locator('[data-stats-tab=analytics]').click();
  await expect(page.locator('#stats-panel [data-strength-lift="Cable Lateral Raise"]')).toHaveCount(1);
  await page.locator('#strengthSearch').fill('wrist cuff');
  await page.locator('#stats-panel [data-strength-setup=cuff]').click();await expect(page.locator('.strength-detail h2')).toContainText('Wrist cuff');await expect(page.locator('.strength-detail .strength-metrics')).toContainText('10');await sheetAction(page,'Done');
  await page.evaluate(async()=>{await navigator.serviceWorker.register((await import('/js/core/dom.js')).scriptURL('sw.js'),{scope:'./'});await navigator.serviceWorker.ready;});
  await page.reload();await page.waitForFunction(()=>!!navigator.serviceWorker.controller);await page.locator('#loadingScreen').waitFor({state:'detached'});
  await context.setOffline(true);await page.reload();await page.locator('#loadingScreen').waitFor({state:'detached'});await tab(page,'stats');await page.locator('[data-stats-tab=analytics]').click();
  await page.locator('#stats-panel [data-strength-setup=handle]').click();await expect(page.locator('.strength-detail h2')).toContainText('D-handle');await expect(page.locator('.strength-detail .strength-metrics')).toContainText('30');await sheetAction(page,'Done');
  await page.locator('#strengthSearch').fill('wrist cuff');await expect(page.locator('#stats-panel [data-strength-lift]')).toHaveCount(1);await expect(page.locator('#stats-panel [data-strength-setup=cuff]')).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('gymLogs'))).toBe(original);await context.setOffline(false);
 });
});

test('current LP follows the latest workout and the older personal best stays in history', async ({page}) => {
  await page.addInitScript(() => {
    const name = 'Barbell Bench Press';
    const session = (date, weight) => ({ day:'Push', time:date+'T10:00:00Z', exercises:[
      {name, sets:[{w:String(weight),r:'8',done:true}]},
    ] });
    localStorage.setItem('gymCustomWorkouts', JSON.stringify({Push:[{name,sets:2,target:'8'}]}));
    localStorage.setItem('gymPlanSchedule', JSON.stringify({0:'Push'}));
    localStorage.setItem('bodyWeightLogs', JSON.stringify([{date:'2026-01-01',weight:80}]));
    localStorage.setItem('gymLogs', JSON.stringify({
      '2026-01-02':[session('2026-01-02',100)],
      '2026-01-03':[session('2026-01-03',60)],
    }));
  });
  await open(page);
  await tab(page, 'stats');
  await expect(page.locator('.strength-hero h2')).toContainText('Silver 1');
  await expect(page.locator('.strength-hero .rank-hero-lp')).toHaveText('40 LP');
  await page.locator('[data-stats-tab=analytics]').click();
  const result = page.locator('#strengthExerciseResults [data-strength-lift="Barbell Bench Press"]');
  await expect(result).toContainText('60 kg × 8');
  await result.click();
  const detail = page.locator('.strength-detail');
  await expect(detail).toContainText('Workout used for rank · 3 Jan');
  await expect(detail.locator('.strength-history').last()).toContainText('126.7 kg');
});
