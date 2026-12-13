import test from 'node:test';
import assert from 'node:assert/strict';
import {requestRetrieval} from '../src/chat/reliability/retrieval.mjs';

const contact = {
  chunk_id: 'contact-us-address-directory',
  title: 'Contact Us',
  url: 'https://www.nti.sci.eg/contact_us.html',
  text: 'NTI premises and Creativa hubs. Nasr City, Smart Village, New Capital, and published hub addresses.',
  score: 0.04,
  section_type: 'address'
};
const result = hits => ({hits,mode:'sparse',timings_ms:{},errors:[],candidates:hits.length,result_status:hits.length?'ok':'no_results'});

test('location retrieval performs a sparse recall pass for the official contact directory', async () => {
  const calls = [];
  const retriever = {
    retrieve: async (query, options) => {
      calls.push({query,options});
      return result(options.mode === 'sparse' && query.includes('contact us') ? [contact] : []);
    }
  };
  const diag = {};
  const retrieve = requestRetrieval({stages:{}});
  const budget = {contextBytes:6000,sources:8,perSourceBytes:1600};
  const found = await retrieve(retriever, {
    targets:[],tool:'find_location',q:'مقر المعهد فين؟',
    retrievalQuery:'مقر المعهد فين؟',topic:'',diag,budget
  });
  assert.ok(calls.some(x => x.options.mode === 'sparse' && x.query.includes('contact us')));
  assert.ok(diag.retrieval.some(x => x.variant === 'location_directory_sparse'));
  assert.ok(found.evidence.some(x => x.sourceUrl === contact.url));
});

test('location directory recall keeps ordinary claim validation in the evidence path', async () => {
  const retriever = {
    retrieve: async (query, options) => result(
      options.mode === 'sparse' && query.includes('contact us') ? [contact] : []
    )
  };
  const diag = {};
  const found = await requestRetrieval({stages:{}})(retriever, {
    targets:[],tool:'find_location',q:'عنوان فرع القاهرة',
    retrievalQuery:'عنوان فرع القاهرة',topic:'',diag,
    budget:{contextBytes:6000,sources:8,perSourceBytes:1600}
  });
  assert.equal(found.evidence[0].sourceUrl, contact.url);
  assert.equal(found.evidence[0].locationEvidence, true);
});
