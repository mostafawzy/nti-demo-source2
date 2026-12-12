import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildMessages,generateAnswer} from '../src/chat/baseline/generation.mjs';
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
  const {data,prompts,input,generations}=await scenario('محتوى DevOps Engineer','- DevOps Engineer [1]',[
    hit({title:direct.title,track_name:direct.title,track_code:direct.code,url:category.href})
  ]);
  assert.equal(input,'محتوى DevOps Engineer');
  assert.equal(generations,1);
  assert.match(prompts[0].content,/send the topic to the catalog/);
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

async function localTurn(body, acceptedRoutes=routes) {
  const response=await baselineAsk(req(body),{},acceptedRoutes);
  assert.equal(response.status,200,'structured task should not depend on model bindings');
  return response.json();
}
test('published account actions honor language and use one site account',async()=>{
  for(const question of ['عايز أعمل حساب','ممكن أفتح حساب جديد؟','How do I create an account?']){
    const data=await localTurn({question});
    assert.equal(data.sources.length,1);
    assert.ok(data.sources[0].url.endsWith('/dey/help.html'));
    assert.doesNotMatch(data.answer+' '+data.sources[0].title,/DEY|ERP|اختار.*برنامج/i);
  }
  const both=await localTurn({question:'How do I sign in or sign up?'});
  assert.equal(both.sources.length,2);
  const support=await baselineAsk(req({question:'مش قادر أسجل دخول، نسيت الباسورد'}),{},routes);
  assert.equal(support.status,503,'account troubleshooting still uses RAG');
});
test('an ambiguous registration question names both verified programs in the text',async()=>{
  const data=await localTurn({question:'هل Network Security مفتوح؟'});
  assert.match(data.answer,/Upskilling.*Summer Training/);
  assert.equal(data.choices.length,2);
  const item=data.choices.find(x=>x.title.startsWith('Upskilling'));
  const result=await localTurn({question:item.question,selection:item.id,control:item.control});
  assert.match(result.answer,/الحالة الحالية مش مؤكدة/);
  assert.equal(result.selection,item.id);
  const fresh=await localTurn({question:'هل Network Security مفتوح؟',selection:item.id});
  assert.equal(fresh.choices.length,2,'typed question cannot silently inherit selection from past status lookup');
});
test('catalog discovery is grouped, consistent across paraphrases, and preserves the subject of a scope follow-up',async()=>{
  const a=await localTurn({question:'تراك devops'});
  const b=await localTurn({question:'صباح الخير، عندكم إيه في الـ DevOps؟'});
  assert.deepEqual(a.trackList.groups,b.trackList.groups);
  assert.match(b.trackList.intro,/أهلاً/);
  assert.deepEqual(a.trackList.groups.map(g=>g.name),['HireReady','Career Launch']);
  assert.deepEqual(a.trackList.groups[0].tracks.map(t=>t.title),['Cloud DevOps Accelerator (D001)','Professional DevSecOps Engineer (D004)']);
  const follow=await localTurn({question:'طيب في HireReady بس؟',recentUserTurns:['تراكات AI','صباح الخير، عندكم إيه في الـ DevOps؟']});
  assert.deepEqual(follow.trackList.groups,[a.trackList.groups[0]]);
  const ai=await localTurn({question:'تراكات الـ AI'});
  assert.equal(ai.trackList.groups.length,5);
  assert.equal(ai.trackList.groups.flatMap(g=>g.tracks).length,15);
  const aiFollow=await localTurn({question:'وفي Summer Training بس؟',recentUserTurns:['تراكات الـ AI']});
  assert.deepEqual(aiFollow.trackList.groups.map(g=>g.name),['Summer Training']);
});
test('verified program eligibility directly answers whether a second-year student can apply',async()=>{
  const data=await localTurn({question:'أنا في سنة تانية، ينفع أقدم على HireReady؟'});
  assert.match(data.answer,/^لأ،.*خريجي الجامعات المصرية.*آخر 5 سنوات/u);
  assert.equal(data.sources.length,1);
  assert.ok(data.sources[0].url.endsWith('/dey/HireReady.html'));
});

test('preview prompt selects answer shape, separates options, and allows only grounded partial answers',()=>{
  const question='What is the difference between two named programs?';
  const preview=buildMessages(question,[hit()],'en',{preview:true});
  assert.match(preview[0].content,/same requested dimensions/);
  assert.match(preview[0].content,/never copy facts across options/);
  assert.match(preview[0].content,/If part of the request is supported/);
  assert.match(preview[0].content,/For how-to questions/);
  assert.match(preview[0].content,/For eligibility/);
  assert.match(preview[0].content,/only if the entire turn is social/);
  assert.match(preview[0].content,/Egyptian Arabic/);
  assert.match(preview[1].content,/difference between two named programs/);
  const baseline=buildMessages(question,[hit()],'en');
  assert.doesNotMatch(baseline[0].content,/same requested dimensions|OUT_OF_SCOPE|catalog_search/);
});
test('validator accepts cited partial comparison but refuses a comparison with no valid evidence',async()=>{
  const q='Compare these two options';
  const supported=await generateAnswer(q,[hit()],async()=> 'One option offers PCB fabrication [1]. I could not verify this for the other option.','en',{preview:true,minScore:0});
  assert.equal(supported.refused,false);
  assert.equal(supported.citations.length,1);
  const unsupported=await generateAnswer(q,[hit()],async()=> 'Both options offer identical lab services [99].','en',{preview:true,minScore:0});
  assert.equal(unsupported.refused,true);
});

