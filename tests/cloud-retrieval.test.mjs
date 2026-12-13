import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prep,tokens,allowed,makeCorpus,sparseSearch,fuse,sparseFallbackEvidence,hasSpecificSparseMatch} from '../src/chat/providers/cloud-retrieval.mjs';
const config=JSON.parse(readFileSync(new URL('../src/chat/providers/nti-query-config.json',import.meta.url)));
test('preserve the track code and refrain from hard language filtering',()=>{
  const q=prep('ايه محتوى Agentic AI I017؟',config);
  assert.equal(q.filters.track_code,'I017');
  assert.equal(q.filters.language,undefined);
  assert.ok(tokens(q.dense).includes('i017'));
});
test('account-help and comparisons are not constrained to one initiative',()=>{
  assert.equal(prep('إيه الخطوات اللي بعد صفحة التأكيد في تسجيل التدريب الصيفي ورفع المستندات؟',config).filters.initiative_id,undefined);
  assert.equal(prep('قارن HireReady مع Upskilling',config).filters.initiative_id,undefined);
  assert.ok(prep('What is the duration of HireReady?',config).filters.initiative_id);
});
test('eligibility does not remove unknowns',()=>{
  assert.equal(allowed({metadata:{}},{audience:'graduates'}),true);
  assert.equal(allowed({metadata:{audience_type:['students']}},{audience:'graduates'}),false);
  assert.equal(allowed({metadata:{student_years_allowed:[2,4]}},{student_year:4}),true);
});
test('BM25 and RRF respect record diversity and identical-text removal',()=>{
  const rows=[['a','x','A text',6],['b','x','B text',5],['c','x','C text',4],['d','y','B text',3],['e','z','E text',2]].map(([id,record,text,f])=>({id,chunk_id:id,record_id:record,text,len:f,tf:[['course',f]]}));
  const i=makeCorpus(rows);const sparse=sparseSearch(i,'course',{});
  assert.equal(sparse.length,5);
  assert.equal(sparse[0].id,'a');
  const result=fuse(i,[...sparse],sparse);
  assert.deepEqual(result.map(r=>r.doc.id),['a','b','e']);
});

test('a single uncommon query term can support sparse fallback evidence',()=>{
  const rows=[
    {id:'pcb',chunk_id:'pcb',record_id:'pcb',text:'PCB fabrication facility',len:3,tf:[['pcb',1],['fabrication',1],['facility',1]]},
    {id:'a',chunk_id:'a',record_id:'a',text:'General course information',len:3,tf:[['course',1],['general',1]]},
    {id:'b',chunk_id:'b',record_id:'b',text:'Another course record',len:3,tf:[['course',1],['another',1]]},
    {id:'c',chunk_id:'c',record_id:'c',text:'More course information',len:3,tf:[['course',1],['more',1]]},
    {id:'d',chunk_id:'d',record_id:'d',text:'Course overview',len:2,tf:[['course',1],['overview',1]]}
  ];
  const index=makeCorpus(rows);
  const hits=sparseSearch(index,'PCB',{});
  assert.equal(hasSpecificSparseMatch(index,'PCB',index.byId.get('pcb')),true);
  assert.deepEqual(sparseFallbackEvidence(index,'PCB',hits).map(doc=>doc.id),['pcb']);
});
test('common query terms alone are not accepted as sparse fallback evidence',()=>{
  const rows=Array.from({length:5},(_,i)=>({
    id:String(i),chunk_id:String(i),record_id:String(i),text:'Course information '+i,
    len:2,tf:[['course',1],['information',1]]
  }));
  const index=makeCorpus(rows);
  const hits=sparseSearch(index,'course',{});
  assert.equal(hasSpecificSparseMatch(index,'course',index.byId.get('0')),false);
  assert.deepEqual(sparseFallbackEvidence(index,'course',hits),[]);
});
