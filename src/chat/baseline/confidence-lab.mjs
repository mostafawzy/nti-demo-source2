import {corpus,embedQuery,search} from './cloudflare.mjs';
import {Retriever,toRetrievedChunks} from './retrieval.mjs';
import {generateAnswer} from './generation.mjs';

const HOST='rag-confidence-experiment.nti-demo-source2.pages.dev';
const MODEL='@cf/google/gemma-4-26b-a4b-it';
const EMBEDDING='@cf/baai/bge-m3';
const CASES=[
  'ايه التراكات المناسبة لحد عايز يشتغل Data Engineer؟',
  'تراك devops',
  'عمل دائرة pcb',
];
// Independent development cases only; the three target questions never select the threshold.
// Binary labels denote availability of relevant NTI evidence, not answer correctness.
const DEV=[
  ['What is the NTI Agentic AI Developer track I017?',true],
  ['شروط التدريب الصيفي في المعهد القومي للاتصالات',true],
  ['Where is the headquarters of the National Telecommunication Institute?',true],
  ['برنامج Huawei Egyptian Talents Academy في NTI',true],
  ['How do I bake an apple pie?',false],
  ['ما سرعة كوكب المريخ حول الشمس؟',false],
  ['What is the admission deadline for computer science at Stanford University?',false],
  ['How can I renew my Cairo driving license?',false],
];
const headers={'cache-control':'no-store','x-robots-tag':'noindex, nofollow','referrer-policy':'no-referrer'};
const json=(data,status=200)=>Response.json(data,{status,headers});
const exact=d=>JSON.stringify(d);

