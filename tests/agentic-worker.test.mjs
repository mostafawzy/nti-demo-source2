import test from 'node:test';
import assert from 'node:assert/strict';
import { agenticAsk } from '../src/chat/agentic/worker.mjs';

test('Preview agentic API retrieves first, validates citations, and returns the normal widget contract', async () => {
  const calls = [];
  const persisted = [];
  const evidenceText = 'The National Telecommunication Institute provides training programmes and technical services.';
  const env = {
    AI: {
      run: async (model, options) => {
        calls.push(options);
        if (options.tools) {
          return { choices: [{ message: { tool_calls: [{ function: { name: 'finish_research', arguments: '{}' } }] } }] };
        }
        return { choices: [{ message: { content: JSON.stringify({
          status: 'answered',
          points: [{
            text: 'The National Telecommunication Institute provides training programmes.',
            citations: [{ id: 1, quote: 'provides training programmes' }]
          }]
        }) } }] };
      }
    },
    NTI_INDEX: { query: async () => ({ matches: [] }) },
    NTI_CORPUS: {
      get: async () => null,
      put: async (key, value) => { persisted.push({ key, value: JSON.parse(value) }); }
    }
  };
  const request = new Request('https://preview.nti-demo-source2.pages.dev/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question: 'What does NTI provide?' })
  });
  const response = await agenticAsk(request, env, {}, {
    getRetriever: async () => ({
      retrieve: async (query, options) => {
        assert.equal(options.auto_filters, false);
        assert.deepEqual(options.filters, {});
        return { hits: [{
          chunk_id: 'chunk-1',
          title: 'About NTI',
          text: evidenceText,
          url: 'https://www.nti.sci.eg/about',
          score: 0.91
        }], candidates: 1, degraded: false, errors: [] };
      }
    }),
    ctx: { waitUntil: promise => { void promise; } },
    log: () => {}
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-nti-pipeline'), 'agentic-rag-v1');
  assert.match(body.answer, /provides training programmes/);
  assert.equal(body.sources.length, 1);
  assert.equal(calls.length, 2);
  assert.ok(persisted.length <= 1);
  if (persisted.length) {
    assert.equal(Object.hasOwn(persisted[0].value, 'question'), false);
    assert.equal(Object.hasOwn(persisted[0].value, 'answer'), false);
  }
});

test('greetings stay conversational and do not initialize retrieval or the model', async () => {
  let retrieverCalls = 0;
  let modelCalls = 0;
  const request = new Request('https://preview.nti-demo-source2.pages.dev/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question: 'تصبح على خير' })
  });
  const response = await agenticAsk(request, {
    AI: { run: async () => { modelCalls++; } },
    NTI_INDEX: { query: async () => ({}) },
    NTI_CORPUS: { get: async () => null }
  }, {}, {
    getRetriever: async () => { retrieverCalls++; throw new Error('must not retrieve'); },
    log: () => {}
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.disposition, 'social');
  assert.equal(retrieverCalls, 0);
  assert.equal(modelCalls, 0);
});
