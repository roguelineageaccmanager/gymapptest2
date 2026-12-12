// Gym dates, friends, ranking and shared routines, end to end with two users.
import { test, expect, tab, friendsPair, createWorkout, sheetAction } from './helpers.js';

test('automatically shares scores with friends',async({browser})=>{
  const {a,b,pa,pb,errors}=await friendsPair(browser,'r');
  await tab(pa,'crew');await pa.locator('[data-crew-tab=ranking]').click();
  await expect(pa.locator('[data-publish], [data-unpublish]')).toHaveCount(0);
  await tab(pb,'crew');await pb.locator('[data-crew-tab=ranking]').click();
  await pb.locator('[data-leaderboard-picker]').click();await pb.locator('.sheet-backdrop.open [data-board="gym-time"]').click();
  await expect(pb.locator(`[data-key="rank-${a.id}"]`)).toContainText('0 min');
  await pa.locator('.page.active [data-open-settings]').click();
  await expect(pa.locator('[data-share-scores], [data-stop-sharing]')).toHaveCount(0);
  await expect(pb.locator(`[data-key="rank-${b.id}"]`)).toContainText('0 min');
  expect(errors.flat()).toEqual([]);
});

test('a shared routine can be copied by a friend', async ({ browser }) => {
  const { a, pa, pb, errors } = await friendsPair(browser, 's');
  await createWorkout(pa, 'Arms day', ['Hammer Curl']);
  const toggle = pa.getByRole('button', { name: 'Share my workout plan' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(pa.getByRole('button', { name: 'Stop sharing my plan' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => {
    const { data } = await a.client.from('workout_plans').select('plan').eq('user_id', a.id).maybeSingle();
    return Object.keys(data?.plan?.workouts || {});
  }).toContain('Arms day');
  await tab(pb, 'plan');
  await pb.locator(`[data-shared-profile="${a.id}"]`).click();
  await pb.getByRole('button', { name: /Arms day/ }).click();
  await expect(pb.getByRole('dialog', { name: 'Arms day' })).toContainText('Hammer Curl');
  await sheetAction(pb, 'Copy workout');
  await expect(pb.locator('[data-edit="Arms day"]')).toContainText('Arms day');
  await pa.getByRole('button', { name: 'Stop sharing my plan' }).click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await pb.getByRole('dialog', { name: a.username }).getByRole('button', { name: 'Close', exact: true }).click();
  await tab(pb, 'today');
  await tab(pb, 'plan');
  await expect(pb.locator(`[data-shared-profile="${a.id}"]`)).toHaveCount(0);
  await expect(pb.locator('[data-edit="Arms day"]')).toBeVisible();
  expect(errors.flat()).toEqual([]);
});

test('a background refresh keeps keyboard focus and half-typed text', async ({ browser }) => {
  const { a, pa, errors } = await friendsPair(browser, 'f');
  const { makeUser, uniqueName } = await import('../integration/helpers.js');
  const requester = await makeUser(uniqueName('focus'));
  await tab(pa, 'crew');
  await pa.locator('[data-crew-tab="friends"]').click();
  const input = pa.locator('#friendName');
  await input.click();
  await input.pressSequentially('half_typ');
  // A new friend request refreshes the badge without replacing the focused form.
  await requester.client.from('friend_requests').insert({ requester_id: requester.id, target_id: a.id });
  await pa.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => pa.evaluate(() => document.querySelectorAll('.nav-btn .badge:not([hidden])').length), { timeout: 15000 }).toBe(1);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('half_typ');
  await input.pressSequentially('ed');
  await expect(input).toHaveValue('half_typed');
  expect(errors.flat()).toEqual([]);
});
