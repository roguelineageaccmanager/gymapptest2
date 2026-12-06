import { test, expect, open, tab, fillPrompt, sheetAction, finishExercisePick, createWorkout, scheduleToday, startTodayWorkout, openPlanExercise, closePlanExercise } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await page.route('**/cloud-config.js', r => r.fulfill({
    contentType: 'text/javascript', body: 'window.GYM_CLOUD_CONFIG={};',
  }));
});

test('Today offers planned workouts and preserves a running quick workout after an update', async ({ page }) => {
  await open(page);
  const hero = page.locator('#page-today .hero-card');
  const session = page.locator('#session');
  await expect(hero.getByRole('button')).toHaveText('Set up my plan');
  await createWorkout(page, 'Core', ['Plank']);
  await tab(page, 'today');
  await expect(hero.getByRole('button')).toHaveText('Train anyway');

  await page.evaluate(async () => {
    const { KEYS, write } = await import('/js/core/store.js');
    const { ymd } = await import('/js/core/dates.js');
    const day = 'Quick workout';
    const date = ymd();
    const key = 'new:legacy-quick';
    const startedAt = Date.now();
    write(KEYS.active, { day, date, key, startedAt, quick: true });
    write(KEYS.drafts, {
      [date + '|' + day + '|' + key]: {
        day, date, key, startedAt, active: startedAt, quick: true,
        quickExercises: [{ name: 'Plank', cat: 'abs', sets: 2, target: '30 s' }],
        targets: { Plank: '30 s' },
        ex: { Plank: [{ w: '', r: '35', done: true }] },
      },
    });
  });
  await page.reload();
  await page.locator('#loadingScreen').waitFor({ state: 'detached' });
  await hero.getByRole('button', { name: 'Resume workout' }).click();
  const seconds = session.locator('.work-sets .r').first();
  await expect(seconds).toHaveValue('35');
  await expect(session.locator('.work-sets .d').first()).toBeChecked();
  await session.getByRole('button', { name: 'Finish workout' }).click();
  await sheetAction(page, 'Save workout');
  await expect(hero).toContainText('1 completed set');
  await expect(hero.getByRole('button')).toHaveText('View or edit');
  await hero.getByRole('button', { name: 'View or edit' }).click();
  await expect(seconds).toHaveValue('35');
});

test('a saved planned weight yields to comparable history in a new workout', async ({ page }) => {
  await page.addInitScript(() => {
    const name = 'Leg Press';
    const today = (new Date().getDay() + 6) % 7;
    localStorage.setItem('gymCustomWorkouts', JSON.stringify({ Legs: [{ name, target: '8–12', sets: 2, plannedWeight: 100 }] }));
    localStorage.setItem('gymPlanSchedule', JSON.stringify({ [today]: 'Legs' }));
    localStorage.setItem('gymLogs', JSON.stringify({
      '2025-01-01': [{ day: 'Legs', exercises: [{ name, target: '8–12', sets: [{ w: '60', r: '8', done: true }] }] }],
    }));
  });
  await open(page);
  await tab(page, 'plan');
  await page.locator('[data-edit="Legs"]').click();
  await openPlanExercise(page, 'Leg Press');
  await expect(page.getByText('Planned weight')).toHaveCount(0);
  await tab(page, 'today');
  await page.getByRole('button', { name: 'View workout' }).click();
  await expect(page.locator('.work-sets .w').first()).toHaveValue('60');
  await expect(page.locator('.warmup-sets .w').first()).toHaveValue('40');
});