async function auth(key,expectedHash){
  if(typeof expectedHash!=='string'||!/^[0-9a-f]{64}$/.test(expectedHash))return false;
  if(typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key))return false;
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
  const hex=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
  let mismatch=0;for(let i=0;i<64;i++)mismatch|=hex.charCodeAt(i)^expectedHash.charCodeAt(i);
  return mismatch===0;
}
async function makeRetriever(env){
  const c=await corpus(env.NTI_CORPUS);
  const embeddings=new Map();
  let calls=0;
  const r=new Retriever({payloads:c.payloads,sparseSource:'cloudflare-kv',
    embedQuery:q=>{if(!embeddings.has(q)){calls++;embeddings.set(q,embedQuery(env.AI,q));}return embeddings.get(q);},
    denseSearch:(v,o)=>search(env.NTI_INDEX,c.byId,v,o)
  });
  return {r,c,embeddingCalls:()=>calls};
}
const score=r=>Math.max(-1,...r.hits.map(x=>x.dense_score).filter(Number.isFinite));
export function calibrate(cases){
  const ds=[...new Set(cases.map(c=>c.score))].sort((a,b)=>a-b);
  const thresholds=[-1,...ds.slice(1).map((v,i)=>(ds[i]+v)/2),1.000001];
  const pos=cases.filter(c=>c.label===true).length, neg=cases.length-pos;
  if(!pos||!neg)throw Error('need_both_classes');
  return thresholds.map(threshold=>{
    const tp=cases.filter(x=>x.label&&x.score>=threshold).length;
    const tn=cases.filter(x=>!x.label&&x.score<threshold).length;
    return {threshold,tp,tn,fp:neg-tn,fn:pos-tp,balanced_accuracy:(tp/pos+tn/neg)/2};
  }).sort((a,b)=>b.balanced_accuracy-a.balanced_accuracy||b.tn-a.tn||b.threshold-a.threshold)[0];
}
async function runCalibration(env){
  const {r,embeddingCalls}=await makeRetriever(env);
  const cases=[];
  for(const [question,label] of DEV){
    const hits=await r.retrieve(question,{top_k:5,trace:true});
    cases.push({question,label,score:score(hits),degraded:hits.degraded,errors:hits.errors,
      evidence:hits.hits.map(({chunk_id,title,url,dense_score})=>({chunk_id,title,url,dense_score}))});
  }
  if(cases.some(c=>c.degraded))return {cases,embeddingCalls:embeddingCalls(),failure:'calibration_retrieval_degraded'};
  return {method:'best balanced accuracy on separate 4 positive / 4 negative cases; ties prefer specificity and higher thresholds',
    chosen:calibrate(cases),cases,embeddingCalls:embeddingCalls()};
}
async function generate(env,question,rows,lang,minScore){
  let modelCalls=0, modelError=null, rawModelOutput=null, usage=null, diagnostics=null;
  const started=performance.now();
  let output=null;
  try{
    output=await generateAnswer(question,toRetrievedChunks(rows),async messages=>{
      modelCalls++;
      try{
        const raw=await env.AI.run(MODEL,{messages,stream:false,temperature:0,chat_template_kwargs:{enable_thinking:false},max_tokens:420});
        usage=raw?.usage??null;
        const text=raw?.choices?.[0]?.message?.content??raw?.response;
        if(typeof text!=='string')throw Error('invalid_generation_response');
        rawModelOutput=text.replace(/<think>[\s\S]*?<\/think>/gu,'').trim();
        return rawModelOutput;
      }catch(e){modelError=String(e?.message??e).slice(0,320);throw e;}
    },lang,{minScore,trace:d=>{diagnostics=d;}});
  }catch{}
  return {
    before:rows.hits.length, after:diagnostics?.usableCount??null,
    scores:rows.hits.map(h=>({chunk_id:h.chunk_id,score:h.score})),minScore,
    llmCalled:modelCalls>0,modelCalls, modelError,rawModelOutput,usage,diagnostics,output,
    abstention:modelError?'provider_error':diagnostics?.refusal??null,
    generationMs:Math.round(performance.now()-started)
  };
}
function trace(r,c){
  const index=new Map(c.payloads.map(p=>[p.chunk_id,p]));
  const names=rows=>(rows??[]).map(x=>({...x,title:index.get(x.chunk_id)?.title??null,url:index.get(x.chunk_id)?.url??null}));
  return {query:r.query, status:r.result_status,degraded:r.degraded,errors:r.errors,timing:r.timings_ms,
    dense:names(r.candidates?.dense),bm25:names(r.candidates?.sparse),
    rrf:names(r.candidates?.fusion).map((x,i)=>({...x,rank:i+1})),
    hits:r.hits.map(({chunk_id,record_id,title,url,text,score,dense_score,sparse_score,fusion_score,dense_rank,sparse_rank})=>
      ({chunk_id,record_id,title,url,text,score,dense_score,sparse_score,fusion_score,dense_rank,sparse_rank}))};
}
async function runOne(env,number,threshold){
  const question=CASES[number],lang='ar';
  const {r,c,embeddingCalls}=await makeRetriever(env);
  const hybrid=await r.retrieve(question,{top_k:5,trace:true});
  const dense=await r.retrieve(question,{top_k:5,mode:'dense',trace:true});
  const confidence=score(hybrid);
  const E00=await generate(env,question,hybrid,lang,0.35);
  const E01=await generate(env,question,dense,lang,0.35);
  const E02=await generate(env,question,hybrid,lang,0);
  let E03;
  if(threshold===null){E03={status:'not_run',reason:'no valid independent calibration'};}
  else if(confidence<threshold){
    E03={...await generate(env,question,hybrid,lang,0.35),confidence,threshold,
      after:0,abstention:'calibrated_dense_confidence_below_threshold'};
  }else E03={...await generate(env,question,hybrid,lang,0),confidence,threshold};
  const result={correlation:crypto.randomUUID(),question,model:MODEL,embedding:EMBEDDING,embeddingCalls:embeddingCalls(),
    hybrid:trace(hybrid,c),denseOnly:trace(dense,c),E00,E01,E02,E03};
  console.info(exact({type:'nti_confidence_lab',correlation:result.correlation,case:number,
    query:hybrid.query,hybrid:hybrid.candidates,denseOnly:dense.candidates,
    stages:Object.fromEntries(Object.entries({E00,E01,E02,E03}).map(([k,v])=>[k,{before:v.before,after:v.after,
      scores:v.scores,llmCalled:v.llmCalled,abstention:v.abstention,modelError:!!v.modelError}]))}));
  return result;
}
const PAGE=`<!doctype html><html lang="en"><meta charset="utf-8"><title>NTI Confidence Experiment</title>
<h1>NTI Confidence Experiment</h1><p>Private fixed-case evaluation. Does not change production or the reference baseline.</p>
<form id="run"><label>Experiment key <input type="password" name="key" required autocomplete="off"></label><button>Run controlled experiment</button></form>
<pre id="progress" role="status"></pre><a hidden id="report" download="nti-confidence-live.json">Download experiment results</a><pre id="summary"></pre>
<script>
document.querySelector('#run').addEventListener('submit',async e=>{
 e.preventDefault(); const form=e.currentTarget; const key=new FormData(form).get('key');
 form.reset();const button=form.querySelector('button');button.disabled=true;
 const out=document.querySelector('#progress'),link=document.querySelector('#report');
 const results={capturedAt:new Date().toISOString(),caseResults:[]};
 async function post(data){
   const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,...data})});
   const j=await r.json();if(!r.ok)throw Error(j.error||'HTTP '+r.status);return j;
 }
 function save(){link.href=URL.createObjectURL(new Blob([JSON.stringify(results,null,2)],{type:'application/json'}));link.hidden=false;}
 try {
   out.textContent='Calibrating on the separate eight-question development set…';
   results.calibration=await post({step:'calibrate'});save();
   for(let i=0;i<3;i++){
     out.textContent='Running case '+(i+1)+' of 3…';
     results.caseResults.push(await post({step:'case',index:i,threshold:results.calibration.chosen?.threshold??null}));save();
   }
   out.textContent='Completed '+results.caseResults.length+' cases.';
   document.querySelector('#summary').textContent=JSON.stringify({calibration:results.calibration.chosen??results.calibration.failure,
     answers:results.caseResults.map(r=>[r.question,...['E00','E01','E02','E03'].map(k=>({mode:k,before:r[k].before,after:r[k].after,llm:r[k].llmCalled,reason:r[k].abstention,refused:r[k].output?.refused??null,error:r[k].modelError??null}))])},null,2);
 }catch(err){out.textContent=String(err);if(results.calibration)save();}finally{button.disabled=false;}
});
</script></html>`;
export async function confidenceLab(request,env){
  const url=new URL(request.url);
  if(url.hostname!==HOST)return json({error:'Not found'},404);
  if(request.method==='GET')return new Response(PAGE,{headers:{...headers,'content-type':'text/html;charset=utf-8',
     'content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}});
  if(request.method!=='POST'||request.headers.get('origin')!==url.origin)return json({error:'Not found'},404);
  let body;
  try{const s=await request.text();if(s.length>500)return json({error:'Invalid request'},400);body=JSON.parse(s);}
  catch{return json({error:'Invalid request'},400);}
  if(!await auth(body?.key,env.NTI_EXPERIMENT_KEY_SHA256))return json({error:'Not found'},404);
  try{
    if(body.step==='calibrate')return json(await runCalibration(env));
    if(body.step==='case'&&Number.isInteger(body.index)&&body.index>=0&&body.index<CASES.length&&
      (body.threshold===null||(typeof body.threshold==='number'&&body.threshold>=-1&&body.threshold<=1.000001)))
      return json(await runOne(env,body.index,body.threshold));
  }catch(e){return json({error:'Experiment stage failed: '+String(e?.message??e).slice(0,160)},502);}
  return json({error:'Invalid experiment stage'},400);
}
