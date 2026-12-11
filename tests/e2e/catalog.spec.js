import { exerciseFamily, sideLabel } from '../../js/domain/exercise-families.js';
import { test, expect, openSignedIn, tab, fillPrompt, openPlanExercise, closePlanExercise } from './helpers.js';

test('catalogue variants save and reopen with two working sets per side and separate warm-ups', async ({ page }) => {
  await openSignedIn(page);
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'New workout', exact: true }).click();
  const nameField = page.getByRole('textbox', {name:'Name', exact:true});
  await nameField.fill('catalogue test');
  await expect(nameField).toHaveValue('Catalogue test');
  await page.getByRole('button', {name:'Create', exact:true}).click();
  const names = ['Single-Arm Cable Lateral Raises', 'Single-Arm Tricep Pushdowns', 'Plate-Loaded Row', 'Plate-Loaded Low Row', 'Plate-Loaded Pulldown', 'JM Press'];
  for (const name of names) {
    await page.locator('#exSearch').fill(name);
    await page.locator(`[data-add="${name}"]`).click();
    const family = exerciseFamily(name);
    if (family?.variants.length > 1) await page.locator('.sheet-backdrop.open').getByRole('option', { name: new RegExp('^' + sideLabel(family.variants.find(v => v.name === name), family)) }).click();
    await expect(page.locator(`[data-ex="${name}"] [data-open-exercise]`)).toContainText(/2 sets(?:\/side)? · /);
  }
  const lateral = page.locator('[data-ex="Single-Arm Cable Lateral Raises"]');
  await openPlanExercise(page,'Single-Arm Cable Lateral Raises');
  await lateral.locator('[data-field="warmup"]').check();
  await expect(lateral.locator('.warmup-count output')).toHaveText('1');
  await expect(lateral.locator('.ex-edit-fields .stepper output')).toHaveText('2');
  await closePlanExercise(page);
  await page.locator('#exSearch').fill('plate loaded');
  await page.locator('#exEquipment').click();
  await page.getByRole('option', { name: 'Plate-loaded machine', exact: true }).click();
  await expect(page.locator('#exResults [data-add]')).toHaveCount(30);
  await expect(page.locator('[data-exercise-details], .exercise-instructions')).toHaveCount(0);
  await page.goBack();
  await page.reload();
  await page.locator('#loadingScreen').waitFor({ state: 'detached' });
  await tab(page, 'plan');
  await page.locator('[data-edit="Catalogue test"]').click();
  await expect(page.locator('.ex-edit')).toHaveCount(names.length);
  for (const name of names) await expect(page.locator(`[data-ex="${name}"] [data-open-exercise]`)).toContainText(/2 sets(?:\/side)? · /);
  await openPlanExercise(page,'Single-Arm Cable Lateral Raises');
  await expect(lateral.locator('.warmup-count output')).toHaveText('1');
});


test('large catalogue searches specialised movements, aliases and neck metadata', async ({ page }) => {
  await openSignedIn(page);
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'New workout', exact: true }).click();
  await fillPrompt(page, 'Expanded library');
  const names = ['Alternating Cable Shoulder Press', '90/90 Hamstring', 'One-Arm Kettlebell Clean and Jerk', 'Neck-SMR', 'Kettlebell Halo with Overhead Extension'];
  for (const name of names) {
    await page.locator('#exSearch').fill(name);
    await page.locator(`[data-add="${name}"]`).click();
    const family = exerciseFamily(name);
    if (family?.variants.length > 1) await page.locator('.sheet-backdrop.open').getByRole('option', { name: new RegExp('^' + sideLabel(family.variants.find(v => v.name === name), family)) }).click();
    await expect(page.locator(`[data-ex="${name}"] [data-open-exercise]`)).toContainText(/2 sets(?:\/side)? · /);
  }
  await openPlanExercise(page,'Alternating Cable Shoulder Press');
  await expect(page.locator('[data-choice=variant]')).toContainText('One arm');
  await closePlanExercise(page);
  await page.locator('#exSearch').fill('Bosu Ball Cable Crunch With Side Bends');
  await expect(page.locator('[data-add="Balance Trainer Cable Crunch With Side Bends"]')).toBeVisible();
  await page.locator('#exSearch').fill('Kettlebell Halo with Overhead Extension');
  await expect(page.locator('[data-exercise-details], .exercise-instructions')).toHaveCount(0);
  await page.goBack();
  await page.locator('[data-edit="Expanded library"]').click();
  await expect(page.locator('.ex-edit')).toHaveCount(5);
});

