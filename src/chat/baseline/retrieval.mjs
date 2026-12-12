// Port of backend/app/retrieval/retriever.py pinned to d2661174aae33b69f7e31c3f49dce9eae77b238b.
// The adapter supplies synchronized payloads and a dense index; this core owns ranking.
import {QueryProcessor, tokenizeForLexical} from './query.mjs';

export const RetrievalDefaults = Object.freeze({
  default_mode:'hybrid', default_top_k:5, dense_top_k:20, sparse_top_k:20,
  rrf_k:60, dense_min_score:0.35, sparse_min_score:0, hybrid_min_score:0,
  k1:1.2, b:0.75, max_chunks_per_record:2, expand_adjacent:false, fail_open:true,
});

const EXPLICIT_FIELDS=['language','initiative_id','record_type','section_type','category_id','track_code'];
const DEFAULT_FILTERS=Object.fromEntries([...EXPLICIT_FIELDS,'audience','student_year','years_since_graduation'].map(x=>[x,null]));
const VALID_MODES=new Set(['dense','sparse','hybrid']);
const VALID_AUDIENCES=new Set(['students','graduates','employees']);
const pySpaces=/[\p{White_Space}\u001c-\u001f]+/u;
const trim=s=>s.replace(/^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu,'');
const isObj=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const present=x=>x!=null&&x!==''&&!(Array.isArray(x)&&x.length===0);
const modeOf=(value)=>String(value).toLowerCase();
const ms=(t)=>performance.now()-t;
const rounded=(n)=>Math.round(n*1000)/1000;
const scoreOf=(item)=>{
  if (item.score == null || item.score === '' || !Number.isFinite(Number(item.score))) throw new TypeError('Invalid retrieval score');
  return Number(item.score);
};
const orderedText=(a,b)=>{
  if(a===b)return 0;
  const ai=Array.from(a), bi=Array.from(b);
  for(let i=0;i<Math.min(ai.length,bi.length);i++){
    const n=ai[i].codePointAt(0)-bi[i].codePointAt(0);
    if(n)return n;
  }
  return ai.length-bi.length;
};

export function validateFilters(filters={}){
  const data={...DEFAULT_FILTERS,soft_preferences:{},...filters};
  for(const key of EXPLICIT_FIELDS){
    if(data[key] == null)continue;
    if(typeof data[key]!=='string') throw new TypeError('Expected string filter: '+key);
    data[key]=trim(data[key])||null;
  }
  if(data.track_code!=null)data.track_code=data.track_code.toUpperCase();
  if(data.audience!=null&&!VALID_AUDIENCES.has(data.audience))throw new RangeError('Invalid audience filter');
  if(data.student_year!=null&&(!Number.isInteger(data.student_year)||data.student_year<1||data.student_year>5))throw new RangeError('Invalid student_year filter');
  if(data.years_since_graduation!=null&&(!Number.isInteger(data.years_since_graduation)||data.years_since_graduation<0))throw new RangeError('Invalid years_since_graduation filter');
  return data;
}

export function matchesFilters(payload,filters){
  if(!filters)return true;
  for(const key of EXPLICIT_FIELDS)if(filters[key]&&payload[key]!==filters[key])return false;
  const meta=isObj(payload.metadata)?payload.metadata:{};
  const audience=meta.audience_type;
  if(filters.audience&&present(audience)&&!(Array.isArray(audience)?audience.includes(filters.audience):audience===filters.audience))return false;
  const years=meta.student_years_allowed;
  if(filters.student_year!=null&&present(years)&&!(Array.isArray(years)?years.some(y=>Number(y)===filters.student_year):Number(years)===filters.student_year))return false;
  const maxGrad=meta.max_years_since_graduation;
  if(filters.years_since_graduation!=null&&maxGrad!=null&&Number(maxGrad)<filters.years_since_graduation)return false;
  return true;
}

