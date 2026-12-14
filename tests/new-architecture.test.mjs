import test from 'node:test';
import assert from 'node:assert/strict';
import {requestRetrieval} from '../src/chat/reliability/retrieval.mjs';
import {rerankCandidates} from '../src/chat/reliability/reranking.mjs';
import {resolveEvidenceTask,selectResponseStrategy} from '../src/chat/reliability/task-resolution.mjs';
import {parseGoldenDataset,evaluateGoldenTraces} from '../src/chat/reliability/golden-evaluation.mjs';
import {entity} from '../src/chat/semantic/entities.mjs';
import {budgets} from '../src/chat/reliability/budgets.mjs';
import {isInteractionCandidate} from '../src/chat/reliability/interaction-gate.mjs';

test('targeted retrieval always performs an unfiltered candidate pass before scoped recall',async()=>{
  const program=entity('dey-hireready');
  const calls=[];
  const retriever={payloads:[],retrieve:async(query,options)=>{
    calls.push({query,filters:options.filters,top_k:options.top_k});
    return {hits:[],mode:'hybrid',errors:[],timings_ms:{},candidates:0,result_status:'no_results'};
  }};
  const trace={stages:{}},diag={};
  await requestRetrieval(trace)(retriever,{targets:[program],tool:'search_knowledge',q:'HireReady duration',
    retrievalQuery:'HireReady duration',topic:'HireReady',diag,budget:budgets('HireReady duration')});
  assert.ok(calls.some(call=>Object.keys(call.filters).length===0));
  assert.ok(calls.some(call=>Object.keys(call.filters).length>0));
  assert.ok(diag.retrieval.some(item=>item.variant==='broad_unfiltered'));
  assert.ok(diag.retrieval.some(item=>item.variant==='scoped_recall'));
});

test('post-fusion reranking prioritizes query-specific evidence and keeps source diversity',()=>{
  const rows=[
    {chunk_id:'generic',title:'NTI overview',text:'NTI provides training and services',url:'https://www.nti.sci.eg/about.html'},
    {chunk_id:'pcb',title:'PCB fabrication',text:'PCB fabrication and prototype design services',url:'https://www.nti.sci.eg/pcb.html'},
    {chunk_id:'pcb2',title:'PCB lab details',text:'PCB fabrication laboratory equipment',url:'https://www.nti.sci.eg/pcb.html#lab'},
    {chunk_id:'contact',title:'Electronics contact',text:'Contact the Electronics Department for further details',url:'https://www.nti.sci.eg/contact.html'}
  ];
  const ranked=rerankCandidates(rows,'PCB fabrication',{limit:4});
  assert.equal(ranked[0].chunk_id,'pcb');
  assert.ok(ranked[0].rerank_score>ranked[1].rerank_score);
  assert.ok(ranked.every(row=>Number.isFinite(row.rerank_score)));
});

test('late task resolution selects an evidence matrix for multi-entity comparisons',()=>{
  const targets=[{id:'p1'},{id:'p2'},{id:'p3'}];
  const evidence=targets.map(target=>({programId:target.id}));
  const resolution=resolveEvidenceTask({route:{compare:true},tool:'search_knowledge',targets,evidence,hits:evidence});
  assert.equal(resolution.task,'comparison');
  assert.equal(resolution.evidenceCoverage,1);
  assert.deepEqual(resolution.missingTargets,[]);
  assert.deepEqual(selectResponseStrategy(resolution),{name:'evidence_matrix',tool:'compare_tracks',grounded:true});
});

test('golden JSONL validation rejects duplicate IDs and computes supporting-chunk recall',()=>{
  const dataset=parseGoldenDataset([
    JSON.stringify({id:'G1',question:'What is PCB?',answerability:'answerable',expected_behavior:'answer',
      supporting_chunks:[{chunk_id:'c1'},{chunk_id:'c2'}]}),
    JSON.stringify({id:'G2',question:'What is unavailable?',answerability:'unanswerable',expected_behavior:'abstain',supporting_chunks:[]})
  ].join('\n'));
  const report=evaluateGoldenTraces(dataset,[{eval_id:'G1',question:'What is PCB?',actions:[{retrieval:[
    {selected:[{chunk_id:'c1'},{chunk_id:'other'}]}]}]}]);
  assert.equal(report.matched,1);
  assert.equal(report.unmatched,1);
  assert.equal(report.meanRecallAtK,0.5);
  assert.deepEqual(report.rows[0].missing,['c2']);
  assert.throws(()=>parseGoldenDataset([
    JSON.stringify({id:'G',question:'a',answerability:'answerable',expected_behavior:'answer',supporting_chunks:[]}),
    JSON.stringify({id:'G',question:'b',answerability:'answerable',expected_behavior:'answer',supporting_chunks:[]})
  ].join('\n')),/Duplicate golden ID/);
});

test('pre-retrieval interaction gate catches ordinary statements but leaves NTI and learning requests to RAG',()=>{
  assert.equal(isInteractionCandidate('عايز انام'),true);
  assert.equal(isInteractionCandidate('عايز اكل'),true);
  assert.equal(isInteractionCandidate('مساء الخير'),true);
  assert.equal(isInteractionCandidate('تصبخ على خير'),true);
  assert.equal(isInteractionCandidate('عايز كورسات AI'),false);
  assert.equal(isInteractionCandidate('عاوز اتعلم رقص'),false);
  assert.equal(isInteractionCandidate('pro gig'),false);
  assert.equal(isInteractionCandidate('Cisco',{}, {bareTechnical:true}),false);
  assert.equal(isInteractionCandidate('What are the locations?'),false);
});

test('ordinary personal needs are resolved before retrieval instead of falling into evidence fallback',async()=>{
  const {reliabilityAsk}=await import('../src/chat/reliability/worker.mjs');
  const {routes}=await import('../src/site.mjs');
  const request=new Request('https://www.nti.sci.eg/api/ask',{method:'POST',
    body:JSON.stringify({question:'عايز أنام',eval_id:'NTI_EVAL_0001'})});
  const trace=[];
  const response=await reliabilityAsk(request,{AI:{run(){}}},routes,{
    log:record=>trace.push(record),
    getRetriever:async()=>({retrieve:async()=>assert.fail('social utterance must bypass retrieval')}),
    model:async()=>({payload:{kind:'social',answer:'واضح إنك محتاج ترتاح شوية. تصبح على خير.'}})
  });
  const body=await response.json();
  assert.equal(body.disposition,'social');
  assert.match(body.answer,/محتاج ترتاح/);
  assert.equal(trace[0].eval_id,'NTI_EVAL_0001');
  assert.equal(trace[0].path,'interaction_social');
  assert.equal(trace[0].actions[0].stage,'pre_retrieval');
});
