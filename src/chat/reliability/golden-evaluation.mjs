const normalize=value=>String(value??'').normalize('NFKC').toLowerCase()
  .replace(/[\u064b-\u065f\u0670]/gu,'').replace(/[أإآ]/gu,'ا').replace(/ى/gu,'ي')
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();

export function parseGoldenDataset(text){
  const rows=String(text??'').split(/\r?\n/u).filter(line=>line.trim()).map((line,index)=>{
    let row;
    try{row=JSON.parse(line);}catch(error){throw new Error('Invalid JSONL at line '+(index+1)+': '+error.message);}
    if(!row||typeof row!=='object'||Array.isArray(row))throw new Error('Expected an object at line '+(index+1));
    for(const key of ['id','question','answerability','expected_behavior','supporting_chunks'])
      if(!(key in row))throw new Error('Missing '+key+' at line '+(index+1));
    if(!Array.isArray(row.supporting_chunks))throw new Error('supporting_chunks must be an array at line '+(index+1));
    return row;
  });
  const ids=new Set();
  for(const row of rows){
    if(ids.has(row.id))throw new Error('Duplicate golden ID: '+row.id);
    ids.add(row.id);
  }
  return rows;
}

const traceQuestion=trace=>trace.question??trace.request?.question??trace.input?.question??'';
const traceId=trace=>trace.eval_id??trace.golden_id??trace.id??'';
const traceBody=trace=>trace.trace??trace;
const behaviorFromDisposition=disposition=>({supported:'answer',partially_supported:'partial_answer',insufficient_evidence:'abstain',clarification_required:'ask_clarification'}[disposition]??null);
function chunksFromTrace(trace){
  const body=traceBody(trace),ordered=[];
  const add=id=>{if(id&&!ordered.includes(String(id)))ordered.push(String(id));};
  for(const action of body.actions??[]){
    if(Array.isArray(action.reranking?.top)&&action.reranking.top.length){
      for(const hit of action.reranking.top)add(hit.chunk_id);
    }else{
      for(const row of action.retrieval??[])for(const hit of row.selected??[])add(hit.chunk_id);
    }
    for(const row of action.evidence??[])add(row.chunk);
  }
  return ordered;
}
export function evaluateGoldenTraces(dataset,traces=[],{k=10}={}){
  const byId=new Map(),byQuestion=new Map();
  for(const trace of traces){
    const id=traceId(trace),question=normalize(traceQuestion(trace));
    if(id)byId.set(id,trace);
    if(question)byQuestion.set(question,trace);
  }
  const rows=dataset.map(item=>{
    const trace=byId.get(item.id)??byQuestion.get(normalize(item.question));
    const expected=new Set(item.supporting_chunks.map(chunk=>String(chunk.chunk_id)).filter(Boolean));
    const found=trace?chunksFromTrace(trace):[];
    const top=found.slice(0,k);
    const overlap=top.filter(id=>expected.has(id)).length;
    const actualDisposition=trace?(traceBody(trace).disposition??traceBody(trace).response?.disposition??null):null;
    const actualBehavior=behaviorFromDisposition(actualDisposition);
    return {id:item.id,matched:!!trace,expected:expected.size,retrieved:found.length,
      recallAtK:expected.size?overlap/expected.size:item.answerability==='answerable'?0:null,
      missing:[...expected].filter(id=>!found.includes(id)),expectedBehavior:item.expected_behavior,
      actualDisposition,actualBehavior,behaviorMatch:actualBehavior?actualBehavior===item.expected_behavior:null};
  });
  const matched=rows.filter(row=>row.matched);
  const measurable=matched.filter(row=>row.recallAtK!==null);
  return {
    total:dataset.length,traces:traces.length,matched:matched.length,unmatched:rows.length-matched.length,
    meanRecallAtK:measurable.length?measurable.reduce((sum,row)=>sum+row.recallAtK,0)/measurable.length:null,
    zeroRecall:measurable.filter(row=>row.recallAtK===0).length,
    behaviorMeasured:matched.filter(row=>row.behaviorMatch!==null).length,
    behaviorAccuracy:matched.some(row=>row.behaviorMatch!==null)
      ?matched.filter(row=>row.behaviorMatch===true).length/matched.filter(row=>row.behaviorMatch!==null).length:null,
    rows
  };
}
