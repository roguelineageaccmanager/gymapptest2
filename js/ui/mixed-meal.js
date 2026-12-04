import {html} from '../core/dom.js';
import {openSheet} from './sheet.js';
import {mountLibrary,libraryFields} from './food-library.js';
import {supabase} from '../cloud/client.js';

export function mixedMealEnabled(){
  return !!supabase && window.GYM_CLOUD_CONFIG?.mealPhotoEnabled === true;
}

async function preparePhoto(file){
  if(file.size>12*1024*1024)throw Error('Choose a smaller photo.');
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement('canvas'), scale=Math.min(1,1024/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  try{canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);}finally{bitmap.close();}
  const blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',0.78));
  if(!blob || blob.size>700000)throw Error('Choose a smaller photo.');
  return blob;
}

export async function reviewMixedMeal(file,valid){
  if(!mixedMealEnabled()||!valid())return;
  const controller=new AbortController();
  try{
    const items=await openSheet({title:'Mixed meal',body:html`<p>Send this photo to OpenAI to suggest foods and portions?</p><p role="status" data-progress></p>`,
      actions:[{label:'Cancel'},{label:'Send photo',tone:'primary',onClick:async(close,sheet)=>{
        if(!valid()){close();return;}
        const status=sheet.querySelector('[data-progress]');
        if(status.getAttribute('aria-busy')==='true')return;
        status.setAttribute('aria-busy','true');status.textContent='Identifying foods…';
        try{
          const body=await preparePhoto(file);
          if(!valid()||controller.signal.aborted)return;
          const {error,data}=await supabase.functions.invoke('meal-photo',{body,headers:{'Content-Type':'image/jpeg'},signal:controller.signal});
          if(!valid()||controller.signal.aborted)return;
          if(error||!Array.isArray(data?.items)||!data.items.length)throw Error('No suggestions available. Use food search or quick add.');
          close(data.items.slice(0,12));
        }catch(e){status.textContent=e.message;}finally{status.removeAttribute('aria-busy');}
      }}]});
    if(!Array.isArray(items)||!valid())return;
    const foods=[];
    for(const item of items){
      if(!valid())return;
      const row=await openSheet({title:item.food,body:html`<p>${item.preparation} ${item.uncertainty}</p>
        ${item.grams ? html`<p>Estimated portion · ${item.grams} g</p>` : ''}${libraryFields()}`,
        onMount(sheet,close){
          mountLibrary(sheet,close,()=>valid()&&sheet.isConnected);
          const input=sheet.querySelector('[data-food-query]');input.value=item.food;input.dispatchEvent(new Event('input'));
        },actions:[{label:'Cancel meal'},{label:'Skip food',onClick:close=>close('skip')}]});
      if(!row||!valid())return;
      if(row!=='skip')foods.push({...row,portions:''});
    }
    return foods;
  }finally{controller.abort();}
}
