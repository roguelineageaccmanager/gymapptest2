import { it, expect } from 'vitest';
import { epley, weeklyVolume, monthComparison, personalRecords, e1rmHistory, weightAverage, rankUps } from '../../js/domain/stats-insights.js';

const set = (w, r, done = true) => ({ w: String(w), r: String(r), done });
const logs = {
  '2026-10-20': [{ day: 'A', exercises: [{ name: 'Barbell Bench Press', sets: [set(80, 5), set(85, 3), set(100, 1, false)], warmups: [set(40, 10)] }] }],
  '2026-11-03': [{ day: 'A', exercises: [{ name: 'Barbell Bench Press', sets: [set(90, 5)] }, { name: 'Plank', target: '30 s', sets: [set(0, 60)] }] }],
  '2026-11-30': [{ day: 'B', exercises: [{ name: 'Back Squat', sets: [set(100, 5), set(100, 5)] }] }],
  '2026-12-01': [{ day: 'A', exercises: [{ name: 'Barbell Bench Press', sets: [set(90, 6), set(70, 10)] }] }],
};

it('uses Epley, with a single rep as the lift itself', () => {
  expect(epley(100, 1)).toBe(100);
  expect(epley(90, 6)).toBe(108);
  expect(epley(0, 5)).toBe(0);
  expect(epley('', '')).toBe(0);
});

it('sums completed working sets and tonnage per Monday-based week', () => {
  const weeks = weeklyVolume(logs, '2026-12-07', 12);
  expect(weeks).toHaveLength(12);
  expect(weeks.at(-1)).toMatchObject({ start: '2026-12-07', sets: 0, volume: 0 });
  expect(weeks.at(-2)).toMatchObject({ start: '2026-11-30', sets: 4, volume: 1000 + 540 + 700, workouts: 2 });
  expect(weeks.find(week => week.start === '2026-11-03')).toBeUndefined();
  expect(weeks.find(week => week.start === '2026-11-02')).toMatchObject({ sets: 2, volume: 450 });
  // Completed holds count as sets. Warm-ups and unfinished sets are excluded.
  expect(weeks.find(week => week.start === '2026-10-19')).toMatchObject({ sets: 2, volume: 655 });
});

it('compares this month so far with last month', () => {
  expect(monthComparison(logs, '2026-12-07')).toEqual({
    current: { month: '2026-12', workouts: 1, sets: 2, volume: 1240 },
    previous: { month: '2026-11', workouts: 2, sets: 4, volume: 1450 },
  });
});

it('keeps the best completed set per exercise with its date', () => {
  const records = personalRecords(logs);
  expect(records.map(record => record.name)).toEqual(['Back Squat', 'Barbell Bench Press']);
  expect(records[1]).toMatchObject({ w: 90, r: 6, e1rm: 108, date: '2026-12-01', sets: 5 });
  expect(records[0]).toMatchObject({ w: 100, r: 5, e1rm: 116.7, date: '2026-11-30', sets: 2 });
  expect(personalRecords(logs, ['Back Squat']).map(record => record.name)).toEqual(['Barbell Bench Press']);
});

it('charts the best daily e1RM for one exercise', () => {
  expect(e1rmHistory(logs, 'Barbell Bench Press')).toEqual([
    { date: '2026-10-20', w: 93.5 }, { date: '2026-11-03', w: 105 }, { date: '2026-12-01', w: 108 },
  ]);
});

it('averages body weight over the trailing seven days', () => {
  const entries = [{ date: '2026-11-01', weight: 80 }, { date: '2026-11-05', weight: 82 }, { date: '2026-11-08', weight: 84 }];
  expect(weightAverage(entries)).toEqual([{ date: '2026-11-01', w: 80 }, { date: '2026-11-05', w: 81 }, { date: '2026-11-08', w: 83 }]);
});

it('lists days the overall rank rose, newest first', () => {
  const ups = rankUps([{ date: '2026-01-01', w: 110 }, { date: '2026-01-02', w: 120 }, { date: '2026-01-03', w: 130 }, { date: '2026-01-04', w: 100 }, { date: '2026-01-05', w: 140 }]);
  expect(ups.map(up => [up.date, up.rank.name, up.first])).toEqual([['2026-01-05', 'Bronze 3', false], ['2026-01-03', 'Bronze 3', false], ['2026-01-01', 'Bronze 4', true]]);
});
