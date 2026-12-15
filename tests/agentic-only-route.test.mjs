import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.mjs';

test('the public /api/ask endpoint always invokes Agentic RAG without a preview flag',async()=>{
  const request=new Request('https://671b2648.nti-demo-source2.pages.dev/api/ask',{
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({question:'تصبح على خير'})
  });
  const response=await worker.fetch(request,{
    AI:{run:async(model,options)=>({choices:[{message:{tool_calls:[{function:{name:'finish_research',arguments:JSON.stringify({disposition:'social',conversation:'أهلاً بيك! يومك جميل إن شاء الله.',endConversation:false})}}]}}]})},
    NTI_INDEX:{query:async()=>({matches:[]})},
    NTI_CORPUS:{get:async()=>null}
  },{});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('x-nti-pipeline'),'agentic-rag-v1');
  const body=await response.json();
  assert.equal(body.disposition,'social');
  assert.equal(body.answer,'أهلاً بيك! يومك جميل إن شاء الله.');
});
