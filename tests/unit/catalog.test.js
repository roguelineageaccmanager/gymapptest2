import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CATALOG, CATEGORIES, searchCatalog } from '../../js/domain/catalog.js';
import { exerciseId, sameExercise, workoutExerciseTitle } from '../../js/domain/exercises.js';
import { FREE_EXERCISES } from '../../vendor/free-exercise-db.js';
import { importExercises } from '../../tools/import-exercise-db.mjs';
import { PLATE_LOADED_EXERCISES } from '../../js/domain/plate-loaded-exercises.js';
import { movement } from '../../js/domain/ranks.js';
import { searchMovements } from '../../js/domain/movement-groups.js';
import { DEFAULT_SETS, sanitizeExercise } from '../../js/domain/plan.js';

const firstExpansion = JSON.parse(readFileSync('tests/unit/catalog-first-expansion.json', 'utf8'));
const before = JSON.parse(readFileSync('tests/unit/catalog-before.json', 'utf8'));
const required = ['single-arm cable lateral raise', 'single-arm cable rear delt fly', 'Smith Machine Shoulder Press', 'Smith Machine Incline Bench Press', 'Chest Press Machine', 'Plate-Loaded Row', 'Plate-Loaded Low Row', 'Plate-Loaded Pulldown', 'Seated Lumbar Extension Machine', '45° back extension', 'Preacher Curl', 'Supinating Dumbbell Curl', 'reverse cable biceps curl', 'single-arm cable triceps extension', 'Rope Overhead Cable Triceps Extension', 'Cable Wrist Flexion', 'Cable Wrist Extension', 'JM Press', 'Leg Press', 'Seated Leg Curl', 'Leg Extension', 'hip abduction machine', 'hip adduction machine', 'Standing Calf Raise', 'leg-press calf raise', 'Abdominal Crunch Machine'];

