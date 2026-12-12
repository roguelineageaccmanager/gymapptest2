import { test,expect,open,tab,fillPrompt,scheduleToday,startTodayWorkout,sheetAction, openPlanExercise, closePlanExercise, prepareOfflineAccount } from './helpers.js';
test.beforeEach(async({page})=>{await prepareOfflineAccount(page);});
const option=(page,name)=>page.locator('.sheet-backdrop.open').last().getByRole('option',{name,exact:true});
async function setup(page){await open(page);await tab(page,'plan');await page.getByRole('button',{name:'New workout',exact:true}).click();await fillPrompt(page,'Equipment test');}
test('Lower Back Machine selects the existing seated machine and retains its saved name', async ({page}) => {
  await setup(page);
  await page.locator('#exSearch').fill('Lower Back Machine');
  const result = page.locator('[data-add="Seated Lumbar Extension Machine"]');
  await expect(result.locator('b')).toHaveText('Lower Back Machine');
  await result.click();
  const row = page.locator('[data-ex="Seated Lumbar Extension Machine"]');
  await expect(row.locator('.plan-exercise-open b')).toHaveText('Lower Back Machine');
  await expect(result).toContainText('Added');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('gymCustomWorkouts'))['Equipment test']);
  expect(saved.map(exercise => exercise.name)).toEqual(['Seated Lumbar Extension Machine']);
});
async function lateral(page) {
 await page.locator('#exSearch').fill('Single-Arm Cable Lateral Raise');
 const result = page.locator('#exResults [data-add="Single-Arm Cable Lateral Raises"]');
 await expect(result).toHaveCount(1);
 await result.click();
 await expect(page.locator('[data-ex="Single-Arm Cable Lateral Raises"]')).toBeVisible();
}
test('choose a movement, cable, one arm and cuff; switch equipment without touching old logs',async({page})=>{
 await setup(page);await lateral(page);
 let row=await openPlanExercise(page,'Single-Arm Cable Lateral Raises');
 await row.locator('[data-choice=attachment]').click();await page.getByRole('option',{name:/^Wrist cuff One cuff on the working arm$/}).click();
 await expect(row.locator('[data-choice=attachment]')).toHaveText('Wrist cuff');
 await row.locator('[data-field=note]').fill('Pulley low');await row.locator('[data-field=note]').press('Tab');
 await row.locator('[data-field=warmup]').check();
 await closePlanExercise(page);await page.goBack();await scheduleToday(page,'Equipment test');await tab(page,'today');await startTodayWorkout(page);
 const card=page.locator('#session .ex-card');await expect(card.locator('.ex-meta')).toContainText('Wrist cuff');
 for(let i=0;i<2;i++){await card.locator('.work-sets .set-row .w').nth(i).fill('10');await card.locator('.work-sets .set-row .r').nth(i).fill('8');await card.locator('.work-sets .set-row .check').nth(i).click();}
 await page.getByRole('button',{name:'Finish workout',exact:true}).click();await sheetAction(page,'Save workout');
 const logs=await page.evaluate(()=>localStorage.getItem('gymLogs'));
 expect(Object.values(JSON.parse(logs))[0][0].exercises[0]).toMatchObject({name:'Single-Arm Cable Lateral Raises',attachment:'cuff',unilateral:true});
 await tab(page,'plan');await page.getByRole('tab', { name: 'My workouts', exact: true }).click();await page.locator('[data-edit="Equipment test"]').click();
 await openPlanExercise(page,'Single-Arm Cable Lateral Raises');
 await row.locator('[data-choice=exercise-equipment]').click();await option(page,'Dumbbell').click();await option(page,'Dumbbell Lateral Raise').click();await option(page,'Both arms').click();
 row=page.locator('[data-ex="Dumbbell Lateral Raise"]');
 await expect(row.locator('[data-choice=attachment]')).toHaveCount(0);await expect(row.locator('.ex-edit-fields output')).toHaveText('2');await expect(row.locator('.warmup-count output')).toHaveText('1');
 await expect(row.locator('[data-field=note]')).toHaveValue('Pulley low');
 expect(await page.evaluate(()=>localStorage.getItem('gymLogs'))).toBe(logs);
 await page.reload();await page.locator('#loadingScreen').waitFor({state:'detached'});await tab(page,'plan');await page.locator('[data-edit="Equipment test"]').click();await expect(row).toBeVisible();
});
test('cancelling setup leaves the routine intact and plate-loaded row versions stay distinct',async({page})=>{
 await setup(page);const before=await page.evaluate(()=>localStorage.getItem('gymCustomWorkouts'));
 await page.locator('#exSearch').fill('Cable Lateral Raise');
 await page.locator('#exResults [data-add="Cable Lateral Raise"]').click();
 await expect(page.getByRole('option',{name:/^One arm/})).toBeVisible();
 await page.keyboard.press('Escape');expect(await page.evaluate(()=>localStorage.getItem('gymCustomWorkouts'))).toBe(before);
 await page.locator('#exSearch').fill('row');await page.locator('#exResults [data-add]').filter({has:page.locator('b',{hasText:/^Row$/})}).click();
 const versions = page.locator('.sheet-backdrop.open [role=option]');
 for (const name of ['Plate-Loaded Row','Plate-Loaded Low Row','Machine High Row']) {
   await expect(versions.getByText(name, {exact:true})).toBeVisible();
 }
 await versions.getByText('Plate-Loaded Low Row', {exact:true}).click();await option(page,'Both arms').click();await expect(page.locator('[data-ex="Plate-Loaded Low Row"]')).toBeVisible();
});

