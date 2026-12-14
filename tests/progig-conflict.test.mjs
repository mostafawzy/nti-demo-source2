import test from 'node:test';
import assert from 'node:assert/strict';
import {institutionalReply} from '../src/chat/reliability/institutional.mjs';
import {serviceTopicReply} from '../src/chat/semantic/service-topics.mjs';

test('ProGIG exposes the discrepancy between the official page and its linked PDF', () => {
  const result = institutionalReply('بروجيج الفايدة السنوية كام ومدة التمويل قد ايه؟', [], true, value => value);
  assert.equal(result.tool, 'get_funding');
  assert.match(result.reply.answer, /16%/);
  assert.match(result.reply.answer, /14%/);
  assert.match(result.reply.answer, /سنتين/);
  assert.ok(result.reply.sources.some(source => source.url === 'https://www.nti.sci.eg/ProGIG/'));
  assert.ok(result.reply.sources.some(source => source.url === 'https://www.nti.sci.eg/ProGIG/labtop.pdf'));
});


test('ProGIG minimum amount is not confused with the published maximum', () => {
  const result = institutionalReply('ما هو الحد الادنى لتمويل اللابتوب في مبادرة بروجيج؟', [], true, value => value);
  assert.equal(result.tool, 'get_funding');
  assert.match(result.reply.answer, /لا يذكر حدًا أدنى/u);
  assert.match(result.reply.answer, /65,000 جنيه/u);
  assert.ok(result.reply.sources.some(source => source.url === 'https://www.nti.sci.eg/ProGIG/'));
});

test('Career Launch schedule answers daily hours and weekly attendance from its FAQ', () => {
  const result = institutionalReply('كارير لانش كام ساعة تدريب في اليوم؟', [], true, value => value);
  assert.equal(result.tool, 'get_track_details');
  assert.match(result.reply.answer, /6\.5 ساعة تدريب يوميًا/u);
  assert.match(result.reply.answer, /4 أيام في الأسبوع/u);
  assert.match(result.reply.answer, /الحضور مطلوب في مقر المعهد/u);
  assert.ok(result.reply.sources.some(source => source.url === 'https://www.nti.sci.eg/dey/CareerLaunch.html'));
});

test('short PCB phrases resolve to the documented NTI PCB service', async () => {
  const {serviceTopicReply} = await import('../src/chat/semantic/service-topics.mjs');
  assert.equal(serviceTopicReply('دائرة PCB', value => value), null);
  for (const question of ['pcb circuits', 'عمل دائرة pcb']) {
    const result = serviceTopicReply(question, value => value);
    assert.ok(result, question);
    assert.match(result.answer, /PCB/i);
    assert.ok(result.sources.some(source => new URL(source.url).pathname === '/pcbfab/'));
  }
});