test('new split setups are selectable with the correct working sets and rep targets', async ({ page }) => {
  await openSignedIn(page);
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'New workout', exact: true }).click();
  await fillPrompt(page, 'Split setup test');
  const search = page.locator('#exSearch');
  await search.fill('Plate-Loaded Wide Row');
  await page.locator('[data-add="Plate-Loaded Wide Row"]').click();
  await expect(page.locator('[data-ex="Plate-Loaded Wide Row"]')).toContainText('2 sets');
  await search.fill('Stack Calf Raise');
  await page.locator('[data-add="Stack Calf Raise"]').click();
  await expect(page.locator('[data-ex="Stack Calf Raise"]')).toContainText('2 sets');
  await search.fill('Side-Lying Dumbbell External Rotation on a Bench');
  await page.locator('[data-add="Side-Lying Dumbbell External Rotation"]').click();
  const rotation = page.locator('[data-ex="Side-Lying Dumbbell External Rotation"]');
  await expect(rotation).toContainText('2 sets/side · 12–20');
  await page.reload();
  await page.locator('#loadingScreen').waitFor({ state: 'detached' });
  await tab(page, 'plan');
  await page.locator('[data-edit="Split setup test"]').click();
  await expect(rotation).toContainText('2 sets/side · 12–20');
});


test('version choices support keyboard selection, cancellation and focus without descriptions',async({page})=>{
  await openSignedIn(page);await tab(page,'plan');
  await page.getByRole('button',{name:'New workout',exact:true}).click();await fillPrompt(page,'Keyboard library');
  await page.locator('#exSearch').fill('Plate-Loaded Low Row');
  const pick=page.locator('[data-add="Plate-Loaded Low Row"]');
  await pick.focus();await page.keyboard.press('Enter');
  await expect(page.locator('.sheet-backdrop.open [role=option]')).toHaveCount(2);
  await page.evaluate(() => {
    const back = history.back;
    history.back = () => {
      history.back = back;
      window.addEventListener('test:resume-history', () => back.call(history), { once: true });
    };
  });
  await page.keyboard.press('Escape');await expect(pick).toBeFocused();
  await page.keyboard.press('Enter');const both=page.getByRole('option',{name:'Both arms',exact:true});await expect(both).toBeFocused();
  await page.evaluate(() => new Promise(resolve => {
    window.addEventListener('popstate', resolve, { once: true });
    window.dispatchEvent(new Event('test:resume-history'));
  }));
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-ex="Plate-Loaded Low Row"]')).toHaveCount(1);
  await expect(page.locator('[data-exercise-details], .exercise-instructions')).toHaveCount(0);
});

test('browse further into the library and reset the page when searching', async ({page}) => {
  await openSignedIn(page);
  await tab(page, 'plan');
  await page.getByRole('button', {name:'New workout', exact:true}).click();
  await fillPrompt(page, 'Browse library');
  const rows = page.locator('#exResults .catalog-pick button');
  const initial = await rows.count();
  await page.locator('[data-library-more]').click();
  await expect(rows.nth(initial)).toBeFocused();
  await page.locator('#exSearch').fill('dead hang');
  await expect(page.locator('[data-library-more]')).toHaveCount(0);
  await page.locator('#exSearch').fill('');
  await expect(rows).toHaveCount(initial);
});

test('incomplete cable routines link to Plan before the timer starts', async ({page})=>{
  await openSignedIn(page);
  await page.evaluate(async()=>{
    const {state}=await import('/js/state.js');
    state.workouts.Pull=[{name:'Cable Wrist Extension',sets:2,target:'8–12'}];
    const {openSession}=await import('/js/ui/session.js');
    openSession('Pull');
  });
  await page.locator('#sessionMain').click();
  const dialog=page.getByRole('dialog',{name:'Choose attachments'});
  await expect(dialog).toContainText('Cable Wrist Extension');
  await dialog.getByRole('button',{name:/Pull/}).click();
  await expect(page.locator('#page-plan [data-open-exercise]').first()).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('gymActive')))).toBeFalsy();
});
