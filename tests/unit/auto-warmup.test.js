import {describe,it,expect} from 'vitest';
import {warmupProfile,warmupWeight,setupWarmupWeight} from '../../js/domain/auto-warmup.js';

describe('automatic warm-up suggestions',()=>{
  it('distinguishes a cable accessory, cable compound and machine press',()=>{
    for(const [name,equipment,fraction,reps] of [
      ['Cable Curl','cable',0.5,5],['Chest Press Machine','machine',0.7,3],
      ['Plate-Loaded Pulldown','plate-loaded machine',0.7,3],
    ]) expect(warmupProfile({name,target:'8–12'})).toMatchObject({equipment,fraction,reps});
    expect(warmupProfile({name:'Dead Hang',target:'30 s'})).toBeNull();
    expect(warmupProfile({name:'Unlisted lift',target:'8'})).toBeNull();
  });
  it('uses the available increments below the training load and leaves unknown loads editable',()=>{
    expect(warmupWeight(35,0.7,5)).toBe(25);
    expect(warmupWeight(40,0.7,0)).toBe(28);
    expect(warmupWeight(5,0.7,5)).toBe('');
    expect(warmupWeight('',0.5,2.5)).toBe('');
  });
});
it.each([
  ['Single-Arm Plate-Loaded Pulldown',50,40],
  ['Linear Leg Press',50,40],
  ['Smith Machine Shoulder Press',50,40],
  ['Single-Arm Cable Lateral Raises',7.5,5],
])('suggests a loadable warm-up for %s',(name,load,expected)=>{
  expect(setupWarmupWeight(load,warmupProfile({name,target:'8–12'}),1)).toBe(expected);
});
