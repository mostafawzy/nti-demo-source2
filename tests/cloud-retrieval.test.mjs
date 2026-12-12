import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prep,tokens,allowed,makeCorpus,sparseSearch,fuse} from '../src/chat/providers/cloud-retrieval.mjs';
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