test('compact themes fit on a small screen and a new theme persists', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await open(page);
  await page.locator('.page.active [data-open-settings]').first().click();
  await page.getByRole('button', { name: 'Customize appearance' }).click();
  await expect(page.getByRole('heading', { name: 'Customize appearance' })).toBeFocused();
  const grid = page.locator('.theme-family').first().locator('.theme-grid');
  await expect(grid.getByRole('button', { name: 'Ultra White', exact: true })).toBeVisible();
  const tile = grid.getByRole('button', { name: 'Ember', exact: true });
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  expect(await grid.evaluate(el => el.scrollWidth === el.clientWidth &&
    [...el.querySelectorAll('button')].every(button => button.offsetHeight <= 56))).toBe(true);
  await page.reload();
  await page.locator('#loadingScreen').waitFor({ state: 'detached' });
  await page.locator('.page.active [data-open-settings]').first().click();
  await page.getByRole('button', { name: 'Customize appearance' }).click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
});

test('picker hides Smith leg press and saved strength sets explain rank progress', async ({ page }) => {
  await open(page);
  await createWorkout(page, 'Push', ['Barbell Bench Press']);
  await page.locator('[data-edit="Push"]').click();
  await page.locator('#exSearch').fill('Smith Machine Leg Press');
  await expect(page.locator('#exResults')).toContainText('No matching exercises');
  await page.locator('#exSearch').fill('leg press');
  await expect(page.locator('#exResults [data-movement="leg press"]')).toContainText('Machine');
  await expect(page.locator('#exResults [data-movement="leg press"]')).not.toContainText('Smith');
  await page.goBack();
  await scheduleToday(page, 'Push');
  await page.evaluate(async () => {
    const { ymd } = await import('/js/core/dates.js');
    const { state, saveWeights } = await import('/js/state.js');
    state.weights = [{ date: ymd(), weight: 80 }];
    saveWeights();
  });
  await tab(page, 'today');
  await startTodayWorkout(page);
  await page.locator('.work-sets .w').first().fill('60');
  await page.locator('.work-sets .r').first().fill('8');
  await page.locator('.work-sets .d').first().check();
  await page.locator('#sessionMain').click();
  await sheetAction(page, 'Save workout');
  await expect(page.locator('#toast')).toContainText(/Barbell Bench Press: .+ LP from 60 kg total × 8/);
});

test('cardio machines are searchable by familiar names and save time instead of reps', async ({ page }) => {
  await open(page);
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'New workout' }).click();
  await fillPrompt(page, 'Cardio');
  for (const [alias, name] of [['stairmaster', 'Stair Climber'], ['treadmill incline', 'Incline Treadmill Walk']]) {
    await page.locator('#exSearch').fill(alias);
    await page.locator(`#exResults [data-add="${name}"]`).click();
    const row = await openPlanExercise(page,name);
    await expect(row.locator('[data-field=measurement]')).toHaveText('Seconds');
    await expect(row.locator('[data-field=target]')).toHaveValue('600');
    await closePlanExercise(page);
  }
  await page.goBack();
  await scheduleToday(page, 'Cardio');
  await tab(page, 'today');
  await startTodayWorkout(page);
  await expect(page.locator('.work-sets th').nth(2)).toHaveText('Time (sec)');
  await page.locator('.work-sets .r').first().fill('720');
  await page.locator('.work-sets .d').first().check();
  await page.locator('#sessionMain').click();
  await sheetAction(page, 'Save workout');
  await tab(page, 'stats');
  await page.locator('[data-stats-tab=analytics]').click();
  await page.locator('[data-strength-lift="Stair Climber"]').click();
  await expect(page.locator('.strength-detail')).toContainText('Cardio duration');
  await expect(page.locator('.strength-detail')).toContainText('720 s');
  await expect(page.locator('.strength-detail')).toContainText('4 Training LP');
  await expect(page.locator('.strength-detail')).toContainText('720 s');
});

