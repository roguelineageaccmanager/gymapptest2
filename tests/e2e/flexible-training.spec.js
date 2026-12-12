// Flexible training: "Can I do the workout I want today and trust what the app suggests next time?"
//
// No account or database is used: a synthetic signed-in session, a fixed clock (week of Monday
// 7 December 2026, Vienna) and every request that is not a static app file is blocked.
// The test marked @repro states behaviour the app does not have yet (starting an empty workout).
// It is skipped unless FLEX_REPRO=1.
import { test, expect, open, tab, sheetAction } from './helpers.js';

const UID = '00000000-0000-4000-8000-00000000000c';
const MON = '2026-12-07', WED = '2026-12-09', THU = '2026-12-10', FRI = '2026-12-11', SAT = '2026-12-12';
const at = (date, time = '17:00') => new Date(`${date}T${time}:00+01:00`);
const move = (name, cat) => ({ name, cat, sets: 2, target: '8', rest: 90, note: '' });
const WORKOUTS = {
  Push: [move('Barbell Bench Press', 'chest'), move('Dips', 'triceps')],
  Pull: [move('Barbell Row', 'back')],
  Legs: [move('Leg Press', 'quads')],
  Arms: [move('Preacher Curl', 'biceps')],
};
const FIXED = { 0: 'Push', 1: null, 2: 'Pull', 3: null, 4: 'Legs', 5: null, 6: null };
const NO_PLAN = { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
const logged = (date, day, w = '60') => ({ [date]: [{
  id: `${day.toLowerCase()}-${date}`, day, duration: 1800, time: `${date}T17:30:00.000Z`, performedAt: `${date}T17:00:00.000Z`,
  exercises: WORKOUTS[day].map(({ name, target }) => ({ name, note: '', target, sets: [{ w, r: '8', done: true }, { w, r: '7', done: true }] })),
}] });
const rotation = cycle => ({ settings: { rotation: { on: true, cycle, start: '2026-12-01' } } });

test.use({ timezoneId: 'Europe/Vienna', viewport: { width: 375, height: 740 } });

let escaped;
test.beforeEach(async ({ page }) => {
  escaped = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const local = url.hostname === '127.0.0.1';
    if (local && !/^\/(rest|auth|functions|storage|realtime)\//.test(url.pathname) || ['data:', 'blob:'].includes(url.protocol)) return route.fallback();
    if (!local) escaped.push(url.origin);
    return route.abort('internetdisconnected');
  });
  // The last matching route wins: the app never receives the real project's address.
  await page.route('**/cloud-config.js', route => route.fulfill({
    contentType: 'text/javascript', body: 'window.GYM_CLOUD_CONFIG={url:location.origin,anonKey:"mock"};',
  }));
});
test.afterEach(() => { expect(escaped, 'blocked requests to other hosts').toEqual([]); });

async function begin(page, { now, workouts = WORKOUTS, schedule = NO_PLAN, logs = {}, settings = {} }) {
  await page.clock.install({ time: now });
  await page.addInitScript(({ uid, values }) => {
    if (localStorage.getItem('flexSeeded')) return;
    localStorage.setItem('flexSeeded', '1');
    const payload = btoa(JSON.stringify({ sub: uid, exp: 4102444800 })).replace(/=+$/, '');
    localStorage.setItem('sb-127-auth-token', JSON.stringify({
      access_token: `e30.${payload}.x`, refresh_token: 'synthetic', token_type: 'bearer', expires_in: 999999999, expires_at: 4102444800,
      user: { id: uid, aud: 'authenticated', role: 'authenticated', email: 'agent-c@example.test', user_metadata: {}, app_metadata: {} },
    }));
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, JSON.stringify(value));
  }, { uid: UID, values: {
    gymSyncState: { accountId: UID }, gymCustomWorkouts: workouts, gymPlanSchedule: schedule, gymLogs: logs, gymSettings: settings,
  } });
  await open(page);
  await expect(page.locator('.nav-btn[data-page=today]')).toBeVisible();
}

