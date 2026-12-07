import { it, expect } from 'vitest';
import { planLosses, hasPlanLoss, coversPlanLoss, combinePlanLoss, prunePlanLoss, retainProtectedPlanItems } from '../../js/domain/plan-safety.js';
import { exerciseId, sameExercise, exerciseBest, lastExerciseUse } from '../../js/domain/exercises.js';
import { strengthStats, movement } from '../../js/domain/ranks.js';
import { exerciseNames, bestWeight } from '../../js/domain/logs.js';
import { searchCatalog } from '../../js/domain/catalog.js';
const ex = name => ({ name, sets: [{ w: '20', r: '8', done: true }] });
it('detects empty/truncated routines, routine deletions and cleared training days', () => {
  const before = { workouts: { Push: [ex('Bench'),ex('Fly')], Pull: [ex('Row')] },schedule:{ 0:'Push',2:'Pull' } };
  const after = { workouts: { Push:[ex('Bench')] },schedule:{0:null,2:null} };
  const loss = planLosses(before,after);
  expect(loss).toEqual({ routines:['Pull'],exercises:{Push:['Fly']},days:['0','2'] });
  expect(hasPlanLoss(loss)).toBe(true);
  expect(coversPlanLoss({ routines:['Pull'],days:['0','2'] },loss)).toBe(false);
  expect(coversPlanLoss(loss,loss)).toBe(true);
  expect(coversPlanLoss(combinePlanLoss(loss,planLosses(after,before)),loss)).toBe(true);
  expect(hasPlanLoss(prunePlanLoss(loss,before))).toBe(false);
  expect(hasPlanLoss(planLosses(before,structuredClone(before)))).toBe(false);
});
it('syncs a new split while keeping unexplained removals and honoring approved ones', () => {
  const cloud = { workouts: { Push: [ex('Bench'), ex('Fly'), ex('Dip')], Full: [ex('Row')], Pull: [ex('Curl')] },
    schedule: { 2: 'Pull', 5: 'Full' } };
  const phone = { workouts: { Push: [ex('Bench'), ex('Press')], Upper: [ex('Bench')], Lower: [ex('Squat')] },
    schedule: { 4: 'Upper', 5: 'Lower' } };
  const candidate = { ...phone, workouts: { ...phone.workouts, Push: [ex('Bench')] },
    schedule: { ...phone.schedule, 2: null }, deletedWorkouts: ['Full', 'Pull'], restoredWorkouts: [],
    scheduleHistory: { '0000-00-00': { schedule: cloud.schedule }, '2026-11-28': { schedule: phone.schedule } } };
  const approval = { exercises: { Push: ['Dip'] } };
  const result = retainProtectedPlanItems(candidate, [{ plan: cloud, approval }, { plan: phone }]);

  expect(result.schedule).toEqual({ 2: 'Pull', 4: 'Upper', 5: 'Lower' });
  expect(result.workouts.Push.map(e => e.name)).toEqual(['Bench', 'Fly', 'Press']);
  expect(result.workouts.Full[0].name).toBe('Row');
  expect(result.deletedWorkouts).toEqual([]);
  expect(result.restoredWorkouts).toEqual(['Full', 'Pull']);
  expect(result.scheduleHistory['0000-00-00'].schedule).toEqual(cloud.schedule);
  expect(result.scheduleHistory['2026-11-28'].schedule).toEqual(result.schedule);
  expect(coversPlanLoss(approval, planLosses(cloud, result))).toBe(true);
  expect(hasPlanLoss(planLosses(phone, result))).toBe(false);
  expect(candidate.workouts.Full).toBeUndefined();
});

it('unifies explicit aliases without merging different equipment or mutating history', () => {
  expect(sameExercise(' Preacher CURLS ','Preacher Curl')).toBe(true);
  expect(sameExercise('Smith Machine Incline Bench Press','Machine Incline Chest Press')).toBe(false);
  expect(sameExercise('Standing Calf Raise','Seated Calf Raise')).toBe(false);
  const logs = {'2026-01-01':[{exercises:[ex('Preacher Curl'),ex('Preacher Curls')]}]};
  const original = structuredClone(logs);
  const stats = strengthStats(logs,[{date:'2026-01-01',weight:70}]);
  expect(stats.exercises).toHaveLength(1);
  expect(stats.exercises[0]).toMatchObject({name:'Preacher Curl',sets:2});
  expect(exerciseNames(logs)).toEqual(['Preacher Curl']);
  expect(bestWeight(logs,'Preacher Curls')).toBe(20);
  expect(logs).toEqual(original);
  expect(exerciseBest({'Preacher Curl':25,'Preacher Curls':30},'Preacher Curl')).toBe(30);
  expect(lastExerciseUse({'Preacher Curl':{updatedAt:1},'Preacher Curls':{updatedAt:2}},'Preacher Curl').updatedAt).toBe(2);
  const results=searchCatalog('preacher');
  expect(new Set(results.map(x=>exerciseId(x.name))).size).toBe(results.length);
  expect(searchCatalog('Reverse Chest Fly')[0]).toEqual(searchCatalog('Reverse Pec Deck')[0]);
});
it('respects catalogue muscle groups before broad name guesses', () => {
  expect(movement('Leg Press Calf Raise')).toMatchObject({muscle:'calves',reference:1.05});
  expect(movement('Standing Calf Raises').muscle).toBe('calves');
  expect(movement('Reverse Chest Fly Machine').muscle).toBe('shoulders');
  expect(movement('Reverse Pec Deck').muscle).toBe('shoulders');
  expect(movement('Reverse Cable Bicep Curls').muscle).toBe('forearms');
  expect(movement('Meow Curls').muscle).toBe('forearms');
});

it('a renamed exercise is not a loss for the sync check, but the upload proof still names it', () => {
  const before = { workouts: { Lower: [{ name: 'Romanian Deadlift' }, { name: 'Lying Hamstring' }] } };
  const after = { workouts: { Lower: [{ name: 'Romanian Deadlift' }, { name: 'Lying Leg Curl' }] } };
  expect(planLosses(before, after, { ignoreRenames: true }).exercises).toEqual({});
  expect(planLosses(before, after).exercises).toEqual({ Lower: ['Lying Hamstring'] });
  expect(planLosses(before, { workouts: { Lower: [{ name: 'Romanian Deadlift' }] } }, { ignoreRenames: true }).exercises).toEqual({ Lower: ['Lying Hamstring'] });
});
