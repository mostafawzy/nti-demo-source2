import {isTrack,isProgram,official} from './facts.mjs';
import {programOverviewHits,selectEvidence,rankCatalogEvidence} from './evidence.mjs';

const contextualFilters=(targets)=>targets.length===1?(isTrack(targets[0])?{
  initiative_id:targets[0].program.corpusId??targets[0].program.id,...(targets[0].code?{track_code:targets[0].code}:{})
}:{initiative_id:targets[0].corpusId??targets[0].id}):{};
const traceRows=hits=>hits.map(({chunk_id,score,dense_score,sparse_score,dense_rank,sparse_rank,title,url,text})=>({chunk_id,score,dense_score,sparse_score,dense_rank,sparse_rank,title:String(title??'').slice(0,180),url:official(url),text:String(text??'').slice(0,1200)}));


// Never share queries, failures or user data across requests.
export function requestRetrieval(trace,deadline=Infinity){
  const embeddings=new Map(),results=new Map();
  let denseCalls=0;
  function search(r,query,opts,sparse=false){
    const key=JSON.stringify([query,opts.filters,opts.top_k,sparse]);
    if(results.has(key)){
      trace.searchHits=(trace.searchHits??0)+1;
      return results.get(key);
    }
    const dense=!sparse&&denseCalls<3;
    if(dense)denseCalls++;
    const remaining=deadline-performance.now();
    if(remaining<=0)return Promise.reject(Object.assign(new Error('Request deadline exceeded'),{code:'REQUEST_DEADLINE_EXCEEDED'}));
    let timer;
    const timeout=Math.max(1,Math.min(9000,remaining));
    const result=Promise.race([
      Promise.resolve().then(()=>r.retrieve(query,dense?opts:{...opts,mode:'sparse'})),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(
        new Error('Retrieval stage timed out'),{code:timeout<9000?'REQUEST_DEADLINE_EXCEEDED':'RETRIEVAL_STAGE_TIMEOUT'})),timeout);})
    ]).finally(()=>clearTimeout(timer));
    results.set(key,result);
    result.catch(()=>results.delete(key));
    return result;
  }
  return async (r,{targets,tool,q,retrievalQuery,topic,diag,budget})=>{
    const comparison=tool==='compare_tracks';
    const scopes=comparison&&targets.length>1?targets.map(e=>[e]):[targets];
    let hits=[],evidence=[],failed=false;
    diag.retrieval=[];
    const retrievalStart=performance.now();
    const foundScopes=await Promise.allSettled(scopes.map(async scope=>{
      const opts={top_k:tool==='search_catalog'?14:comparison?8:tool==='find_official_service'?9:tool==='find_location'?14:tool==='get_eligibility'?18:6,parallel:true,auto_filters:false,filters:contextualFilters(scope),trace:true,embeddingMemo:embeddings};
      const rr=await search(r,retrievalQuery,opts);
      const capture=(x,variant)=>diag.retrieval.push({variant,filters:opts.filters,mode:x.mode,errors:x.errors,stages:x.timings_ms,
        candidates:x.candidates,selected:traceRows(x.hits??[])});
      capture(rr,'primary');
      const conceptScope=hits=>comparison&&scope.length===1&&isProgram(scope[0])?hits.filter(h=>!h.track_code&&!h.track_name):hits;
      const overview=comparison&&scope.length===1&&isProgram(scope[0])?programOverviewHits(r.payloads,scope[0]):[];
      // Address questions often use wording that differs from the official
      // page title ("Contact Us"). Add a sparse, source-oriented recall pass;
      // returned facts still pass the same evidence packing and claim checks.
      let locationHits=[];
      if(tool==='find_location'){
        const directoryQuery=[q,'NTI contact us official premises offices branches Creativa hubs address location',
          'عنوان المعهد المقر الفروع المراكز عناوين التواصل'].join(' ');
        const directoryResult=await search(r,directoryQuery,{...opts,top_k:24},true);
        capture(directoryResult,'location_directory_sparse');
        locationHits=directoryResult.hits??[];
      }
      // Always consider address chunks from the already-indexed official contact page.
      // This is source-backed candidate discovery, not a stored answer or a new corpus entry.
      const contactDirectory=tool==='find_location'?(r.payloads??[]).filter(hit=>
        official(hit.url)?.split('#')[0]==='https://www.nti.sci.eg/contact_us.html'):[];
      let candidates=[...new Map([...contactDirectory,...overview,...conceptScope(rr.hits??[]),...locationHits].map(h=>[h.chunk_id??h.id,h])).values()];
      let scopedEvidence=selectEvidence(candidates,scope,budget.contextBytes,{limits:budget,diversity:tool==='find_official_service'});
      if((!scopedEvidence.length||tool==='search_catalog'&&!rankCatalogEvidence(candidates,topic,scope).length)&&retrievalQuery!==q){
        const retry=await search(r,q,opts,true);
        capture(retry,'original_sparse_retry');
        candidates=[...candidates,...conceptScope(retry.hits??[])];
        scopedEvidence=selectEvidence(candidates,scope,budget.contextBytes,{limits:budget,diversity:tool==='find_official_service'});
      }
      return {candidates,scopedEvidence,failed:rr.result_status==='degraded_empty'};
    }));
    trace.stages.retrieval_ms=(trace.stages.retrieval_ms??0)+Math.round(performance.now()-retrievalStart);
    for(const settled of foundScopes){
      if(settled.status==='rejected'){
        diag.retrieval.push({variant:'primary',errors:['retrieval_failed']});
        failed=true;
        continue;
      }
      const foundScope=settled.value;
      failed||=foundScope.failed;hits.push(...foundScope.candidates);evidence.push(...foundScope.scopedEvidence);
    }
    return {hits,evidence,failed};
  };
}