const KEYS = { logs: 'gymLogs', schedule: 'gymPlanSchedule', workouts: 'gymCustomWorkouts', settings: 'gymSettings', active: 'gymActive', drafts: 'gymDrafts' };
const stored = page => page.evaluate(keys => Object.fromEntries(Object.entries(keys).map(([k, key]) => [k, JSON.parse(localStorage.getItem(key) || 'null')])), KEYS);
const names = (data, date) => (data.logs?.[date] || []).map(session => session.day);

/** Counts what a person does: taps and filled fields separately. */
function person() {
  const count = { taps: 0, fields: 0 };
  return {
    count,
    async tap(locator) { await locator.click(); count.taps++; },
    async type(locator, value) { await locator.fill(value); count.fields++; },
  };
}
const button = (page, name) => page.getByRole('button', { name, exact: true });
const sheet = page => page.locator('.sheet-backdrop.open:not(.closing) .sheet').last();
const inSheet = (page, name) => sheet(page).getByRole('button', { name, exact: true });
const option = (page, name) => page.locator('.sheet-backdrop.open:not(.closing) .choice-option')
  .filter({ has: page.locator('.choice-copy > b', { hasText: new RegExp(`^${name}$`) }) });
const main = page => page.locator('#sessionMain');
/** Today's own buttons, whatever card they are on; the streak and settings buttons are not a way to train. */
const todayAction = (page, text) => page.locator('#page-today button:not([data-open-streak], [data-open-settings])').filter({ hasText: text });

/** "Start workout?" is asked on every start. */
async function confirmStart(page, me) {
  await me.tap(inSheet(page, 'Start workout'));
  await expect(main(page)).toHaveText('Finish workout');
}
/** The large Start button for the workout Today proposes. */
async function startSuggested(page, me = person()) {
  await me.tap(page.locator('[data-start-now]'));
  await confirmStart(page, me);
}
/** Rest day: choose any saved workout. */
async function trainAnyway(page, name, me = person()) {
  await me.tap(button(page, 'Train anyway'));
  await me.tap(option(page, name));
  await expect(page.locator('#sessionTitle')).toHaveText(name);
  await me.tap(main(page));
  await confirmStart(page, me);
}
/** Plan: put a workout (or a rest day) on one weekday of this week only. Ends on Today. */
async function planThisWeek(page, weekday, name, me = person()) {
  await me.tap(page.locator('.nav-btn[data-page=plan]'));
  const schedule = page.getByRole('tab', { name: 'Schedule', exact: true });
  if (await schedule.getAttribute('aria-selected') !== 'true') await me.tap(schedule);
  await me.tap(page.locator(`#page-plan [data-day="${weekday}"]`));
  await me.tap(page.locator('[data-schedule-pick]'));
  await me.tap(option(page, name));
  await me.tap(inSheet(page, 'Save schedule'));
  await me.tap(page.locator('.nav-btn[data-page=today]'));
}
async function checkFirstSet(page, me = person(), w = '50', r = '8') {
  const row = page.locator('#session .work-sets .set-row').first();
  if (await row.locator('.w').inputValue() !== w) await me.type(row.locator('.w'), w);
  if (await row.locator('.r').inputValue() !== r) await me.type(row.locator('.r'), r);
  await me.tap(row.locator('.check'));
  await expect(row.locator('.d')).toBeChecked();
}
async function finish(page) {
  await main(page).click();
  await sheetAction(page, 'Save workout');
  await expect(page.locator('#session')).toBeHidden();
}
async function discard(page) {
  await page.locator('#sessionCancel').click();
  await inSheet(page, 'Cancel workout').click();
  await expect(page.locator('#session')).toBeHidden();
}
async function reload(page) {
  await page.reload();
  await page.locator('#loadingScreen').waitFor({ state: 'detached' });
  await expect(page.locator('#page-today h1')).toHaveText('Today');
  await expect(page.locator('html')).not.toHaveAttribute('data-account-required');
}
const rowName = locator => locator.locator('.up-name').evaluate(el => el.firstChild.textContent.trim());
/** The first workout in "Coming up", as shown. */
async function shownNext(page) {
  const row = page.locator('#page-today .up-row[data-preview]').first();
  return await row.count() ? { date: await row.getAttribute('data-preview'), name: await rowName(row) } : null;
}
async function shownOn(page, date) {
  const row = page.locator(`#page-today .up-row[data-preview="${date}"]`);
  return await row.count() ? rowName(row) : 'Rest';
}
/** One line per scenario for the result table. */
const report = (scenario, facts) => console.log('FLEX ' + JSON.stringify({ scenario, ...facts }));
const repro = () => test.skip(!process.env.FLEX_REPRO, 'not in the app yet: run with FLEX_REPRO=1');

