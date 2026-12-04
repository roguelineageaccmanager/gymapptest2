import {suggestions} from './provider.mjs';
const env=k=>Deno.env.get(k);
const limit=700000;
Deno.serve(async req=>{
  const origin=req.headers.get('origin')||'';
  if(!origin||!(env('MEAL_PHOTO_ORIGINS')||'').split(',').includes(origin))return new Response(null,{status:403});
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
  const reply=(status,data={})=>Response.json(data,{status,headers});
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply(405);
  const apiKey=env('OPENAI_API_KEY'), model=env('MEAL_PHOTO_MODEL'),budget=Number(env('MEAL_PHOTO_DAILY_LIMIT'));
  if(!apiKey||!model||!Number.isInteger(budget)||budget<1||budget>10000)return reply(503);
  try{
    const url=env('SUPABASE_URL'),token=req.headers.get('authorization');
    if(!token?.startsWith('Bearer '))return reply(401);
    const auth=await fetch(url+'/auth/v1/user',{headers:{authorization:token,apikey:env('SUPABASE_ANON_KEY')},signal:AbortSignal.timeout(5000)});
    if(!auth.ok)return reply(401);
    const {id}=await auth.json();
    if(!req.body || Number(req.headers.get('content-length'))>limit)return reply(413);
    const reader=req.body.getReader(), chunks=[];
    let size=0;
    while(true){
      const {done,value}=await reader.read();if(done)break;
      size+=value.length;if(size>limit){await reader.cancel();return reply(413);}
      chunks.push(value);
    }
    const jpeg=new Uint8Array(await new Blob(chunks).arrayBuffer());
    if(jpeg[0]!==255||jpeg[1]!==216||jpeg.at(-2)!==255||jpeg.at(-1)!==217)return reply(400);
    // Inspect SOF dimensions before asking the provider to decode the JPEG.
    let dimensions=false;
    for(let i=2;i+8<jpeg.length && jpeg[i]===255;){
      const marker=jpeg[i+1], length=jpeg[i+2]*256+jpeg[i+3];
      if(length<2||i+2+length>jpeg.length||marker===218)break;
      if([192,193,194].includes(marker)){
        const height=jpeg[i+5]*256+jpeg[i+6],width=jpeg[i+7]*256+jpeg[i+8];
        dimensions=width>0&&height>0&&width<=1280&&height<=1280;break;
      }
      i+=length+2;
    }
    if(!dimensions)return reply(400);
    const secret=env('SUPABASE_SERVICE_ROLE_KEY');
    const slot=await fetch(url+'/rest/v1/rpc/claim_meal_photo_slot',{method:'POST',headers:{apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({member:id,daily_budget:budget}),signal:AbortSignal.timeout(5000)});
    if(!slot.ok)return reply(503);
    if(await slot.json()!==true)return reply(429);
    let bytes='';
    for(let i=0;i<jpeg.length;i+=8192)bytes+=String.fromCharCode(...jpeg.subarray(i,i+8192));
    return reply(200,{items:await suggestions('data:image/jpeg;base64,'+btoa(bytes),{key:apiKey,model})});
  }catch{return reply(503);}
});
