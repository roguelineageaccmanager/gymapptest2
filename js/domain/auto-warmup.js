import { CATALOG } from './catalog.js';
import { exerciseId } from './exercises.js';
import { isSecondsTarget } from './measurement.js';

const equipmentByLift = new Map(CATALOG.map(item=>[exerciseId(item.name),item.equipment]));
const supported = new Set(['cable','machine','plate-loaded machine','smith machine','barbell','dumbbell','kettlebells']);

export function warmupProfile(exercise) {
  const equipment = equipmentByLift.get(exerciseId(exercise.name));
  if (isSecondsTarget(exercise.target) || !supported.has(equipment)) return null;
  const compound = /press|squat|deadlift|pulldown|bench|row|lunge/i.test(exercise.name) && !/pressdown/i.test(exercise.name);
  // One short starting suggestion. A lighter cable accessory needs less load
  // than the first compound lift. Never translate stack kg across machines.
  const fraction = compound ? (equipment === 'cable' ? 0.6 : 0.7) : equipment === 'cable' ? 0.5 : 0.6;
  return {equipment,compound,fraction,reps:compound ? 3 : 5};
}
export function warmupWeight(load,fraction,step) {
  if (!(load > 0) || !Number.isFinite(Number(load))) return '';
  const increment = step > 0 ? step : 0.1;
  const rounded = Math.round(load*fraction/increment)*increment;
  const maxBelow = (Math.ceil(load/increment)-1)*increment;
  const weight = Math.min(maxBelow,Math.max(increment,rounded));
  return weight > 0 ? +weight.toFixed(2) : '';
}