export function buildSparseDocumentText(payload){
  const parts=[];
  for(const [label,key] of [['Initiative','initiative'],['Category','category'],['Track','track_name'],['Track code','track_code'],['Title','title']]){
    if(payload[key])parts.push(label+': '+payload[key]);
  }
  if(Array.isArray(payload.heading_path)){
    const hp=payload.heading_path.filter(Boolean).join(' > ');
    if(hp)parts.push(hp);
  }
  if(payload.text)parts.push(String(payload.text));
  return parts.join('\n');
}

export const PAYLOAD_FIELDS=Object.freeze(('chunk_id record_id doc_id parent_id initiative_id initiative category_id category category_type track_id track_name track_code record_type section_type title heading_path source_url source_page_url page_url initiative_url category_url recommendation_url apply_url registration_status language scraped_at content_hash section_hash chunk_index chunk_count previous_chunk_id next_chunk_id dataset_version metadata token_count word_count').split(' '));
const kindOf=p=>['faq','faq_pair'].includes(p.record_type)?'faq':'page';
const urlOf=p=>p.recommendation_url||p.source_page_url||p.source_url||'';

export function normalizePayload(raw){
  if(['chunk_id','url','kind','text'].every(k=>Object.hasOwn(raw,k)))return {...raw};
  if(Object.hasOwn(raw,'embedding_text')){
    const p=Object.fromEntries(PAYLOAD_FIELDS.map(k=>[k,raw[k]??null]));
    return {...p,text:raw.text,kind:kindOf(raw),url:urlOf(raw)};
  }
  const defaults={chunk_id:raw.id??null, kind:kindOf(raw), url:urlOf(raw),title:raw.track_name||raw.initiative||'NTI'};
  return {...defaults,...raw};
}

export class BM25SparseIndex{
  constructor(payloads,{k1=RetrievalDefaults.k1,b=RetrievalDefaults.b,source='memory'}={}){
    Object.assign(this,{k1,b,source,docs:[],by_chunk_id:new Map(),postings:new Map(),doc_lengths:[],idf:new Map()});
    for(const raw of payloads){
      if(raw.indexable===false)continue;
      const payload=normalizePayload(raw), cid=payload.chunk_id;
      if(cid&&this.by_chunk_id.has(String(cid)))continue;
      const docIdx=this.docs.length;
      this.docs.push(payload);
      if(cid)this.by_chunk_id.set(String(cid),payload);
      const tokens=tokenizeForLexical(buildSparseDocumentText(payload)), counts=new Map();
      this.doc_lengths.push(tokens.length);
      for(const t of tokens)counts.set(t,(counts.get(t)??0)+1);
      for(const [t,f] of counts){
        if(!this.postings.has(t))this.postings.set(t,[]);
        this.postings.get(t).push([docIdx,f]);
      }
    }
    this.size=this.docs.length;
    this.avg_dl=this.size?this.doc_lengths.reduce((acc,n)=>acc+n,0)/this.size:0;
    for(const [term,posting] of this.postings){
      this.idf.set(term,Math.log((this.size-posting.length+0.5)/(posting.length+0.5)+1.0));
    }
  }

  search(query,{top_k=20,filters=null,min_score=0}={}){
    if(!query||!trim(query)||!this.size||top_k<=0)return [];
    const terms=new Set(tokenizeForLexical(query)), scores=new Map();
    for(const term of terms){
      const posting=this.postings.get(term);
      if(!posting)continue;
      const idf=this.idf.get(term), avg=this.avg_dl||1;
      for(const [idx,tf] of posting){
        const denom=tf+this.k1*(1-this.b+this.b*(this.doc_lengths[idx]/avg));
        scores.set(idx,(scores.get(idx)??0)+idf*((tf*(this.k1+1))/(denom||1)));
      }
    }
    const candidates=[];
    for(const [idx,score] of scores){
      if(score<=min_score||!matchesFilters(this.docs[idx],filters))continue;
      candidates.push([score,String(this.docs[idx].chunk_id||idx),this.docs[idx]]);
    }
    candidates.sort((a,b)=>b[0]-a[0]||orderedText(a[1],b[1]));
    return candidates.slice(0,top_k).map(([score,,p])=>({score,...p}));
  }
}

