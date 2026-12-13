import test from 'node:test';
import assert from 'node:assert/strict';
import {readJsonBody,withDeadline} from '../src/chat/reliability/http.mjs';

function requestWith(text){
  const bytes=new TextEncoder().encode(text);
  return {body:new ReadableStream({
    start(controller){controller.enqueue(bytes);controller.close();}
  })};
}

test('readJsonBody parses a valid request body',async()=>{
  const result=await readJsonBody(requestWith('{"question":"hello"}'));
  assert.deepEqual(result,{body:{question:'hello'}});
});

test('readJsonBody rejects malformed JSON',async()=>{
  const result=await readJsonBody(requestWith('{"question":'));
  assert.deepEqual(result,{status:400});
});

test('readJsonBody rejects bodies over the configured byte limit',async()=>{
  const result=await readJsonBody(requestWith('{"question":"long"}'),8);
  assert.deepEqual(result,{status:413});
});

test('withDeadline preserves a promise result before the deadline',async()=>{
  assert.equal(await withDeadline(Promise.resolve('ok'),100),'ok');
});

test('withDeadline rejects immediately when no request budget remains',async()=>{
  await assert.rejects(withDeadline(Promise.resolve('late'),0),{code:'REQUEST_DEADLINE_EXCEEDED'});
});

test('withDeadline rejects work that exceeds the remaining request budget',async()=>{
  await assert.rejects(withDeadline(new Promise(resolve=>setTimeout(resolve,20)),1),{code:'REQUEST_DEADLINE_EXCEEDED'});
});