test('cable wrist extensions can save and clear their attachment', async ({ page }) => {
  await setup(page);
  await page.locator('#exSearch').fill('Cable Wrist Extension');
  await page.locator('[data-add="Cable Wrist Extension"]').click();
  await openPlanExercise(page,'Cable Wrist Extension');
  const attachment = page.locator('[data-ex="Cable Wrist Extension"] [data-choice=attachment]');
  await expect(attachment).toHaveText('Choose…');
  await attachment.click();
  await option(page, 'Straight bar').click();
  await expect(attachment).toHaveText('Straight bar');
  await page.reload();
  await page.locator('#loadingScreen').waitFor({ state: 'detached' });
  await tab(page, 'plan');
  await page.locator('[data-edit="Equipment test"]').click();
  await openPlanExercise(page,'Cable Wrist Extension');
  await expect(attachment).toHaveText('Straight bar');
  await attachment.click();
  await option(page, 'None').click();
  await expect(attachment).toHaveText('None');
});

test.describe('offline attachment setup',()=>{
 test.use({serviceWorkers:'allow'});
 test('cuff choice and explicit removal survive a real offline reload',async({page,context})=>{
  await setup(page);await lateral(page);
  const row=await openPlanExercise(page,'Single-Arm Cable Lateral Raises');
  await row.locator('[data-choice=attachment]').click();await page.getByRole('option',{name:/^Wrist cuff One cuff on the working arm$/}).click();
  await page.evaluate(async()=>{await navigator.serviceWorker.register((await import('./js/core/dom.js')).scriptURL('sw.js'),{scope:'./'});await navigator.serviceWorker.ready;});
  await page.reload();await page.waitForFunction(()=>!!navigator.serviceWorker.controller);await page.locator('#loadingScreen').waitFor({state:'detached'});
  await context.setOffline(true);await page.reload();await page.locator('#loadingScreen').waitFor({state:'detached'});
  await tab(page,'plan');await page.locator('[data-edit="Equipment test"]').click();
  await openPlanExercise(page,'Single-Arm Cable Lateral Raises');
  await expect(row.locator('[data-choice=attachment]')).toHaveText('Wrist cuff');
  await row.locator('[data-choice=attachment]').click();await page.getByRole('option',{name:/^Upper-arm cuff One cuff on the working arm$/}).click();
  await page.reload();await page.locator('#loadingScreen').waitFor({state:'detached'});await tab(page,'plan');await page.locator('[data-edit="Equipment test"]').click();
  await openPlanExercise(page,'Single-Arm Cable Lateral Raises');
  await expect(row.locator('[data-choice=attachment]')).toHaveText('Upper-arm cuff');
  await row.locator('[data-choice=attachment]').click();await option(page,'None').click();
  await expect(row.locator('[data-choice=attachment]')).toHaveText('None');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('gymCustomWorkouts'))['Equipment test'][0].attachment)).toBe('none');
  await context.setOffline(false);
 });
});