const optionalHitFields=('chunk_id record_id doc_id parent_id source_url source_page_url page_url apply_url recommendation_url initiative initiative_id initiative_url category category_id category_url track_id track_name track_code record_type section_type language registration_status scraped_at dataset_version token_count word_count source_file table_header_repeated semantic_break_before chunk_index chunk_count previous_chunk_id next_chunk_id').split(' ');
function buildHit(payload,score,method,{dense_score=null,sparse_score=null,fusion_score=null,dense_rank=null,sparse_rank=null}={}){
  return {...Object.fromEntries(optionalHitFields.map(k=>[k,payload[k]??null])),
    text:payload.text||'',title:payload.title||payload.track_name||payload.initiative||'',
    url:payload.url||urlOf(payload),kind:['page','faq'].includes(payload.kind)?payload.kind:kindOf(payload),
    heading_path:Array.isArray(payload.heading_path)?[...payload.heading_path]:[],
    source_span:Array.isArray(payload.source_span)?[...payload.source_span]:null,
    shared_modules:Array.isArray(payload.shared_modules)?[...payload.shared_modules]:[],
    metadata:isObj(payload.metadata)?{...payload.metadata}:{},
    score,rank:null,dense_score,sparse_score,fusion_score,dense_rank,sparse_rank,
    retrieval_method:method,adjacent_chunks:[]};
}

// The upstream synthetic key hashes exact raw text when chunk_id is missing.
// In-memory exact text equality has the same identity semantics without hashing private text.
const hitKey=h=>h.chunk_id?'cid:'+String(h.chunk_id):'fallback:'+JSON.stringify([String(h.record_id||''),h.text||'']);
export function fuseRRF(denseHits,sparseHits,{rrf_k=60,min_fusion_score=0}={}){
  const items=new Map(), dense=new Map(), sparse=new Map();
  for(const [list,info] of [[denseHits,dense],[sparseHits,sparse]]){
    list.forEach((h,i)=>{
      const key=hitKey(h);
      if(!info.has(key))info.set(key,[i+1,scoreOf(h)]);
      if(!items.has(key))items.set(key,h);
    });
  }
  const hits=[];
  for(const [key,p] of items){
    const [dense_rank,dense_score]=dense.get(key)??[null,null];
    const [sparse_rank,sparse_score]=sparse.get(key)??[null,null];
    const score=(dense_rank===null?0:1/(rrf_k+dense_rank))+(sparse_rank===null?0:1/(rrf_k+sparse_rank));
    if(score<min_fusion_score)continue;
    hits.push(buildHit(p,score,'hybrid',{dense_score,sparse_score,fusion_score:score,dense_rank,sparse_rank}));
  }
  const best=h=>Math.min(h.dense_rank||1e9,h.sparse_rank||1e9);
  return hits.sort((a,b)=>b.score-a.score||best(a)-best(b)||orderedText(a.chunk_id||'',b.chunk_id||''));
}

export function selectResults(candidates,{top_k=5,max_chunks_per_record=2}={}){
  const selected=[], ids=new Set(), texts=new Set(), counts=new Map();
  for(const h of candidates){
    const id=h.chunk_id, record=h.record_id;
    if(id&&ids.has(id))continue;
    const words=h.text.split(pySpaces).filter(Boolean).join(' ');
    if(words&&texts.has(words))continue;
    const count=counts.get(record)??0;
    if(max_chunks_per_record&&record&&count>=max_chunks_per_record)continue;
    if(id)ids.add(id);
    if(words)texts.add(words);
    if(record)counts.set(record,count+1);
    selected.push({...h,rank:selected.length+1});
    if(selected.length>=top_k)break;
  }
  return selected;
}

