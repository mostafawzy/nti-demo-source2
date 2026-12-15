import test from 'node:test';
import assert from 'node:assert/strict';
import {socialReply} from '../src/chat/api.mjs';
import {analyzeQuestion} from '../src/chat/reliability/routing.mjs';
import {validateUnderstanding} from '../src/chat/reliability/understanding.mjs';
import {isStudentProgramsRequest, locationReply} from '../src/chat/reliability/facts.mjs';

test('clear Arabic and English farewells are recognized as conversation endings', () => {
  for (const question of ['باي', 'مع السلامة', 'سلام يا عم', 'Bye', 'goodbye', 'see you later']) {
    const reply = socialReply(question);
    assert.ok(reply, question);
    assert.equal(reply.kind, 'farewell', question);
    assert.equal(reply.endConversation, true, question);
  }
});

test('greetings and identity questions are not marked as farewells', () => {
  for (const question of ['هاي', 'مساء الخير', 'اسمك ايه', 'what is your name']) {
    const reply = socialReply(question);
    assert.ok(reply, question);
    assert.notEqual(reply.kind, 'farewell', question);
    assert.equal(reply.endConversation, false, question);
  }
});

test('three-program Arabic comparison remains a comparison with all named programmes', () => {
  const route = analyzeQuestion('إيه الفرق بين HireReady و Upskilling و Creativa؟');
  assert.equal(route.programs.length, 3);
  assert.equal(route.compare, true);
  assert.equal(route.bareComparison, true);
});


test('social planner replies are normalized into conversation, not treated as retrieval queries', () => {
  const input = 'نشوفك بعدين';
  const plan = validateUnderstanding({
    topicChange: true,
    actions: [{
      tool: 'social',
      ids: [],
      query: 'مع السلامة يا فندم، أشوفك على خير',
      endConversation: true
    }]
  }, input, {ids: [], choices: []}, analyzeQuestion(input));

  assert.ok(plan);
  assert.equal(plan.actions[0].conversation, 'مع السلامة يا فندم، أشوفك على خير');
  assert.equal(plan.actions[0].query, input);
  assert.equal(plan.actions[0].endConversation, true);
});


test('an isolated ordinary word is not treated as a greeting', () => {
  assert.equal(socialReply('high'), null);
});

test('student audience requests are recognized deterministically', () => {
  for (const question of ['البرامج الخاصة بالطلبة', 'برامج الطلبة', 'programs for students', 'student programs']) {
    assert.equal(isStudentProgramsRequest(question), true, question);
  }
  assert.equal(isStudentProgramsRequest('البرامج الخاصة بالخريجين'), false);
});

test('nearest-location requests ask for an area instead of silently falling into RAG', () => {
  const reply = locationReply('فين أقرب مقر للمعهد ليا؟', true, value => value);
  assert.equal(reply.disposition, 'clarification_required');
  assert.match(reply.answer, /إنت موجود فين/);
});


test('unknown cities offer the full directory without dumping it automatically', () => {
  for (const question of ['مقر المعهد في العريش', 'مقر المعهد في طنطا', 'عناوين المعهد في طنطا']) {
    const reply = locationReply(question, true, value => value);
    assert.equal(reply.disposition, 'not_found', question);
    assert.equal(reply.completeness.returned, 0, question);
    assert.equal(reply.fallback, 'offer_full_directory', question);
    assert.match(reply.answer, /مش لاقي مقرًا/u);
    assert.match(reply.answer, /تحب أعرض لك باقي/u);
    assert.doesNotMatch(reply.answer, /NTI Qena/u);
  }
  const all = locationReply('باقي الفروع', true, value => value);
  assert.equal(all.completeness.returned, 17);
});


test('Cairo address requests include the published Greater Cairo premises aliases', () => {
  const reply = locationReply('عناوين المعهد في القاهرة', true, value => value);
  assert.equal(reply.disposition, 'supported');
  assert.equal(reply.completeness.returned, 3);
  assert.match(reply.answer, /Nasr City/u);
  assert.match(reply.answer, /Smart Village|New Capital/u);
  assert.doesNotMatch(reply.answer, /NTI Qena/u);
  assert.doesNotMatch(reply.answer, /17 موقعًا/u);
  assert.doesNotMatch(reply.answer, /كل العناوين المنشورة/u);
});

test('known governorates still return their matching Creativa hub', () => {
  const reply = locationReply('مقر المعهد في قنا', true, value => value);
  assert.equal(reply.disposition, 'supported');
  assert.equal(reply.completeness.returned, 1);
  assert.match(reply.answer, /NTI Qena/u);
});


test('Arabic acknowledgement is not rewritten as a greeting', () => {
  const reply = socialReply('اها');
  assert.ok(reply);
  assert.equal(reply.kind, 'acknowledgement');
  assert.match(reply.answer, /تمام، أنا معاك/u);
});


test('goodnight expressions are handled as conversation rather than location or RAG requests',()=>{
  for(const question of ['تصبح على خير','تصبحي على خير','good night']){
    const reply=socialReply(question);
    assert.equal(reply.kind,'farewell',question);
    assert.equal(reply.endConversation,true,question);
    assert.match(reply.answer,/خير|sleep well/u);
  }
});
