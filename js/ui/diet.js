import {mixedMealEnabled, reviewMixedMeal} from './mixed-meal.js';
import {scanPackage} from './package-scan.js';
import {labelColumns,parseLabel} from '../domain/food-label.js';
import { libraryFields, mountLibrary } from './food-library.js';
import { validateDiary, diaryCSV, readDiaryCSV, recipeFood } from '../domain/food-diary.js';
import { streakBadge } from './streak.js';
import { icons } from './icons.js';
import { switchSectionTab } from '../core/router.js';
import { $, html, render, on, replaceContent, appendContent, scriptURL, toast } from '../core/dom.js';
import { read, write, listen } from '../core/store.js';
import { addDays, ymd, parseYmd, fmtLong } from '../core/dates.js';
import { account } from '../cloud/sync.js';
import { choiceField, chooseOption } from './choice.js';
import { openSheet } from './sheet.js';
import { newSessionId } from '../domain/logs.js';

const meals = ['Breakfast','Lunch','Dinner','Snacks'];
const nutrients = [['kcal','Energy','kcal'],['protein','Protein','g'],['carbs','Carbs','g'],['fat','Fat','g']];
let selected, owner;
const key = () => 'dietDiary:' + (account.user?.id || 'guest');
const diary = () => read(key(),[]);
const amount = value => Math.round(value * 10) / 10;
const button = (action,label) => html`<button class="btn btn-soft btn-sm" type="button" data-diet-action="${action}">${label}</button>`;

const sections = ['Overview','Diary','Water','Scan','Goals'];
let section = 'Overview', scanMeal = 'Lunch';
const goalKey = () => key() + ':goals';
const total = (rows,nutrient) => amount(rows.reduce((sum,row)=>sum+row[nutrient]*row.portions,0));

function overview(entries,goals) {
  const calories = Math.round(total(entries,'kcal'));
  const goal = goals.kcal, fraction = goal ? Math.min(calories/goal,1) : 0;
  const angle = Math.PI*(1-fraction);
  return html`<section class="card diet-energy"><header class="card-head"><h2>Daily energy</h2>
    <button class="link-btn" data-diet-goals>${goal ? 'Edit goal' : 'Set goal'}</button></header>
    <div class="energy-dial"><svg viewBox="0 0 240 130" aria-hidden="true">
      <path d="M 16 116 A 104 104 0 0 1 224 116" class="dial-track"/>
      <path d="M 16 116 A 104 104 0 0 1 224 116" class="dial-fill" pathLength="100" stroke-dasharray="${fraction*100} 101"/>
      <circle cx="${120+104*Math.cos(angle)}" cy="${116-104*Math.sin(angle)}" r="5" class="dial-marker"/>
    </svg><div class="dial-value"><strong>${calories.toLocaleString()}</strong><small>kcal</small></div></div>
    <div class="energy-summary"><b>${goal ? Math.abs(goal-calories).toLocaleString()+' kcal' : 'Daily goal'}</b><small>${goal ? (calories>goal?'over daily goal':'remaining today') : 'Choose a calorie target'}</small>${goal?html`<small>Daily goal · ${goal.toLocaleString()} kcal</small>`:''}</div>
    <div class="diet-macros">${nutrients.slice(1).map(([id,label])=>html`<div><small>${label}</small><b>${entries.some(row=>row[id]==null) ? (entries.every(row=>row[id]==null)?'Unknown':total(entries,id)+' g recorded') : total(entries,id)+' g'}</b>${goals[id] ? html`<progress value="${total(entries,id)}" max="${goals[id]}" aria-label="${label} progress"></progress><small>of ${goals[id]} g</small>` : ''}</div>`)}</div></section>
    <section class="card"><h2>Meals</h2>${meals.map(meal=>html`<button class="row row-btn" data-open-meal="${meal}"><b class="row-main">${meal}</b><span>${total(entries.filter(row=>row.meal===meal),'kcal')} kcal</span>${icons.chevron}</button>`)}</section>`;
}
function mealDiary(entries) {
  return meals.map(meal=>html`<section class="card" data-meal="${meal}"><header class="card-head"><h2>${meal}</h2><small>${total(entries.filter(row=>row.meal===meal),'kcal')} kcal</small></header>
      ${entries.filter(row=>row.meal===meal).map(row=>html`<button type="button" class="row row-btn" data-edit-food="${row.id}"><span class="row-main"><b>${row.name}</b><small>${row.gramsPerServing ? amount(row.portions * row.gramsPerServing)+' g' : row.mlPerServing ? amount(row.portions * row.mlPerServing)+' ml' : row.portions+' servings'} · ${amount(row.kcal*row.portions)} kcal</small></span></button>`)}
      ${button('add','Add food')} ${button('repeat','Repeat meal')} ${entries.some(row=>row.meal===meal)?button('recipe','Save as recipe'):''}</section>`);
}
function scanPanel() {
  return html`<section class="card scan-panel">
    <header class="scan-heading"><h2>Scan food</h2>${choiceField({label:'Log to',value:scanMeal,field:'diet-meal'})}</header>
    <div class="scan-methods">${[['barcode','Barcode','Find a packaged food',icons.barcode],['label','Nutrition label','Read the printed values',icons.label]].map(([mode,title,detail,icon])=>html`<button type="button" class="row row-btn" data-package-scan="${mode}" aria-label="${title}">${icon}<span class="row-main"><b>${title}</b><small>${detail}</small></span>${icons.chevron}</button>`)}</div>
    <h3>Meal photo</h3><div class="scan-photo-actions"><button class="btn btn-soft" type="button" data-open-food-camera aria-label="Take a food photo">${icons.camera} Camera</button>
    <button class="btn btn-soft" type="button" data-choose-scan aria-label="Choose a food photo">${icons.image} Gallery</button></div>
    ${account.user && mixedMealEnabled()?html`<label class="btn btn-soft">Identify a mixed meal<input type="file" accept="image/*" data-mixed-file></label>`:''}
    <input type="file" accept="image/*" data-scan-file hidden></section>`;
}

