import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import {baselineAsk,baselineStatus} from '../../src/chat/baseline/cloudflare.mjs';
const host='https://rag-confidence-experiment.nti-demo-source2.pages.dev';
const req=(p,opts)=>new Request(host+p,opts);
const raw=process.env.NTI_SEED_CORPUS??'seed-local.json';
const api=req('/api/ask');
test('rejects other hosts, GET on API, cross-origin POST and missing bindings',async()=>{
  assert.equal((await baselineAsk(new Request('https://nti-demo-source2.pages.dev/api/ask'),{},{})).status,404);
  assert.equal((await baselineAsk(api,{},{})).status,405);
  assert.equal((await baselineAsk(req('/api/ask',{method:'POST',headers:{origin:'https://other.example'}}),{},{})).status,403);
  assert.equal((await baselineAsk(req('/api/ask',{method:'POST',body:JSON.stringify({question:'PCB fabrication services'})}),{},{})).status,503);
});
test('real seeded corpus passes readiness and mock BGE yields upstream hybrid refusal', {skip:!existsSync(raw)}, async()=>{
  const calls=[];
  const env={NTI_CORPUS:{get:async()=>readFileSync(raw,'utf8')},AI:{run:async model=>{
    calls.push(model);if(model==='@cf/google/gemma-4-26b-a4b-it')return {response:'NO_ANSWER'};assert.equal(model,'@cf/baai/bge-m3');return {data:[Array(1024).fill(1)]};
  }},NTI_INDEX:{describe:async()=>({vectorCount:1123}),query:async()=>({matches:[]})}};
  const ready=await baselineStatus(req('/preview-status'),env);
  assert.deepEqual(await ready.json(),{ready:true,presentation:'semantic-v5.1',pipeline:'nti-team-rag-hybrid-e02',indexed:1123,expected:1123});
  const reply=await baselineAsk(req('/api/ask',{method:'POST',body:JSON.stringify({question:'I017'})}),env,{});
  assert.equal(reply.headers.get('x-nti-pipeline'),'nti-team-rag-hybrid-e02');
  const data=await reply.json();
  assert.equal(reply.status,200);
  assert.equal(data.refused,true);
  assert.deepEqual(data.sources,[{title:'Contact NTI',url:'https://www.nti.sci.eg/contact_us.html'}]);
  assert.deepEqual(calls,['@cf/baai/bge-m3','@cf/google/gemma-4-26b-a4b-it']);
});