// ---------- Monday Push, missed Wednesday Pull, Friday shows Legs ----------

const missedPull = { now: at(FRI), schedule: FIXED, logs: logged(MON, 'Push') };

test('control: training the scheduled Legs on Friday leaves the plan alone', async ({ page }) => {
  await begin(page, missedPull);
  const before = await stored(page);
  await expect(page.locator('.hero-title')).toHaveText('Legs');
  const predicted = await shownNext(page);
  await startSuggested(page);
  await checkFirstSet(page);
  await finish(page);
  await reload(page);
  const after = await stored(page);
  expect(names(after, FRI)).toEqual(['Legs']);
  expect(names(after, WED)).toEqual([]);
  expect(after.logs[MON]).toEqual(before.logs[MON]);
  expect(after.schedule).toEqual(before.schedule);
  expect(predicted).toEqual({ date: '2026-12-14', name: 'Push' });
  expect(await shownNext(page)).toEqual(predicted);
  report('Friday, weekdays, control', { started: 'Legs', logged: 'Legs on Fri', next: 'Push Mon' });
});

test('missed Pull on Friday by planning it for this week only', async ({ page }) => {
  await begin(page, missedPull);
  const before = await stored(page);
  await planThisWeek(page, 4, 'Pull');
  await expect(page.locator('.hero-title')).toHaveText('Pull');
  await startSuggested(page);
  await checkFirstSet(page);
  await finish(page);
  await reload(page);
  const after = await stored(page);
  expect(names(after, FRI)).toEqual(['Pull']);
  expect(names(after, WED)).toEqual([]);
  expect(after.logs[MON]).toEqual(before.logs[MON]);
  expect(after.workouts).toEqual(before.workouts);
  // The weekday plan underneath is the one saved before.
  expect(after.settings.weekPlan.fixed).toEqual(FIXED);
  expect(await shownNext(page)).toEqual({ date: '2026-12-14', name: 'Push' });
  // Once the new week starts, Friday is Legs again.
  await page.clock.setSystemTime(at('2026-12-14', '09:00'));
  await reload(page);
  await expect(page.locator('.hero-title')).toHaveText('Push');
  expect(await shownOn(page, '2026-12-18')).toBe('Legs');
  report('Friday, weekdays, planned for this week', { started: 'Pull', logged: 'Pull on Fri', next: 'Push Mon' });
});

test('a one-week change stays out of next week in Coming up', async ({ page }) => {
  // Friday's row in next week is within the seven days Today lists.
  await begin(page, missedPull);
  expect(await shownOn(page, '2026-12-18')).toBe('Legs');
  await planThisWeek(page, 4, 'Pull');
  await expect(page.locator('.hero-title')).toHaveText('Pull');
  expect(await shownOn(page, '2026-12-18'), 'next Friday in Coming up').toBe('Legs');
  await page.locator('#page-today .up-row[data-preview="2026-12-18"]').click();
  await expect(page.locator('#sessionTitle')).toHaveText('Legs');
  await page.locator('#sessionBack').click();
  await expect(page.locator('#session')).toBeHidden();
  await tab(page, 'calendar');
  await expect(page.locator('[data-calendar-panel] [data-day="2026-12-11"]')).toContainText('Pull');
  await expect(page.locator('[data-calendar-panel] [data-day="2026-12-18"]')).toContainText('Legs');
});

