import {expect,it} from 'vitest';
import {mergeLogs,sanitizeLogs,workingSetProgress} from '../../js/domain/logs.js';
import {strengthStats,rankSet,estimatedMax,benchmarkReps,rankFromScore} from '../../js/domain/ranks.js';
import {bodyRegions} from '../../js/domain/body-regions.js';
import {sharedRankSnapshot} from '../../js/domain/shared-ranks.js';
import {rankModelEntry} from '../../js/domain/rank-models.js';
import {comparableRows,liftTimeline,timerElapsed} from '../../js/domain/set-setup.js';
import {makeBackup,parseBackup} from '../../js/domain/backup.js';

const date='2026-02-13';
const row=(attachment,unilateral,side,w)=>({setup:{attachment,unilateral,...(side ? {side}:{})},w,r:'8',done:true});
const exercise={name:'Cable Curl',attachment:'bar',unilateral:false,target:'8',sets:[
  {...row('handle',true,'L','12'),note:'Seat 2'},row('handle',true,'R','12'),row('bar',false,null,'26'),
]};
const logs={[date]:[{id:'test-curl',day:'Upper',time:date+'T12:00:00Z',exercises:[exercise]}]};

it('restores a mixed session through TXT and converges after repeated two-device merges',()=>{
  const text=makeBackup(key=>key==='gymLogs'?JSON.stringify(logs):null,'test');
  const second=sanitizeLogs(JSON.parse(parseBackup(text).gymLogs));
  const merged=mergeLogs(mergeLogs(second,logs),second);
  expect(merged).toEqual(second);
  const timeline=liftTimeline(merged,'Single-Arm Cable Curl');
  expect(timeline.map(item=>item.row.w)).toEqual(['12','12','26']);
  expect(timeline[0].row.note).toBe('Seat 2');
  const lifts=strengthStats(merged,[]).exercises;
  expect(lifts.find(l=>l.attachment==='bar').best).toBe(26);
  expect(lifts.find(l=>l.attachment==='handle')).toMatchObject({best:12,rank:{max:15.2,unit:'kg per side'}});
  expect(workingSetProgress(exercise)).toEqual({done:2,total:2,partial:0});
  expect(comparableRows(merged,exercise).map(row=>row.w)).toEqual(['26']);
  expect(comparableRows(merged,{...exercise,attachment:'rope'})).toEqual([]);
  expect(comparableRows(merged,{...exercise,attachment:''})).toEqual([]);
});
it('keeps source identity and unknown legacy setups, excludes both uncalibrated stacks',()=>{
  const old=structuredClone(logs);old[date][0].exercises=[{name:'Single-Arm Cable Curl',sets:[{w:'6',r:'10',done:true}]}];
  expect(liftTimeline(old,'Cable Curl')[0]).toMatchObject({name:'Single-Arm Cable Curl',setup:{attachment:'',unilateral:true}});
  expect(comparableRows(old,{...exercise,attachment:'handle',unilateral:true})).toEqual([]);
  for(const name of ['Seated Lumbar Extension Machine','Abdominal Crunch Machine'])expect(rankSet(name,65,8)).toBeNull();
});
it('counts only elapsed periods and allows holds to continue beyond their target',()=>{
  expect(timerElapsed({since:1000,elapsed:500},11000)).toBe(10500);
  expect(timerElapsed({since:0,elapsed:10500},15000)).toBe(10500);
  expect(timerElapsed({since:15000,elapsed:10500},17000)).toBe(12500);
});

it.each([
  ['Abdominal Crunch Machine',32,812,'Grandmaster',853,900],
  ['Seated Lumbar Extension Machine',57.6,451,'Platinum 2',473,500],
])('preserves the 65 kg × 10 PR for %s without scoring an uncalibrated stack', (name,legacyReference,priorScore,priorTier,ceiling,nextTier)=>{
  // Frozen 4.9.11 references; use the actual cap and ladder to document the regression.
  const legacyScore=reps=>Math.floor(estimatedMax(65,benchmarkReps(reps))*300/legacyReference);
  expect(legacyScore(10)).toBe(priorScore);
  expect(rankFromScore(priorScore).name).toBe(priorTier);
  expect(legacyScore(12)).toBe(ceiling);
  expect(legacyScore(20)).toBe(ceiling);
  expect(ceiling).toBeLessThan(nextTier);
  expect(rankModelEntry(name)).toMatchObject({name,equipment:'machine'});
  const logged={name,target:'10',sets:[{w:'65',r:'10',done:true}]};
  const stats=strengthStats({[date]:[{day:'Upper',exercises:[logged]},{day:'Upper',exercises:[logged]}]},[],
    {Upper:[logged]},date,{0:'Upper'});
  expect(stats.exercises[0]).toMatchObject({name,best:65,sets:2,rank:null,trainingDays:1});
  expect(stats.exercises[0].trainingRank).toMatchObject({name:'Iron 4',lp:4});
  expect(bodyRegions(stats).find(region=>region.id===stats.exercises[0].muscle))
    .toMatchObject({training:true,confirmedRank:null,rank:{name:'Iron 4',lp:4}});
  expect(stats.overall).toBeNull();
  expect(sharedRankSnapshot(stats).exercises).toEqual([]);
  expect(stats.exercises[0].points[0]).toMatchObject({date,w:86.7});
});
