import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEvidenceLedger } from '../src/chat/agentic/evidence-ledger.mjs';

const observation = (name, evidence) => ({ type: 'tool_result', name, value: { evidence } });

test('ledger deduplicates chunks while preserving source provenance and evidence types', () => {
  const item = {
    id: 'chunk-1', title: 'Official eligibility', text: 'Applicants must be graduates.',
    source: { title: 'HireReady page', url: 'https://www.nti.sci.eg/dey/HireReady.html' },
    source_type: 'official_page', evidence_type: 'programme_eligibility'
  };
  const ledger = buildEvidenceLedger([
    observation('search_knowledge', [item]),
    observation('search_policies', [{ ...item, retrieval_path: 'policy_search' }])
  ]);
  assert.equal(ledger.evidence.length, 1);
  assert.equal(ledger.evidence[0].sourceType, 'official_page');
  assert.equal(ledger.evidence[0].evidenceType, 'programme_eligibility');
  assert.equal(ledger.summary.sourceCount, 1);
  assert.equal(ledger.summary.evidenceCount, 1);
});

test('ledger includes independent original-query chunks even when the selected tool returns unrelated evidence',()=>{
  const wrongTool={type:'tool_result',name:'search_locations',value:{
    type:'locations',
    evidence:Array.from({length:40},(_,index)=>({id:'wrong-location-'+index,title:'Location directory',text:'Nasr City address',source:{url:'https://www.nti.sci.eg/contact_us.html'}})),
    independent_retrieval:{
      query:'Compare HireReady and Upskilling',
      evidence:[{id:'comparison-chunk',title:'Programme comparison',text:'HireReady and Upskilling eligibility and duration differ.',
        source:{url:'https://www.nti.sci.eg/dey/HireReady.html'}}],
      comparison:{task_mismatch:true,status:'possible_tool_misroute',requires_model_review:true}
    }
  }};
  const ledger=buildEvidenceLedger([wrongTool]);
  assert.equal(ledger.evidence.some(item=>item.id==='wrong-location-0'),false);
  assert.ok(ledger.evidence.some(item=>item.id==='comparison-chunk'&&item.retrievalPath==='independent_original_query'));
  assert.equal(ledger.summary.evidenceCount,1);
});

test('ledger accepts a dedicated independent retrieval observation alongside specialist tool results',()=>{
  const ledger=buildEvidenceLedger([
    {type:'retrieval_result',name:'initial_original_query_retrieval',value:{evidence:[{
      id:'broad-phone',title:'Contact page',text:'Phone numbers and addresses.',source:{url:'https://www.nti.sci.eg/contact_us.html'}}]}},
    observation('search_locations',[{id:'location-only',title:'Premises',text:'Main office address.',source:{url:'https://www.nti.sci.eg/contact_us.html'}}])
  ]);
  assert.deepEqual(ledger.evidence.map(x=>x.id).sort(),['broad-phone','location-only']);
});

test('ledger records explicit structured conflicts with both source statements', () => {
  const evidence = [
    { id: 'web-1', title: 'Official web page', text: 'The fee is 16%.', factKey: 'progig.fee', factValue: '16%', source: { url: 'https://www.nti.sci.eg/program' } },
    { id: 'pdf-1', title: 'Official PDF', text: 'The fee is 14%.', fact_key: 'progig.fee', fact_value: '14%', source: { url: 'https://www.nti.sci.eg/files/program.pdf' } }
  ];
  const ledger = buildEvidenceLedger([observation('search_knowledge', evidence)]);
  assert.equal(ledger.conflicts.length, 1);
  assert.equal(ledger.conflicts[0].factKey, 'progig.fee');
  assert.deepEqual(ledger.conflicts[0].values.map(item => item.value).sort(), ['14%', '16%']);
  assert.equal(ledger.conflicts[0].values.reduce((n, item) => n + item.evidence.length, 0), 2);
});

test('ledger does not infer conflicts from similar text without explicit fact metadata', () => {
  const ledger = buildEvidenceLedger([observation('search_knowledge', [
    { id: 'a', text: 'The programme lasts 48 hours.', source: { url: 'https://www.nti.sci.eg/a' } },
    { id: 'b', text: 'The programme lasts 72 hours.', source: { url: 'https://www.nti.sci.eg/b' } }
  ])]);
  assert.equal(ledger.conflicts.length, 0);
});

test('ledger ignores evidence without a usable source URL and respects the evidence limit', () => {
  const ledger = buildEvidenceLedger([observation('search_knowledge', [
    { id: 'missing-url', text: 'Uncited statement' },
    { id: 'one', text: 'One', source: { url: 'https://www.nti.sci.eg/one' } },
    { id: 'two', text: 'Two', source: { url: 'https://www.nti.sci.eg/two' } }
  ])], { maxEvidence: 1 });
  assert.equal(ledger.evidence.length, 1);
  assert.equal(ledger.evidence[0].id, 'one');
});