for (const [mode, wanted, seed] of [['weekdays', 'Pull', () => missedPull], ['rotation', 'Legs', () => rotationMissed]]) {
  test(`Today lets me start ${wanted} instead of the suggested workout (${mode})`, async ({ page }) => {
    await begin(page, seed());
    const before = await stored(page);
    // Any wording is fine, as long as Today offers a workout other than the suggested one.
    const other = todayAction(page, /train anyway|other workout|different|another|choose|change workout|switch/i);
    await expect(other.first(), 'a way to choose another workout on Today').toBeVisible();
    await other.first().click();
    await option(page, wanted).click();
    await expect(page.locator('#sessionTitle')).toHaveText(wanted);
    if (!await inSheet(page, 'Start workout').isVisible()) await main(page).click();
    await confirmStart(page, person());
    await checkFirstSet(page);
    await finish(page);
    await reload(page);
    const after = await stored(page);
    expect(names(after, FRI)).toEqual([wanted]);
    expect(names(after, WED)).toEqual([]);
    // The saved plan: the weekday schedule, or the rotation order.
    if (mode === 'weekdays') expect(after.schedule).toEqual(before.schedule);
    else expect(after.settings.rotation).toEqual(before.settings.rotation);
  });
}

test('tapping missed Wednesday records Wednesday and shows that date first', async ({ page }) => {
  await begin(page, missedPull);
  await page.locator(`[data-week-day="${WED}"]`).click();
  await inSheet(page, 'Log Pull').click();
  await expect(page.locator('#sessionDate')).toContainText('9 Dec');
  await expect(main(page)).toHaveText('Save workout');
  await checkFirstSet(page);
  await finish(page);
  await reload(page);
  const after = await stored(page);
  expect(names(after, WED)).toEqual(['Pull']);
  expect(names(after, FRI)).toEqual([]);
  await expect(page.locator('.hero-title')).toHaveText('Legs');
  report('Friday, tap missed Wednesday', { started: 'Pull, back-dated', logged: 'Pull on Wed', next: 'Legs today' });
});

// ---------- 1. No schedule ----------

test('saved workouts without a schedule: pick any one and the plan stays empty', async ({ page }) => {
  await begin(page, { now: at(FRI) });
  await trainAnyway(page, 'Legs');
  await checkFirstSet(page);
  await finish(page);
  await reload(page);
  const after = await stored(page);
  expect(names(after, FRI)).toEqual(['Legs']);
  expect(after.schedule).toEqual(NO_PLAN);
  expect(after.settings.weekPlan?.on ?? false).toBe(false);
  expect(await shownNext(page)).toBeNull();
  report('No schedule, saved workouts', { started: 'Legs', logged: 'Legs on Fri', next: 'nothing' });
});

test('@repro nothing saved: start empty without setting up a plan', async ({ page }) => {
  repro();
  await begin(page, { now: at(FRI), workouts: {} });
  await expect(page.locator('#page-today .hero-card')).toBeVisible();
  const empty = todayAction(page, /empty|quick|without a plan|start (a )?workout|train/i);
  await expect(empty.first(), 'a way to start without a plan').toBeVisible();
  await empty.first().click();
  await expect(page.locator('#session')).toBeVisible();
});

// ---------- 2. Rest day: repeat the previous workout ----------

test('repeating Thursday\'s workout on a rest day starts clean and keeps the original', async ({ page }) => {
  await begin(page, { now: at(FRI), schedule: { ...NO_PLAN, 0: 'Push', 3: 'Push' }, logs: logged(THU, 'Push') });
  const before = await stored(page);
  await trainAnyway(page, 'Push');
  await expect(page.locator('#session .d:checked')).toHaveCount(0);
  const { active } = await stored(page);
  expect(active.date).toBe(FRI);
  expect(active.key).not.toContain(before.logs[THU][0].id);
  // Another version of the first exercise, for this session only.
  await page.locator('#session [data-session-setup]').first().click();
  await sheet(page).locator('.setup-version label').filter({ has: page.locator('input[value="Flat Dumbbell Bench Press"]') }).click();
  await expect(sheet(page).locator('[name=routine]')).not.toBeChecked();
  await inSheet(page, 'Apply').click();
  await expect(page.locator('#session .ex-card')).toHaveCount(2);
  await expect(page.locator('#session .ex-card').first()).toContainText('Dumbbell');
  await checkFirstSet(page, person(), '24');
  await finish(page);
  await reload(page);
  const after = await stored(page);
  expect(after.logs[FRI]).toHaveLength(1);
  const [session] = after.logs[FRI];
  expect(session.exercises[0].name).toBe('Flat Dumbbell Bench Press');
  expect(session.exercises.flatMap(exercise => exercise.sets).filter(set => set.done)).toHaveLength(1);
  expect(session.id).not.toBe(before.logs[THU][0].id);
  expect(session.performedAt.slice(0, 10)).toBe(FRI);
  expect(after.logs[THU]).toEqual(before.logs[THU]);
  expect(after.workouts).toEqual(before.workouts);
  expect(after.schedule).toEqual(before.schedule);
  expect(await shownNext(page)).toEqual({ date: '2026-12-14', name: 'Push' });
  report('Rest day, repeat Push with a swap', { started: 'Push', logged: 'Push on Fri', next: 'Push Mon' });
});

