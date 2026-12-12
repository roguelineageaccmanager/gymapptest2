// Irregular attendance: which logged workout moves a rotation, and which does not.
import { describe, it, expect } from 'vitest';
import { rotationSchedule } from '../../js/domain/rotation.js';
import { weekSchedule, pickWeekDay, plannedOn } from '../../js/domain/week-plan.js';

const W = { Push: [{}], Pull: [{}], Legs: [{}], Arms: [{}] };
const FRI = new Date(2026, 11, 11, 17), SAT = new Date(2026, 11, 12, 17);
const ppl = { on: true, cycle: ['Push', 'Pull', 'Legs'], start: '2026-12-01' };
const did = entries => Object.fromEntries(Object.entries(entries).map(([date, day]) => [date, [{ day }]]));
const suggests = (rotation, logs, now) => rotationSchedule(rotation, logs, W, now)[(now.getDay() + 6) % 7];

describe('flexible training', () => {
  it('keeps suggesting the missed workout however many days pass', () => {
    const logs = did({ '2026-12-07': 'Push' });
    for (let day = 8; day <= 30; day++) expect(suggests(ppl, logs, new Date(2026, 11, day, 12))).toBe('Pull');
  });

  it('suggested workout: the cycle moves by one', () => {
    expect(suggests(ppl, did({ '2026-12-07': 'Push', '2026-12-11': 'Pull' }), SAT)).toBe('Legs');
  });

  it('out-of-order member: the cycle continues after it, so the skipped one waits a round', () => {
    expect(suggests(ppl, did({ '2026-12-07': 'Push', '2026-12-11': 'Legs' }), SAT)).toBe('Push');
  });

  it('unrelated extra workout: the cycle stays where it was', () => {
    const logs = did({ '2026-12-07': 'Push', '2026-12-11': 'Arms' });
    expect(suggests(ppl, logs, SAT)).toBe('Pull');
  });

  it('a repeated name takes its place from the workout before it', () => {
    const twice = { on: true, cycle: ['Push', 'Pull', 'Push', 'Legs'], start: '2026-12-01' };
    expect(suggests(twice, did({ '2026-12-07': 'Legs', '2026-12-09': 'Push' }), FRI)).toBe('Pull');
    expect(suggests(twice, did({ '2026-12-07': 'Pull', '2026-12-09': 'Push' }), FRI)).toBe('Legs');
  });

  it('a one-week change returns to the weekday plan the week after', () => {
    const fixed = { 0: 'Push', 1: null, 2: 'Pull', 3: null, 4: 'Legs', 5: null, 6: null };
    const plan = pickWeekDay({ on: true, repeats: true, fixed, weeks: {} }, 4, 'Pull', FRI);
    expect(weekSchedule(plan, W, FRI)[4]).toBe('Pull');
    expect(weekSchedule(plan, W, new Date(2026, 11, 18, 12))[4]).toBe('Legs');
    expect(plan.fixed).toEqual(fixed);
  });

  it('looks up each date in its own week', () => {
    const fixed = { 0: 'Push', 1: null, 2: 'Pull', 3: null, 4: 'Legs', 5: null, 6: null };
    const NEXT = new Date(2026, 11, 18, 12);
    const changed = pickWeekDay({ on: true, repeats: true, fixed, weeks: {} }, 4, 'Pull', FRI);
    const state = { schedule: weekSchedule(changed, W, FRI), workouts: W, settings: { weekPlan: changed } };
    expect([plannedOn(FRI, state), plannedOn(NEXT, state)]).toEqual(['Pull', 'Legs']);
    // Plan by week: a week nobody planned yet stays empty.
    state.settings = { weekPlan: { on: true, weeks: { '2026-12-07': { 4: 'Pull' } } } };
    expect([plannedOn(FRI, state), plannedOn(NEXT, state)]).toEqual(['Pull', null]);
    // Without a week plan the weekly schedule counts.
    state.settings = {};
    expect(plannedOn(NEXT, state)).toBe('Pull');
  });
});
