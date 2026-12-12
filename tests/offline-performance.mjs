// Run after build-track-requirements.py. No provider, HTTP or datastore access.
import assert from 'node:assert/strict';
import {HOST,reliabilityAsk} from '../src/chat/reliability/worker.mjs';
import {entity} from '../src/chat/semantic/entities.mjs';

const ids=['dey-hireready','dey-creativa'];
const payloads=ids.map((id,i)=>({
  chunk_id:id,title:entity(id).name,initiative_id:id,url:'https://www.nti.sci.eg'+entity(id).overview,
  section_type:'overview',text:i?'Training for the freelance market.':'Practical training at industry partner premises.'
}));
const cases=[
  ['greeting','Hello!'],['catalog','List every track in HireReady'],
  ['comparison','Compare HireReady and Creativa.'],['compound','Describe both aspects of technical support at NTI.']
];
async function measure(name,question){
  let trace,bytes=0,searches=0;
  const query='program objectives training audience eligibility duration delivery format';
  const action={tool:'search_knowledge',ids:[],query:'technical support'};
  const model=async(ai,m,messages)=>{
    bytes+=Buffer.byteLength(JSON.stringify(messages));
    if(messages[0].content.startsWith('You plan')){
      const actions=name==='comparison'?[{tool:'compare_tracks',ids,query}]:[action,{...action}];
      return {payload:{topicChange:true,actions}};
    }
    const {sources}=JSON.parse(messages[1].content);
    return {payload:{claims:sources.map(s=>[s.id,s.text])}};
  };
  const getRetriever=async()=>({payloads,retrieve:async(q,{filters})=>{
    searches++;
    return {hits:payloads.filter(h=>!filters.initiative_id||h.initiative_id===filters.initiative_id),mode:'fixture',result_status:'ok'};
  }});
  const request=new Request('https://'+HOST+'/api/ask',{method:'POST',body:JSON.stringify({question})});
  const start=performance.now();
  const response=await reliabilityAsk(request,{AI:{run(){}},NTI_INDEX:{query(){}},NTI_CORPUS:{get(){}}},{},
    {model,getRetriever,log:t=>{trace=t}});
  const data=await response.json();
  const ms=performance.now()-start;
  assert.equal(response.status,200);
  assert.ok(!data.refused);
  if(name==='comparison'||name==='compound'){
    assert.equal(data.sources.length,2);
    for(const row of payloads)assert.ok(data.answer.includes(row.text));
  }
  if(name==='catalog')assert.ok(data.trackList.groups.length);
  return {ms,bytes,searches,calls:trace.calls};
}
for(const args of cases){
  const samples=[];
  for(let n=0;n<110;n++){
    const result=await measure(...args);
    if(n>=10)samples.push(result);
  }
  samples.sort((a,b)=>a.ms-b.ms);
  const {bytes,searches,calls}=samples[0];
  console.log(JSON.stringify({name:args[0],p50:samples[49].ms.toFixed(3),p95:samples[94].ms.toFixed(3),bytes,searches,calls}));
}