function attachAdjacent(hits,sparseIndex){
  const ids=new Set(hits.map(x=>x.chunk_id).filter(Boolean));
  const lookup=sparseIndex.by_chunk_id;
  if(!lookup)return;
  for(const h of hits){
    for(const [relation,id] of [['previous',h.previous_chunk_id],['next',h.next_chunk_id]]){
      if(!id||ids.has(id))continue;
      const nb=lookup.get(id);
      if(!nb||nb.record_id!==h.record_id)continue;
      h.adjacent_chunks.push({chunk_id:id,relation,chunk_index:nb.chunk_index??null,text:nb.text||'',
        table_header_repeated:nb.table_header_repeated??null,semantic_break_before:nb.semantic_break_before??null});
    }
  }
}

export const toRetrievedChunks=response=>response.hits.map(({text,url,title,score,kind})=>({text,url,title,score,kind}));
const traceRows=hits=>hits.map((h,i)=>({chunk_id:h.chunk_id??null,rank:i+1,score:h.score}));

export class Retriever{
  constructor({payloads=[],embedQuery,denseSearch,sparseIndex,queryProcessor,sparseSource='memory',...opts}={}){
    this.config={...RetrievalDefaults,...opts};
    this.config.default_mode=modeOf(this.config.default_mode);
    if(!VALID_MODES.has(this.config.default_mode))throw new RangeError('Unsupported retrieval mode');
    this.embedQuery=embedQuery;
    this.denseSearch=denseSearch;
    this.queryProcessor=queryProcessor??new QueryProcessor();
    this.sparseSource=sparseSource;
    this.sparseIndex=sparseIndex??null;
    this.payloads=payloads;
  }
  getSparseIndex(){
    return this.sparseIndex??=new BM25SparseIndex(this.payloads,{k1:this.config.k1,b:this.config.b,source:this.sparseSource});
  }
  async retrieve(query, opts={}){
    const start=performance.now(), c=this.config;
    const mode=modeOf(opts.mode??c.default_mode);
    if(!VALID_MODES.has(mode))throw new RangeError('Unsupported retrieval mode');
    const k=opts.top_k??c.default_top_k, dK=opts.dense_top_k??c.dense_top_k, sK=opts.sparse_top_k??c.sparse_top_k, rrfK=opts.rrf_k??c.rrf_k;
    if([k,dK,sK,rrfK].some(x=>x<1))throw new RangeError('top_k, dense_top_k, sparse_top_k, and rrf_k must all be >= 1');
    const qStart=performance.now();
    const processed=await this.queryProcessor.process(query,{
      conversation_context:opts.conversation_context,
      explicit_filters:opts.filters, enable_auto_filters:opts.auto_filters,enable_expansion:opts.enable_expansion,
    });
    const filters=validateFilters(processed.filters), q={...processed,filters}, timing={query_processing_ms:rounded(ms(qStart))};
    const res={query:q,mode,hits:[],result_status:'ok',max_dense_score:null,below_dense_threshold:false,
      dense_candidate_count:0,sparse_candidate_count:0,sparse_source:null,latency_ms:0,timings_ms:timing,degraded:false,errors:[]};
    if(q.is_empty){
      res.result_status='empty_query';res.sparse_source=this.sparseIndex?.source??null;
      res.latency_ms=ms(start);timing.total_ms=rounded(res.latency_ms);return res;
    }
    Object.assign(timing,{embedding_ms:0,dense_search_ms:0,sparse_search_ms:0,fusion_ms:0,selection_ms:0});
    const dMin=mode==='dense'?(opts.min_score??c.dense_min_score):null;
    const sMin=mode==='sparse'?(opts.min_score??c.sparse_min_score):c.sparse_min_score;
    const hMin=mode==='hybrid'?(opts.min_score??c.hybrid_min_score):c.hybrid_min_score;
    let dense=[], sparse=[], candidates, denseError, sparseError;
    const runDense=async()=>{
      if(mode==='sparse')return;
      const dLimit=mode==='dense'?(c.max_chunks_per_record?2*k:k):Math.max(dK,k);
      try{
        const t=performance.now();
        const cache=opts.embeddingMemo;
        if(cache&&!cache.has(q.dense_query))cache.set(q.dense_query,Promise.resolve().then(()=>this.embedQuery(q.dense_query)));
        const vector=await (cache?cache.get(q.dense_query):this.embedQuery(q.dense_query));
        timing.embedding_ms=rounded(ms(t));
        const tD=performance.now();
        const hard=Object.fromEntries(Object.keys(DEFAULT_FILTERS).filter(key=>filters[key]!=null&&filters[key]!=='').map(key=>[key,filters[key]]));
        dense=await this.denseSearch(vector,{top_k:dLimit,min_score:dMin,filters:hard});
        timing.dense_search_ms=rounded(ms(tD));
      }catch(e){denseError=e;res.errors.push('dense_retrieval_error');if(!c.fail_open&&mode==='dense')throw e;}
    };
    const runSparse=async()=>{
      if(mode==='dense')return;
      const sLimit=mode==='sparse'?(c.max_chunks_per_record?2*k:k):Math.max(sK,k);
      try{
        const index=this.getSparseIndex();res.sparse_source=index.source;
        const t=performance.now();
        sparse=await index.search(q.sparse_query,{top_k:sLimit,filters,min_score:sMin});
        timing.sparse_search_ms=rounded(ms(t));
      }catch(e){sparseError=e;res.errors.push('sparse_retrieval_error');if(!c.fail_open&&mode==='sparse')throw e;}
    };
    if(opts.parallel&&mode==='hybrid')await Promise.all([runDense(),runSparse()]);
    else{await runDense();await runSparse();}
    res.errors.sort();
    if(mode==='dense')candidates=dense.flatMap((h,i)=>{
      const score=scoreOf(h);
      return dMin===null||score>=dMin?[buildHit(h,score,'dense',{dense_score:score,dense_rank:i+1})]:[];
    });
    else if(mode==='sparse')candidates=sparse.map((h,i)=>{const score=scoreOf(h);return buildHit(h,score,'sparse',{sparse_score:score,sparse_rank:i+1});});
    else{
      if((denseError||sparseError)&&!dense.length&&!sparse.length&&!c.fail_open)throw new AggregateError([denseError,sparseError].filter(Boolean),'Hybrid retrieval failed');
      const t=performance.now();
      candidates=fuseRRF(dense,sparse,{rrf_k:rrfK,min_fusion_score:hMin});
      timing.fusion_ms=rounded(ms(t));
    }
    const tSel=performance.now();
    const selected=selectResults(candidates,{top_k:k,max_chunks_per_record:c.max_chunks_per_record});
    if((opts.expand_adjacent??c.expand_adjacent)&&selected.length){
      try{attachAdjacent(selected,this.getSparseIndex());}catch{/* upstream silently skips missing neighbor index */}
    }
    timing.selection_ms=rounded(ms(tSel));
    res.latency_ms=ms(start);timing.total_ms=rounded(res.latency_ms);
    const denseScores=selected.map(h=>h.dense_score).filter(n=>n!==null);
    res.max_dense_score=denseScores.length?Math.max(...denseScores):null;
    res.below_dense_threshold=res.max_dense_score!==null&&res.max_dense_score<c.dense_min_score;
    res.hits=selected;
    res.dense_candidate_count=dense.length;res.sparse_candidate_count=sparse.length;
    res.degraded=res.errors.length!==0;
    res.result_status=res.degraded?(selected.length?'degraded_partial':'degraded_empty'):
      q.needs_clarification?'needs_clarification':selected.length?'ok':'no_results';
    // Internal-only diagnostics: IDs and scores, never raw queries/provider exceptions.
    if(opts.trace)res.candidates={dense:traceRows(dense),sparse:traceRows(sparse),
      fusion:mode==='hybrid'?candidates.map(({chunk_id,score,dense_rank,sparse_rank})=>({chunk_id,score,dense_rank,sparse_rank})):[]};
    return res;
  }
}

