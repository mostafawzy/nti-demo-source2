import {sourceLink} from '../api.mjs';
import {entity} from '../semantic/entities.mjs';
import {generateAnswer} from './generation.mjs';
import {Retriever, matchesFilters, toRetrievedChunks, PAYLOAD_FIELDS} from './retrieval.mjs';
import packed from './payload-metadata.mjs';

const HOST='rag-confidence-experiment.nti-demo-source2.pages.dev';
const PIPELINE='nti-team-rag-hybrid-e02';
const HYBRID_GENERATION_MIN_SCORE=0;
const CONTACT_URL='https://www.nti.sci.eg/contact_us.html';
const CORPUS='nti-main-v1:corpus';
const CORPUS_SHA='c8d5c1929eccfeea3a3d7e7ea41de7f07c0bb8962cd078fb482e8e8544139a10';
const INDEX='nti-demo-source2-1123';
const MODEL='@cf/google/gemma-4-26b-a4b-it';
const EMBEDDING='@cf/baai/bge-m3';
const headers={'cache-control':'no-store','x-nti-pipeline':PIPELINE};
const json=(body,status=200)=>Response.json(body,{status,headers});
const eligible=request=>new URL(request.url).hostname===HOST;
const kvCache=new WeakMap();
const hasBindings=env=>!!(env.AI?.run&&env.NTI_INDEX?.query&&env.NTI_CORPUS?.get);
export async function corpus(namespace){
  if(!kvCache.has(namespace)){
    const promise=(async()=>{
      const raw=await namespace.get(CORPUS,'text');
      if(!raw)throw Error('corpus_missing');
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
      const hex=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
      if(hex!==CORPUS_SHA)throw Error('corpus_version_mismatch');
      const data=Uint8Array.from(atob(packed),s=>s.charCodeAt(0));
      const overlay=await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
      const rows=JSON.parse(raw);
      const byId=new Map();
      for(const row of rows){
        if(!Object.hasOwn(overlay,row.chunk_id)||byId.has(row.id))throw Error('corpus_id_mismatch');
        const original={...row,...overlay[row.chunk_id]};
        const payload=Object.fromEntries(PAYLOAD_FIELDS.map(k=>[k,original[k]??null]));
        payload.text=row.text;
        payload.kind=['faq','faq_pair'].includes(payload.record_type)?'faq':'page';
        payload.url=payload.recommendation_url||payload.source_page_url||payload.source_url;
        byId.set(row.id,payload);
      }
      if(byId.size!==1123||Object.keys(overlay).length!==1123)throw Error('corpus_count_mismatch');
      // Qdrant scroll traverses UUID order; BM25 uses the upstream payload projection, not legacy TF postings.
      return {byId,payloads:[...byId].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,v])=>v)};
    })();
    kvCache.set(namespace,promise);
    promise.catch(()=>kvCache.delete(namespace));
  }
  return kvCache.get(namespace);
}
export async function embedQuery(ai,query){
  const raw=await ai.run(EMBEDDING,{text:[query]});
  const v=raw?.data?.[0]?.embedding??raw?.data?.[0];
  if(!Array.isArray(v)||v.length!==1024||!v.every(Number.isFinite))throw Error('invalid_embedding');
  const norm=Math.hypot(...v);
  if(!norm)throw Error('empty_embedding');
  return v.map(x=>x/norm);
}
// The existing index indexes two fields. Other filters need local post-filtering;
// candidates below the provider's 100-result ceiling may be missed.
export async function search(index,byId,vector,{top_k,min_score,filters}){
  const server=Object.fromEntries(Object.entries(filters).filter(([k])=>['initiative_id','track_code'].includes(k)));
  const post=Object.keys(filters).some(k=>!Object.hasOwn(server,k));
  const result=await index.query(vector,{topK:post?100:top_k,returnValues:false,returnMetadata:'none',
    ...(Object.keys(server).length?{filter:server}:{})});
  return result.matches.flatMap(m=>{
    const payload=byId.get(m.id);
    return payload&&Number.isFinite(m.score)&&(min_score==null||m.score>=min_score)&&matchesFilters(payload,filters)
      ?[{...payload,score:m.score}]:[];
  }).slice(0,top_k);
}
const cache=new WeakMap();
async function retriever(env){
  const c=await corpus(env.NTI_CORPUS);
  const cached=cache.get(env.NTI_INDEX);
  if(cached?.corpus===c&&cached.ai===env.AI)return cached.retriever;
  const r=new Retriever({payloads:c.payloads,sparseSource:'cloudflare-kv',
    embedQuery:q=>embedQuery(env.AI,q),denseSearch:(v,o)=>search(env.NTI_INDEX,c.byId,v,o)});
  cache.set(env.NTI_INDEX,{corpus:c,ai:env.AI,retriever:r});
  return r;
}
export async function baselineStatus(request,env){
  if(!eligible(request)||request.method!=='GET')return json({error:'Not found.'},404);
  if(!hasBindings(env))return json({ready:false,pipeline:PIPELINE},503);
  try{
    const [c,i]=await Promise.all([corpus(env.NTI_CORPUS),env.NTI_INDEX.describe()]);
    const ready=i.vectorCount===1123&&c.byId.size===1123;
    return json({ready,pipeline:PIPELINE,indexed:i.vectorCount,expected:1123},ready?200:503);
  }catch{return json({ready:false,pipeline:PIPELINE},503);}
}
function safeFilters(filters){
  const out={};
  for(const [key,value] of Object.entries(filters??{})){
    if(['soft_preferences','student_year','years_since_graduation'].includes(key)||value==null)continue;
    if(typeof value==='string'&&/^[a-zA-Z0-9_-]{1,55}$/.test(value))out[key]=value;
  }
  return out;
}
export async function baselineAsk(request,env,routes){
  if(!eligible(request))return json({error:'Not found.'},404);
  if(request.method!=='POST')return json({error:'Send questions using POST.'},405);
  const origin=request.headers.get('origin');
  if(origin&&origin!==new URL(request.url).origin)return json({error:'Origin not allowed.'},403);
  if(!hasBindings(env))return json({error:'Cloudflare RAG storage or model binding is missing.'},503);
  let body;
  try{
    const reader=request.body?.getReader();const decoder=new TextDecoder();let text='',size=0;
    while(reader){const row=await reader.read();if(row.done)break;size+=row.value.byteLength;
      if(size>4096){await reader.cancel();return json({error:'Question is too long.'},413);}
      text+=decoder.decode(row.value,{stream:true});}
    body=JSON.parse(text+decoder.decode());
  }catch{return json({error:'Enter a question.'},400);}
  const incoming=body?.question??body?.message;
  const label=body?.browseTracks===true?(entity(body?.selection)?.title??entity(body?.selection)?.name):'';
  const question=typeof incoming==='string'?(incoming.trim()||label||''):'';
  if(!question||question.length>500)return json({error:'Enter a question of up to 500 characters.'},400);
  const lang=['ar','en'].includes(body?.lang)?body.lang:/\p{Script=Arabic}/u.test(question)?'ar':'en';
  const id=crypto.randomUUID().replaceAll('-','');
  const started=performance.now();
  const trace={id,pipeline:PIPELINE,corpus_sha256:CORPUS_SHA,index:INDEX,model:MODEL,embedding:EMBEDDING};
  try{
    const r=await retriever(env);
    // RagPipeline only passes question and top_k. Widget history stays local, matching the upstream pipeline's stateless behavior.
    const retrieved=await r.retrieve(question,{top_k:5,trace:true});
    Object.assign(trace,{query_processing:{language:retrieved.query.language,dialect:retrieved.query.dialect,
      dense_length:retrieved.query.dense_query.length,sparse_length:retrieved.query.sparse_query.length,
      clarification:!!retrieved.query.needs_clarification},filters:safeFilters(retrieved.query.filters),
      candidates:retrieved.candidates,selected:retrieved.hits.map(({chunk_id,score,dense_score,sparse_score})=>({chunk_id,score,dense_score,sparse_score})),
      timing:retrieved.timings_ms,degraded:retrieved.degraded,errors:retrieved.errors});
    let generation = null;
    const answer=await generateAnswer(question,toRetrievedChunks(retrieved),async messages=>{
      const raw=await env.AI.run(MODEL,{messages,stream:false,temperature:0,chat_template_kwargs:{enable_thinking:false},max_tokens:420});
      if(raw?.usage){trace.usage={input:raw.usage.prompt_tokens,output:raw.usage.completion_tokens};}
      const text=raw?.choices?.[0]?.message?.content??raw?.response;
      if(typeof text!=='string')throw Error('invalid_generation_response');
      return text.replace(/<think>[\s\S]*?<\/think>/gu,'').trim();
    },lang,{messageId:id,minScore:HYBRID_GENERATION_MIN_SCORE,trace:d=>{generation=d;}});
    trace.generation=generation;
    trace.total_ms=Math.round(performance.now()-started);
    console.info(JSON.stringify(trace));
    const sources=answer.citations.map(c=>({...c,url:sourceLink(c.url,routes)||c.url}));
    // Contact is a navigation link for a refusal, not a retrieved citation.
    if(answer.refused) sources.push({title:lang==='ar'?'تواصل مع المعهد':'Contact NTI',url:CONTACT_URL});
    return json({...answer,sources,selection:''});
  }catch{
    console.info(JSON.stringify({...trace,error:'baseline_pipeline_failed',total_ms:Math.round(performance.now()-started)}));
    return json({error:'Baseline response is temporarily unavailable.',message_id:id},503);
  }
}