// ---------- 3. Unfinished workouts ----------

test('an unfinished workout survives midnight with its date, set and draft', async ({ page }) => {
  await begin(page, { now: at(FRI, '23:30'), schedule: FIXED });
  await startSuggested(page);
  await checkFirstSet(page, person(), '120');
  const before = await stored(page);
  await page.clock.setSystemTime(at(SAT, '00:20'));
  await reload(page);
  if (!await page.locator('#session').isVisible()) await page.locator('#activeBar button').click();
  await expect(page.locator('#sessionDate')).toContainText('11 Dec');
  const row = page.locator('#session .work-sets .set-row').first();
  await expect(row.locator('.w')).toHaveValue('120');
  await expect(row.locator('.d')).toBeChecked();
  expect((await stored(page)).active).toMatchObject({ key: before.active.key, date: FRI, startedAt: before.active.startedAt });
  await finish(page);
  await reload(page);
  const after = await stored(page);
  expect(names(after, FRI)).toEqual(['Legs']);
  expect(names(after, SAT)).toEqual([]);
  expect(after.active).toBeNull();
  expect(Object.keys(after.drafts || {})).toEqual([]);
  expect(await shownNext(page)).toEqual({ date: '2026-12-14', name: 'Push' });
  report('Started Fri 23:30, finished Sat 00:20', { started: 'Legs', logged: 'Legs on Fri', next: 'Push Mon' });
});

test('starting another workout while one runs asks first and keeps both', async ({ page }) => {
  await begin(page, { now: at(FRI, '23:30') });
  await trainAnyway(page, 'Pull');
  await checkFirstSet(page, person(), '70');
  const first = (await stored(page)).active;
  await page.locator('#sessionBack').click();
  await expect(page.locator('#session')).toBeHidden();
  // The same day, Today offers only the running workout.
  await expect(page.locator('#startToday')).toHaveText('Resume workout');
  await expect(button(page, 'Train anyway')).toHaveCount(0);
  await page.clock.setSystemTime(at(SAT, '00:20'));
  await reload(page);
  await expect(page.locator('#activeBar')).toBeVisible();
  await button(page, 'Train anyway').click();
  await option(page, 'Legs').click();
  await main(page).click();
  await expect(sheet(page)).toContainText('Start this workout instead?');
  await inSheet(page, 'Keep the other').click();
  expect((await stored(page)).active).toMatchObject({ key: first.key, day: 'Pull', date: FRI });
  await main(page).click();
  await inSheet(page, 'Start this one').click();
  await expect(main(page)).toHaveText('Finish workout');
  expect((await stored(page)).active).toMatchObject({ day: 'Legs', date: SAT });
  await checkFirstSet(page, person(), '110');
  await finish(page);
  // The replaced Pull is still waiting under Friday.
  await page.locator(`[data-week-day="${FRI}"]`).click();
  await option(page, 'Pull').click();
  const row = page.locator('#session .work-sets .set-row').first();
  await expect(row.locator('.w')).toHaveValue('70');
  await expect(row.locator('.d')).toBeChecked();
  await finish(page);
  const after = await stored(page);
  expect(names(after, FRI)).toEqual(['Pull']);
  expect(names(after, SAT)).toEqual(['Legs']);
  report('Second start while Pull runs', { started: 'Pull, then Legs', logged: 'Pull on Fri, Legs on Sat', next: 'nothing (no plan)' });
});

// ---------- 4. Rotation, weekly plan ----------

const rotationMissed = { now: at(FRI), logs: logged(MON, 'Push'), ...rotation(['Push', 'Pull', 'Legs']) };

