import {isTrack,isProgram,official} from './facts.mjs';
import {programOverviewHits,selectEvidence,rankCatalogEvidence} from './evidence.mjs';
import {rerankCandidates} from './reranking.mjs';

const contextualFilters=targets=>targets.length===1?(isTrack(targets[0])?{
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
      const scopedFilters=contextualFilters(scope);
      let scopedFailed=false;
      // Phase 2: retrieve broadly before applying entity scope. The broad pass
      // protects relevant chunks from an incorrect or incomplete early route;
      // the scoped pass is an additional recall path, never a replacement.
      const broadOpts={top_k:comparison?18:tool==='search_catalog'?24:tool==='find_location'?24:tool==='get_eligibility'?22:16,
        parallel:true,auto_filters:false,filters:{},trace:true,embeddingMemo:embeddings};
      const scopedOpts={...broadOpts,top_k:tool==='search_catalog'?16:comparison?12:14,filters:scopedFilters};
      const capture=(x,variant,filters)=>diag.retrieval.push({variant,filters,mode:x.mode,errors:x.errors,stages:x.timings_ms,
        candidates:x.candidates,selected:traceRows(x.hits??[])});
      const scopedPromise=Object.keys(scopedFilters).length
        ?search(r,retrievalQuery,scopedOpts).catch(error=>{
          scopedFailed=true;
          diag.retrieval.push({variant:'scoped_recall',filters:scopedFilters,errors:['scoped_retrieval_failed'],
            code:typeof error?.code==='string'?error.code:'retrieval_failed'});
          return null;
        }):Promise.resolve(null);
      const broadPromise=search(r,retrievalQuery,broadOpts);
      const [scopedResult,broadResult]=await Promise.all([scopedPromise,broadPromise]);
      capture(broadResult,'broad_unfiltered',broadOpts.filters);
      if(scopedResult)capture(scopedResult,'scoped_recall',scopedOpts.filters);
      const conceptScope=found=>comparison&&scope.length===1&&isProgram(scope[0])?found.filter(h=>!h.track_code&&!h.track_name):found;
      const overview=comparison&&scope.length===1&&isProgram(scope[0])?programOverviewHits(r.payloads,scope[0]):[];
      // Address questions often use wording that differs from the official
      // page title ("Contact Us"). Add a source-oriented sparse recall pass.
      let locationHits=[],originalQueryHits=[];
      if(retrievalQuery!==q){
        try{
          const originalResult=await search(r,q,{...broadOpts,top_k:14},true);
          capture(originalResult,'original_query_sparse',{});
          originalQueryHits=originalResult.hits??[];
        }catch(error){diag.retrieval.push({variant:'original_query_sparse',errors:['original_query_retrieval_failed']});}
      }
      if(tool==='find_location'){
        const directoryQuery=[q,'NTI contact us official premises offices branches Creativa hubs address location',
          'عنوان المعهد المقر الفروع المراكز عناوين التواصل'].join(' ');
        try{
          const directoryResult=await search(r,directoryQuery,{...broadOpts,top_k:28},true);
          capture(directoryResult,'location_directory_sparse',{});
          locationHits=directoryResult.hits??[];
        }catch(error){diag.retrieval.push({variant:'location_directory_sparse',errors:['location_retrieval_failed']});}
      }
      const contactDirectory=tool==='find_location'?(r.payloads??[]).filter(hit=>
        official(hit.url)?.split('#')[0]==='https://www.nti.sci.eg/contact_us.html'):[];
      const merged=[...contactDirectory,...overview,...conceptScope(broadResult.hits??[]),
        ...conceptScope(scopedResult?.hits??[]),...originalQueryHits,...locationHits];
      const uniqueCandidates=[...new Map(merged.map(h=>[h.chunk_id??h.id,h])).values()];
      const candidates=tool==='find_location'?uniqueCandidates:
        rerankCandidates(uniqueCandidates,retrievalQuery,{targets:scope,limit:tool==='search_catalog'?36:28});
      diag.reranking={input:uniqueCandidates.length,output:candidates.length,top:candidates.slice(0,10).map(h=>({chunk_id:h.chunk_id??h.id,score:h.rerank_score,coverage:h.rerank_diagnostics?.coverage}))};
      let scopedEvidence=selectEvidence(candidates,scope,budget.contextBytes,{limits:budget,diversity:tool==='find_official_service'});
      if((!scopedEvidence.length||tool==='search_catalog'&&!rankCatalogEvidence(candidates,topic,scope).length)&&retrievalQuery!==q){
        const retry=await search(r,q,broadOpts,true);
        capture(retry,'original_sparse_retry',{});
        const expanded=[...candidates,...conceptScope(retry.hits??[])];
        const unique=[...new Map(expanded.map(h=>[h.chunk_id??h.id,h])).values()];
        scopedEvidence=selectEvidence(unique,scope,budget.contextBytes,{limits:budget,diversity:tool==='find_official_service'});
        return {candidates:unique,scopedEvidence,failed:scopedFailed||broadResult.result_status==='degraded_empty'&&(!scopedResult||scopedResult.result_status==='degraded_empty')};
      }
      return {candidates,scopedEvidence,failed:scopedFailed||broadResult.result_status==='degraded_empty'&&(!scopedResult||scopedResult.result_status==='degraded_empty')};
    }));
    trace.stages.retrieval_ms=(trace.stages.retrieval_ms??0)+Math.round(performance.now()-retrievalStart);
    for(const settled of foundScopes){
      if(settled.status==='rejected'){
        diag.retrieval.push({variant:'broad_unfiltered',errors:['retrieval_failed']});
        failed=true;
        continue;
      }
      const foundScope=settled.value;
      failed||=foundScope.failed;hits.push(...foundScope.candidates);evidence.push(...foundScope.scopedEvidence);
    }
    return {hits,evidence,failed};
  };
}
