import test from 'node:test';
import assert from 'node:assert/strict';
import {institutionalReply} from '../src/chat/reliability/institutional.mjs';

test('ProGIG exposes the discrepancy between the official page and its linked PDF', () => {
  const result = institutionalReply('بروجيج الفايدة السنوية كام ومدة التمويل قد ايه؟', [], true, value => value);
  assert.equal(result.tool, 'get_funding');
  assert.match(result.reply.answer, /16%/);
  assert.match(result.reply.answer, /14%/);
  assert.match(result.reply.answer, /سنتين/);
  assert.ok(result.reply.sources.some(source => source.url === 'https://www.nti.sci.eg/ProGIG/'));
  assert.ok(result.reply.sources.some(source => source.url === 'https://www.nti.sci.eg/ProGIG/labtop.pdf'));
});