test('rotation: after skipped days Friday suggests the missed Pull, and only finishing advances', async ({ page }) => {
  await begin(page, rotationMissed);
  await expect(page.locator('.hero-title')).toHaveText('Pull');
  expect(await shownNext(page)).toEqual({ date: SAT, name: 'Legs' });
  const before = await stored(page);
  await startSuggested(page);
  expect((await stored(page)).schedule, 'after starting').toEqual(before.schedule);
  await discard(page);
  await reload(page);
  const discarded = await stored(page);
  expect(discarded.schedule, 'after discarding').toEqual(before.schedule);
  expect(discarded.logs).toEqual(before.logs);
  expect(discarded.active).toBeNull();
  await expect(page.locator('.hero-title')).toHaveText('Pull');
  await startSuggested(page);
  await checkFirstSet(page);
  await finish(page);
  await reload(page);
  const after = await stored(page);
  expect(names(after, FRI)).toEqual(['Pull']);
  expect(after.settings.rotation).toEqual(before.settings.rotation);
  expect(await shownNext(page)).toEqual({ date: SAT, name: 'Legs' });
  // Missing more days keeps Legs waiting.
  await page.clock.setSystemTime(at('2026-12-15'));
  await reload(page);
  await expect(page.locator('.hero-title')).toHaveText('Legs');
  report('Rotation, suggested workout', { started: 'Pull', logged: 'Pull on Fri', next: 'Legs, waits until done' });
});

// Push on Thursday, then a rest step: on Friday, Today offers every workout.
const restStep = { now: at(FRI), logs: logged(THU, 'Push'), ...rotation(['Push', null, 'Pull', 'Legs']) };

for (const [name, kind, next] of [['Legs', 'out of order', 'Push'], ['Arms', 'unrelated extra', 'Pull'], ['Pull', 'one day early', 'Legs']]) {
  test(`rotation: ${name} (${kind}) on a rest step makes ${next} next`, async ({ page }) => {
    await begin(page, restStep);
    const before = await stored(page);
    expect(await shownNext(page)).toEqual({ date: SAT, name: 'Pull' });
    await trainAnyway(page, name);
    expect((await stored(page)).schedule, 'after starting').toEqual(before.schedule);
    await checkFirstSet(page);
    await finish(page);
    await reload(page);
    const after = await stored(page);
    expect(names(after, FRI)).toEqual([name]);
    expect(after.settings.rotation).toEqual(before.settings.rotation);
    expect(after.workouts).toEqual(before.workouts);
    expect(await shownNext(page)).toEqual({ date: SAT, name: next });
    // What Friday promised is what Saturday offers.
    await page.clock.setSystemTime(at(SAT));
    await reload(page);
    await expect(page.locator('.hero-title')).toHaveText(next);
    report(`Rotation, ${kind}`, { started: name, logged: `${name} on Fri`, next: `${next} Sat` });
  });
}

test('weekly plan: a missed Pull on a planned rest day moves nothing', async ({ page }) => {
  await begin(page, { now: at(FRI), schedule: { ...NO_PLAN, 0: 'Push', 2: 'Pull', 5: 'Legs' }, logs: logged(MON, 'Push'),
    settings: { weekPlan: { on: true, weeks: { [MON]: { 0: 'Push', 2: 'Pull', 4: null, 5: 'Legs' } } } } });
  const before = await stored(page);
  expect(await shownNext(page)).toEqual({ date: SAT, name: 'Legs' });
  await trainAnyway(page, 'Pull');
  await checkFirstSet(page);
  await finish(page);
  await reload(page);
  const after = await stored(page);
  expect(names(after, FRI)).toEqual(['Pull']);
  expect(names(after, WED)).toEqual([]);
  expect(after.settings.weekPlan).toEqual(before.settings.weekPlan);
  expect(after.schedule).toEqual(before.schedule);
  expect(await shownNext(page)).toEqual({ date: SAT, name: 'Legs' });
  report('Weekly plan, Pull on a rest day', { started: 'Pull', logged: 'Pull on Fri', next: 'Legs Sat' });
});

// ---------- 5. A save the phone rejects ----------