test('add an exercise to a running routine and resume its original sets and timer', async ({page}) => {
  await open(page);
  await createWorkout(page, 'Bench day', ['Barbell Bench Press']);
  await scheduleToday(page, 'Bench day');
  await tab(page, 'today');
  await startTodayWorkout(page);
  const session = page.locator('#session');
  const first = session.locator('.work-sets tbody tr').first();
  await first.locator('.w').fill('60');
  await first.locator('.r').fill('8');
  await first.locator('.d').click();
  const active = await page.evaluate(() => JSON.parse(localStorage.getItem('gymActive')).startedAt);
  await session.getByRole('button', {name:'Edit plan'}).click();
  await expect(session).toBeHidden();
  await expect(page.locator('#page-plan h1')).toHaveText('Bench day');
  await openPlanExercise(page,'Barbell Bench Press');
  const reps = page.locator('#page-plan [data-field=target]');
  await reps.fill('10–12');
  await reps.press('Tab');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('gymCustomWorkouts'))['Bench day'][0].target)).toBe('10–12 reps');
  await closePlanExercise(page);
  await page.locator('#exSearch').fill('Leg Extension');
  await page.locator('[data-add="Leg Extension"]').click();
  await finishExercisePick(page, 'Leg Extension');
  await expect(page.locator('[data-ex="Leg Extension"]')).toBeVisible();
  await page.locator('#activeBar button').click();
  await expect(session.locator('.ex-card h3')).toHaveText(['Barbell Bench Press', 'Leg Extension']);
  await expect(session.locator('.ex-meta').first()).toContainText('10–12');
  await expect(first.locator('.w')).toHaveValue('60');
  await expect(first.locator('.r')).toHaveValue('8');
  await expect(first.locator('.d')).toBeChecked();
  await expect(session.getByRole('button', {name:'Finish workout'})).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('gymActive')).startedAt)).toBe(active);
});

test('correcting the weight of the same checked set updates the PR and saved workout', async ({page}) => {
  await page.addInitScript(() => {
    localStorage.setItem('gymLogs', JSON.stringify({'2026-01-01':[{day:'Legs', exercises:[
      {name:'Hip Adduction',sets:[{w:'60',r:'8',done:true},{w:'100',r:'8',done:false}]},
    ]}]}));
  });
  await open(page);
  await createWorkout(page, 'Adductors', ['Hip Adduction']);
  await scheduleToday(page, 'Adductors');
  await tab(page, 'today');
  await startTodayWorkout(page);
  const row = page.locator('#session .work-sets tbody tr').first();
  await row.locator('.w').fill('62');
  await row.locator('.r').fill('8');
  await row.locator('.d').click();
  await expect(page.locator('#toast')).toContainText('62 kg');
  await row.locator('.w').fill('65');
  await row.locator('.w').press('Tab');
  await expect(page.locator('#toast')).toContainText('65 kg');
  await expect(row.locator('.d')).toBeChecked();
  await expect(page.locator('#session .work-sets tbody tr').nth(1).locator('.d')).not.toBeChecked();
  await page.getByRole('button', {name:'Finish workout',exact:true}).click();
  await sheetAction(page, 'Save workout');
  const saved = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('gymLogs'))).flat().find(s => s.day === 'Adductors'));
  expect(saved.exercises[0].sets[0]).toEqual({w:'65',r:'8',done:true});
});

test('saved cable wrist flexion can switch from D-handle to straight bar with both sets intact', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('gymLogs', JSON.stringify({'2026-01-01': [{
    day:'Pull', exercises:[{name:'Cable Wrist Flexion', attachment:'handle', sets:[
      {w:'30',r:'10',done:true},{w:'30',r:'12',done:true}
    ]}]
  }]})));
  await open(page);
  await page.evaluate(async () => (await import('/js/ui/session.js')).openSession('Pull','2026-01-01'));
  await expect(page.locator('#session .ex-meta')).toContainText('D-handle');
  await page.getByRole('button',{name:'Edit attachment'}).click();
  await page.getByRole('option',{name:'Straight bar'}).click();
  await expect(page.locator('#session .ex-meta')).toContainText('Straight bar');
  await page.locator('#sessionMain').click();
  await page.getByRole('button',{name:'Save workout',exact:true}).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('gymLogs'))['2026-01-01'][0].exercises[0])).toMatchObject({
    attachment:'bar',sets:[{w:'30',r:'10',done:true},{w:'30',r:'12',done:true}]
  });
});
