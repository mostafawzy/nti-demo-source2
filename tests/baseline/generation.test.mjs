import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {buildMessages, generateAnswer, RagPipeline} from '../../src/chat/baseline/generation.mjs';

const ref = fileURLToPath(new URL('../../integration/team-baseline/reference/', import.meta.url));
const mid = 'parity-fixture';
const chunk = (title, url, score = 0.8, text = 'Published evidence', kind = 'page') => ({
  title, url, score, text, kind,
});
const source1 = chunk('English source', 'https://www.nti.sci.eg/track?a=1#track-9');
const source2 = chunk('المصدر العربي', 'https://nti.sci.eg/track?a=2#track-8', .35, 'المتطلبات المنشورة', 'faq');
const make = (question, chunks, reply, lang = 'en') => ({question, chunks, reply, lang});
const cases = [
  ['normal, inclusive floor and marker order', make('What are the requirements?', [source1, source2], ' See [2] and [1]. ')],
  ['Arabic upstream messages', make('شروط التدريب الصيفي', [source1, source2], ' الشروط موضحة هنا [1]. ', 'ar')],
  ['Arabic and English code-switching', make('هل برنامج HireReady مفتوح؟', [source2], 'المصدر [1].', 'ar')],
  ['no evidence otherwise produces refusal', make('hello', [], 'invented [1]')],
  ['ranked RRF scores never meet generator threshold', make('pcb', [{...source1, score: 2/61}, {...source2, score: 1/61}], 'answer [1]')],
  ['generation numbers only threshold-usable sources', make('Where?', [{...source1, score: .349999}, source2], 'valid [1] invalid [2]')],
  ['no-marker answer rejected', make('Where?', [source1], 'I know.')],
  ['NO_ANSWER substring dominates markers', make('Where?', [source1], 'NO_ANSWER [1]')],
  ['invalid numbers removed before collapsed whitespace', make('Where?', [source1], '[0] a    [1]\t\t[7] b [1]')],
  ['bogus domain stripped while verified citation retained', make('Where?', [chunk('external','https://ntiscam.example/'), source2], 'bad [1] [2]')],
  ['fake suffix not an eligible NTI domain', make('Where?', [chunk('external','https://nti.sci.eg.evil.example/'), chunk('external','https://evilnti.sci.eg/')], 'bad [1] [2]')],
  ['duplicate URL retains first cited title', make('Where?', [source1, {...source1,title:'duplicate'}, source2], 'See [2] [3] [1] [3].')],
  ['Unicode and leading-zero citations', make('Where?', [source1, source2], 'see [٠٢] [٠1] [𝟙] [3]')],
  ['relative URLs not allowed, protocol-relative authority allowed', make('Where?', [chunk('relative','/dey/'),chunk('authority','//WWW.NTI.SCI.EG/dey/')], 'see [1] [2]')],
  ['uppercase URL host still matches case-normalized citation domain', make('Where?', [chunk('upper host','HTTPS://WWW.NTI.SCI.EG/track')], 'see [1]')],
  ['Python whitespace stripping, not JS trim', make('Where?', [source1], '\x1c  answer [1] \xa0')],
];

const oracle = `
import json, os, sys
sys.path.insert(0, sys.argv[1])
for k in ("MIN_SCORE", "ALLOWED_SOURCE_DOMAIN", "CONTACT_URL"):
    os.environ.pop(k, None)
from app.chat.generator import build_messages, generate_answer
from app.contract import RetrievedChunk
results=[]
for case in json.load(sys.stdin):
    q, chunks, lang = case["question"], [RetrievedChunk(**c) for c in case["chunks"]], case["lang"]
    model_calls=[]
    def fake_model(messages):
        model_calls.append(messages)
        return case["reply"]
    response=generate_answer(q, chunks, fake_model, lang, message_id="parity-fixture")
    results.append({"messages":build_messages(q, chunks, lang), "modelCalls":model_calls, "response":response.model_dump()})
print(json.dumps(results, ensure_ascii=False))
`;
const raw = spawnSync('python3', ['-c', oracle, ref], {input: JSON.stringify(cases.map(([, c]) => c)),
  encoding: 'utf8', env: {...process.env, PYTHONDONTWRITEBYTECODE:'1'}});
assert.equal(raw.status, 0, raw.stderr || raw.error?.message);
const expected = JSON.parse(raw.stdout);

for (const [i, [name, {question, chunks, reply, lang}]] of cases.entries()) {
  test('Python generator oracle: ' + name, async () => {
    const modelCalls = [];
    const response = await generateAnswer(question, chunks, messages => {
      modelCalls.push(messages);
      return reply;
    }, lang, {messageId: mid});
    assert.deepEqual({messages: buildMessages(question, chunks, lang), modelCalls, response}, expected[i]);
  });
}

test('upstream RRF scale mismatch: no LLM invocation, deterministic abstention', async () => {
  let calls = 0;
  const traces = [];
  const p = new RagPipeline({retrieve: async (q, k) => {
    assert.equal(q, 'AI tracks'); assert.equal(k, 5);
    return [{...source1, score: 2 / 61}];
  }, llm: () => {calls++; return 'no';}});
  const [response, chunks] = await p.answerWithTrace('AI tracks', 'en', {trace: t => traces.push(t)});
  assert.equal(chunks[0].score, 2 / 61);
  assert.match(response.message_id, /^[a-f0-9]{32}$/);
  assert.equal(response.refused, true);
  assert.equal(calls, 0);
  assert.equal(traces[0].refusal, 'no_chunk_at_generation_threshold');
});

test('RagPipeline preserves call order, injected reranking and topK; model errors propagate', async () => {
  const calls = [];
  const p = new RagPipeline({
    topK: 2,
    retrieve: (query, k) => {calls.push(['retrieve', query, k]); return [source1, source2];},
    rerank: (query, chunks) => {calls.push(['rerank', query, chunks.map(c => c.title)]); return [...chunks].reverse();},
    llm: messages => {calls.push(['llm', messages]); throw new Error('model failed');},
  });
  await assert.rejects(p.answer('question', 'en'), {message: 'model failed'});
  assert.deepEqual(calls, [
    ['retrieve','question',2],
    ['rerank','question',[source1.title,source2.title]],
    ['llm',buildMessages('question',[source2,source1],'en')],
  ]);
});

test('RagPipeline propagates retriever errors without model or reranker calls', async () => {
  const p = new RagPipeline({
    retrieve: () => {throw new Error('retriever failed');},
    rerank: () => assert.fail('called reranker after upstream failure'),
    llm: () => assert.fail('called LLM after upstream failure'),
  });
  await assert.rejects(p.answer('question', 'en'), {message: 'retriever failed'});
});
