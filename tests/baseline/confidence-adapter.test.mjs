import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {baselineAsk} from '../../src/chat/baseline/cloudflare.mjs';
import {confidenceLab} from '../../src/chat/baseline/confidence-lab.mjs';
const corpus=readFileSync(process.env.NTI_SEED_CORPUS,'utf8');
const host='https://rag-confidence-experiment.nti-demo-source2.pages.dev';
const req=(q,url=host+'/api/ask')=>new Request(url,{method:'POST',body:JSON.stringify({question:q})});
function env(modelResponse){
  const calls=[];
  return {calls,e:{
    NTI_CORPUS:{get:async()=>corpus},
    NTI_INDEX:{query:async()=>({matches:[]})},
    AI:{run:async(model,messages)=>{calls.push(model);return model.endsWith('/bge-m3')
      ?{data:[Array(1024).fill(1)]}:{response:modelResponse};}}
  }};
}
test('hybrid evidence below .35 reaches the model and a supported citation survives',async()=>{
  const {calls,e}=env('PCB services [1]');
  const r=await baselineAsk(req('عمل دائرة pcb'),e,{});
  const json=await r.json();
  assert.equal(r.headers.get('x-nti-pipeline'),'nti-team-rag-hybrid-e02');
  assert.equal(json.refused,false);
  assert.equal(json.citations[0].url,'https://www.nti.sci.eg/pcbfab/');
  assert.equal(calls.length,2);
});
for(const response of ['NO_ANSWER','Response without any citation','Invalid reference [999]']){
  test('keeps abstention and a clickable absolute contact URL: '+response,async()=>{
    const {e}=env(response);
    const r=await baselineAsk(req('عمل دائرة pcb'),e,{});
    const json=await r.json(), url='https://www.nti.sci.eg/contact_us.html';
    assert.equal(json.refused,true);
    assert.equal(json.citations.length,0);
    assert.equal(json.sources[0].url,url);
    assert.equal(json.sources[0].title,'تواصل مع المعهد');
    assert.match(json.answer,/مالقيتش إجابة مؤكدة/);
  });
}
test('other host and unconfigured lab are fail-closed',async()=>{
  const {e,calls}=env('');
  const other=await baselineAsk(req('PCB','https://team-rag-baseline.nti-demo-source2.pages.dev/api/ask'),e,{});
  assert.equal(other.status,404);
  const lab=await confidenceLab(new Request(host+'/confidence-lab',{method:'POST',headers:{origin:host},body:JSON.stringify({key:'a'.repeat(64),step:'calibrate'})}),e);
  assert.equal(lab.status,404);
  assert.equal(calls.length,0);
});
