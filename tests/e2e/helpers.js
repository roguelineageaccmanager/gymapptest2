import { ATTACHMENTS, attachmentOptions, needsAttachment } from '../../js/domain/attachments.js';
import {exerciseId} from '../../js/domain/exercises.js';
import { CATALOG } from '../../js/domain/catalog.js';
import { equipmentLabel, movementFor, movementVersions, hasExplicitEquipment } from '../../js/domain/movement-groups.js';
import { exerciseFamily, sideLabel } from '../../js/domain/exercise-families.js';
import { test as base, expect, devices } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/**
 * Collects uncaught page errors, console errors and server errors (5xx) so
 * each test can assert there were none.
 */
export function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::|WebSocket connection to 'ws:\/\/127\.0\.0\.1:4174\/realtime/.test(m.text())) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 500) errors.push(`HTTP ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  return errors;
}

const contexts = [];
/** A fresh browser context (a second "phone"), closed automatically after the test. */
export async function newPhone(browser) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  contexts.push(ctx);
  return ctx;
}

/**
 * Test with built-in checks: the default page fails the test on any page or
 * server error, and extra phones are closed afterwards.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = trackErrors(page);
    await use(page);
    expect(errors, 'errors on the page').toEqual([]);
  },
});
test.afterEach(async () => { while (contexts.length) await contexts.pop().close(); });
export { expect };

export async function open(page, path = '/') {
  await page.goto(path);
  await expect(page.locator('#page-today h1')).toHaveText('Today', { timeout: 15000 });
  await page.locator('#loadingScreen').waitFor({ state: 'detached' });
  // Never run against a real project: the config must be empty (offline tests) or local.
  const url = await page.evaluate(() => window.GYM_CLOUD_CONFIG && window.GYM_CLOUD_CONFIG.url);
  if (url) expect(url).toMatch(/^http:\/\/(127\.0\.0\.1|localhost):/);
  const close = page.locator('#installClose');
  if (await close.isVisible()) await close.click();
}

/** Enter through the account gate with an isolated, confirmed test account. */
export async function openSignedIn(page, path = '/') {
  const { makeUser, uniqueName } = await import('../integration/helpers.js');
  const user = await makeUser(uniqueName('fixture'));
  await open(page, path);
  await signIn(page, user, { settings: false });
  return user;
}

export async function tab(page, name) {
  if (name === 'calendar') {
    await tab(page, 'stats');
    const calendar = page.getByRole('tab', {name: 'Calendar', exact: true});
    await calendar.click();
    await expect(calendar).toHaveAttribute('aria-selected', 'true');
    return;
  }
  await page.locator(`.nav-btn[data-page="${name}"]`).click();
  await expect(page.locator(`#page-${name}`)).toHaveClass(/active/);
}

/** Answers the open prompt sheet. */
export async function fillPrompt(page, value) {
  const sheet = page.locator('.sheet-backdrop.open .sheet').last();
  await sheet.locator('input[name=value]').fill(value);
  await sheet.locator('[type=submit]').click();
}

export async function sheetAction(page, label) {
  await page.locator('.sheet-backdrop.open .sheet').last().getByRole('button', { name: label, exact: true }).click();
}
export async function revealAccent(page) {
  if (await page.locator('.accent-options').getAttribute('open') === null) await page.locator('.accent-options > summary').click();
}

/** Open today's workout and explicitly confirm starting its timer. */
export async function startTodayWorkout(page) {
  await page.locator('#startToday').click();
  if (await page.locator('#sessionMain').textContent() === 'Start workout') {
    await page.locator('#sessionMain').click();
    await sheetAction(page, 'Start workout');
  }
}

// Follow equipment/version sheets when selecting from a grouped movement.
export async function finishExercisePick(page,name){
 const family=exerciseFamily(name),entry=CATALOG.find(e=>e.name===name);
 const sheet=()=>page.locator('.sheet-backdrop.open').last();
 const query=await page.locator('#exSearch').inputValue(),group=movementFor(name);
 const chooseEquipment=!group.variants.some(e=>exerciseId(e.name)===exerciseId(query))&&!hasExplicitEquipment(query,entry);
 if(chooseEquipment)await sheet().getByRole('option',{name:equipmentLabel(entry.equipment),exact:true}).click();
 if(chooseEquipment&&movementVersions(group,entry.equipment).length>1)await sheet().getByRole('option',{name:family?.name||name,exact:true}).click();
 if(family?.variants.length>1)await sheet().getByRole('option',{name:new RegExp('^'+sideLabel(family.variants.find(v=>v.name===name)||family.variants[0],family))}).click();
}

