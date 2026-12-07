import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {normalizeGTIN,validateDiary,diaryCSV,labelProduct,recipeFood} from '../../js/domain/food-diary.js';
import {labelColumns,parseLabel} from '../../js/domain/food-label.js';

const row={id:'a',name:'=SUM(A1)',date:'2026-12-01',meal:'Lunch',portions:2,kcal:500,protein:null,fat:0,carbs:80};
it('keeps recipe snapshots, unknown macros, zero fat and fractional portions',()=>{
  const food=recipeFood('Pasta',[row],1500,5);
  expect(food.kcal*3).toBe(200);expect(food.fat).toBe(0);expect(food.protein).toBeNull();
  row.name='=SUM(A1)';expect(validateDiary([row])).toEqual([row]);
  expect(()=>validateDiary([row,row])).toThrow();expect(diaryCSV([row])).toContain('"\'=SUM(A1)"');
});
it('keeps GTIN leading zeros and product nutrients on their declared basis',()=>{
  expect(normalizeGTIN('036000291452')).toBe('036000291452');expect(normalizeGTIN('036000291451')).toBeNull();
  expect(labelProduct({product_name:'Shake',nutrition_data_per:'100 ml',nutriments:{'energy-kcal_100g':50,fat_100g:0}},'036000291452')).toMatchObject({mlPerServing:100,fat:0,protein:null,kcal:50});
});
it('reads German dual-column labels with decimal commas and distinct energy units',()=>{
  const text='pro 100 ml / Portion\nEnergie 820 kJ 195 kcal / 410 kJ 97,5 kcal\nFett 0 g / 0 g\nEiweiß 4 g / 2 g';
  expect(labelColumns(text)).toEqual(['100ml','portion']);expect(parseLabel(text,1)).toEqual({kcal:97.5,fat:0,protein:2});
});
it('includes separate cooked and uncooked rice entries from BLS',()=>{
  const foods=JSON.parse(readFileSync('vendor/bls-foods.json','utf8'));
  const rices=foods.filter(r=>/rice/i.test(r[2]) && /reis/i.test(r[1]));
  expect(rices.some(r=>/gekocht/i.test(r[1]) && r[3]*2<400)).toBe(true);
  expect(rices.some(r=>r[3]*2>650)).toBe(true);
});
it('restores CSV amounts and missing values only for the exporting account',async()=>{
  const {readDiaryCSV}=await import('../../js/domain/food-diary.js');
  const csv=diaryCSV([{...row,name:'=rice, "cooked"'}],'dietDiary:guest');
  expect(readDiaryCSV(csv,'dietDiary:guest')[0]).toMatchObject({...row,name:'=rice, "cooked"'});
  expect(()=>readDiaryCSV(csv,'dietDiary:else')).toThrow();
});

it('rejects a conflicting OCR calorie value and reads bilingual macro rows',()=>{
  expect(parseLabel('Energie/Energia 405 k)/9 kcal\nFett/Grassi 4,5 g\nEiweiß/Proteine 11 g',0)).toEqual({fat:4.5,protein:11});
});

it('keeps label columns separate when OCR misses a cell',()=>{
  const text='per 100 g / serving\nFat 0 g\nCarbohydrate 12 g / 6 g\nSugars 2 g / 1 g\nSaturated fat 1 g / 0.5 g';
  expect(parseLabel(text,0)).toEqual({carbs:12});
  expect(parseLabel(text,1)).toEqual({carbs:6});
  const word=(text,x)=>({text,bbox:{x0:x,x1:x+12}});
  const blocks=[{paragraphs:[{lines:[
    {bbox:{y0:0,y1:10},words:[word('100g',100),word('serving',220)]},
    {bbox:{y0:20,y1:30},words:[word('Fat',0),word('0',220),word('g',235)]},
  ]}]}];
  expect(parseLabel(text,0,blocks)).toEqual({});
  expect(parseLabel(text,1,blocks)).toEqual({fat:0});
  expect(parseLabel('| Calories 90\nTotal Fat 0 g\nProtein 0.3 g',0)).toEqual({kcal:90,fat:0,protein:0.3});
});

it('ignores a damaged reference-intake footnote and protein marketing text',()=>{
  expect(parseLabel('al : io (8400 KJ 2000 kcal\nProteinreich 22 g\n| | Fat/ Lipides 0 g',0)).toEqual({fat:0});
});

it('keeps the goal a past day had after the goal changes', async () => {
  const { goalsOn, recordGoalChange } = await import('../../js/domain/food-diary.js');
  const history = recordGoalChange({}, { kcal: 2500 }, { kcal: 3900 }, '2026-12-07');
  expect(goalsOn(history, { kcal: 3900 }, '2026-12-06', '2026-12-07')).toEqual({ kcal: 2500 });
  expect(goalsOn(history, { kcal: 3900 }, '2026-12-07', '2026-12-07')).toEqual({ kcal: 3900 });
  const later = recordGoalChange(history, { kcal: 3900 }, { kcal: 3000 }, '2026-12-20');
  expect(goalsOn(later, { kcal: 3000 }, '2026-12-10', '2026-12-21')).toEqual({ kcal: 3900 });
  expect(goalsOn(later, { kcal: 3000 }, '2026-01-01', '2026-12-21')).toEqual({ kcal: 2500 });
  expect(goalsOn(null, { kcal: 3000 }, '2026-01-01', '2026-12-21')).toEqual({ kcal: 3000 });
});
