import test from 'node:test';
import assert from 'node:assert/strict';
import {institutionalReply} from '../src/chat/reliability/institutional.mjs';

test('ProGIG financing questions are delegated to evidence retrieval, not a fixed template', () => {
  const result = institutionalReply('بروجيج الفايدة السنوية كام ومدة التمويل قد ايه؟', [], true, value => value);
  assert.equal(result, null);
});
