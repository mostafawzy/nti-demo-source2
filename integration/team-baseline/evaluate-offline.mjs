import { readFile } from 'node:fs/promises';
import { baselineAsk } from '../../src/chat/baseline/cloudflare.mjs';

const cases=[
  'hello','أهلا','How do I sign in or sign up?','Are any tracks open for registration?',
  'عايز اتعلم cloud computing','cloud computing','عايز تراكات ليها علاقة بالذكاء الاصطناعي',
  'تراكات الـ AI','AI tracks','security','security tracks','devops','تراك devops',
  'machine learning track','Machine Learning Summer Training','Agentic AI Developer','I017',
  'Computer Vision and LLM Engineering','pcb','pcb circuits','عمل دائرة pcb',
  'PCB-Printed Circuit Board Fabrication Facility','التدريب الصيفي','summer training courses',
  'شروط التدريب الصيفي','ازاي اقدم في HireReady؟',
  'What are the opening hours of the Moon Museum?',
  'طيب شروطه ايه؟'
];
const file=process.env.NTI_SEED_CORPUS;
if(!file)throw Error('Set NTI_SEED_CORPUS to the seed decompressed from integration/seed/corpus.json.gz.');
const corpus=await readFile(file,'utf8');
let embeddingAttempts=0,generationCalls=0;
const env={
  NTI_CORPUS:{get:async()=>corpus},
  NTI_INDEX:{describe:async()=>({vectorCount:1123}),query:async()=>{throw Error('not executed');}},
  AI:{run:async(model)=>{
    if(model==='@cf/baai/bge-m3'){embeddingAttempts++;throw Error('simulated dense outage');}
    generationCalls++;throw Error('no model calls allowed in this test');
  }},
};
const records=[];
for(const [i,question] of cases.entries()){
  let diagnostic;
  const logger=console.info;
  const requestBody={question,...(i===cases.length-1?{recentUserTurns:['Agentic AI Developer']}: {})};
  console.info=x=>{diagnostic=JSON.parse(x);};
  const start=performance.now();
  try {
    const req=new Request('https://team-rag-baseline.nti-demo-source2.pages.dev/api/ask',{
      method:'POST',body:JSON.stringify(requestBody)
    });
    const reply=await baselineAsk(req,env,{});
    const j=await reply.json();
    records.push({question,recentUserTurns:requestBody.recentUserTurns??[], http:reply.status,
      pipeline:reply.headers.get('x-nti-pipeline'),answer:j.answer,citations:j.citations,refused:j.refused,
      top_evidence:diagnostic?.selected??[],degraded:diagnostic?.degraded??null,
      latency_ms:Math.round((performance.now()-start)*100)/100});
  }finally{console.info=logger;}
}
const times=records.map(x=>x.latency_ms).sort((a,b)=>a-b);
console.log(JSON.stringify({environment:'Local JS on checked KV; simulated dense outage; benchmark is not live and not a quality evaluation',count:records.length,
  refusals:records.filter(x=>x.refused).length,embeddingAttempts,generationCalls,
  timing:{p50_ms:(times[13]+times[14])/2,p95_nearest_rank_ms:times[Math.ceil(.95*times.length)-1]},records},null,2));
