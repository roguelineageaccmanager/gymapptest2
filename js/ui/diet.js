import { streakBadge } from './streak.js';
import { icons } from './icons.js';
import { switchSectionTab } from '../core/router.js';
import { $, html, render, on, replaceContent, appendContent, scriptURL } from '../core/dom.js';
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

const sections = ['Overview','Diary','Scan','Goals'];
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
    </svg><div class="dial-value"><strong>${calories.toLocaleString()}</strong><small>kcal consumed</small></div></div>
    ${goal ? html`<p class="dial-caption"><b>${Math.abs(goal-calories).toLocaleString()} kcal ${calories>goal ? 'over goal' : 'remaining'}</b> · ${goal.toLocaleString()} kcal goal</p>` : ''}
    <div class="diet-macros">${nutrients.slice(1).map(([id,label])=>html`<div><small>${label}</small><b>${total(entries,id)} g</b>${goals[id] ? html`<progress value="${total(entries,id)}" max="${goals[id]}" aria-label="${label} progress"></progress><small>of ${goals[id]} g</small>` : ''}</div>`)}</div></section>
    <section class="card"><h2>Meals</h2>${meals.map(meal=>html`<button class="row row-btn" data-open-meal="${meal}"><b class="row-main">${meal}</b><span>${total(entries.filter(row=>row.meal===meal),'kcal')} kcal</span>${icons.chevron}</button>`)}</section>`;
}
function mealDiary(entries) {
  return meals.map(meal=>html`<section class="card" data-meal="${meal}"><header class="card-head"><h2>${meal}</h2><small>${total(entries.filter(row=>row.meal===meal),'kcal')} kcal</small></header>
      ${entries.filter(row=>row.meal===meal).map(row=>html`<button type="button" class="row row-btn" data-edit-food="${row.id}"><span class="row-main"><b>${row.name}</b><small>${row.portions} servings${row.gramsPerServing ? ' × 100 g' : ''} · ${amount(row.kcal*row.portions)} kcal</small></span></button>`)}
      ${button('add','Add food')} ${button('repeat','Repeat meal')}</section>`);
}
function scanPanel() {
  return html`<section class="card scan-panel"><h2>Meal photo</h2>
    ${choiceField({label:'Log to',value:scanMeal,field:'diet-meal'})}
    <button class="btn btn-soft scan-target" type="button" data-open-food-camera>${icons.camera}<b>Take a food photo</b></button>
    <button class="btn btn-soft btn-sm" type="button" data-choose-scan>${icons.image} Choose a food photo</button>
    <input type="file" accept="image/*" data-scan-file hidden></section>`;
}

async function takeFoodPhoto() {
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
          const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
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
            status.textContent = 'Frame one food, then take the photo.';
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
function goalsPanel(goals) {
  return html`<form class="card diet-goals" data-goals-form><h2>Daily goals</h2>
    ${nutrients.map(([id,label,unit])=>field(id,label+' ('+unit+')',goals[id] ?? '',html`type="number" step="1" min="1" max="10000" placeholder="Optional" inputmode="numeric"`))}
    <button class="btn btn-primary" type="submit">Save goals</button></form>`;
}
export function renderDiet() {
  if (owner !== key()) { owner=key();selected=null;section='Overview';scanMeal='Lunch'; }
  const date = selected || ymd(), entries = diary().filter(row=>row.date === date);
  const goals=read(goalKey(),{}) || {};
  render($('page-diet'),html`<header class="top"><h1>Diet</h1><div class="top-actions">${streakBadge()}<button type="button" class="icon-btn" data-open-settings aria-label="Settings">${icons.settings}</button></div></header>
    <div role="tablist" aria-label="Diet sections" class="section-tabs app-section-tabs">${sections.map(name=>html`<button type="button" role="tab" id="diet-tab-${name}" data-diet-tab="${name}" aria-selected="${section===name ? 'true' : 'false'}" aria-controls="diet-panel" tabindex="${section===name?0:-1}">${name}</button>`)}</div>
    <div role="tabpanel" id="diet-panel" data-key="diet-${section}" aria-labelledby="diet-tab-${section}">
    ${section==='Goals' ? '' : html`<div class="diet-date"><button class="icon-btn" data-diet-action="prev" aria-label="Previous day">${icons.back}</button><b>${date === ymd() ? 'Today' : fmtLong(date)}</b><button class="icon-btn" data-diet-action="next" aria-label="Next day">${icons.chevron}</button></div>`}
    ${section==='Overview' ? overview(entries,goals) : section==='Diary' ? mealDiary(entries) : section==='Scan' ? scanPanel() : goalsPanel(goals)}</div>`);
}

const field = (name,label,value,attributes) => html`<label class="field"><span>${label}</span>
  <input class="input" name="${name}" value="${value}" ${attributes}></label>`;

function foodFields(row={}, removable=false) {
  return html`<fieldset class="diet-food-fields" data-grams="${row.gramsPerServing || ''}"><legend>Food</legend>
    ${field('food','Name',row.name || '',html`required maxlength="100"`)}
    ${field('portions',row.gramsPerServing ? 'Servings (100 g each)' : 'Servings',row.portions ?? 1,html`type="number" step="any" min="0.01" max="100" required`)}
    <div class="diet-nutrients">${nutrients.map(([key,label,unit])=>field(key,label+' per serving ('+unit+')',row[key] ?? '',html`type="number" step="any" min="0" max="10000"`))}</div>
    ${removable ? html`<button type="button" class="link-btn" data-remove-food>Remove food</button>` : ''}</fieldset>`;
}

async function editFood(meal, existing, scan=false, initialPhoto) {
  const accountKey=key(), date=selected || ymd(), recent=[...new Set(diary().slice().reverse().map(row=>row.name))].slice(0,8);
  let photoUrl, worker;
  await openSheet({title:scan?'Scan food':existing?'Edit food':'Add food', body:html`
    ${scan ? html`<div class="btn-row"><button type="button" class="btn btn-soft" data-take-meal-photo>${icons.camera} Take photo</button>
      <button type="button" class="btn btn-soft" data-choose-meal-photo>${icons.image} Choose photo</button></div>
      <input type="file" accept="image/*" name="photo" hidden>
      <img hidden alt="Selected meal" class="diet-photo"><p class="muted small">Choose a photo of one food. The scan runs on this device.</p><p data-scan-status role="status" class="muted small"></p>` : ''}
    ${!existing && recent.length && !scan ? choiceField({label:'Recent foods',value:'Choose food',field:'diet-recent'}) : ''}
    <div data-food-list>${scan ? '' : foodFields(existing || {})}</div>
    ${scan ? html`<button type="button" class="link-btn" data-extra-food>Add another food</button>` : ''}
    <p class="form-error" aria-live="polite"></p>`,
    onMount(sheet) {
      const field = name=>sheet.querySelector('[name="'+name+'"]'), list=sheet.querySelector('[data-food-list]');
      on(sheet,'click','[data-choice=diet-recent]',async (_,trigger)=>{
        const value = await chooseOption({trigger,title:'Recent foods',options:recent.map(name=>({value:name,label:name}))});
        if (!value || accountKey !== key() || !sheet.isConnected) return;
        const row = diary().slice().reverse().find(item=>item.name===value);
        if (!row) return;
        replaceContent(list,foodFields(row));
        trigger.querySelector('span').textContent = value;
        trigger.setAttribute('aria-label','Recent foods: '+value);
      });
      if(scan) {
        const scanPhoto=async file => {
          worker?.terminate();
          if (!file) return;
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
                appendContent(list,foodFields({...data.food,gramsPerServing:100},true));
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
      if(accountKey===key() && write(accountKey,diary().filter(row=>row.id!==existing.id)))close(true);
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
        const row={id:existing?.id || newSessionId(),date,meal,name,portions:field('portions').valueAsNumber};
        if (group.dataset.grams === '100') row.gramsPerServing=100;
        for(const [key] of nutrients)row[key]=Number(field(key).value);
        rows.push(row);
      }
      if(write(accountKey,[...diary().filter(item=>item.id!==existing?.id),...rows]))close(true);
    }}]});
  worker?.terminate();
  if(photoUrl)URL.revokeObjectURL(photoUrl);
  renderDiet();
}

export function initDiet() {
  const page=$('page-diet');
  on(page,'click','[data-diet-tab]',(_,tab)=>switchSectionTab(tab,()=>{
    section=tab.dataset.dietTab;renderDiet();
  },'diet-panel'));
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
  on(page,'click','[data-edit-food]',(_,btn)=>{
    const row=diary().find(item=>item.id===btn.dataset.editFood);
    if(row)editFood(row.meal,row);
  });
  on(page,'click','[data-diet-action]',async (_,btn)=>{
    const action=btn.dataset.dietAction,meal=btn.closest('[data-meal]')?.dataset.meal,date=selected || ymd();
    if(action==='prev'||action==='next'){selected=ymd(addDays(parseYmd(date),action==='prev'?-1:1));renderDiet();return;}
    if(action!=='repeat'){await editFood(meal,null,action==='scan');return;}
    const accountKey=key(), past=diary().filter(row=>row.meal===meal && row.date<date);
    const dates=[...new Set(past.map(row=>row.date))].sort().reverse();
    const from=await openSheet({title:'Repeat '+meal.toLowerCase(),body:html`${dates.length ? dates.map(day=>html`<button class="row row-btn" data-from="${day}"><span class="row-main"><b>${fmtLong(day)}</b><small>${past.filter(row=>row.date===day).map(row=>row.name).join(', ')}</small></span></button>`) : html`<p>No earlier ${meal.toLowerCase()} entries.</p>`}`,onMount(sheet,close){on(sheet,'click','[data-from]',(_,btn)=>close(btn.dataset.from));},actions:[{label:'Cancel'}]});
    if(dates.includes(from) && accountKey===key())write(accountKey,[...diary(),...past.filter(row=>row.date===from).map(row=>({...row,id:newSessionId(),date}))]);
    renderDiet();
  });
}
