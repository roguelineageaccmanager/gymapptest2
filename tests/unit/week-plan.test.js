import { describe, it, expect } from 'vitest';
import { weekKey, cleanWeekPlan, weekSchedule, weekDayUnset, pickWeekDay, copyLastWeek, renameInWeekPlan, KEEP_WEEKS } from '../../js/domain/week-plan.js';
import { cleanSettings } from '../../js/domain/settings.js';

const W = { Push: [{}], Pull: [{}], Legs: [{}] };
// Tuesday 8 December 2026: the week starts Monday 7 December.
const now = new Date(2026, 11, 8, 12);

describe('this week plans', () => {
  it('finds the Monday of the week', () => {
    expect(weekKey(now)).toBe('2026-12-07');
    expect(weekKey(new Date(2026, 11, 13, 23))).toBe('2026-12-07');
    expect(weekKey(new Date(2026, 11, 14, 0, 30))).toBe('2026-12-14');
  });

  it('writes the picks of this week into the schedule and leaves the rest empty', () => {
    let plan = cleanWeekPlan({ on: true });
    plan = pickWeekDay(plan, 1, 'Push', now);
    plan = pickWeekDay(plan, 3, null, now);
    plan = pickWeekDay(plan, 5, 'Legs', now);
    expect(weekSchedule(plan, W, now)).toEqual({ 0: null, 1: 'Push', 2: null, 3: null, 4: null, 5: 'Legs', 6: null });
  });

  it('plans weeks ahead without changing this week', () => {
    const plan = pickWeekDay(cleanWeekPlan({ on: true }), 4, 'Legs', new Date(2026, 11, 22, 9));
    expect(weekSchedule(plan, W, now)[4]).toBe(null);
    expect(weekSchedule(plan, W, new Date(2026, 11, 21, 9))[4]).toBe('Legs');
  });

  it('starts every new week empty', () => {
    const plan = pickWeekDay(cleanWeekPlan({ on: true }), 2, 'Pull', now);
    const next = new Date(2026, 11, 15, 9);
    expect(Object.values(weekSchedule(plan, W, next)).every(v => v === null)).toBe(true);
    expect(weekDayUnset(plan, 0, W, next)).toBe(false); // Monday already passed
    expect(weekDayUnset(plan, 1, W, next)).toBe(true);
  });

  it('asks only about days from today on that have nothing picked', () => {
    const plan = pickWeekDay(pickWeekDay(cleanWeekPlan({ on: true }), 3, null, now), 4, 'Gone', now);
    expect([0, 1, 2, 3, 4, 5, 6].map(i => weekDayUnset(plan, i, W, now))).toEqual([false, true, true, false, true, true, true]);
  });

  it('copies last week without overwriting days already picked', () => {
    const last = new Date(2026, 11, 1, 10);
    let plan = pickWeekDay(pickWeekDay(cleanWeekPlan({ on: true }), 0, 'Push', last), 2, 'Pull', last);
    plan = pickWeekDay(plan, 2, 'Legs', now);
    expect(weekSchedule(copyLastWeek(plan, now), W, now)).toMatchObject({ 0: 'Push', 2: 'Legs' });
  });

  it('keeps only the most recent weeks and cleans bad input', () => {
    const weeks = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`2026-10-${String(i + 1).padStart(2, '0')}`, { 0: 'Push', 9: 'x', 2: 5 }]));
    const plan = cleanWeekPlan({ on: 'yes', weeks: { ...weeks, nope: {} }, fixed: { 1: 'Pull' } });
    expect(plan.on).toBe(false);
    expect(Object.keys(plan.weeks)).toHaveLength(KEEP_WEEKS);
    expect(plan.weeks['2026-10-20']).toEqual({ 0: 'Push' });
    expect(plan.weeks['2026-10-01']).toBe(undefined);
    expect(plan.fixed).toEqual({ 0: null, 1: 'Pull', 2: null, 3: null, 4: null, 5: null, 6: null });
    expect(cleanWeekPlan([])).toBe(null);
  });

  it('renames a workout in every week and in the saved weekdays', () => {
    const plan = renameInWeekPlan({ on: true, weeks: { '2026-12-07': { 1: 'Push' } }, fixed: { 0: 'Push' } }, 'Push', 'Chest');
    expect(plan.weeks['2026-12-07'][1]).toBe('Chest');
    expect(plan.fixed[0]).toBe('Chest');
  });

  it('is kept by the settings cleaner', () => {
    expect(cleanSettings({ weekPlan: { on: true, weeks: { '2026-12-07': { 1: 'Push' } } } }).weekPlan).toEqual({ on: true, weeks: { '2026-12-07': { 1: 'Push' } } });
  });
});