export async function createWorkout(page, name, exercises) {
  await tab(page, 'plan');
  await page.getByRole('tab', { name: 'My workouts', exact: true }).click();
  await page.getByRole('button', { name: 'New workout' }).click();
  await fillPrompt(page, name);
  for (const [index, ex] of exercises.entries()) {
    await page.locator('#exSearch').fill(ex);
    await page.locator(`[data-add="${ex}"]`).click();
    const family = exerciseFamily(ex);
    if (family?.variants.length > 1) {
      const variant = family.variants.find(v => v.name === ex) || family.variants[1];
      await page.locator('.sheet-backdrop.open').getByRole('option', {name:new RegExp('^' + sideLabel(variant, family))}).click();
    }
    await expect(page.locator('#page-plan .ex-edit[data-ex]')).toHaveCount(index + 1);
    if (needsAttachment({name:ex})) {
      const row = await openPlanExercise(page, ex);
      await row.locator('[data-choice=attachment]').click();
      const attachment = attachmentOptions(ex).find(value => value !== 'none' && value !== 'liftingstraps');
      // Options carry a hint after the name, so match the name at the start.
      await page.locator('.choice-option').filter({ has: page.locator('.choice-copy > b', { hasText: new RegExp('^' + ATTACHMENTS[attachment].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }) }).click();
      await closePlanExercise(page);
    }
  }
  await page.goBack();
  await expect(page.locator('#exSearch')).toBeHidden();
}

export async function scheduleToday(page, name) {
  await tab(page, 'plan');
  await page.getByRole('tab', { name: 'Schedule', exact: true }).click();
  const dow = await page.evaluate(() => (new Date().getDay() + 6) % 7);
  const day = page.locator(`#page-plan [data-day="${dow}"]`);
  await day.click();
  await page.locator('.sheet-backdrop.open').getByRole('option', { name, exact: true }).click();
  await expect.poll(async () => (await day.getAttribute('aria-label'))?.split(': ').slice(1).join(': ')).toBe(name);
}

export function newUser(prefix = 'u') {
  const tag = randomUUID().replace(/-/g, '').slice(0, 8);
  return { email: `${prefix}-${tag}@example.test`, password: 'test-password-123', username: `${prefix}_${tag}`.slice(0, 20) };
}

export async function signUp(page, user) {
  await page.locator('.page.active [data-open-settings]').first().click();
  await page.locator('[data-auth-mode="signup"]').click();
  const form = page.locator('#authForm');
  await form.locator('[name=email]').fill(user.email);
  await form.locator('[name=password]').fill(user.password);
  await form.locator('[name=username]').fill(user.username);
  await form.locator('[name=consent]').check();
  await form.locator('[type=submit]').click();
  await expect(page.locator('#page-settings h2').first()).toHaveText(user.username, { timeout: 15000 });
  await expect(page.locator('#page-settings [data-account-settings]')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.evaluate(async () => (await import('/js/cloud/sync.js')).account.status), { timeout: 15000 }).toMatch(/Synced/);
}

export async function signIn(page, user, { settings = true } = {}) {
  const form = page.locator('#accountGate #authForm');
  await expect(form).toBeVisible({ timeout: 15000 });
  await form.locator('[name=email]').fill(user.email);
  await form.locator('[name=password]').fill(user.password);
  await form.locator('[type=submit]').click();
  const decision = page.getByRole('button', { name: 'Add to my account', exact: true });
  const nav = page.locator('.nav-btn[data-page="today"]:visible');
  await expect(decision.or(nav).first()).toBeVisible({ timeout: 15000 });
  if (await decision.isVisible()) await decision.click();
  await expect(nav).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.evaluate(async () => (await import(new URL('js/cloud/sync.js', document.baseURI).href)).account.status), { timeout: 15000 }).toMatch(/Synced/);
  if (settings && !await page.locator('#page-settings.active').isVisible()) {
    await page.locator('.page.active [data-open-settings]').first().click();
  }
}

export async function closeSettings(page) {
  await page.goBack();
}

/** Signs in through the UI as a user created with tests/integration/helpers.js makeUser. */
export async function signInAs(page, u) {
  await signIn(page, u, { settings: false });
}

/** Two signed-in browser pages for users who are already friends. */
export async function friendsPair(browser, prefix = 'p') {
  const { makeUser, uniqueName, befriend } = await import('../integration/helpers.js');
  const a = await makeUser(uniqueName(prefix + 'a'));
  const b = await makeUser(uniqueName(prefix + 'b'));
  await befriend(a, b);
  const pa = await (await newPhone(browser)).newPage();
  const pb = await (await newPhone(browser)).newPage();
  const errors = [trackErrors(pa), trackErrors(pb)];
  await open(pa); await signInAs(pa, a);
  await open(pb); await signInAs(pb, b);
  return { a, b, pa, pb, errors };
}

/** Opens the dedicated account screen; repeated calls keep the current screen. */
export async function openAccountSettings(page) {
  if(await page.locator('[data-account-page]').isVisible())return;
  await page.locator('[data-account-settings]').click();
  await expect(page.locator('[data-account-page]')).toBeVisible();
}

export async function openPlanExercise(page, name) {
  await page.locator(`[data-ex=${JSON.stringify(name)}] [data-open-exercise]`).click();
  const editor = page.locator('.plan-exercise-detail');
  await expect(editor).toHaveAttribute('data-ex',name);
  return editor;
}

export async function closePlanExercise(page) {
  await page.locator('[data-close-exercise]').click();
  await expect(page.locator('.plan-exercise-detail')).toHaveCount(0);
}
