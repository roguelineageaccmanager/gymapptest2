import { describe, it, expect } from 'vitest';
import { rotationSchedule, cleanRotation } from '../../js/domain/rotation.js';
import { cleanSettings } from '../../js/domain/settings.js';

const W = { Push: [{}], Pull: [{}], Legs: [{}] };
// Tuesday 8 December 2026. Monday = 0 ... Sunday = 6.
const now = new Date(2026, 11, 8, 12);
const week = schedule => [1, 2, 3, 4, 5, 6, 0].map(i => schedule[i] || '-');
const ppr = { on: true, cycle: ['Push', 'Pull', null] };

describe('rotation plans', () => {
  it('starts on the day it is turned on when nothing is logged', () => {
    expect(week(rotationSchedule({ ...ppr, start: '2026-12-08' }, {}, W, now))).toEqual(['Push', 'Pull', '-', 'Push', 'Pull', '-', 'Push']);
  });

  it('continues after the last logged workout of the cycle', () => {
    expect(week(rotationSchedule(ppr, { '2026-12-07': [{ day: 'Push' }] }, W, now))).toEqual(['Pull', '-', 'Push', 'Pull', '-', 'Push', 'Pull']);
  });

  it('shows the workout done today on today and moves on from tomorrow', () => {
    expect(week(rotationSchedule(ppr, { '2026-12-08': [{ day: 'Push' }] }, W, now))).toEqual(['Push', 'Pull', '-', 'Push', 'Pull', '-', 'Push']);
  });

  it('lets a rest step pass with the day but keeps a skipped workout waiting', () => {
    expect(week(rotationSchedule(ppr, { '2026-12-05': [{ day: 'Pull' }] }, W, now))[0]).toBe('Push');
    expect(week(rotationSchedule(ppr, { '2026-12-04': [{ day: 'Push' }] }, W, now))[0]).toBe('Pull');
  });

  it('shifts the cycle when someone trains on a rest day', () => {
    const logs = { '2026-12-05': [{ day: 'Pull' }], '2026-12-06': [{ day: 'Push' }] };
    expect(week(rotationSchedule(ppr, logs, W, now)).slice(0, 3)).toEqual(['Pull', '-', 'Push']);
  });

  it('uses the workout before to tell repeated steps apart', () => {
    const six = { on: true, cycle: ['Push', 'Pull', null, 'Push', 'Legs', null] };
    expect(week(rotationSchedule(six, { '2026-12-05': [{ day: 'Pull' }], '2026-12-07': [{ day: 'Push' }] }, W, now))[0]).toBe('Legs');
    expect(week(rotationSchedule(six, { '2026-12-05': [{ day: 'Legs' }], '2026-12-07': [{ day: 'Push' }] }, W, now))[0]).toBe('Pull');
  });

  it('treats deleted workouts as rest and an empty cycle as no schedule', () => {
    expect(week(rotationSchedule({ on: true, cycle: ['Gone', 'Push'], start: '2026-12-08' }, {}, W, now)).slice(0, 2)).toEqual(['-', 'Push']);
    expect(rotationSchedule({ on: true, cycle: [] }, {}, W, now)).toBeNull();
  });

  it('cleans stored rotations', () => {
    expect(cleanRotation({ on: true, cycle: ['Push', '', 7, null, 'Pull'], start: 'nope' })).toEqual({ on: true, cycle: ['Push', null, null, null, 'Pull'] });
    expect(cleanRotation('x')).toBeNull();
    expect(cleanSettings({ rotation: { on: 'yes', cycle: ['Push'] } })).toEqual({ rotation: { on: false, cycle: ['Push'] } });
  });
});
