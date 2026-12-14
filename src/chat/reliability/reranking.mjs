import {tokenizeForLexical} from '../baseline/query.mjs';

const unique=values=>[...new Set(values)];
const tokens=value=>unique(tokenizeForLexical(String(value??'')));
const normalizedRank=value=>Number.isFinite(value)&&value>0?1/(60+value):0;

// Lightweight post-fusion reranking. It does not replace the dense/sparse
// retriever: it reorders only returned candidates using query coverage,
// source ranks, and exact phrase evidence.
export function rerankCandidates(rows,query,{targets=[],limit=32}={}){
  const terms=tokens(query).filter(token=>token.length>1);
  const targetIds=new Set(targets.flatMap(target=>[target.id,target.corpusId,target.program?.id,target.program?.corpusId].filter(Boolean)));
  const ranked=(rows??[]).map((row,index)=>{
    const text=tokens([row.title,row.heading_path?.join(' '),row.text].join(' '));
    const present=new Set(text);
    const covered=terms.filter(term=>present.has(term));
    const coverage=terms.length?covered.length/terms.length:0;
    const phrase=String(row.text??'').toLocaleLowerCase().includes(String(query??'').trim().toLocaleLowerCase())?1:0;
    const dense=Number.isFinite(row.dense_score)?Math.max(0,Math.min(1,row.dense_score)):0;
    const denseRank=normalizedRank(row.dense_rank);
    const sparseRank=normalizedRank(row.sparse_rank);
    const scoped=targetIds.size&&targetIds.has(row.initiative_id)?1:0;
    const score=coverage*0.52+phrase*0.12+dense*0.18+
      Math.min(0.10,denseRank*6)+Math.min(0.10,sparseRank*6)+scoped*0.08;
    return {...row,rerank_score:score,rerank_diagnostics:{coverage,phrase,dense,scoped,original_index:index}};
  }).sort((a,b)=>b.rerank_score-a.rerank_score);
  // Preserve source diversity near the top without dropping the best-ranked
  // evidence from any source.
  const chosen=[],deferred=[],seen=new Set();
  for(const row of ranked){
    const source=String(row.url??'').split('#')[0];
    if(!seen.has(source)){chosen.push(row);seen.add(source);}
    else deferred.push(row);
    if(chosen.length>=limit)break;
  }
  return [...chosen,...deferred].slice(0,limit);
}