async function takeFoodPhoto(mode) {
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let stream;
  let stopWatchingAccount;
  const stop = () => {
    stream?.getTracks().forEach(track => track.stop());
    stream = undefined;
  };
  try {
    return await openSheet({
      title: 'Food camera',
      body: html`<video class="food-camera-preview" aria-label="Camera preview" autoplay muted playsinline hidden></video>
        <p data-camera-status class="muted small" role="status">Opening camera…</p>
        <button type="button" class="btn btn-primary btn-block" data-capture-food disabled>Take photo</button>`,
      actions: [{ label: 'Cancel' }],
      onMount(sheet, close) {
        const video = sheet.querySelector('video');
        const status = sheet.querySelector('[data-camera-status]');
        const shutter = sheet.querySelector('[data-capture-food]');
        const isOpen = () => !signal.aborted && !sheet.closest('.sheet-backdrop')?.inert;
        const closeCamera = () => { stop(); close(); };
        stopWatchingAccount = listen('gym:account', closeCamera);
        document.addEventListener('visibilitychange', () => {
          if (document.hidden && stream) closeCamera();
        }, { signal });
        window.addEventListener('pagehide', closeCamera, { signal });
        shutter.onclick = () => {
          if (!video.videoWidth || !isOpen()) return;
          shutter.disabled = true;
          const scale = Math.min(1, (mode ? 2400 : 1280) / Math.max(video.videoWidth, video.videoHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          const frame = canvas.getContext('2d');
          if (!frame) {
            status.textContent = 'Could not take a photo. Choose one from your library.';
            return;
          }
          frame.drawImage(video, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(photo => {
            if (!isOpen()) return;
            if (photo) { stop(); close(photo); }
            else {
              status.textContent = 'Could not take a photo. Try again.';
              shutter.disabled = false;
            }
          }, 'image/jpeg', 0.88);
        };
        async function startCamera() {
          try {
            const opened = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
            if (!isOpen() || document.hidden) {
              opened.getTracks().forEach(track => track.stop());
              close();
              return;
            }
            stream = opened;
            video.srcObject = stream;
            await video.play();
            if (!isOpen()) return;
            video.hidden = false;
            status.textContent = mode==='barcode' ? 'Frame the entire barcode with space at both ends.' : mode==='label' ? 'Fill the frame with the nutrition table. Tilt the pack to reduce glare.' : 'Frame one food, then take the photo.';
            shutter.disabled = false;
          } catch {
            stop();
            if (isOpen()) status.textContent = 'Camera unavailable. Check camera access or choose a food photo.';
          }
        }
        void startCamera();
      },
    });
  } finally {
    lifecycle.abort();
    stopWatchingAccount?.();
    stop();
  }
}
const waterKey = () => key()+':water';
const waterEntries = () => read(waterKey(),[]);
const waterGoal = () => read(waterKey()+':goal',2000);
const validWaterAmount = value => Number.isInteger(value) && value>0 && value<=10000;

function waterPanel(date) {
  const drinks=waterEntries().filter(entry=>entry.date===date);
  const consumed=drinks.reduce((sum,entry)=>sum+entry.ml,0), goal=waterGoal();
  return html`<section class="card water-log">
    <header class="card-head"><h2>Water</h2><button type="button" class="link-btn" data-edit-water-goal>Edit goal</button></header>
    <p class="water-total"><strong>${consumed.toLocaleString()}</strong> / ${goal.toLocaleString()} ml</p>
    <progress aria-label="Daily water goal" value="${Math.min(consumed,goal)}" max="${goal}"></progress>
    <div class="water-quick">${[250,500,750].map(ml=>html`<button class="btn btn-soft" type="button" data-water-add="${ml}">+ ${ml} ml</button>`)}</div>
    <form data-custom-water><label class="sr-only" for="custom-water">Custom amount in ml</label><input id="custom-water" name="ml" class="input" type="number" inputmode="numeric" min="1" max="10000" step="1" required placeholder="Custom amount (ml)"><button class="btn btn-soft" type="submit">Add</button></form>
    ${drinks.length?html`<button type="button" class="link-btn" data-remove-water="${drinks.at(-1).id}">Undo last drink · ${drinks.at(-1).ml} ml</button>`:''}</section>`;
}

function goalsPanel(goals) {
  return html`<form class="card diet-goals" data-goals-form><h2>Daily goals</h2>
    ${nutrients.map(([id,label,unit])=>field(id,label+' ('+unit+')',goals[id] ?? '',html`type="number" step="1" min="1" max="10000" placeholder="Optional" inputmode="numeric"`))}
    <button class="btn btn-primary" type="submit">Save goals</button></form><section class="card"><h2>Personal food diary</h2>
    <div class="btn-row">${button('json','Export JSON')} ${button('csv','Export CSV')} ${button('import','Import diary')}</div>
    <input type="file" accept=".json,.csv,application/json,text/csv" data-diet-import hidden></section>`;
}
export function renderDiet() {
  if (owner !== key()) { owner=key();selected=null;section='Overview';scanMeal='Lunch'; }
  if(read(key()+':schema',0)!==2){
    const raw=read(key(),null);
    if(raw===null)write(key()+':schema',2);
    else try{validateDiary(raw);if(write(key(),raw.map(row=>({...row,schemaVersion:2}))))write(key()+':schema',2);}catch{/* Keep unreadable legacy data for backup. */}
  }
  const date = selected || ymd(), entries = diary().filter(row=>row.date === date);
  const goals=read(goalKey(),{}) || {};
  render($('page-diet'),html`<header class="top"><h1>Diet</h1><div class="top-actions">${streakBadge()}<button type="button" class="icon-btn" data-open-settings aria-label="Settings">${icons.settings}</button></div></header>
    <div role="tablist" aria-label="Diet sections" class="section-tabs app-section-tabs">${sections.map(name=>html`<button type="button" role="tab" id="diet-tab-${name}" data-diet-tab="${name}" aria-selected="${section===name ? 'true' : 'false'}" aria-controls="diet-panel" tabindex="${section===name?0:-1}">${name}</button>`)}</div>
    <div role="tabpanel" id="diet-panel" data-key="diet-${section}" aria-labelledby="diet-tab-${section}">
    ${section==='Goals' ? '' : html`<div class="diet-date"><button class="icon-btn" data-diet-action="prev" aria-label="Previous day">${icons.back}</button><b>${date === ymd() ? 'Today' : fmtLong(date)}</b><button class="icon-btn" data-diet-action="next" aria-label="Next day">${icons.chevron}</button></div>`}
    ${section==='Overview' ? overview(entries,goals) : section==='Diary' ? mealDiary(entries) : section==='Water' ? waterPanel(date) : section==='Scan' ? scanPanel() : goalsPanel(goals)}</div>`);
}

const field = (name,label,value,attributes) => html`<label class="field"><span>${label}</span>
  <input class="input" name="${name}" value="${value}" ${attributes}></label>`;

function foodFields(row={}, removable=false) {
  return html`<fieldset class="diet-food-fields" data-grams="${row.gramsPerServing || ''}" data-ml="${row.mlPerServing || ''}"><legend>Food</legend>
    ${field('food','Name',row.name || '',html`required maxlength="100"`)}
    ${field('portions',row.gramsPerServing ? 'Amount (g)' : row.mlPerServing ? 'Amount (ml)' : 'Servings',row.portions === '' ? '' : (row.portions ?? 1)*(row.gramsPerServing || row.mlPerServing || 1),html`type="number" step="any" min="0.01" max="100000" required`)}
    ${[['Serving',row.servingAmount],['Pack',row.packAmount],['Drained pack',row.drainedAmount]].filter(([,n])=>Number.isFinite(n)&&n>0).map(([label,n])=>html`<button type="button" class="link-btn" data-food-amount="${n}">${label} · ${n} ${row.mlPerServing?'ml':'g'}</button>`)}
    <div class="diet-nutrients">${nutrients.map(([key,label,unit])=>field(key,label+(row.gramsPerServing?' per 100 g':row.mlPerServing?' per 100 ml':' per serving')+' ('+unit+')',row[key] ?? '',html`type="number" step="any" min="0" max="10000"`))}</div>
    ${removable ? html`<button type="button" class="link-btn" data-remove-food>Remove food</button>` : ''}</fieldset>`;
}

async function editFood(meal, existing, scan=false, initialPhoto, mode='manual', reviewedFoods) {
  const accountKey=key(), date=selected || ymd(), recent=[...new Set(diary().slice().reverse().map(row=>row.name))].slice(0,8);
  let photoUrl, worker, nextMode, packageUrl;
  const lifetime=new AbortController();
  const stopAccount=listen('gym:account',()=>{if(key()!==accountKey)lifetime.abort();});
  await openSheet({title:scan?'Scan food':existing?'Edit food':'Add food', body:html`
    ${scan ? html`<div class="btn-row"><button type="button" class="btn btn-soft" data-take-meal-photo>${icons.camera} Take photo</button>
      <button type="button" class="btn btn-soft" data-choose-meal-photo>${icons.image} Choose photo</button></div>
      <input type="file" accept="image/*" name="photo" hidden>
      <img hidden alt="Selected meal" class="diet-photo"><p class="muted small">Choose a photo of one food. The scan runs on this device.</p><p data-scan-status role="status" class="muted small"></p>` : ''}
    ${mode==='barcode'||mode==='label' ? html`<div class="btn-row"><button type="button" class="btn btn-soft" data-package-camera>Take photo</button><label class="btn btn-soft">Choose photo<input type="file" accept="image/*" data-package-file></label></div><button type="button" class="link-btn" data-crop-package hidden>Crop and rescan</button><div data-crop-panel hidden><p data-crop-hint>Tap two opposite corners around the ${mode==='barcode'?'barcode':'nutrition table'}.</p><img class="package-crop-photo" alt="Photo to crop"></div><p role="status" data-package-status></p>${mode==='label' ? html`<details data-label-transcript hidden><summary>Detected label text</summary><pre></pre></details>` : ''}` : ''}
    ${!existing && !scan && mode==='manual' ? html`<div class="btn-row"><button type="button" class="link-btn" data-food-mode="barcode">Scan barcode</button><button type="button" class="link-btn" data-food-mode="label">Scan label</button><button type="button" class="link-btn" data-quick-food>Quick add</button></div>` : ''}
    ${!existing && !scan ? libraryFields() : ''}
    ${!existing && !scan && favorites().length ? choiceField({label:'Favorites',value:'Choose food',field:'diet-favorite'}) : ''}
    ${!existing && !scan && recipes().length ? choiceField({label:'Saved meals',value:'Choose recipe',field:'diet-recipe'}) : ''}
    ${!existing && recent.length && !scan ? choiceField({label:'Recent foods',value:'Choose food',field:'diet-recent'}) : ''}
    <div data-food-list>${scan ? '' : foodFields(existing || {})}</div>
    ${scan ? html`<button type="button" class="link-btn" data-extra-food>Add another food</button>` : ''}
    ${!scan ? html`<label class="toggle compact"><input type="checkbox" data-save-favorite>Save to favorite foods</label>` : ''}
    <p class="form-error" aria-live="polite"></p>`,
    onMount(sheet,close) {
      on(sheet,'click','[data-food-mode]',(_,btn)=>{nextMode=btn.dataset.foodMode;close();});
      on(sheet,'click','[data-quick-food]',()=>sheet.querySelector('[name=food]').focus());
      const field = name=>sheet.querySelector('[name="'+name+'"]'), list=sheet.querySelector('[data-food-list]');
      on(sheet,'click','[data-food-amount]',(_,btn)=>{btn.closest('fieldset').querySelector('[name=portions]').value=btn.dataset.foodAmount;});
      function selectFood(row) {
        replaceContent(list,foodFields(row));
        list.querySelector('fieldset').foodSnapshot = row;
      }
      mountLibrary(sheet,selectFood,()=>key()===accountKey && sheet.isConnected && !sheet.closest('.sheet-backdrop')?.inert);
      let scanNumber=0, packageFile, firstCorner;
      const cropPanel=sheet.querySelector('[data-crop-panel]');
      on(sheet,'click','[data-crop-package]',()=>{
        firstCorner=null;
        cropPanel.hidden=false;
        cropPanel.querySelector('[data-crop-hint]').textContent='Tap two opposite corners around the '+(mode==='barcode'?'barcode.':'nutrition table.');
        cropPanel.querySelector('img').src=packageUrl;
      });
      on(sheet,'click','.package-crop-photo',(event,img)=>{
        const rect=img.getBoundingClientRect();
        const x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;
        if(!firstCorner){firstCorner={x,y};cropPanel.querySelector('[data-crop-hint]').textContent='Now tap the opposite corner.';return;}
        const crop={x:Math.min(x,firstCorner.x),y:Math.min(y,firstCorner.y),w:Math.abs(x-firstCorner.x),h:Math.abs(y-firstCorner.y)};
        if(crop.w<0.02||crop.h<0.02)return;
        cropPanel.hidden=true;
        void reviewPackage(packageFile,sheet.querySelector('[data-crop-package]'),crop);
      });
      async function reviewPackage(file,trigger,crop){
        if(!file)return;
        const request=++scanNumber, status=sheet.querySelector('[data-package-status]');
        const active=()=>request===scanNumber && !lifetime.signal.aborted && sheet.isConnected && key()===accountKey;
        if(!crop){
          if(packageUrl)URL.revokeObjectURL(packageUrl);
          packageUrl=URL.createObjectURL(file);packageFile=file;cropPanel.hidden=true;
          sheet.querySelector('[data-crop-package]').hidden=false;
        }
        status.textContent='Reading photo on this device…';
        try{
          const text=await scanPackage(file,mode,lifetime.signal,crop);
          if(!active())return;
          if(mode==='barcode'){
            const input=sheet.querySelector('[data-food-query]');input.value=text;input.dispatchEvent(new Event('input'));
            status.textContent='Confirm the code and look up the product.';return;
          }
          const transcript=sheet.querySelector('[data-label-transcript]');transcript.hidden=false;transcript.querySelector('pre').textContent=text;
          if(Object.keys(parseLabel(text,0)).length<2){
            status.textContent='Too few nutrition values were readable. Crop the photo to the table and rescan, or enter the values below.';
            return;
          }
          const bases=labelColumns(text), options=bases.length?bases:['100g','100ml','portion'];
          const basis=options.length===1?options[0]:await chooseOption({trigger,title:'Choose label column',options:options.map(value=>({value,label:value}))});
          if(!basis||!active())return;
          selectFood({...parseLabel(text,Math.max(0,bases.indexOf(basis))),portions:1,...(basis==='100g'?{gramsPerServing:100}:basis==='100ml'?{mlPerServing:100}:{}),source:'Private label'});
          status.textContent='Check the values, enter the product name and confirm your amount.';
        }catch(error){if(active())status.textContent=error.message;}
      }
      on(sheet,'click','[data-package-camera]',async(_,btn)=>{const file=await takeFoodPhoto(mode);if(file && key()===accountKey)await reviewPackage(file,btn);});
      on(sheet,'change','[data-package-file]',(_,input)=>{const file=input.files[0];input.value='';void reviewPackage(file,input);});
      on(sheet,'click','[data-choice=diet-favorite]',async (_,trigger)=>{
        const foods=favorites(), id=await chooseOption({trigger,title:'Favorite foods',options:foods.map(r=>({value:r.id,label:r.name}))});
        const found=foods.find(r=>r.id===id);
        if(found && key()===accountKey && sheet.isConnected)selectFood(found);
      });
      on(sheet,'click','[data-choice=diet-recipe]',async (_,trigger)=>{
        const versions=recipes().filter((r,i,all)=>all.findLastIndex(v=>v.name===r.name)===i);
        const id=await chooseOption({trigger,title:'Saved meals',options:versions.map(r=>({value:r.id,label:r.name}))});
        const found=versions.find(r=>r.id===id);
        if(found && key()===accountKey && sheet.isConnected) selectFood({...found.food,recipeVersion:id});
      });
      on(sheet,'click','[data-choice=diet-recent]',async (_,trigger)=>{
        const value = await chooseOption({trigger,title:'Recent foods',options:recent.map(name=>({value:name,label:name}))});
        if (!value || accountKey !== key() || !sheet.isConnected) return;
        const row = diary().slice().reverse().find(item=>item.name===value);
        if (!row) return;
        selectFood(row);
        trigger.querySelector('span').textContent = value;
        trigger.setAttribute('aria-label','Recent foods: '+value);
      });
      if(reviewedFoods){
        for(const row of reviewedFoods){
          appendContent(list,foodFields(row,true));
          list.lastElementChild.foodSnapshot=row;
        }
      }
      if(scan) {
        const scanPhoto=async file => {
          worker?.terminate();
          if (!file) return;
          if (file.size>12*1024*1024){sheet.querySelector('[data-scan-status]').textContent='Choose an image smaller than 12 MB.';return;}
          replaceContent(list,html``);
          if (photoUrl) URL.revokeObjectURL(photoUrl);
          const url = photoUrl = URL.createObjectURL(file);
          const img=sheet.querySelector('img'), status=sheet.querySelector('[data-scan-status]');
          const current = () => sheet.isConnected && photoUrl === url && key() === accountKey;
          img.src=url; img.hidden=false;
          status.textContent='Scanning…';
          try {
            await img.decode();
            if (!current()) return;
            const canvas=document.createElement('canvas');
            canvas.width=canvas.height=224;
            const ctx=canvas.getContext('2d');
            const side=Math.min(img.naturalWidth,img.naturalHeight)*224/256;
            ctx.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,224,224);
            const pixels=ctx.getImageData(0,0,224,224).data;
            const scanWorker=worker=new Worker(scriptURL('js/meal-worker.js'),{type:'module'});
            scanWorker.onmessage=({data})=>{
              scanWorker.terminate();
              if (!current()) return;
              if (data.food) {
                appendContent(list,foodFields({...data.food,gramsPerServing:100,portions:''},true));
                status.textContent='Suggested '+data.food.name+'. Check the food, portion and estimated nutrients.';
              } else status.textContent=data.error ? 'Scan unavailable. Add the food manually.' : 'No confident food match. Try a closer photo or add the food manually.';
            };
            scanWorker.onerror=()=>{
              scanWorker.terminate();
              if (current()) status.textContent='Scan unavailable. Add the food manually.';
            };
            scanWorker.postMessage(pixels,[pixels.buffer]);
          } catch {
            if (current()) status.textContent='Could not scan this image. Try another photo or add the food manually.';
          }
        };
        const photo = field('photo');
        on(sheet,'click','[data-take-meal-photo]',async () => {
          const captured = await takeFoodPhoto();
          if (captured && key() === accountKey && !sheet.closest('.sheet-backdrop')?.inert) scanPhoto(captured);
        });
        on(sheet,'click','[data-choose-meal-photo]',()=>photo.click());
        photo.onchange = () => {
          const file = photo.files[0];
          photo.value = '';
          if (file) scanPhoto(file);
        };
        if (initialPhoto) scanPhoto(initialPhoto);
        on(sheet,'click','[data-extra-food]',()=>appendContent(list,foodFields({},true)));
        on(sheet,'click','[data-remove-food]',(_,btn)=>btn.closest('fieldset').remove());
      }
    },
    actions:[{label:'Cancel'},...(existing ? [{label:'Remove',tone:'ghost',onClick:close=>{
      if(accountKey===key() && write(accountKey,diary().filter(row=>row.id!==existing.id))){
        close(true);
        toast('Food removed.',{action:{label:'Undo',onClick:()=>{if(key()===accountKey && !diary().some(r=>r.id===existing.id)){write(accountKey,[...diary(),existing]);renderDiet();}}}});
      }
    }}] : []),{label:scan?'Log meal':existing?'Save food':'Log food',tone:'primary',submit:true,onClick:(close,sheet)=>{
      if(accountKey!==key()){close();return;}
      const groups=[...sheet.querySelectorAll('fieldset')];
      if(!groups.length){sheet.querySelector('.form-error').textContent='Add a food first.';return;}
      const rows=[];
      for(const group of groups){
        const field=name=>group.querySelector('[name="'+name+'"]');
        if(![...group.querySelectorAll('input')].every(input=>input.reportValidity()))return;
        const name=field('food').value.trim();
        if(!name){field('food').focus();return;}
        const row={...(existing || group.foodSnapshot),schemaVersion:2,id:existing?.id || newSessionId(),date,meal,name,portions:field('portions').valueAsNumber/(Number(group.dataset.grams || group.dataset.ml)||1)};
        if (group.dataset.grams === '100') row.gramsPerServing=100;
        if (group.dataset.ml === '100') row.mlPerServing=100;
        for(const [key] of nutrients)row[key]=field(key).value === '' ? null : field(key).valueAsNumber;
        if(row.kcal == null){sheet.querySelector('.form-error').textContent='Enter calories.';return;}
        rows.push(row);
      }
      if(sheet.querySelector('[data-save-favorite]')?.checked && !write(accountKey+':favorites',[...favorites().filter(r=>r.name!==rows[0].name),rows[0]])){
        sheet.querySelector('.form-error').textContent='Could not save favorite.';return;
      }
      if(write(accountKey,[...diary().filter(item=>item.id!==existing?.id),...rows]))close(true);
    }}]});
  if(packageUrl)URL.revokeObjectURL(packageUrl);
  lifetime.abort();stopAccount();worker?.terminate();
  if(photoUrl)URL.revokeObjectURL(photoUrl);
  if(nextMode && accountKey===key())return editFood(meal,null,false,null,nextMode);
  renderDiet();
}

const favorites = () => read(key()+':favorites',[]);
const recipes = () => read(key()+':recipes',[]);
async function saveRecipe(meal,date) {
  const accountKey=key(), ingredients=diary().filter(r=>r.meal===meal && r.date===date);
  await openSheet({title:'Save recipe',body:html`${field('name','Recipe name','',html`required maxlength="100"`)}
    ${field('yield','Cooked batch weight (g, optional)','',html`type="number" step="any" min="0.01"`)}
    ${field('servings','Batch servings',1,html`type="number" required step="any" min="0.01"`)}`,
    actions:[{label:'Cancel'},{label:'Save recipe',tone:'primary',submit:true,onClick:(close,sheet)=>{
      if(key()!==accountKey){close();return;}
      const name=sheet.querySelector('[name=name]').value.trim(), weight=sheet.querySelector('[name=yield]').valueAsNumber;
      const servings=sheet.querySelector('[name=servings]').valueAsNumber;
      if(!name || ![...sheet.querySelectorAll('input')].every(e=>e.reportValidity()))return;
      const yieldGrams=Number.isFinite(weight)?weight:null;
      const food=recipeFood(name,ingredients,yieldGrams,servings);
      if(write(key()+':recipes',[...recipes(),{id:newSessionId(),name,ingredients,yieldGrams,servings,food}]))close(true);
    }}]});
}
export function initDiet() {
  const page=$('page-diet');
  on(page,'click','[data-diet-tab]',(_,tab)=>switchSectionTab(tab,()=>{
    section=tab.dataset.dietTab;renderDiet();
  },'diet-panel'));
  function logWater(ml) {
    if(validWaterAmount(ml) && write(waterKey(),[...waterEntries(),{id:newSessionId(),date:selected||ymd(),ml}]))renderDiet();
  }
  on(page,'click','[data-water-add]',(_,button)=>logWater(Number(button.dataset.waterAdd)));
  on(page,'submit','[data-custom-water]',(event,form)=>{
    event.preventDefault();
    if(form.reportValidity()){logWater(form.elements.ml.valueAsNumber);form.reset();}
  });
  on(page,'click','[data-remove-water]',(_,button)=>{
    if(write(waterKey(),waterEntries().filter(entry=>entry.id!==button.dataset.removeWater)))renderDiet();
  });
  on(page,'click','[data-edit-water-goal]',async()=>{
    const ownerKey=key();
    const goal=await openSheet({title:'Daily water goal',body:field('ml','Goal (ml)',waterGoal(),html`type="number" inputmode="numeric" min="1" max="10000" step="1" required`),
      actions:[{label:'Cancel'},{label:'Save',tone:'primary',submit:true,onClick:(close,sheet)=>{const input=sheet.querySelector('[name=ml]');if(input.reportValidity())close(input.valueAsNumber);}}]});
    if(ownerKey===key() && validWaterAmount(goal) && write(waterKey()+':goal',goal))renderDiet();
  });
  on(page,'click','[data-diet-goals]',()=>{section='Goals';renderDiet();page.querySelector('[name=kcal]').focus();});
  on(page,'click','[data-open-meal]',(_,btn)=>{
    const meal=btn.dataset.openMeal;section='Diary';renderDiet();
    page.querySelector('[data-meal="'+meal+'"] [data-diet-action=add]').focus();
  });
  on(page,'submit','[data-goals-form]',(event,form)=>{
    event.preventDefault();
    const goals={};
    for (const [id] of nutrients) if(form.elements[id].value) goals[id]=form.elements[id].valueAsNumber;
    if(write(goalKey(),goals)){section='Overview';renderDiet();}
  });
  on(page,'click','[data-choice=diet-meal]',async (_,trigger)=>{
    const accountKey = key();
    const meal = await chooseOption({trigger,title:'Log to',selected:scanMeal,options:meals.map(value=>({value,label:value}))});
    if (meal && accountKey === key() && trigger.isConnected) {
      scanMeal=meal;
      renderDiet();
    }
  });
  on(page,'change','[data-mixed-file]',async(_,input)=>{
    const file=input.files[0], accountKey=key(), meal=scanMeal;input.value='';
    if(!file)return;
    const valid=()=>key()===accountKey && input.isConnected && page.classList.contains('active');
    const foods=await reviewMixedMeal(file,valid);
    if(foods && valid())await editFood(meal,null,true,null,'mixed',foods);
  });
  on(page,'click','[data-package-scan]',(_,btn)=>editFood(scanMeal,null,false,null,btn.dataset.packageScan));
  on(page,'click','[data-choose-scan]',()=>page.querySelector('[data-scan-file]')?.click());
  on(page,'click','[data-open-food-camera]',async (_,trigger) => {
    const accountKey = key(), meal = scanMeal;
    const photo = await takeFoodPhoto();
    if (photo && key() === accountKey && trigger.isConnected) await editFood(meal, null, true, photo);
  });
  on(page,'change','[data-scan-file]',(_,input)=>{
    const file=input.files[0];input.value='';if(file)editFood(scanMeal,null,true,file);
  });
  listen('gym:account',()=>{if(page.classList.contains('active'))renderDiet();});
  on(page,'change','[data-diet-import]',async (_,input)=>{
    const accountKey=key(), file=input.files[0];input.value='';if(!file)return;
    try {
      if(file.size>10000000)throw Error('Backup is too large.');
      const contents=await file.text();
      const data=/\.csv$/i.test(file.name)
        ? {version:2,owner:accountKey,entries:readDiaryCSV(contents,accountKey),recipes:[],goals:{}}
        : JSON.parse(contents);
      if(data.version!==2 || data.owner!==accountKey || key()!==accountKey)throw Error('Choose a backup from this account.');
      validateDiary(data.entries);validateDiary(data.favorites || []);
      if(!Array.isArray(data.recipes) || !data.goals || typeof data.goals!=='object')throw Error('Invalid food backup.');
      for(const r of data.recipes){
        validateDiary(r.ingredients);
        if(typeof r.id!=='string'||typeof r.name!=='string'||r.name.length>100||!Number.isFinite(r.servings)||r.servings<=0||
            (r.yieldGrams!==null && (!Number.isFinite(r.yieldGrams)||r.yieldGrams<=0)))throw Error('Invalid recipe.');
        r.food=recipeFood(r.name,r.ingredients,r.yieldGrams,r.servings);
      }
      if(Object.entries(data.goals).some(([k,v])=>!nutrients.some(([id])=>id===k)||!Number.isFinite(v)||v<=0||v>10000))throw Error('Invalid goals.');
      if(data.water!==undefined && (!Array.isArray(data.water)||data.water.some(r=>!r||typeof r.id!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!validWaterAmount(r.ml))))throw Error('Invalid water entries.');
      if(data.waterGoal!==undefined && !validWaterAmount(data.waterGoal))throw Error('Invalid water goal.');
      const merge=(existing,incoming)=>[...new Map([...incoming,...existing].map(r=>[r.id,r])).values()];
      if(!write(accountKey+':favorites',merge(favorites(),data.favorites || []))||!write(accountKey,merge(diary(),data.entries))||!write(accountKey+':recipes',merge(recipes(),data.recipes))||!write(goalKey(),{...data.goals,...read(goalKey(),{})}))throw Error('Storage full. Free space and retry.');
      if(data.water && !write(waterKey(),merge(waterEntries(),data.water)))throw Error('Could not save water entries.');
      if(data.waterGoal && read(waterKey()+':goal',null)===null && !write(waterKey()+':goal',data.waterGoal))throw Error('Could not save water goal.');
      renderDiet();toast('Food backup imported.');
    }catch(error){toast(error.message,{tone:'error'});}
  });
  on(page,'click','[data-edit-food]',(_,btn)=>{
    const row=diary().find(item=>item.id===btn.dataset.editFood);
    if(row)editFood(row.meal,row);
  });
  on(page,'click','[data-diet-action]',async (_,btn)=>{
    const action=btn.dataset.dietAction,meal=btn.closest('[data-meal]')?.dataset.meal,date=selected || ymd();
    if(action==='import'){page.querySelector('[data-diet-import]').click();return;}
    if(action==='json'||action==='csv'){
      const json=action==='json', data=json?JSON.stringify({version:2,owner:key(),entries:diary(),water:waterEntries(),waterGoal:waterGoal(),recipes:recipes(),favorites:favorites(),goals:read(goalKey(),{})}):diaryCSV(diary(),key());
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:json?'application/json':'text/csv'}));
      a.download='food-diary-'+date+'.'+action;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);return;
    }
    if(action==='prev'||action==='next'){selected=ymd(addDays(parseYmd(date),action==='prev'?-1:1));renderDiet();return;}
    if(action==='recipe'){await saveRecipe(meal,date);return;}
    if(action!=='repeat'){await editFood(meal,null,action==='scan');return;}
    const accountKey=key(), past=diary().filter(row=>row.meal===meal && row.date<date);
    const dates=[...new Set(past.map(row=>row.date))].sort().reverse();
    const from=await openSheet({title:'Repeat '+meal.toLowerCase(),body:html`${dates.length ? dates.map(day=>html`<button class="row row-btn" data-from="${day}"><span class="row-main"><b>${fmtLong(day)}</b><small>${past.filter(row=>row.date===day).map(row=>row.name).join(', ')}</small></span></button>`) : html`<p>No earlier ${meal.toLowerCase()} entries.</p>`}`,onMount(sheet,close){on(sheet,'click','[data-from]',(_,btn)=>close(btn.dataset.from));},actions:[{label:'Cancel'}]});
    if(dates.includes(from) && accountKey===key())write(accountKey,[...diary(),...past.filter(row=>row.date===from).map(row=>({...row,id:newSessionId(),date}))]);
    renderDiet();
  });
}
