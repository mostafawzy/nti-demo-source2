const TRACE_TTL=2592000,FEEDBACK_TTL=15552000;
const key=(prefix,id)=>prefix+String(Date.now()).padStart(13,'0')+':'+id;
export async function persistTrace(env,record){const kv=env?.NTI_CORPUS;if(!kv?.put)return false;const id=String(record?.id??crypto.randomUUID()).slice(0,80);await kv.put(key('ops:trace:',id),JSON.stringify(record),{expirationTtl:TRACE_TTL});return true;}
export async function submitFeedback(request,env){if(request.method!=='POST')return Response.json({error:'Method not allowed.'},{status:405});const kv=env?.NTI_CORPUS;if(!kv?.put)return Response.json({error:'Feedback storage is unavailable.'},{status:503});let body;try{body=await request.json();}catch{return Response.json({error:'Invalid feedback.'},{status:400});}const rating=Number(body?.rating),category=String(body?.category??'general'),comment=typeof body?.comment==='string'?body.comment.trim().slice(0,1000).replace(/[^\s@]+@[^\s@]+\.[^\s@]+/gu,'[email]').replace(/[\p{Nd}][\p{Nd}\s()-]{8,25}[\p{Nd}]/gu,'[number]'):'';
if(!Number.isInteger(rating)||rating<1||rating>5||!['general','suggestion','complaint','website','assistant'].includes(category))return Response.json({error:'Choose a valid rating and feedback type.'},{status:400});const id=crypto.randomUUID();await kv.put(key('ops:feedback:',id),JSON.stringify({id,createdAt:new Date().toISOString(),rating,category,comment}),{expirationTtl:FEEDBACK_TTL});return Response.json({ok:true,id});}
export async function listAdminRecords(request,env,kind='traces'){
if(request.method!=='GET')return Response.json({error:'Method not allowed.'},{status:405});
const expected=String(env?.NTI_TRACE_TOKEN??'');
if(!expected)return Response.json({error:'Tracing access is not configured.'},{status:503});
if((request.headers.get('authorization')??'')!==`Bearer ${expected}`)return Response.json({error:'Unauthorized.'},{status:401});
const kv=env?.NTI_CORPUS;
if(!kv?.list||!kv?.get)return Response.json({error:'Tracing storage is unavailable.'},{status:503});
const prefix=kind==='feedback'?'ops:feedback:':'ops:trace:';
const url=new URL(request.url);
const rawCursor=url.searchParams.get('cursor');
const offset=rawCursor&&/^\\d+$/.test(rawCursor)?Number(rawCursor):0;
if(!Number.isSafeInteger(offset)||offset<0)return Response.json({error:'Invalid cursor.'},{status:400});
const keys=[];
let kvCursor;
do{
  const page=await kv.list({prefix,limit:1000,...(kvCursor?{cursor:kvCursor}:{})});
  keys.push(...page.keys);
  kvCursor=page.list_complete?undefined:page.cursor;
}while(kvCursor);
const records=(await Promise.all(keys.map(async item=>{
  const raw=await kv.get(item.name);
  try{return raw?JSON.parse(raw):null;}catch{return null;}
}))).filter(Boolean);
records.sort((a,b)=>{
  const time=x=>Date.parse(x.createdAt??x.timestamp??'')||Number(String(x.id??'').match(/(\\d{13})/)?.[1]??0);
  return time(b)-time(a);
});
const limit=100;
const pageRecords=records.slice(offset,offset+limit);
const nextOffset=offset+pageRecords.length;
return Response.json({
  records:pageRecords,
  cursor:nextOffset<records.length?String(nextOffset):null,
  complete:nextOffset>=records.length,
  total:records.length
},{headers:{'cache-control':'no-store'}});
}
