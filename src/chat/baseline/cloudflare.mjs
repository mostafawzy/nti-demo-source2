import {sourceLink, socialReply} from '../api.mjs';
import {entity} from '../semantic/entities.mjs';
import {catalogTurn} from '../../catalog.mjs';
import {accountLinks,present,registrationReply,splitGreeting,subjectList,publicAccountAction,explicitTrackStatus,publishedEligibility,scopedSubjectFollowUp} from './preview-turn.mjs';
import {programEvidenceReply,careerEvidenceReply} from './preview-evidence.mjs';
import {trackCitation} from '../navigation.mjs';
import {generateAnswer} from './generation.mjs';
import {Retriever, matchesFilters, PAYLOAD_FIELDS} from './retrieval.mjs';
import packed from './payload-metadata.mjs';

const HOST='rag-confidence-experiment.nti-demo-source2.pages.dev';
const PIPELINE='nti-team-rag-hybrid-e02';
const HYBRID_GENERATION_MIN_SCORE=0;
const PRESENTATION='semantic-v5.1';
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
      const data=Uint8Array.from(atob(packed),s=>s.charCodeAt(0));
      const overlay=await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
      const rows=JSON.parse(raw);
      const pinnedRows=rows.filter(row=>Object.hasOwn(overlay,row.chunk_id));
      const pinnedRaw=rows.length===1123?raw:JSON.stringify(pinnedRows)+'\\n';
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(pinnedRaw));
      const hex=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
      if(hex!==CORPUS_SHA)throw Error('corpus_version_mismatch');
      const byId=new Map();
      let pinnedCount=0;
      for(const row of rows){
        if(byId.has(row.id))throw Error('corpus_id_mismatch');
        const pinned=Object.hasOwn(overlay,row.chunk_id);
        if(pinned)pinnedCount++;
        else if(!(row.metadata?.location_evidence===true&&row.record_type==='location'&&
          row.section_type==='address'&&row.source_url===CONTACT_URL))
          throw Error('corpus_unmapped_chunk');
        const original=pinned?{...row,...overlay[row.chunk_id]}:row;
        const payload=Object.fromEntries(PAYLOAD_FIELDS.map(k=>[k,original[k]??null]));
        payload.text=row.text;
        payload.kind=['faq','faq_pair'].includes(payload.record_type)?'faq':'page';
        payload.url=payload.recommendation_url||payload.source_page_url||payload.source_url;
        byId.set(row.id,payload);
      }
      if(byId.size<1123||pinnedCount!==1123||Object.keys(overlay).length!==1123)
        throw Error('corpus_count_mismatch');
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
export async function retriever(env){
  const c=await corpus(env.NTI_CORPUS);
  const cached=cache.get(env.NTI_INDEX);
  if(cached?.corpus===c&&cached.ai===env.AI)return cached.retriever;
  const r=new Retriever({payloads:c.payloads,sparseSource:'cloudflare-kv',
    embedQuery:q=>embedQuery(env.AI,q),denseSearch:(v,o)=>search(env.NTI_INDEX,c.byId,v,o)});
  cache.set(env.NTI_INDEX,{corpus:c,ai:env.AI,retriever:r});
  return r;
}
export async function baselineStatus(request,env,{hostname=HOST}={}){
  if(new URL(request.url).hostname!==hostname||request.method!=='GET')return json({error:'Not found.'},404);
  if(!hasBindings(env))return json({ready:false,pipeline:PIPELINE},503);
  try{
    const [c,i]=await Promise.all([corpus(env.NTI_CORPUS),env.NTI_INDEX.describe()]);
    const ready=i.vectorCount===1123&&c.byId.size===1123;
    return json({ready,pipeline:PIPELINE,presentation:PRESENTATION,indexed:i.vectorCount,expected:1123},ready?200:503);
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
export async function baselineAsk(request,env,routes,{getRetriever=retriever}={}){
  if(!eligible(request))return json({error:'Not found.'},404);
  if(request.method!=='POST')return json({error:'Send questions using POST.'},405);
  const origin=request.headers.get('origin');
  if(origin&&origin!==new URL(request.url).origin)return json({error:'Origin not allowed.'},403);
  let body;
  try{
    const reader=request.body?.getReader();const decoder=new TextDecoder();let text='',size=0;
    while(reader){const row=await reader.read();if(row.done)break;size+=row.value.byteLength;
      if(size>4096){await reader.cancel();return json({error:'Question is too long.'},413);}
      text+=decoder.decode(row.value,{stream:true});}
    body=JSON.parse(text+decoder.decode());
  }catch{return json({error:'Enter a question.'},400);}
  const incoming=body?.question??body?.message??'';
  if(typeof incoming!=='string'||incoming.length>500)return json({error:'Enter a question of up to 500 characters.'},400);
  const input=incoming.trim();
  const selected=entity(body?.selection);
  const selection=body?.selection==='browse'?'browse':selected?.id;
  const lang=['ar','en'].includes(body?.lang)?body.lang:/\p{Script=Arabic}/u.test(input)?'ar':'en';
  const resolve=url=>sourceLink(url,routes);
  if(body?.control==='browse'||(body?.browseTracks===true&&!input&&selection)){
    const reply=catalogTurn('',body.control==='browse'?(selection??'browse'):selection,resolve).reply;
    return json(reply);
  }
  if(body?.control==='account_links')return json(accountLinks(['sign_in','create_account'],lang==='ar',resolve));
  if(body?.control==='registration_status'&&selected?.categoryId){
    const reply=registrationReply(input,selection,resolve,{fromControl:true});
    if(reply)return json(reply);
  }
  if(!input)return json({error:'Enter a question of up to 500 characters.'},400);
  const social=socialReply(input);
  if(social)return json({answer:social.answer,sources:[],selection:'',historyBoundary:true,refused:false});
  const turn=splitGreeting(input);
  const ar=lang==='ar';
  const show=reply=>json(present(reply,ar,turn.greeted));
  const actions=publicAccountAction(turn.question);
  const exact=actions?accountLinks(actions,ar,resolve)
    :explicitTrackStatus(turn.question)?registrationReply(turn.question,body?.browseTracks===true?selection:undefined,resolve,{allowProgramWide:false})
    :publishedEligibility(turn.question,resolve);
  if(exact)return show(exact);
  if(!body?.browseTracks){
    const programAnswer=programEvidenceReply(turn.question,ar,resolve);
    if(programAnswer)return show(programAnswer);
    const followUp=scopedSubjectFollowUp(turn.question,body?.recentUserTurns,resolve);
    if(followUp)return show(followUp);
    const list=subjectList(turn.question,resolve);
    if(list?.trackList)return show(list);
  }
  if(!hasBindings(env))return json({error:'Cloudflare RAG storage or model binding is missing.'},503);
  const track=body?.browseTracks===true&&selected?.categoryId&&selected?.url?selected:null;
  const question=track ? turn.question+'\nSelected track: '+track.title+' · '+track.program.name : turn.question;
  const id=crypto.randomUUID().replaceAll('-','');
  const started=performance.now();
  const trace={id,pipeline:PIPELINE,corpus_sha256:CORPUS_SHA,index:INDEX,model:MODEL,embedding:EMBEDDING};
  try{
    const r=await getRetriever(env);
    const career=!track&&careerEvidenceReply(turn.question,ar,resolve,r.payloads);
    if(career)return show(career);
    // RagPipeline only passes question and top_k. Widget history stays local, matching the upstream pipeline's stateless behavior.
    const retrieved=await r.retrieve(question,{top_k:5,trace:true});
    const scopedCareer=!track&&careerEvidenceReply(turn.question,ar,resolve,retrieved.hits);
    if(scopedCareer)return show(scopedCareer);
    Object.assign(trace,{query_processing:{language:retrieved.query.language,dialect:retrieved.query.dialect,
      dense_length:retrieved.query.dense_query.length,sparse_length:retrieved.query.sparse_query.length,
      clarification:!!retrieved.query.needs_clarification},filters:safeFilters(retrieved.query.filters),
      candidates:retrieved.candidates,selected:retrieved.hits.map(({chunk_id,score,dense_score,sparse_score})=>({chunk_id,score,dense_score,sparse_score})),
      timing:retrieved.timings_ms,degraded:retrieved.degraded,errors:retrieved.errors});
    let generation = null;
    const answer=await generateAnswer(question,retrieved.hits.map(hit=>({...hit,track_title:hit.track_name})),async messages=>{
      const raw=await env.AI.run(MODEL,{messages,stream:false,temperature:0,chat_template_kwargs:{enable_thinking:false},max_tokens:420});
      if(raw?.usage){trace.usage={input:raw.usage.prompt_tokens,output:raw.usage.completion_tokens};}
      const text=raw?.choices?.[0]?.message?.content??raw?.response;
      if(typeof text!=='string')throw Error('invalid_generation_response');
      return text.replace(/<think>[\s\S]*?<\/think>/gu,'').trim();
    },lang,{messageId:id,minScore:HYBRID_GENERATION_MIN_SCORE,preview:true,resolveCitation:hit=>{
      const track=trackCitation(hit);
      return track?{title:track.title,url:new URL(track.url,CONTACT_URL).href,inline_title:track.title}:null;
    },trace:d=>{generation=d;}});
    trace.generation=generation;
    trace.total_ms=Math.round(performance.now()-started);
    console.info(JSON.stringify(trace));
    if(answer.route){
      const {name,args}=answer.route;
      const outcome=name==='portal_links'?accountLinks(args.actions,ar,resolve)
        : name==='catalog_search'?subjectList(turn.question,resolve,args.topic,args.program_id)
        : registrationReply(turn.question,selection,resolve);
      if(outcome)return show(outcome);
      return show({answer:ar?'مالقيتش نتائج مؤكدة للطلب ده في الكتالوج.':'I couldn’t find verified matches in the catalog.',sources:[],selection:'',refused:true});
    }
    if(answer.disposition==='SOCIAL'&&turn.greeted){
      // A noisy model classification must not discard a substantive greeting-prefixed request.
      const outcome=subjectList(turn.question,resolve);
      if(outcome?.trackList)return show(outcome);
      return show({answer:ar?'ماقدرتش أجاوب على باقي سؤالك من مصادر المعهد.':'I couldn’t verify the rest of your question from NTI’s sources.',sources:[],selection:'',refused:true});
    }
    if(answer.disposition){
      const text=answer.disposition==='SOCIAL'
        ? (ar?'أهلاً بيك! أقدر أساعدك في برامج المعهد والمسارات وشروط التقديم.':'Hello! I can help with NTI programs, tracks, and how to apply.')
        : (ar?'ده برّه تخصصي شوية 😊 لو عندك سؤال عن برامج المعهد أو التقديم، أنا معاك.':'That’s a little outside my area 😊 I can help you explore NTI programs or apply.');
      return json({message_id:id,answer:text,sources:[],selection:'',historyBoundary:true,refused:false});
    }
    const sources=answer.citations.flatMap(c=>{
      const url=resolve(c.url);
      return url?[{...c,url}]:[];
    });
    if(answer.refused){
      sources.push({title:ar?'تواصل مع المعهد':'Contact NTI',url:CONTACT_URL});
      return show({...answer,answer:ar?'مالقيتش إجابة مؤكدة في مصادر المعهد.':'I couldn’t verify this from NTI’s sources.',sources,selection:track?.id??''});
    }
    // Strip display markers only after validation, retaining actual links and citations.
    const display=answer.answer.replace(/[ \t]*\[\p{Nd}+\]/gu,'').replace(/[ \t]+([.,،؛])/gu,'$1').trim();
    return show({...answer,answer:display,sources,selection:track?.id??''});
  }catch{
    console.info(JSON.stringify({...trace,error:'baseline_pipeline_failed',total_ms:Math.round(performance.now()-started)}));
    return json({error:'Baseline response is temporarily unavailable.',message_id:id},503);
  }
}