describe('expanded exercise catalogue', () => {
  it('retains every historical name, identity, muscle and unilateral default', () => {
    for (const old of [...before, ...firstExpansion]) {
      const current = CATALOG.find(x => x.name === old.name);
      expect(current).toMatchObject(old);
      expect(exerciseId(current.name)).toBe(exerciseId(old.name));
    }
    const oldIds = new Set(before.map(x => exerciseId(x.name)));
    expect(searchCatalog('').filter(x => !oldIds.has(exerciseId(x.name)))).toHaveLength(801);
  });
  it('displays the one-arm pulldown correctly for both saved name formats', () => {
    const label = 'Single-Arm Plate-Loaded Lat Pulldown';
    expect(workoutExerciseTitle('Plate-Loaded Pulldown', true)).toBe(label);
    expect(workoutExerciseTitle('Single-Arm Plate-Loaded Pulldown')).toBe(label);
    expect(workoutExerciseTitle('Plate-Loaded Pulldown', false)).toBe('Plate-Loaded Lat Pulldown');
  });
  it('prioritizes names, accepts partial words and recovers a single typo', () => {
    for (const [query, expected] of [
      ['smith incl bench', 'Smith Machine Incline Bench Press'],
      ['dip', 'Dips'],
      ['cab wrist ext', 'Cable Wrist Extension'],
      ['lat pull-down', 'Lat Pulldown'],
      ['lat pulldwon', 'Lat Pulldown'],
      ['precher curl', 'Preacher Curl'],
      ['lower back machine', 'Seated Lumbar Extension Machine'],
      ['plate loaded lat pulldown', 'Plate-Loaded Pulldown'],
      ['kelso shrug', 'T-Bar Row Kelso Shrug'],
    ]) expect(searchCatalog(query)[0]?.name, query).toBe(expected);

    expect(searchMovements('row')[0]?.displayName).toBe('Row');
    for (const query of ['t bar', 'tbar', 't-bar']) {
      expect(searchMovements(query)[0]?.movement.id).toBe('t bar row');
    }
    expect(searchMovements('low row')[0]?.movement.variants.map(entry => entry.name))
      .toEqual(['Machine Low Row', 'Single-Arm Machine Low Row', 'Plate-Loaded Low Row', 'Single-Arm Plate-Loaded Low Row']);
    expect(searchMovements('hip adduction')[0]?.movement.variants.some(entry => sameExercise(entry.name, 'Hip Adduction'))).toBe(true);
    expect(searchCatalog('precher curl', 'Chest')).toHaveLength(0);
  });

  it('puts common lifts and gym shorthand ahead of qualified variations', () => {
    for (const [query, name, display = name] of [
      ['bench press', 'Barbell Bench Press', 'Bench Press'],
      ['normal bench', 'Barbell Bench Press', 'Bench Press'],
      ['comp bench', 'Bench Press - Powerlifting', 'Competition Bench Press'],
      ['rdl', 'Romanian Deadlift'],
      ['ohp', 'Overhead Press'],
      ['lpd', 'Lat Pulldown'],
      ['recline curl', 'Incline Dumbbell Curl'],
      ['meow curl', 'Meow Curls', 'High-Pulley Cable Wrist Extension'],
      ['back wrist curl', 'Behind-the-Back Cable Wrist Curl'],
      ['spoto press', 'Hover-Pause Barbell Bench Press'],
      ['katana extension', 'Single-Arm Cross-Body Overhead Cable Extension', 'Single-Arm Cross-Body Cable Triceps Extension'],
      ['selectorized row', 'Machine Low Row'],
    ]) expect(searchMovements(query)[0], query).toMatchObject({name, displayName:display});
    expect(searchMovements('bench press', 'All', 'dumbbell').some(x => x.name === 'Flat Dumbbell Bench Press')).toBe(true);
    expect(searchCatalog('arm bike')[0]).toMatchObject({name:'Upper Body Ergometer',kind:'cardio'});
  });
  it('finds every requested movement with instructions and valid muscle metadata', () => {
    for (const query of required) {
      const found = searchCatalog(query);
      expect(found.length, query).toBeGreaterThan(0);
      expect(found.some(x => x.instructions.length > 0), query).toBe(true);
    }
    for (const x of CATALOG) {
      expect(CATEGORIES[x.cat], x.name).toBeTruthy();
      for (const cat of [...x.primaryMuscles, ...x.secondaryMuscles]) expect(CATEGORIES[cat], x.name).toBeTruthy();
      expect(x.name).not.toMatch(/technogym/i);
    }
  });
  it('finds the PPLUL exercises under their names and requested setups', () => {
    for (const [query, expected = query] of [
      ['Machine Chest Press', 'Chest Press Machine'],
      ['Smith Incline Press', 'Smith Machine Incline Bench Press'],
      ['Smith Shoulder Press', 'Smith Machine Shoulder Press'],
      ['Single-Arm Cable Lateral Raise', 'Single-Arm Cable Lateral Raises'],
      ['Plate-Loaded Dip Machine', 'Plate-Loaded Triceps Dip'],
      ['Single-Arm Cable Triceps Pushdown', 'Single-Arm Tricep Pushdowns'],
      ['Plate-Loaded Lat Pulldown', 'Plate-Loaded Pulldown'],
      ['Plate-Loaded Wide Row'],
      ['Single-Arm Cable Rear-Delt Fly', 'Single-Arm Cable Rear Delt Fly'],
      ['Cable Wrist Extension'], ['Cable Wrist Flexion'],
      ['Seated Back Extension', 'Seated Lumbar Extension Machine'],
      ['Preacher Curl'], ['Stack Calf Raise'],
      ['Straight Plate-Loaded Leg Press', 'Linear Leg Press'],
      ['Seated Leg Curl'], ['Hip Abduction'], ['Hip Adduction'], ['Leg Extension'],
      ['Ab Crunch Machine', 'Abdominal Crunch Machine'],
      ['Skull Crushers', 'Skull Crusher'],
      ['Single-Arm Cable Biceps Curl', 'Single-Arm Cable Curl'],
      ['Low-Cable Shrug', 'Cable Shrug'],
      ['Reverse Cable Curl', 'Reverse Cable Bicep Curls'],
      ['Romanian Deadlift'], ['Lying Leg Curl'],
      ['Side-Lying Dumbbell External Rotation on a Bench', 'Side-Lying Dumbbell External Rotation'],
    ]) expect(searchMovements(query)[0]?.name, query).toBe(expected);

    expect(searchCatalog('stack calf raise')[0]).toMatchObject({equipment: 'machine', cat: 'calves'});
    expect(searchCatalog('side-lying dumbbell external rotation')[0]).toMatchObject({unilateral: true, defaultTarget: '12–20'});
    expect(sameExercise('Side-Lying Dumbbell External Rotation', 'Dumbbell External Rotation')).toBe(false);
    expect(movement('Side-Lying Dumbbell External Rotation')).toMatchObject({unilateral: true, mode: 'unrated'});
    expect(movement('Dumbbell External Rotation').unilateral).toBe(false);
  });
  it('keeps lever rows, cable rows, pulldowns and triceps arm positions distinct', () => {
    const names = ['Plate-Loaded Row', 'Plate-Loaded Low Row', 'Plate-Loaded Wide Row', 'Plate-Loaded Pulldown', 'Seated Cable Row', 'Lat Pulldown', 'Single-Arm Tricep Pushdowns', 'Single-Arm Overhead Cable Extension', 'Rope Overhead Cable Triceps Extension'];
    expect(new Set(names.map(exerciseId)).size).toBe(names.length);
    expect(searchCatalog('row', 'Back', 'plate-loaded machine').filter(x => !x.modeVariantOf).map(x => x.name).sort()).toEqual(['Plate-Loaded Row', 'Plate-Loaded Low Row', 'Plate-Loaded Wide Row', 'Machine High Row', 'Iso-Lateral Row Machine', 'Lying T-Bar Row', 'T-Bar Row Kelso Shrug', 'Wide Row Machine Kelso Shrug'].sort());
    expect(searchCatalog('row', 'Back', 'cable').some(x => x.name === 'Seated Cable Row')).toBe(true);
    expect(searchCatalog('row', 'Chest', 'cable')).toHaveLength(0);
  });
  it('uses search aliases without changing identity or working/warm-up set storage', () => {
    expect(sameExercise('Cable Wrist Flexion', 'Wrist Curl')).toBe(false);
    expect(searchCatalog('cable wrist curl').some(x => x.name === 'Cable Wrist Flexion')).toBe(true);
    expect(DEFAULT_SETS).toBe(2);
    for (const x of CATALOG) {
      const ex = { name: x.name, cat: x.cat, sets: x.unilateral ? DEFAULT_SETS * 2 : DEFAULT_SETS, ...(x.unilateral ? { unilateral: true, sides: 'both' } : {}), warmupSets: x.unilateral ? 2 : 1 };
      const copy = sanitizeExercise(ex);
      expect(copy.sets).toBe(x.unilateral ? 4 : 2);
      expect(copy.warmupSets).toBe(ex.warmupSets);
    }
  });
  it('only links pinned source images, with placeholders for unmatched variants', () => {
    for (const x of CATALOG) for (const image of x.images) expect(image).toMatch(/^https:\/\/raw\.githubusercontent\.com\/yuhonas\/free-exercise-db\/f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5\/exercises\/[^/]+\/[01]\.jpg$/);
    for (const name of ['Plate-Loaded Low Row', 'Plate-Loaded Pulldown', 'Supinating Dumbbell Curl', 'Seated Lumbar Extension Machine', 'Cable Wrist Extension']) expect(searchCatalog(name).find(x => x.name === name).images).toEqual([]);
  });
  it('includes 682 more movements with complete offline instructions', () => {
    const oldIds = new Set(firstExpansion.map(x => exerciseId(x.name)));
    const newEntries = searchCatalog('').filter(x => !x.modeVariantOf && !oldIds.has(exerciseId(x.name)));
    expect(newEntries).toHaveLength(682);
    expect(searchCatalog('')).toHaveLength(1097);
    for (const entry of newEntries) {
      expect(entry.instructions.length, entry.name).toBeGreaterThan(0);
      expect(entry.name.length).toBeLessThanOrEqual(80);
    }
    expect(FREE_EXERCISES).toHaveLength(860);
    expect(new Set(FREE_EXERCISES.map(x => exerciseId(x.name))).size).toBe(860);
    for (const query of ['kettlebell snatch', 'hamstring stretch', 'band assisted pull', 'power clean', 'neck', 'wind sprints']) expect(searchCatalog(query).length, query).toBeGreaterThan(0);
    expect(searchCatalog('lats').length).toBeGreaterThan(10);
    expect(searchCatalog('alternating cable shoulder press')[0].unilateral).toBe(true);
  });
  it('imports only complete source records, merging source synonyms without global identity aliases', () => {
    const source = { id: 'Test', name: 'Barbell Ab Rollout', instructions: ['Roll out and return.'], images: ['Test/0.jpg'], primaryMuscles: ['abdominals'], secondaryMuscles: [], equipment: 'barbell', category: 'strength' };
    const records = importExercises([source, { ...source, id: 'Other', name: 'Barbell Rollout' }, { ...source, id: 'Incomplete', instructions: [] }]);
    expect(records).toHaveLength(1);
    expect(records[0].name).toBe('Barbell Rollout');
    expect(records[0].aliases).toEqual(['Barbell Ab Rollout', 'Barbell Rollout']);
    expect(records[0].images).toEqual(['Test/0.jpg']);
    expect(() => importExercises([source, source])).toThrow(/duplicate source/);
  });

  it('lists plate-loaded equipment with distinct identities and load-based ranks', () => {
    const plateLoaded = searchCatalog('', 'All', 'plate-loaded machine');
    expect(plateLoaded).toHaveLength(50);
    for (const entry of plateLoaded) {
      expect(movement(entry.name)).toMatchObject({mode:'load'});
      expect(movement(entry.name).reference).toBeGreaterThan(0);
      if (!entry.modeVariantOf) expect(entry.instructions.length, entry.name).toBeGreaterThan(0);
      expect(searchCatalog('plate loaded ' + entry.name).some(x=>x.name===entry.name), entry.name).toBe(true);
    }
    for (const entry of PLATE_LOADED_EXERCISES) {
      expect(plateLoaded.some(x=>x.name===entry.name)).toBe(true);
      expect(sameExercise(entry.name, entry.name.replace('Plate-Loaded ',''))).toBe(false);
      expect(entry.images).toEqual([]);
    }
    expect(searchCatalog('plate loaded high row')[0].name).toBe('Machine High Row');
    expect(searchCatalog('plate loaded iso lateral row')[0].name).toBe('Iso-Lateral Row Machine');
  });

});
