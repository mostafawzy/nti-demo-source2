import {readJsonBody} from './http.mjs';
const TRACE_TTL=2592000,FEEDBACK_TTL=15552000;
const TRACE_PAGE_LIMIT=40,TRACE_READ_BATCH=8;
const key=(prefix,id)=>prefix+String(Date.now()).padStart(13,'0')+':'+id;
export async function persistTrace(env,record){
  const kv=env?.NTI_CORPUS;
  if(!kv?.put)return false;
  const id=String(record?.id??crypto.randomUUID()).slice(0,80);
  const reverseTime=String(9999999999999-Date.now()).padStart(13,'0');
  await kv.put('ops:trace:!'+reverseTime+':'+id,JSON.stringify(record),{expirationTtl:TRACE_TTL});
  return true;
}
export async function submitFeedback(request,env){
  if(request.method!=='POST')return Response.json({error:'Method not allowed.'},{status:405});
  const origin=request.headers.get('origin');
  if(origin&&origin!==new URL(request.url).origin)return Response.json({error:'Origin not allowed.'},{status:403});
  const kv=env?.NTI_CORPUS;
  if(!kv?.put)return Response.json({error:'Feedback storage is unavailable.'},{status:503});
  const parsed=await readJsonBody(request,4096);
  if(parsed.status)return Response.json({error:parsed.status===413?'Feedback is too large.':'Invalid feedback.'},{status:parsed.status});
  const body=parsed.body;
  if(!body||typeof body!=='object'||Array.isArray(body))return Response.json({error:'Invalid feedback.'},{status:400});
  const rating=Number(body.rating),category=String(body.category??'general');
  const comment=typeof body.comment==='string'?body.comment.trim().slice(0,1000)
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/gu,'[email]')
    .replace(/[\p{Nd}][\p{Nd}\s()-]{8,25}[\p{Nd}]/gu,'[number]'):'';
  if(!Number.isInteger(rating)||rating<1||rating>5||!['general','suggestion','complaint','website','assistant'].includes(category))
    return Response.json({error:'Choose a valid rating and feedback type.'},{status:400});
  const id=crypto.randomUUID();
  await kv.put(key('ops:feedback:',id),JSON.stringify({id,createdAt:new Date().toISOString(),rating,category,comment}),{expirationTtl:FEEDBACK_TTL});
  return Response.json({ok:true,id});
}
export async function listAdminRecords(request,env,kind='traces'){
if(request.method!=='GET')return Response.json({error:'Method not allowed.'},{status:405});
const expected=String(env?.NTI_TRACE_TOKEN??'');
if(!expected)return Response.json({error:'Tracing access is not configured.'},{status:503});
if((request.headers.get('authorization')??'')!=='Bearer '+expected)return Response.json({error:'Unauthorized.'},{status:401});
const kv=env?.NTI_CORPUS;
if(!kv?.list||!kv?.get)return Response.json({error:'Tracing storage is unavailable.'},{status:503});
const prefix=kind==='feedback'?'ops:feedback:':'ops:trace:';
const url=new URL(request.url);
const cursor=url.searchParams.get('cursor');
if(cursor&&(cursor.length>2048||/[\u0000-\u001f]/u.test(cursor)))return Response.json({error:'Invalid cursor.'},{status:400});
const page=await kv.list({prefix,limit:TRACE_PAGE_LIMIT,...(cursor?{cursor}:{})});
const keys=Array.isArray(page.keys)?page.keys.slice(0,TRACE_PAGE_LIMIT):[];
const records=[];
for(let i=0;i<keys.length;i+=TRACE_READ_BATCH){
  const batch=await Promise.all(keys.slice(i,i+TRACE_READ_BATCH).map(async item=>{
    try{
      const raw=await kv.get(item.name);
      return raw?JSON.parse(raw):null;
    }catch{return null;}
  }));
  records.push(...batch.filter(Boolean));
}
records.sort((a,b)=>{
  const time=x=>Date.parse(x.createdAt??x.timestamp??'')||0;
  return time(b)-time(a);
});
const nextCursor=page.list_complete===true?null:(typeof page.cursor==='string'?page.cursor:null);
return Response.json({
  records,
  cursor:nextCursor,
  complete:page.list_complete===true,
  total:null
},{headers:{'cache-control':'no-store'}});
}


export async function clearAdminRecords(request,env,kind='traces'){
  if(request.method!=='DELETE')return Response.json({error:'Method not allowed.'},{status:405});
  const origin=request.headers.get('origin');
  if(origin&&origin!==new URL(request.url).origin)return Response.json({error:'Origin not allowed.'},{status:403});
  const expected=String(env?.NTI_TRACE_TOKEN??'');
  if(!expected)return Response.json({error:'Tracing access is not configured.'},{status:503});
  if((request.headers.get('authorization')??'')!=='Bearer '+expected)return Response.json({error:'Unauthorized.'},{status:401});
  const kv=env?.NTI_CORPUS;
  if(!kv?.list||!kv?.delete)return Response.json({error:'Tracing storage is unavailable.'},{status:503});
  const prefix=kind==='feedback'?'ops:feedback:':'ops:trace:';
  let cursor,deleted=0,pages=0;
  do{
    const page=await kv.list({prefix,limit:1000,...(cursor?{cursor}:{})});
    const keys=Array.isArray(page.keys)?page.keys.map(item=>item.name).filter(Boolean):[];
    for(let i=0;i<keys.length;i+=20){
      await Promise.all(keys.slice(i,i+20).map(name=>kv.delete(name)));
      deleted+=keys.slice(i,i+20).length;
    }
    pages++;
    if(page.list_complete===true){cursor=null;break;}
    cursor=typeof page.cursor==='string'&&page.cursor? page.cursor:null;
    if(!cursor||pages>=1000)return Response.json({error:'Deletion stopped before the full trace history was cleared.',deleted,complete:false},{status:500});
  }while(cursor);
  return Response.json({ok:true,deleted,complete:true},{headers:{'cache-control':'no-store'}});
}
