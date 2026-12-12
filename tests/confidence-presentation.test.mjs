import test from 'node:test';
import assert from 'node:assert/strict';
import {baselineAsk} from '../src/chat/baseline/cloudflare.mjs';
import catalog from '../src/catalog.json' with {type:'json'};

const host='https://rag-confidence-experiment.nti-demo-source2.pages.dev';
const nti='https://www.nti.sci.eg';
const req=body=>new Request(host+'/api/ask',{method:'POST',body:JSON.stringify(body)});
const allTracks=Object.values(catalog).flatMap(p=>Object.values(p.categories)).flatMap(c=>Object.values(c.tracks));
const direct=allTracks.find(t=>t.title==='DevOps Engineer');
assert.ok(direct);
const trackURL=new URL(direct.url,nti);
const category=new URL(trackURL);
category.hash='';
const routes={[category.pathname+category.search]:'/local.html','/pcbfab/':'/pcbfab/index.html'};
const hit=(extra={})=>({url:nti+'/pcbfab/',title:'NTI PCB Fabrication',text:'Design and fabricate printed circuit boards.',score:0.031,chunk_id:'fixture',...extra});
async function scenario(question, raw, hits=[hit()]) {
  let prompts, input, generations=0;
  const env={AI:{run:async (model,p)=>{assert.match(model,/gemma/);generations++;prompts=p.messages;return {response:raw};}},NTI_INDEX:{query(){}},NTI_CORPUS:{get(){}}};
  const getRetriever=()=>({retrieve:async q=>{input=q;return {query:{dense_query:q,sparse_query:q},hits};}});
  const response=await baselineAsk(req({question}),env,routes,{getRetriever});
  assert.equal(response.status,200);
  return {data:await response.json(),prompts,input,generations};
}

test('DevOps uses low-scale RRF evidence and a verified track popup, not category link',async()=>{
  const {data,prompts,input,generations}=await scenario('تراك DevOps','- DevOps Engineer [1]',[
    hit({title:direct.title,track_name:direct.title,track_code:direct.code,url:category.href})
  ]);
  assert.equal(input,'تراك DevOps');
  assert.equal(generations,1);
  assert.match(prompts[0].content,/directly relevant tracks by program/);
  assert.equal(data.answer,'- DevOps Engineer');
  assert.equal(data.sources[0].inline_title,direct.title);
  assert.match(data.sources[0].url,/#track-\d+$/);
});
test('PCB: valid citations stay in metadata, not beside text; ordinary quantities survive',async()=>{
  const {data}=await scenario('عمل دائرة pcb','معمل NTI بيقدم تصميم وتصنيع لوحات PCB من طبقة أو 2 [1].');
  assert.equal(data.answer,'معمل NTI بيقدم تصميم وتصنيع لوحات PCB من طبقة أو 2.');
  assert.equal(data.citations[0].url,nti+'/pcbfab/');
  assert.equal(data.sources[0].url,'/pcbfab/');
  assert.equal(data.refused,false);
});
test('unrelated recipe: clear and friendly scope redirect without Contact link',async()=>{
  const {data,generations}=await scenario('طريقة المكرونة بشاميل','OUT_OF_SCOPE');
  assert.equal(generations,1);
  assert.match(data.answer,/برّه تخصصي/);
  assert.equal(data.historyBoundary,true);
  assert.deepEqual(data.sources,[]);
});
test('unsupported in-scope question: one Contact link and no inline URL',async()=>{
  const {data}=await scenario('ميعاد فتح باب التقديم','NO_ANSWER');
  assert.equal(data.refused,true);
  assert.doesNotMatch(data.answer,/https?:/);
  assert.equal(data.sources.length,1);
  assert.equal(data.sources[0].url,nti+'/contact_us.html');
});
test('no valid citations: do not render an unsupported or untrusted link',async()=>{
  const {data}=await scenario('عمل دائرة pcb','View [1] and [12].',[hit({url:'https://example.org/'})]);
  assert.equal(data.refused,true);
  assert.equal(data.citations.length,0);
  assert.equal(data.sources.length,1);
});
test('Arabic and English greetings reset old track context without AI bindings',async()=>{
  for(const question of ['أهلاً','عامل إيه؟','Hello!']){
    const response=await baselineAsk(req({question,selection:'dey-hireready'}),{},routes);
    assert.equal(response.status,200);
    const data=await response.json();
    assert.equal(data.historyBoundary,true);
    assert.equal(data.selection,'');
    assert.match(data.answer,/NTI|المعهد/);
    assert.deepEqual(data.sources,[]);
  }
});
test('explicit Browse drives programs, categories and tracks straight from catalog without AI',async()=>{
  const request=async body=>(await baselineAsk(req(body),{},routes)).json();
  const start=await request({control:'browse',selection:'browse',browseTracks:true,question:'Browse programs and tracks'});
  assert.equal(start.choices.length,Object.keys(catalog).length);
  const p=await request({selection:start.choices[0].id,browseTracks:true});
  const c=await request({selection:p.choices[0].id,browseTracks:true});
  const t=await request({selection:c.choices[0].id,browseTracks:true});
  assert.match(t.sources[0].url,/#track-\d+$/);
  assert.ok(t.choices.some(x=>x.question==='What are the entry requirements?'));
});
test('unsupported social phrasing can be recognized by the same generation call',async()=>{
  const {data}=await scenario('Lovely to meet you','SOCIAL');
  assert.match(data.answer,/NTI/);
  assert.equal(data.historyBoundary,true);
  assert.deepEqual(data.sources,[]);
});