test('a free-text answer exposes its cited service link, not unrelated retrieved links',async()=>{
  const unrelated=hit({url:nti+'/dey/HireReady.html',title:'HireReady',text:'Training catalog',chunk_id:'other'});
  const {data}=await scenario('عمل دائرة pcb','متاح تصنيع لوحات PCB في المعمل [1].',[hit(),unrelated]);
  assert.deepEqual(data.sources.map(x=>x.url),['/pcbfab/']);
});

test('program comparison resolves both program identities and uses published rules',async()=>{
  const data=await localTurn({question:'إيه الفرق بين HireReady وكرياتيفا؟'});
  assert.match(data.answer,/HireReady.*التوظيف.*الخريجين.*5/u);
  assert.match(data.answer,/Creativa.*للشغل الحر.*طلبة السنوات النهائية/u);
  assert.doesNotMatch(data.answer,/العاصمة الإدارية|البرمجيات/u);
  assert.deepEqual(data.sources.map(s=>new URL(s.url,nti).pathname),['/dey/HireReady.html','/dey/creativa.html']);
  const alternate=await localTurn({question:'Compare Career Launch and Summer Training'});
  assert.match(alternate.answer,/Career Launch.*Graduates/u);
  assert.match(alternate.answer,/Summer Training.*Students in years 1, 2, 3/u);
});
test('audience inventory separates students from graduates and retains mixed eligibility',async()=>{
  const {answer,sources}=await localTurn({question:'إيه المنح المخصصة للطلبة، وإيه اللي للخريجين؟'});
  const parts=answer.split('للخريجين حسب الشروط المنشورة:');
  assert.equal(parts.length,2);
  assert.match(parts[0],/Summer Training/i);
  assert.doesNotMatch(parts[0],/HireReady/i);
  assert.match(parts[1],/HireReady/i);
  assert.doesNotMatch(parts[1],/Summer Training/i);
  assert.match(parts[0],/Creativa/i);
  assert.match(parts[1],/Creativa/i);
  assert.equal(new Set(sources.map(x=>x.url)).size,sources.length);
});
test('current enrollment and potential student eligibility stay separate',async()=>{
  const {answer,sources}=await localTurn({question:'أنا لسه في الجامعة، فيه منحة مفتوحة أقدر أقدم عليها دلوقتي؟'});
  assert.match(answer,/ما عنديش تأكيد.*مفتوح حاليًا/u);
  assert.match(answer,/Summer Training.*طلبة الفرق/u);
  assert.doesNotMatch(answer,/HireReady|Career Launch/u);
  assert.ok(sources.some(x=>x.url===nti+'/summertraining/register.php'));
  assert.ok(sources.every(x=>new URL(x.url).origin===nti));
  const broad=await localTurn({question:'إيه المنح المفتوحة دلوقتي؟'});
  assert.match(broad.answer,/ما عنديش تأكيد.*مفتوح/u);
});
test('career recommendations cite verified job profiles from the corpus, not distractors or live enrollment claims',async()=>{
  const replay=JSON.parse(await readFile(new URL('../integration/confidence-experiment/live-traces.json',import.meta.url),'utf8'));
  const fixture=replay.caseResults.find(x=>x.question.includes('Data Engineer')).hybrid.hits;
  const withBindings={AI:{run(){throw Error('unexpected model call');}},NTI_INDEX:{query(){}},NTI_CORPUS:{get(){}}};
  const getRetriever=()=>({payloads:fixture,retrieve(){throw Error('unexpected vector call');}});
  for(const question of ['أنا عايز أشتغل Data Engineer، أنهي تراك تنصحني بيه؟','Which NTI track should I take to become a data engineer?']){
    const response=await baselineAsk(req({question}),withBindings,routes,{getRetriever});
    assert.equal(response.status,200);
    const {answer,sources,trackList}=await response.json();
    assert.match(answer,/DataOps Engineering.*Data Engineer/u);
    assert.match(answer,/Big Data Engineering/u);
    assert.doesNotMatch(answer,/NOC|مغلق|registration is closed/u);
    assert.ok(sources.every(s=>/#track-\d+$/.test(s.url)&&!s.title.includes('NOC')));
    const first=trackList.groups[0].tracks[0].title;
    assert.match(first,/DataOps Engineering/);
  }
});