test('setup controls align on a narrow phone and Smith machine is named as equipment',async({page})=>{
 await page.setViewportSize({width:320,height:800});await setup(page);await lateral(page);
 const boxes = (detail, selectors) => detail.evaluate((element, locators) =>
  locators.map(selector => element.querySelector(selector).getBoundingClientRect().toJSON()), selectors);
 const row=await openPlanExercise(page,'Single-Arm Cable Lateral Raises');
 const [equipment, attachment, tracking, warmup] = await boxes(row, [
  '[data-choice=exercise-equipment]', '[data-choice=attachment]', '[data-choice=variant]', '.warmup-toggle',
 ]);
 expect(Math.abs(equipment.y-attachment.y)).toBeLessThanOrEqual(1);expect(Math.abs(equipment.width-attachment.width)).toBeLessThanOrEqual(1);
 expect(tracking.y).toBeGreaterThan(equipment.y+equipment.height);
 // Warm-up sits on its own line under Version, lined up with it.
 expect(warmup.y).toBeGreaterThanOrEqual(tracking.y+tracking.height);expect(Math.abs(warmup.x-tracking.x)).toBeLessThanOrEqual(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await closePlanExercise(page);
 await page.locator('#exSearch').fill('smith machine shoulder press');
 const smith=page.locator('#exResults [data-add="Smith Machine Shoulder Press"]');await expect(smith.locator('b')).toHaveText('Smith Machine Shoulder Press');
 await smith.click();
 const smithSide = page.getByRole('option',{name:/^Both arms/});
 if (await smithSide.isVisible()) await smithSide.click();
 const press=await openPlanExercise(page,'Smith Machine Shoulder Press');
 await expect(page.locator('#page-plan h1')).toHaveText('Smith Machine Shoulder Press');await expect(press.locator('[data-choice=exercise-equipment]')).toHaveText('Smith machine');
 await expect(press.locator('[data-choice=attachment]')).toHaveCount(0);
 const [smithEquipment, smithWarmup] = await boxes(press, ['[data-choice=exercise-equipment]', '.warmup-toggle']);
 expect(Math.abs(smithEquipment.y-smithWarmup.y)).toBeLessThanOrEqual(1);expect(smithWarmup.x).toBeGreaterThan(smithEquipment.x);
});

test('single-leg calf presses save with two sets per leg; removal confirms, cancels and preserves history',async({page})=>{
 await setup(page);const history=await page.evaluate(()=>localStorage.getItem('gymLogs'));
 await page.locator('#exSearch').fill('Leg Press Calf Raise');await page.locator('[data-add="Leg Press Calf Raise"]').click();await page.getByRole('option',{name:/^One leg/}).click();
 await openPlanExercise(page,'Single-Leg Leg Press Calf Raise');
 const row=page.locator('[data-ex="Single-Leg Leg Press Calf Raise"]');await expect(row.locator('.ex-edit-fields output')).toHaveText('2');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('gymCustomWorkouts'))['Equipment test'][0])).toMatchObject({sets:4,unilateral:true});
 await row.locator('[data-remove]').click();await expect(page.locator('.confirmation-sheet')).toContainText('Remove exercise?');await sheetAction(page,'Keep exercise');await expect(row).toBeVisible();
 await row.locator('[data-remove]').click();await sheetAction(page,'Remove');await expect(row).toHaveCount(0);await page.locator('#toast .toast-action').click();await expect(row).toBeVisible();
 expect(await page.evaluate(()=>localStorage.getItem('gymLogs'))).toBe(history);
 await page.reload();await page.locator('#loadingScreen').waitFor({state:'detached'});await tab(page,'plan');await page.locator('[data-edit="Equipment test"]').click();await expect(row).toBeVisible();
});
