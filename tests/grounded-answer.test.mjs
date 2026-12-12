import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEvidenceAnswer,generateEvidenceAnswer} from '../src/chat/grounded-answer.mjs';
import {makeCorpus,sparseSearch,sparseFallbackEvidence,preferScopedFaq} from '../src/chat/providers/cloud-retrieval.mjs';

const evidence=[
  {title:'Program requirements',text:'Students attend at the institute.',source:{title:'Official requirements',url:'/official'}},
  {title:'Track details',text:'This track lists second and third years.',source:{title:'Track details',url:'/tracks#track-11'}}
];
const reply=(...points)=>JSON.stringify({status:'answered',points});
test('evidence is validated for every point; invalid IDs, raw prose and model URLs are rejected',()=>{
  const ok=parseEvidenceAnswer(reply({text:'Training is in person [1].',evidence:[1]},
    {text:'The track lists second and third years.',evidence:[2]}),evidence);
  assert.doesNotMatch(ok.answer,/\[1\]/);
  assert.deepEqual(ok.sources.map(s=>s.url),['/official','/tracks#track-11']);
  for(const bad of [
    reply({text:'No evidence for this.',evidence:[]}),
    reply({text:'Some evidence.',evidence:[1]},{text:'Invented evidence.',evidence:[3]}),
    reply({text:'Wrong type.',evidence:['1']}),
    reply({text:'Read https://untrusted.example',evidence:[1]}),
    reply({text:'Bad [link](//untrusted.example)',evidence:[1]}),
    'A plausible uncited answer.',
    '{"status":"unsupported","points":[]}'
  ])assert.equal(parseEvidenceAnswer(bad,evidence),null,bad);
});
test('Gemma sees the question and evidence text, not user data or application routing URLs',async()=>{
  const ai={run(model,config){
    assert.match(model,/gemma/);
    const supplied=JSON.parse(config.messages[1].content);
    assert.equal(supplied.question,'Is it online?');
    assert.deepEqual(supplied.evidence.map(e=>[e.id,e.title]),[[1,'Program requirements'],[2,'Track details']]);
    assert.doesNotMatch(config.messages[1].content,/\/tracks|\/official/);
    return {response:reply({text:'Classes are in person.',evidence:[1]})};
  }};
  assert.deepEqual(await generateEvidenceAnswer(ai,'Is it online?',evidence),
    {answer:'Classes are in person.',sources:[evidence[0].source]});
});
test('lexical failover requires two uncommon terms and will not return loose matches',()=>{
  const rec=(id,words,record_id=id)=>({id,chunk_id:id,record_id,text:words.join(' '),len:words.length,tf:words.map(w=>[w,1])});
  const idx=makeCorpus([rec('a',['cisco','datacom','nti']),rec('b',['cisco','datacom','course'],'a'),
    rec('c',['cisco','nti']),rec('d',['intro','course']),rec('e',['another','program']),
    rec('f',['lesson','course']),rec('g',['lesson','program']),rec('h',['different','course'])]);
  const q='cisco datacom';
  assert.equal(sparseFallbackEvidence(idx,q,sparseSearch(idx,q,{})).length,0); // Cisco occurs in three records, over the fallback limit.
  const strong=makeCorpus([rec('a',['cisco','datacom']),rec('b',['cisco','datacom'],'a'),rec('c',['program','course'])]);
  assert.equal(sparseFallbackEvidence(strong,q,sparseSearch(strong,q,{})).length,1); // Deduplicate source records.
});

test('program-scoped FAQ outranks unrelated same-program chunks without mixing initiatives',()=>{
  const docs=[
    {title:'Track content',initiative_id:'eta',record_type:'track'},
    {title:'What is the duration of training?',initiative_id:'hire',record_type:'faq_pair'},
    {title:'How is training delivered?',initiative_id:'eta',record_type:'faq_pair'},
    {title:'What is the duration of the training unit?',initiative_id:'eta',record_type:'faq_pair'}
  ];
  assert.deepEqual(preferScopedFaq({sparse:'مدته duration hours',filters:{initiative_id:'eta'}},docs),[docs[3]]);
  assert.deepEqual(preferScopedFaq({sparse:'duration',filters:{}},docs),docs);
  assert.deepEqual(preferScopedFaq({sparse:'duration',filters:{initiative_id:'eta',track_code:'X'}},docs),docs);
});