/** Finishes Legs out of order while history writes fail (the suggested workout would leave the week unchanged). */
async function rejectedSave(page) {
  await begin(page, restStep);
  await trainAnyway(page, 'Legs');
  await checkFirstSet(page);
  const before = await stored(page);
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    window.flexReject = true;
    window.flexWrites = [];
    Storage.prototype.setItem = function (key, value) {
      if (key === 'gymLogs' && window.flexReject) { window.flexWrites.push({ rejected: key }); throw new DOMException('full', 'QuotaExceededError'); }
      if (key === 'gymPlanSchedule') window.flexWrites.push({ schedule: JSON.parse(value) });
      return setItem.call(this, key, value);
    };
  });
  await main(page).click();
  await sheetAction(page, 'Save workout');
  await expect.poll(() => page.evaluate(() => window.flexWrites.some(write => write.rejected))).toBe(true);
  await expect(page.locator('#session')).toBeVisible();
  await expect(main(page)).toBeEnabled();
  return before;
}

test('a rejected save keeps the workout, settles on the old suggestion and retries once', async ({ page }) => {
  const before = await rejectedSave(page);
  const settled = await stored(page);
  expect(settled.logs).toEqual(before.logs);
  expect(await page.evaluate(async () => Object.keys((await import('/js/state.js')).state.logs)), 'no empty day left behind').toEqual([THU]);
  expect(settled.schedule).toEqual(before.schedule);
  expect(settled.active).toMatchObject({ key: before.active.key, day: 'Legs' });
  await expect(page.locator('#session .work-sets .d').first()).toBeChecked();
  await page.evaluate(() => { window.flexReject = false; });
  await finish(page);
  await reload(page);
  const after = await stored(page);
  expect(names(after, FRI)).toEqual(['Legs']);
  expect(after.active).toBeNull();
  expect(await shownNext(page)).toEqual({ date: SAT, name: 'Push' });
  report('Rotation, save rejected then retried', { started: 'Legs', logged: 'Legs on Fri, once', next: 'Push Sat' });
});

test('a rejected save never writes an advanced rotation, even briefly', async ({ page }) => {
  const before = await rejectedSave(page);
  const written = (await page.evaluate(() => window.flexWrites)).filter(write => write.schedule).map(write => write.schedule);
  report('Rejected save, schedules', { before: before.schedule, immediate: written, settled: (await stored(page)).schedule });
  for (const schedule of written) expect(schedule).toEqual(before.schedule);
});

// ---------- Taps on small phones ----------

for (const width of [320, 375]) {
  test(`taps from Today to a running session and a checked set at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await begin(page, missedPull);
    const overflowing = await page.locator('.ready-actions .btn').evaluateAll(buttons => buttons.filter(b => b.scrollWidth > b.clientWidth).map(b => b.textContent.trim()));
    expect(overflowing, 'buttons whose text does not fit').toEqual([]);
    const results = {};
    const measure = async (flow, start) => {
      const me = person();
      await start(me);
      const toSession = me.count.taps;
      await checkFirstSet(page, me);
      results[flow] = { toSession, toCheckedSet: me.count.taps, fieldsTyped: me.count.fields };
      await discard(page);
    };
    await measure('scheduled Legs', me => startSuggested(page, me));
    await measure('Other workout', async me => {
      await me.tap(button(page, 'Other workout'));
      await me.tap(option(page, 'Pull'));
      await me.tap(main(page));
      await confirmStart(page, me);
    });
    await measure('Pull through Plan', async me => { await planThisWeek(page, 4, 'Pull', me); await startSuggested(page, me); });
    await planThisWeek(page, 4, 'Rest day');
    await measure('Pull on a rest day', me => trainAnyway(page, 'Pull', me));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling').toBe(true);
    report(`Taps at ${width} px`, results);
    // Upper limits: fewer taps is an improvement, more is a regression.
    expect(results['scheduled Legs'].toSession).toBeLessThanOrEqual(2);
    expect(results['Other workout'].toSession).toBeLessThanOrEqual(4);
    expect(results['Pull on a rest day'].toSession).toBeLessThanOrEqual(4);
    expect(results['Pull through Plan'].toSession).toBeLessThanOrEqual(9);
  });
}
