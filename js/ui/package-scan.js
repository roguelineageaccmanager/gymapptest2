import {scriptURL} from '../core/dom.js';

export async function scanPackage(file, mode, signal, crop) {
  if(file.size > 12*1024*1024)throw Error('Choose an image smaller than 12 MB.');
  const bitmap=await createImageBitmap(file);
  const x=(crop?.x??0)*bitmap.width, y=(crop?.y??0)*bitmap.height;
  const w=(crop?.w??1)*bitmap.width, h=(crop?.h??1)*bitmap.height;
  const canvas=document.createElement('canvas'), scale=Math.min(crop?2:1,1800/Math.max(w,h));
  canvas.width=Math.max(1,Math.round(w*scale)); canvas.height=Math.max(1,Math.round(h*scale));
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  try {ctx.drawImage(bitmap,x,y,w,h,0,0,canvas.width,canvas.height);} finally {bitmap.close();}
  signal.throwIfAborted();
  if (mode==='barcode' && globalThis.BarcodeDetector) {
    try {
      const [hit]=await new BarcodeDetector().detect(canvas);
      if(hit)return hit.rawValue;
    } catch { /* Try the local decoder. */ }
  }
  const worker=new Worker(scriptURL(mode==='barcode'?'js/barcode-worker.js':'vendor/food-scan/worker.min.js'));
  async function job(action,payload) {
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
      const abort=()=>reject(new DOMException('Cancelled','AbortError'));
      signal.addEventListener('abort',abort,{once:true});
      const finish=(callback,value)=>{signal.removeEventListener('abort',abort); callback(value);};
      worker.onerror=e=>finish(reject,Error(e.message));
      worker.onmessage=({data})=>{
        if(data.status==='resolve')finish(resolve,data.data);
        if(data.status==='reject')finish(reject,Error(String(data.data)));
      };
      worker.postMessage({jobId:action,workerId:'food-label',action,payload});
    });
  }
  try {
    if(mode==='barcode')return await job('barcode',ctx.getImageData(0,0,canvas.width,canvas.height));
    const base=new URL('../../vendor/food-scan/',import.meta.url);
    await job('load',{options:{corePath:new URL('core.wasm.js',base).href,lstmOnly:true}});
    await job('loadLanguage',{langs:'deu+eng',options:{langPath:base.href,gzip:true,cacheMethod:'none',lstmOnly:true}});
    await job('initialize',{langs:'deu+eng',oem:1});
    const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));
    const result=await job('recognize',{image:new Uint8Array(await blob.arrayBuffer()),options:{tessedit_pageseg_mode:'6'},output:{text:true}});
    return result.text;
  }finally{worker.terminate();}
}
