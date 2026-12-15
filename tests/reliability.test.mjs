import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {reliabilityAsk,VERSION} from '../src/chat/reliability/worker.mjs';
import {AGENTIC_VERSION} from '../src/chat/agentic/worker.mjs';
import {compilePlan} from '../src/chat/reliability/orchestrator.mjs';
import {modelRunner} from '../src/chat/reliability/generation.mjs';
import {budgets} from '../src/chat/reliability/budgets.mjs';
import {requestRetrieval} from '../src/chat/reliability/retrieval.mjs';
import {validateUnderstanding,parseState,keyboardCandidate,discoveryPlan,conversationMessages,plannerMessages} from '../src/chat/reliability/understanding.mjs';
import {socialReply} from '../src/chat/api.mjs';
import {selectEvidence,validateClaims,packEvidence,comparisonLayout,generationMessages} from '../src/chat/reliability/evidence.mjs';
import {registrationFact,registration,trackFacts,isLocationQuestion,isLocationFollowUp,locationReply,trackCurriculumEvidence,matchingPrograms,listCatalog,assessTrackEligibility,eligibility,isStudentProgramsRequest,isGraduateProgramsRequest,isContactQuestion,contactReply,locationDataVersion} from '../src/chat/reliability/facts.mjs';
import {analyzeQuestion,comparisonAction,resolveActions,guardConversation} from '../src/chat/reliability/routing.mjs';
import {tracks,programList,entity,portalList} from '../src/chat/semantic/entities.mjs';
import {applicantEligibility} from '../src/chat/track-eligibility.mjs';
import {Retriever} from '../src/chat/baseline/retrieval.mjs';
import {corpus} from '../src/chat/baseline/cloudflare.mjs';
import worker from '../src/worker.mjs';
import {routes as siteRoutes} from '../src/site.mjs';
import catalog from '../src/catalog.json' with {type:'json'};
import {catalogSubjectReply,isCatalogBrowse} from '../src/chat/catalog-search.mjs';

const host='https://fix-live-rag-topic-routing.nti-demo-source2.pages.dev';
const nti='https://www.nti.sci.eg';
const root=new URL('../',import.meta.url);
const raw=gunzipSync(readFileSync(new URL('integration/seed/corpus.json.gz',root))).toString('utf8');
const kb=await corpus({get:async()=>raw});
const r=new Retriever({payloads:kb.payloads,embedQuery:async()=>Array(1024).fill(0),denseSearch:async()=>[]});
const env={AI:{run(){}},NTI_INDEX:{query(){},describe:async()=>({vectorCount:1123})},NTI_CORPUS:{get:async()=>raw}};
const plan=(tool,args={})=>({topicChange:!args.followUp,actions:[{tool,ids:[],query:'',...args}]});
const request=(body,opts={},origin=nti)=>new Request(origin+'/api/ask',{method:'POST',body:JSON.stringify(body),...opts});
const hire=entity('dey-hireready'),creativa=entity('dey-creativa');
const devops=tracks.find(t=>t.title==='DevOps Engineer'),pcb={title:'PCB Lab',url:nti+'/pcbfab/',text:'PCB fabrication includes prototype design and assembly. Contact PCB@nti.sci.eg.',chunk_id:'PCB-fixture',score:0.031};
const result=(hits=[])=>({hits,mode:'hybrid',timings_ms:{},errors:[],result_status:hits.length?'ok':'no_results'});
async function ask(body,{plans,answer,verification,rr,bindings=env,origin=nti}={}){
 const trace=[], q=[],prompts=[];
 const response=await reliabilityAsk(request(body,{},origin),bindings,siteRoutes,{
  log:x=>trace.push(x),getRetriever:async()=>rr??{retrieve:async(query,options)=>{q.push([query,options]);return result([pcb]);}},
  model:async(ai,m,messages)=>{
    prompts.push(messages);
    const payload=messages[0].content.includes('retrieval planner')?plans:messages[0].content.startsWith('You audit')?verification:typeof answer==='function'?answer(messages):answer;
    return {payload,usage:{input:20,output:10}};
  }
 });
 return {data:await response.json(),trace:trace[0],q,prompts,status:response.status,version:response.headers.get('x-nti-pipeline')};
}

test('planner uses retrieval-first intent routing without contradictory short-query rules',()=>{
 const prompt=plannerMessages('pcb circuit',parseState(null),analyzeQuestion('pcb circuit'))[0].content;
 assert.match(prompt,/prefer retrieval over refusal or clarification/i);
 assert.match(prompt,/short phrase, acronym, spelling variation, Arabic-English mix/i);
 assert.match(prompt,/Use clarify only when two or more materially different interpretations remain/i);
 assert.doesNotMatch(prompt,/bare technical field or domain name with no explicit question/);
 assert.doesNotMatch(prompt,/For a technical subject without an explicit NTI training request, do not use search_catalog/);
 assert.match(prompt,/not automatically a request for an NTI service/i);
});
test('open-ended questions bypass the LLM router and go directly to evidence retrieval',async()=>{
 for(const question of [
  'What is DevOps?',
  'Explain cybersecurity',
  'What is RAG?',
  'Where can I find PCB fabrication services at NTI?'
 ]){
  const route=analyzeQuestion(question);
  const trace={format:[]};let plannerCalls=0;
  const compiled=await compilePlan({route,state:parseState(null),browseTrack:null,field:null,
   wantedKind:null,trace,run:async()=>{plannerCalls++;return null;},direct:false,target:null,
   previousTracks:[],missingTechnical:false,personal:false});
  assert.equal(plannerCalls,route.conceptIntent?0:1,question);
  assert.equal(compiled.plan.actions[0].tool,'search_knowledge',question);
  assert.equal(compiled.plan.actions[0].query,question);
 }
});
test('definition wording wins over an exact track-title match and uses unscoped knowledge retrieval',async()=>{
 const route=analyzeQuestion('What is DevOps?');
 assert.equal(route.conceptIntent,true);
 const trace={format:[]};let plannerCalls=0;
 const compiled=await compilePlan({route,state:parseState(null),browseTrack:null,field:null,
  wantedKind:null,trace,run:async()=>{plannerCalls++;return null;},direct:false,target:null,
  previousTracks:[],missingTechnical:false,personal:false});
 assert.equal(plannerCalls,0);
 assert.equal(compiled.plan.actions[0].tool,'search_knowledge');
 assert.deepEqual(compiled.steps[0].targets,[]);
 const live=await ask({question:'What is DevOps?'},{bindings:{}});
 assert.equal(live.trace.actions[0].tool,'search_knowledge');
});
test('published NTI telephone numbers are read from Contact Us, not discarded as service evidence',async()=>{
 assert.equal(isContactQuestion('رقم تليفون المعهد'),true);
 const reply=contactReply('رقم تليفون المعهد',kb.payloads,true,url=>url);
 assert.equal(reply.disposition,'supported');
 for(const number of ['24048561','23892143','23892137','35342423','35342424','35342452'])
  assert.ok(reply.answer.includes(number),number);
 const live=await ask({question:'رقم تليفون المعهد'},{rr:r});
 assert.equal(live.trace.actions[0].tool,'read_official_contact_directory');
 assert.ok(live.data.answer.includes('24048561'));
 assert.equal(live.data.sources[0].url,nti+'/contact_us.html');
});
test('Egypt-wide Creativa directory request returns all published hubs',()=>{
 const reply=locationReply('مراكز Creativa في مصر',true,url=>url);
 assert.equal(reply.disposition,'supported');
 assert.equal(reply.completeness.expected,17);
 assert.equal(reply.completeness.returned,14);
 assert.match(reply.answer,/مراكز إبداع مصر الرقمية/);
});
test('explicit course discovery bypasses the planner and queries the catalog directly',async()=>{
 const question='What cybersecurity courses does NTI offer?';
 const route=analyzeQuestion(question);
 const trace={format:[]};let plannerCalls=0;
 const compiled=await compilePlan({route,state:parseState(null),browseTrack:null,field:null,
  wantedKind:null,trace,run:async()=>{plannerCalls++;return null;},direct:false,target:null,
  previousTracks:[],missingTechnical:false,personal:false});
 assert.equal(plannerCalls,0);
 assert.equal(compiled.plan.actions[0].tool,'search_catalog');
});
test('broad Arabic and English training-track requests are catalog browsing, not topic searches',()=>{
 assert.equal(isCatalogBrowse('كل المسارات التدريبية'),true);
 assert.equal(isCatalogBrowse('all training tracks'),true);
 assert.equal(isCatalogBrowse('البرامج المتاحة'),true);
 assert.equal(isCatalogBrowse('Browse programs and tracks'),true);
});
test('English personal scholarship requests are not misrouted to audience directory discovery',async()=>{
 const route=analyzeQuestion('Can I apply for scholarships for graduates?');
 const trace={format:[]};let plannerCalls=0;
 const compiled=await compilePlan({route,state:{ids:[],choices:[],pending:null,audience:null,funded:false,turns:[],topic:''},
  browseTrack:null,field:null,wantedKind:null,trace,run:async()=>{plannerCalls++;return {topicChange:true,actions:[{tool:'clarify',ids:[],query:'Can I apply for scholarships for graduates?'}]};},
  direct:false,target:null,previousTracks:[],missingTechnical:false,personal:true});
 assert.equal(plannerCalls,1);
 assert.notEqual(trace.localPlan,'audience_directory');
 assert.equal(compiled.plan.actions[0].tool,'clarify');
});

test('model trace redaction masks email addresses and phone-like numbers',async()=>{
 const trace={model:'test-model',calls:{generation:0},stages:{},format:[],usage:[]};
 const run=modelRunner({AI:{}},async()=>({payload:{},format:{}}),trace);
 await run('generation',[{role:'user',content:'Contact person@example.com or call 01012345678'}],32);
 assert.match(trace.modelInputs[0].messages[0].content,/\[email\]/);
 assert.match(trace.modelInputs[0].messages[0].content,/\[number\]/);
 assert.doesNotMatch(trace.modelInputs[0].messages[0].content,/person@example\.com|01012345678/);
});


test('generation trace records bounded claim diagnostics with contact redaction',async()=>{
 const trace={model:'test-model',calls:{generation:0},stages:{},format:[],usage:[]};
 const payload={claims:[{source:'S1',text:'Call 01012345678 or write person@example.com',quote:'Published contact details'}]};
 const run=modelRunner({AI:{}},async()=>({payload,format:{}}),trace);
 await run('generation',[{role:'user',content:'test'}],32);
 assert.equal(trace.generationOutputs[0].claimCount,1);
 assert.equal(trace.generationOutputs[0].claims[0].source,'S1');
  assert.match(trace.generationOutputs[0].claims[0].text,/\[number\]/);
  assert.match(trace.generationOutputs[0].claims[0].text,/\[email\]/);
 assert.doesNotMatch(JSON.stringify(trace.generationOutputs),/01012345678|person@example\\.com/);
});

test('branch addresses are already present in the existing indexed corpus; no new chunks are needed',()=>{
 for(const question of ['عنوان فرع العاصمة','موقع العاصمة','عنوان العاصمة الإدارية','عنوان المعهد في قنا','Cairo University location'])
  assert.equal(isLocationQuestion(question),true,question);
 assert.equal(isLocationQuestion('عايز اقدم AI For Business'),false);
 assert.equal(isLocationQuestion('Where do I submit my Odoo paperwork?'),false);
 assert.equal(isLocationQuestion('Where can I find PCB fabrication services at NTI?'),false);
 assert.equal(isLocationQuestion('فين معمل PCB؟'),true);
 for(const question of ['عناوين فروع المعهد','فروع NTI','مواقع المعهد','branches','all branch addresses','NTI locations'])
  assert.equal(isLocationQuestion(question),true,question);
 const contact=readFileSync(new URL('../src/chuncks.jsonl',import.meta.url),'utf8');
 assert.match(contact,/NTI Qena[\s\S]*جامعة جنوب الوادي/);
});

test('structured Contact Us directory returns all 17 premises and Creativa hubs',async()=>{
 const all=locationReply('عناوين فروع المعهد',true,url=>url);
 assert.equal(all.completeness.expected,17);
 assert.equal(all.completeness.returned,17);
 assert.equal(all.completeness.complete,true);
 assert.ok(all.answer.includes('مقار المعهد الرئيسية (3)'));
 assert.ok(all.answer.includes('مراكز إبداع مصر الرقمية (Creativa) (14)'));
 assert.match(all.answer,/مبنى التعليم المفتوح/);
 assert.equal(all.sources[0].url,nti+'/contact_us.html');
 const qena=locationReply('عنوان فرع المعهد في قنا',true,url=>url);
 assert.equal(qena.completeness.returned,1);
 assert.match(qena.answer,/جامعة جنوب الوادي/);
 const capital=locationReply('عنوان فرع العاصمة الجديدة',true,url=>url);
 assert.equal(capital.completeness.returned,1);
 assert.match(capital.answer,/B04 knowledge City/);
 const {data,trace,q}=await ask({question:'عناوين فروع المعهد'},{bindings:{}});
 assert.equal(trace.actions[0].tool,'list_locations');
 assert.equal(data.response_mode,'complete');
 assert.equal(data.completeness.complete,true);
 assert.equal(trace.calls.generation,0);
 assert.equal(q.length,0);
 assert.match(data.answer,/17/);
});
test('location directory recovers a small Arabic city typo and keeps the result city-scoped',()=>{
 const typo=locationReply('مقر الاقهرة',true,url=>url);
 assert.equal(typo.disposition,'supported');
 assert.equal(typo.completeness.returned,3);
 assert.match(typo.answer,/Nasr City/);
 assert.match(typo.answer,/Smart Village|New Capital/);
 assert.doesNotMatch(typo.answer,/Creativa/);
 const plural=locationReply('مقرات القاهرة',true,url=>url);
 assert.equal(plural.completeness.returned,3);
 assert.match(plural.answer,/Nasr City/);
 assert.match(plural.answer,/Smart Village|New Capital/);
 assert.doesNotMatch(plural.answer,/مراكز إبداع مصر الرقمية/);
});

test('a city-filtered directory request never falls back to all 17 locations',()=>{
 const missing=locationReply('مقرات طنطا',true,url=>url);
 assert.equal(missing.disposition,'not_found');
 assert.equal(missing.completeness.returned,0);
 assert.match(missing.answer,/مش لاقي مقرًا/);
 assert.doesNotMatch(missing.answer,/17 موقعًا/);
});

test('deployed Worker entry always hands off to the Agentic RAG pipeline',async()=>{
 const response=await worker.fetch(request({question:'Hello!'}),{AI:{run:async()=>({choices:[{message:{content:JSON.stringify({social:true,reply:'Hi! Welcome to Ask NTI.',endConversation:false})}}]})}});
 assert.equal(response.headers.get('x-nti-pipeline'),AGENTIC_VERSION);
 const greeting=await response.json();
 assert.equal(greeting.disposition,'social');
 const status=await worker.fetch(new Request(host+'/preview-status'),env);
 assert.equal((await status.json()).activePipeline,AGENTIC_VERSION);
 for(const other of ['https://nti-demo-source2.pages.dev','https://rag-confidence-experiment.nti-demo-source2.pages.dev']){
   assert.equal((await worker.fetch(new Request(other+'/preview-status'),env)).status,404);
   assert.equal((await worker.fetch(new Request(other+'/api/ask',{method:'POST',body:JSON.stringify({question:'Hello!'})}),env)).status,404);
 }
 assert.equal((await worker.fetch(new Request(host+'/api/ask'),env)).status,405);

 const allowEnv={...env,NTI_TEAM_RAG_MAIN_HOST:'canonical.pages.dev',
   NTI_ALLOWED_HOSTS:'canonical.pages.dev,preview.pages.dev,www.nti.sci.eg'};
 for(const allowed of ['canonical.pages.dev','preview.pages.dev','www.nti.sci.eg']){
   const res=await worker.fetch(new Request('https://'+allowed+'/api/ask',{
     method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({question:'Hello!'})
   }),allowEnv);
   assert.equal(res.status,200,allowed);
 }
 assert.equal((await worker.fetch(new Request('https://unlisted.pages.dev/api/ask',{
   method:'POST',body:JSON.stringify({question:'Hello!'})
 }),allowEnv)).status,404);
});
test('all chatbot citations stay on the active Pages origin, including application links',async()=>{
 const topic=await ask({question:'odoo'},{bindings:{},origin:host});
 assert.ok(topic.data.sources.length>0);
 assert.ok(topic.data.sources.every(s=>s.url.startsWith(host+'/')));
 const status=await ask({question:'هل التقديم HireReady مفتوح؟'},{bindings:{},origin:host});
 assert.ok(status.data.sources.length>0);
 assert.ok(status.data.sources.every(s=>s.url.startsWith(host+'/')));
 assert.ok(status.data.sources.some(s=>s.url.includes('/dey/cat4m.php')));
});

test('generic NTI tracks wording opens the full program directory, not a false subject match',async()=>{
 const {data,trace}=await ask({question:'nti tracks'},{bindings:{}});
 assert.match(data.answer,/140/);
 assert.match(data.answer,/7/);
 assert.doesNotMatch(data.answer,/i-Lance Tracks include/);
 assert.equal(trace.calls.understanding,0);
 assert.ok(data.sources.every(s=>s.url.startsWith(nti+'/')));
});
test('one- or two-letter Arabic fragments ask for clarification instead of matching unrelated evidence',async()=>{
 const {data,trace,q}=await ask({question:'عل'},{bindings:{}});
 assert.equal(data.disposition,'clarification_required');
 assert.match(data.answer,/تكمل سؤالك/);
 assert.equal(data.sources.length,0);
 assert.equal(q.length,0);
 assert.deepEqual(trace.calls,{understanding:0,generation:0,verification:0});
});

test('registration answers never present catalog snapshots as current status',async()=>{
 const closed=tracks.find(t=>t.closed===true),open=tracks.find(t=>t.closed===false);
 const closedFact=registrationFact(closed),openFact=registrationFact(open);
 assert.equal(closedFact.observedStatus,'closed');
 assert.equal(openFact.observedStatus,'open');
 assert.equal(closedFact.observationDate,null);
 assert.equal(closedFact.currentStatus,'unknown');
 const {data,trace}=await ask({question:'هل التسجيل مفتوح في تراك Odoo؟'});
 assert.equal(data.disposition,'status_unconfirmed');assert.ok(data.sources.length>=1);
 assert.deepEqual(data.sources.map(s=>s.url).sort(),tracks.filter(t=>t.title.startsWith('Odoo')).map(t=>t.url).sort());
 assert.match(data.answer,/الكتالوج يسجل حالة التسجيل/);
 assert.doesNotMatch(data.answer,/التقديم مفتوح حسب الحالة/);
 assert.equal(trace.calls.generation,0);
 const hireStatus=registration([hire],true);
 assert.equal(hireStatus.disposition,'status_unconfirmed');
 assert.match(hireStatus.answer,/الكتالوج يسجل حالة التسجيل|حالة التسجيل غير محددة/);
});
test('returns complete catalog directly, independent of model and Top-K',async()=>{
 for(const question of ['hire ready tracks','برامج hire ready','List every track in HireReady','تراكات التدريب الصيفي']){
   const {data,trace}=await ask({question},{bindings:{}});
   const id=question.includes('الصيفي')?'nti-summer-training':hire.id;
   const expected=tracks.filter(t=>t.program.id===id).map(t=>t.url).sort();
   assert.deepEqual(data.trackList.groups.flatMap(g=>g.tracks.map(t=>t.url)).sort(),expected);
   assert.equal(trace.calls.understanding,0);
 }
});
test('a named scholarship programme remains catalogue discovery, not a funding-only answer',async()=>{
 const upskilling=entity('dey-upskilling-evening');
 const {data,trace}=await ask({question:'منحة Upskilling'},{plans:plan('list_program_tracks',{scope:'selected'})});
 assert.equal(trace.actions[0].tool,'list_program_tracks');
 assert.ok(data.trackList?.groups.some(group=>group.name.includes('Upskilling')));
 assert.ok(data.sources.length>0);
 assert.match(data.answer,/Upskilling/);
});

test('single-subject searches use dedicated category evidence without leaking unrelated members of mixed categories',()=>{
 const relevant=track=>/security|cyber|fortinet|\bGRC\b/i.test(track.title)||
  /\bAI\b|artificial intelligence|machine learning|deep learning|natural language processing|computer vision/i.test(track.title);
 const urlsInCategories=pattern=>Object.values(catalog).flatMap(program=>
  Object.values(program.categories??{}).filter(category=>pattern.test(category.title))
   .flatMap(category=>Object.values(category.tracks??{}).filter(relevant).map(track=>track.url)));
 const urls=reply=>new Set(reply.sources.map(source=>source.url));
 for(const [question,pattern] of [
  ['Security',/security/i],
  ['AI',/(?:\\bAI\\b|artificial intelligence)/i]
 ]){
  const result=catalogSubjectReply(question,url=>url,{language:'en'});
  assert.ok(result?.trackList,question);
  const returned=urls(result),expected=urlsInCategories(pattern);
  assert.ok(expected.length>0,question+' fixture categories');
  for(const url of expected)assert.ok(returned.has(url),question+' omitted relevant category member '+url);
  for(const program of Object.values(catalog))for(const category of Object.values(program.categories??{}))
   if(pattern.test(category.title))for(const track of Object.values(category.tracks??{}))
    if(!relevant(track))assert.ok(!returned.has(track.url),question+' leaked unrelated category member '+track.title);
 }
});
test('baseline catalog returns all child tracks for parent-program course queries with spelling variation',()=>{
 for(const question of ['كورسات هواوي','ورسات هواوي','courses Huawei','كورسات ETA']){
  const result=catalogSubjectReply(question,url=>url,{language:'ar'});
  assert.ok(result?.trackList,question);
  const count=result.trackList.groups.reduce((n,group)=>n+group.tracks.length,0);
  assert.equal(count,6,question);
  assert.ok(result.trackList.groups.some(group=>group.tracks.some(track=>/Artificial Intelligence|Cloud Computing/.test(track.title))));
 }
});
test('program aliases stay scoped while Odoo searches across programs without model calls',async()=>{
  const summer=await ask({question:'التدريب الصيفي'},{bindings:{}});
  assert.deepEqual(summer.data.trackList.groups.flatMap(g=>g.tracks.map(t=>t.url)).sort(),
    tracks.filter(t=>t.program.id==='nti-summer-training').map(t=>t.url).sort());

  const expectedOdoo=tracks.filter(t=>/odoo/i.test(t.title)).map(t=>t.url).sort();
  const plainOdoo=await ask({question:'odoo'},{bindings:{}});
  assert.deepEqual(plainOdoo.data.trackList.groups.flatMap(g=>g.tracks.map(t=>t.url)).sort(),expectedOdoo);
  assert.deepEqual(plainOdoo.data.trackList.groups.map(g=>g.name).sort(),['HireReady','NTI ERP Courses'].sort());
  assert.equal(plainOdoo.trace.calls.understanding,0);

  const scopedErp=await ask({question:'ERP courses'},{bindings:{}});
  assert.deepEqual(scopedErp.data.trackList.groups.flatMap(g=>g.tracks.map(t=>t.url)).sort(),
    tracks.filter(t=>t.program.id==='nti-erp-courses').map(t=>t.url).sort());

  const state={ids:['nti-summer-training'],turns:[{user:'التدريب الصيفي',assistant:'دي المسارات المدرجة للبرنامج.'}]};
  const odoo=await ask({question:'odoo',state},{bindings:{}});
  assert.deepEqual(odoo.data.trackList.groups.flatMap(g=>g.tracks.map(t=>t.url)).sort(),expectedOdoo);
  assert.equal(odoo.trace.language,'ar');
  assert.equal(odoo.data.state.turns.length,1);
  assert.equal(odoo.data.state.turns[0].user,'odoo');
  for(const trace of [summer.trace,plainOdoo.trace,scopedErp.trace,odoo.trace]){
    assert.equal(trace.calls.understanding,0);
    assert.equal(trace.calls.generation,0);
  }
});
test('a service action matching an official facility routes to its source, not generic how-to advice',async()=>{
  const facility={title:'PCB Design and Fabrication Facility',url:nti+'/pcbfab/',
    text:'PCB fabrication includes prototype design and assembly.',chunk_id:'PCB-fixture',
    entityType:'facility',metadata:{program_type:'facility'}};
  const rr={payloads:[facility],retrieve:async()=>result([facility])};
  for(const question of ['عايز أعمل PCB','I want to make a PCB']){
    const arabic=/[\u0600-\u06ff]/u.test(question);
    const {data,trace}=await ask({question},{rr,
      answer:{claims:[['E1',arabic?'المرفق الرسمي بيوضح إن خدمة PCB تشمل تصميم النموذج الأولي والتجميع.':'PCB fabrication includes prototype design and assembly.']]},
      verification:{supported:[1]}});
    assert.equal(trace.actions[0].tool,'find_official_service');
    assert.match(data.answer,arabic?/تصميم النموذج الأولي/:/prototype design/,JSON.stringify({question,data,actions:trace.actions}));
    assert.ok(data.sources.some(s=>s.url.includes('/pcbfab/')));
  }
});
test('planner clarification recovers through matching official service evidence for short technical queries',async()=>{
 const facility={title:'PCB Design and Fabrication Facility',url:nti+'/pcbfab/',
   text:'PCB fabrication includes prototype design and assembly.',chunk_id:'PCB-fixture',
   entityType:'facility',metadata:{program_type:'facility'}};
 const rr={payloads:[facility],retrieve:async()=>result([facility])};
 for(const question of ['pcb circuit','دائرة pcb']){
  const arabic=/[\u0600-\u06ff]/u.test(question);
  const {data,trace}=await ask({question},{rr,
   plans:plan('clarify',{conversation:arabic?'ممكن توضّح قصدك؟':'Could you clarify what you mean?'}),
   answer:{claims:[['E1',arabic?'المرفق الرسمي بيوضح إن خدمة PCB تشمل تصميم النموذج الأولي والتجميع.':'The NTI PCB facility provides prototype design and assembly.']]},
   verification:{supported:[1]}});
  assert.equal(trace.clarificationRecovery,'matched_official_service_evidence',question);
  assert.equal(trace.actions[0].tool,'find_official_service',question);
  assert.match(data.answer,arabic?/تصميم النموذج الأولي/:/prototype design/,JSON.stringify({question,data,actions:trace.actions}));
  assert.ok(data.sources.some(source=>source.url.includes('/pcbfab/')),question);
  assert.notEqual(data.disposition,'clarification_required',question);
 }
});

test('a bare PCB concept is not forced into the NTI facility route',async()=>{
 const {data,trace}=await ask({question:'دائرة PCB'},{plans:plan('explain_concept',{conversation:'دائرة PCB هي لوحة إلكترونية مطبوعة بتربط المكونات الإلكترونية.'})});
 assert.equal(trace.actions[0].tool,'explain_concept');
 assert.match(data.answer,/لوحة إلكترونية مطبوعة/);
 assert.equal(data.sources.length,0);
});

test('scholarship eligibility does not inherit program neither explicit nor follow-up',async()=>{
 const {data}=await ask({question:'اخدت منحة من قبل هل في فرصة احصل علي منحة ثانية',state:{ids:[creativa.id]}},
   {plans:plan('get_eligibility',{ids:[creativa.key]})});
 assert.equal(data.disposition,'clarification_required');assert.deepEqual(data.sources,[]);assert.doesNotMatch(data.answer,/كرياتيفا|Creativa/);
});
test('program requirements use only the program source and verified applicant facts',async()=>{
 const {data}=await ask({question:'انا في سنة تانية ممكن اقدم على HireReady؟'},{plans:plan('get_eligibility',{ids:[hire.key]})});
 assert.match(data.answer,/الخريجين/);assert.match(data.answer,/مش متحقق/);
 assert.equal(data.sources.length,1);assert.ok(data.sources[0].url.includes('HireReady'));
});
test('graduate scholarship discovery is an audience directory, not applicant eligibility or a funding filter',async()=>{
 const route=analyzeQuestion('المنح المخصصة للخريجين');
 assert.equal(route.applicant,false);
 const discovery=discoveryPlan({audience:'graduates',funded:false,followUp:false,topic:''},'المنح المخصصة للخريجين');
 assert.equal(discovery.actions[0].funded,false);
 const {data,trace}=await ask({question:'المنح المخصصة للخريجين'});
 assert.equal(trace.actions[0].tool,'get_eligibility');
 assert.equal(data.state.audience,'graduates');
 assert.equal(data.state.funded,false);
 assert.match(data.answer,/Creativa/);
 assert.match(data.answer,/HireReady/);
 assert.doesNotMatch(data.answer,/الشروط المعروضة مش تأكيد قبول/);
});

test('a named programme resolves the previous generic requirements question',async()=>{
 const {data,trace}=await ask({question:'Creativa',state:{turns:[{user:'إيه شروط التقديم في البرامج',assistant:'تقصد أنهي برنامج؟'}]}});
 assert.equal(trace.path,'program_requirements');
 assert.match(data.answer,/الخريجين خلال آخر 10 سنوات|آخر 10 سنوات/);
 assert.match(data.answer,/حالة التسجيل/);
 assert.doesNotMatch(data.answer,/الشروط المعروضة مش تأكيد قبول/);
 assert.ok(data.sources.some(source=>source.url.includes('/dey/creativa.html')));
});

test('programme requirements and registration are combined when named in the same question',async()=>{
 const {data,trace}=await ask({question:'إيه شروط التقديم في برنامج Creativa'});
 assert.equal(trace.path,'program_requirements');
 assert.match(data.answer,/الخريجين خلال آخر 10 سنوات|آخر 10 سنوات/);
 assert.match(data.answer,/حالة التسجيل/);
 assert.ok(data.sources.some(source=>source.url.includes('/dey/creativa.html')));
});

test('student audience discovery excludes graduate-only programs',async()=>{
 const {data}=await ask({question:'المنح المخصصة للطلبة'},{plans:plan('get_eligibility',{audience:'students'})});
 assert.match(data.answer,/Summer Training/);
 assert.doesNotMatch(data.answer,/HireReady/);
 assert.doesNotMatch(data.answer,/مش مخصص للطلبة الحاليين/);
 assert.doesNotMatch(data.answer,/الشروط المعروضة مش تأكيد قبول أو فتح التقديم/);
 assert.ok(data.sources.length<programList.length);
});
test('ambiguous track asks program-specific choices and choice carries only correct track',async()=>{
 const open=await ask({question:'هل Network Security مفتوح؟'});
 assert.equal(open.data.choices.length,2);
 assert.notEqual(open.data.choices[0].id.split('/')[0],open.data.choices[1].id.split('/')[0]);
 const choice=open.data.choices[1];
 const result=await ask({question:choice.question,selection:choice.id,control:choice.control});
 assert.equal(result.data.disposition,'status_unconfirmed');
 assert.equal(result.data.sources.length,1);
 assert.equal(result.data.sources[0].url,entity(choice.id).url);
});
test('unverified guessed IDs and rewritten dropped codes are rejected or ignored',()=>{
 const validated=validateUnderstanding(plan('get_eligibility',{ids:[creativa.id],query:'scholarship'}),'I017 eligibility',parseState(null));
 assert.deepEqual(validated.actions[0].ids,[]);
 assert.equal(validated.actions[0].query,'I017 eligibility');
 assert.equal(validateUnderstanding(plan('get_eligibility',{ids:['fake-scope']}),'test',parseState(null)),null);
 assert.equal(validateUnderstanding(plan('search_knowledge',{rawSql:'bad'}),'test',parseState(null)),null);
});
test('scope selected only for a follow-up, not new topic or general greeting',async()=>{
 const state={ids:[devops.id],turns:[{user:'DevOps Engineer',assistant:'See details'}]};
 const next=await ask({question:'مدته كام؟',state},{plans:plan('get_track_details',{query:'DevOps Engineer duration',ids:[devops.key],followUp:true})});
 assert.equal(next.q[0][0],'DevOps Engineer duration');
 assert.equal(next.q[0][1].filters.initiative_id,devops.program.id);
 assert.deepEqual(next.data.state.ids,[devops.id]);
 const other=await ask({question:'عمل دائرة PCB',state},{plans:plan('find_official_service',{query:'PCB fabrication',ids:[devops.key]})});
 assert.equal(other.q[0][1].filters.initiative_id,undefined);
 assert.ok(!other.data.state.ids.includes(devops.id));
 const hello=await ask({question:'أهلا',state},{plans:plan('social',{conversation:'أهلاً بيك! أنا NTI Assistant.',endConversation:false})});
 assert.equal(hello.data.state,null);
});
test('two entities run distinct retrieval without pulling program filters across subquestions',async()=>{
 const v=await ask({question:'What are the prerequisites and duration for Cisco and Huawei training?'},{plans:{topicChange:true,actions:[
  {tool:'search_catalog',ids:[],query:'Cisco',topic:'Cisco'}, {tool:'search_catalog',ids:['nti-huawei-eta'],query:'Huawei',topic:'Huawei'}
 ]}});
 assert.equal(v.trace.actions.length,2);
 assert.equal(v.q[0][0],'Cisco');
 assert.equal(v.q[0][1].filters.initiative_id,undefined);
 assert.ok(v.data.answer.length>0);
});
test('valid URL alone never passes. Reject invented amounts, polarity, contact and registration claims',()=>{
 const sources=selectEvidence([pcb],[]);
 const attempts=[
   ['PCB fabrication includes 12 prototypes.','PCB fabrication includes prototype design and assembly.'],
   ['PCB fabrication does not include prototype design and assembly.','PCB fabrication includes prototype design and assembly.'],
   ['PCB registration is open now.','PCB fabrication includes prototype design and assembly.'],
   ['For PCB use private@nti.sci.eg.','Contact PCB@nti.sci.eg.'],
   ['Fabrication includes helmets.','Example source string not present.']
 ];
 for(const [text,quote] of attempts)assert.equal(validateClaims({status:'supported',claims:[{text,quote,source:'S1'}]},sources).accepted.length,0,text);
});
test('validated PCB evidence survives without unsupported claims or literal Markdown email',async()=>{
 const {data,trace}=await ask({question:'Explain PCB fabrication'},{plans:plan('find_official_service',{query:'PCB fabrication'}),answer:{claims:[['E1','PCB fabrication includes prototype design and assembly.'],
   ['E2','Contact PCB@nti.sci.eg.'],['E1','PCB enrollment is open now.']]}});
 assert.match(data.answer,/prototype design/);assert.doesNotMatch(data.answer,/open now|mailto:/);
 assert.equal(data.disposition,'partially_supported');
 assert.deepEqual(data.contacts,['PCB@nti.sci.eg']);
 assert.equal(trace.actions[0].validation.accepted,2);
});
test('grounded address wording is not rejected because it contains a protected keyword',()=>{
 const text='العنوان: مركز إبداع مصر الرقمية - جامعة جنوب الوادي - بوابة الطلاب رقم 7 - بجوار مدرجات كلية التربية ومبنى التعليم المفتوح - قنا';
 const row={id:'S1',anchored:true,text,url:nti+'/contact_us.html',sourceUrl:nti+'/contact_us.html',
  locationEvidence:true,factType:'address',entityType:'location'};
 const result=validateClaims({status:'supported',claims:[{source:'S1',text,quote:text}]},[row],{tool:'find_location',lang:'ar'});
 assert.equal(result.accepted.length,1);
 assert.deepEqual(result.failures,[]);
});
test('catalog answers contain real line breaks rather than escaped newline text',()=>{
 const result=listCatalog([hire],true,url=>url);
 assert.equal(result.answer.includes('\\n'),false);
 assert.ok(result.answer.includes('\n'));
});
test('location snippet needs a street or address proof, not a governorate heading',()=>{
 const rows=selectEvidence([{...pcb,text:'Creativa has offices in the Menoufia governorate.'}],[]);
 assert.equal(validateClaims({status:'supported',claims:[{text:rows[0].text,quote:rows[0].text,source:'S1'}]},rows,{tool:'find_location'}).accepted.length,0);
});

test('official governorate directory evidence can support a branch listing',()=>{
 const source={...pcb,title:'Creativa governorate directory',url:nti+'/dey/creativa.html',
   text:'Tracks by Governorate\\nGovernorate: Qena\\nQena is listed in the Creativa governorate directory.',
   chunk_id:'creativa-governorate-directory',section_type:'info'};
 const rows=selectEvidence([source],[]);
 const claim='Qena is listed in the Creativa governorate directory.';
 const result=validateClaims({status:'supported',claims:[{text:claim,quote:claim,source:'S1'}]},rows,{tool:'find_location'});
 assert.equal(rows[0].locationDirectory,true);
 assert.equal(result.accepted.length,1);
});

test('a programme governorate page does not prove a physical NTI branch address',()=>{
 const source={...pcb,title:'Governorate: North Sinai (Arish)',url:nti+'/eta/courseshuloc.php?centerID=17',
   text:'Governorate: North Sinai (Arish)\\nHCIA-Security',chunk_id:'eta-arish-course-list',section_type:'info'};
 const rows=selectEvidence([source],[]);
 const claim='NTI has a physical branch in Arish.';
 const result=validateClaims({status:'supported',claims:[{text:claim,quote:'Governorate: North Sinai (Arish)',source:'S1'}]},rows,{tool:'find_location'});
 assert.equal(rows[0].locationDirectory,false);
 assert.equal(result.accepted.length,0);
 assert.ok(result.failures.includes('no_address_or_directory_evidence'));
});
test('trace covers validation failures, fast paths, and context without raw personal data',async()=>{
 const {trace,data}=await ask({question:'رحب على aaaa@private.example 01234567890'},{plans:plan('social')});
 assert.equal(data.message_id,trace.id);
 assert.doesNotMatch(JSON.stringify(trace),/private\.example|01234567890/);
 assert.equal(trace.path,'semantic');
 const denied=await reliabilityAsk(request({question:'test'},{headers:{origin:'https://other.example'}}),{},{},{log:t=>assert.equal(t.outcome,'validation_error')});
 assert.equal(denied.status,403);
});
test('real BM25 corpus loaded, active parallel hybrid agrees with sequential RRF fixture',async()=>{
 const question='PCB fabrication';
 const sparse=await r.retrieve(question,{mode:'sparse',top_k:7});
 assert.ok(sparse.hits.some(h=>h.url.includes('/pcbfab/')));
 let started=false,saw=false;
 const withDense=new Retriever({payloads:kb.payloads,embedQuery:async()=>{started=true;await new Promise(r=>setTimeout(r,10));return [1];},
  denseSearch:async()=>sparse.hits.slice(0,4).map((h,i)=>({...h,score:.7-i/100})),
  sparseIndex:{source:'fixture',search:async()=>{if(started)saw=true;return sparse.hits;}}});
 const a=await withDense.retrieve(question,{trace:true});
 saw=false; started=false;
 const b=await withDense.retrieve(question,{trace:true,parallel:true});
 assert.equal(saw,true);
 assert.deepEqual(a.candidates,b.candidates);
 assert.deepEqual(a.hits,b.hits);
});
test('hybrid continues on dense outage and distinguishes empty degraded from missing evidence',async()=>{
 const degraded=new Retriever({payloads:kb.payloads,embedQuery:async()=>{throw new Error('offline');}});
 const out=await degraded.retrieve('PCB fabrication',{parallel:true});
 assert.equal(out.result_status,'degraded_partial');
 assert.ok(out.hits.length>0);
 const empty=await degraded.retrieve('zxxyywwwww',{parallel:true});
 assert.equal(empty.result_status,'degraded_empty');
});

test('unseen Arabic and code-switching HireReady lists preserve all ordered tracks',async()=>{
 for(const q of ['ما المسارات المدرجة لبرنامج هاير ريدي؟','هاتلي كل التراكات بتاعة هاير ريدي','إيه ال tracks listed تحت HireReady؟']){
  const {data,trace}=await ask({question:q},{bindings:{}});
  const expected=tracks.filter(t=>t.program.id===hire.id);
  assert.equal(data.trackList.groups[0].tracks.length,expected.length,q);
  assert.equal(data.state.pending_state.options.length,expected.length,q);
  assert.equal(trace.calls.understanding,0);
  if(q.includes('المسارات')){
   const selected=await ask({question:'التاني',state:data.state},{bindings:{}});
   assert.equal(selected.trace.actions[0]?.tool,'select_ordinal');
   assert.equal(selected.data.selection,data.state.pending_state.options[1]);
  }
 }
});
test('topic list still returns supported tracks, with the program scope and popup links',async()=>{
 for(const q of ['ai track in hire ready','كورسات الذكاء الاصطناعي في HireReady']){
  const {data,trace}=await ask({question:q},{bindings:{}});
  assert.equal(data.trackList.groups.length,1,q);
  assert.ok(data.trackList.groups[0].tracks.length>=4);
  assert.ok(data.trackList.groups[0].tracks.every(t=>t.url.includes('#track-')));
  assert.equal(trace.calls.understanding,0);
 }
});
test('exact track popup navigation need not search, generate, or claim availability',async()=>{
 const {data,trace}=await ask({question:'Take me to the official Core Data Network Infrastructure (N002) track page in HireReady'},{bindings:{}});
 assert.equal(data.sources[0].url,tracks.find(t=>t.code==='N002').url);
 assert.deepEqual(trace.calls,{understanding:0,generation:0,verification:0});
});
test('one bounded corrective pass can recover scoped evidence',async()=>{
 let n=0;const asks=[];
 const rr={retrieve:async(q,o)=>{asks.push([q,o.mode]);n++;return result(n===1?[]:[pcb]);}};
 const {data,trace}=await ask({question:'عمل لوحة PCB',lang:'en'},{plans:plan('find_official_service',{query:'printed board'}),rr,answer:{status:'supported',claims:[{
  text:'PCB fabrication includes prototype design and assembly.',quote:'PCB fabrication includes prototype design and assembly.',source:'E1'
 }]}});
 assert.equal(data.refused,false);
 assert.deepEqual(asks,[['printed board',undefined],['عمل لوحة PCB','sparse']]);
 assert.ok(trace.actions[0].retrieval.some(row=>row.variant==='original_query_sparse'));
});




test('words inside a verified catalog title are not inferred as user intents',async()=>{
 const cctv=await ask({question:'Take me to the official Closed Circuit Television (CCTV) track page in Creativa'},{bindings:{}});
 assert.equal(cctv.data.disposition,'supported');
 assert.match(cctv.data.sources[0].url,/#track-8006$/);
 const grc=await ask({question:'Take me to the official Governance, Risk, and Compliance (GRC) Analyst (S012) track page in HireReady'},{bindings:{}});
 assert.equal(grc.data.disposition,'supported');
 assert.match(grc.data.sources[0].url,/#track-5212$/);
});
test('exact existence request answers identity, not assumed registration',async()=>{
 const {data,trace}=await ask({question:'ده تراك عند المعهد؟ Core Data Network Infrastructure (N002) في هاير ريدي'},{bindings:{}});
 assert.equal(data.disposition,'supported');
 assert.match(data.answer,/N002/);
 assert.equal(trace.calls.understanding,0);
});
test('real indexed contact directory is retrievable for branch and hub location questions',async()=>{
 const contactRows=kb.payloads.filter(row=>String(row.url??'').includes('contact_us.html'));
 assert.ok(contactRows.length, 'Contact Us page is absent from the loaded corpus');
 assert.ok(contactRows.some(row=>/NTI Qena|قنا/u.test(String(row.text??''))), 'Qena entry is absent from indexed Contact Us chunks');
 const retrieve=requestRetrieval({stages:{}});
 for(const [question,expected] of [['عنوان فرع القاهرة',/Nasr City/u],['مقر المعهد في قنا',/جامعة جنوب الوادي|بوابة الطلاب رقم 7/u],['عنوان مركز كرياتيفا في العاصمة الجديدة',/B04|Knowledge City/iu]]){
   const diag={};
   const found=await retrieve(r,{targets:[],tool:'find_location',q:question,retrievalQuery:question,topic:'',diag,
     budget:{contextBytes:6000,sources:8,perSourceBytes:1600}});
   const contactEvidence=found.evidence.filter(row=>row.sourceUrl===nti+'/contact_us.html');
   assert.ok(contactEvidence.length,question);
   assert.ok(contactEvidence.some(row=>expected.test(row.text)),question+' did not retrieve the matching published address');
 }
});

test('personal application status is not confused with public registration status',async()=>{
 for(const question of ['عايز أعرف حالة طلبي','What is my application status?']){
  const {data,trace,q}=await ask({question},{bindings:{}});
  assert.equal(data.disposition,'not_accessible');
  assert.match(data.answer,/ماقدرش أوصل لسجلات التقديم الشخصية|can’t access personal application records/);
  assert.ok(data.sources.some(source=>source.url.includes('/dey/help.html')));
  assert.equal(trace.calls.understanding,0);
  assert.equal(trace.calls.generation,0);
  assert.equal(q.length,0);
 }
});
test('unscoped explicit application request gives official program paths, without admission claims',async()=>{
 const {data,trace}=await ask({question:'عايزه اقدم ف ال nti'},{bindings:{}});
 assert.equal(data.sources.length,programList.length);
 assert.ok(data.choices.length);
 assert.equal(trace.calls.understanding,0);
});

test('applying to a named program returns its application page without asking the program name again',async()=>{
 for(const question of ['عايز أقدم HireReady','I want to apply to HireReady']){
  const {data,trace}=await ask({question},{bindings:{}});
  assert.notEqual(data.disposition,'clarification_required',question);
  assert.equal((data.choices??[]).length,0,question);
  assert.ok(data.sources.some(source=>source.url.includes('/dey/')),JSON.stringify(data.sources));
  assert.doesNotMatch(data.answer,/Which do you mean: HireReady|تقصد أنهي اختيار: HireReady/u);
  assert.equal(trace.calls.understanding,0);
  assert.equal(trace.calls.generation,0);
 }
});
test('singular track lookup and topic connector variants reuse generic catalog ranking',async()=>{
 const dev=await ask({question:'تراك devops'},{bindings:{}});
 assert.ok(dev.data.trackList.groups.flatMap(g=>g.tracks).some(t=>t.title==='DevOps Engineer'));
 const ai=await ask({question:'عايز تراكات ليها علاقة بالذكاء الاصطناعي'},{bindings:{}});
 assert.ok(ai.data.trackList.groups.length>1);
});



test('paired vendor catalog lookup retains both providers and does not claim current availability',async()=>{
 const {data,trace}=await ask({question:'عايز كورسات Cisco أو Huawei'}, {bindings:{}});
 assert.deepEqual(data.trackList.groups.map(x=>x.name),['Cisco','Huawei']);
 assert.ok(data.trackList.groups[0].tracks.some(t=>t.title.includes('CCNA')));
 assert.ok(data.trackList.groups[1].tracks.some(t=>t.title.includes('Datacom')));
 assert.match(data.answer,/مش تأكيد/);
 assert.equal(trace.calls.understanding,0);
});
test('published program funding has a different evidence scope from exams or current registration',async()=>{
 const general=await ask({question:'هل الكورسات بفلوس؟'},{bindings:{}});
 assert.match(general.data.answer,/HireReady/);assert.match(general.data.answer,/Wazeefa-Tech/);
 assert.equal(general.trace.calls.understanding,0);
 const scoped=await ask({question:'بكام التدريب الصيفي؟'},{bindings:{}});
 assert.equal(scoped.data.sources.length,1);assert.match(scoped.data.sources[0].url,/summertraining/);
 assert.doesNotMatch(scoped.data.answer,/HireReady|Wazeefa/);
 const exam=await ask({question:'هل الرسوم تشمل الامتحان في دبلومة الدراسات العليا؟'},{bindings:{}});
 assert.equal(exam.data.disposition,'partially_supported');assert.equal(exam.data.sources.length,1);
 const cadence=await ask({question:'Hire ready بيفتح كل قد اي'},{bindings:{}});
 assert.match(cadence.data.answer,/مدة التدريب/);assert.match(cadence.data.answer,/مش جدول/);
});


test('short topic and explicit catalog query share the same grounded branch',async()=>{
 for(const question of ['agentic ai','devops','ai in business']){
   const r=await ask({question},{bindings:{}});
   assert.ok(r.data.trackList?.groups.length,question);
   assert.equal(r.trace.calls.generation,0);
 }
 const r=await ask({question:'ai in business'},{bindings:{}});
 assert.equal(r.data.trackList.groups.length,2);
 assert.ok(r.data.trackList.groups.every(g=>g.tracks.every(t=>/AI For Business/i.test(t.title))));
});


test('cross-lingual service claims are dynamically grounded and never replaced by a raw quote',async()=>{
 const lab={...pcb,url:nti+'/labs.html',title:'Measurements Lab',text:'The institute performs measurements and tests for companies.'};
 const plans=plan('find_official_service',{query:'measurements tests for companies'});
 const answer={claims:[
   ['E1','المعهد بيعمل قياسات واختبارات للشركات.'],
   ['E1','المعهد بيوفر تدريب متخصص للشركات.']
 ]};
 const rr={retrieve:async()=>result([lab])};
 const yes=await ask({question:'المعمل بيساعد الشركات في إيه؟'},{plans,answer,verification:{supported:[1]},rr});
 assert.equal(yes.data.answer,'المعهد بيعمل قياسات واختبارات للشركات.');
 assert.equal(yes.data.sources[0].url,lab.url);
 assert.equal(yes.trace.calls.verification,1);
 assert.equal(yes.data.disposition,'partially_supported');
 const no=await ask({question:'المعمل بيساعد الشركات في إيه؟'},{plans,answer,verification:{supported:[]},rr});
 assert.doesNotMatch(no.data.answer,/institute performs|تدريب متخصص/);
 assert.equal(no.data.refused,true);
 assert.equal(no.trace.calls.verification,1);
});

test('exact prerequisites use a verified scoped record and uniquely resolved duration uses conversation state',async()=>{
 const tr=tracks.find(t=>t.code==='I017');
 const answer=messages=>{
   const row=JSON.parse(messages[1].content).sources[0];
   assert.match(row.text,/Computing and Artificial Intelligence/);
   assert.equal(row.trackId,tr.id);
   return {status:'supported',claims:[{text:'Computing and Artificial Intelligence graduates are listed.',quote:'Computing and Artificial Intelligence.',source:'E1'}]};
 };
 const first=await ask({question:'What are the entry requirements for Agentic AI Developer?'},{answer,verification:{supported:[1]}});
 assert.equal(first.trace.calls.understanding,0);assert.equal(first.trace.calls.generation,1);
 assert.equal(first.data.sources[0].url,tr.url);
 const second=await ask({question:'ومدة التدريب كام؟',state:first.data.state},{bindings:{}});
 assert.match(second.data.answer,/الجزء التقني: 294 ساعة/);
 assert.equal(second.data.sources[0].url,tr.url);
 assert.deepEqual(second.trace.calls,{understanding:0,generation:0,verification:0});
 const withoutContext=await ask({question:'ومدة التدريب كام؟'},{plans:plan('clarify')});
 assert.doesNotMatch(withoutContext.data.answer,/294/);
});

test('multi-program comparisons reuse one embedding, preserve independent scope and combine evidence',async()=>{
 let embedded=0;
 const knowledge=[
  {chunk_id:'A',title:'Program A',url:nti+hire.overview,initiative_id:hire.id,text:'Practical training at industry partner premises.'},
  {chunk_id:'B',title:'Program B',url:nti+creativa.overview,initiative_id:creativa.id,text:'Training to prepare participants for freelance work.'}
 ];
 const retr=new Retriever({payloads:knowledge,embedQuery:async()=>{embedded++;return Array(1024).fill(0);},denseSearch:async(v,o)=>knowledge.filter(x=>x.initiative_id===o.filters.initiative_id).map(x=>({...x,score:.8}))});
 const reply=await ask({question:'Compare HireReady and Creativa.'},{
  plans:plan('compare_tracks',{ids:[hire.id,creativa.id],query:'practical training freelance work'}),
  rr:retr,answer:messages=>({status:'supported',claims:JSON.parse(messages[1].content).sources.map(s=>({text:s.text,quote:s.text,source:s.id}))})
 });
 assert.equal(embedded,1);
 assert.equal(reply.trace.calls.understanding,0);
 assert.ok(reply.trace.actions[0].retrieval.some(row=>row.variant==='broad_unfiltered'));
 assert.equal(reply.trace.actions[0].retrieval.filter(row=>row.variant==='scoped_recall').length,2);
 assert.equal(reply.data.sources.length,2);
});
test('missing technical prerequisites never substitute an eligibility list and keep the track in context',async()=>{
 const first=await ask({question:'What are the prerequisites for Agentic AI Developer?'},{bindings:{}});
 assert.equal(first.data.disposition,'field_not_documented_with_eligibility');
 assert.match(first.data.answer,/No technical prerequisites are listed/);
 assert.match(first.data.answer,/Who can apply/);
 assert.doesNotMatch(first.data.answer,/popup/i);
 assert.match(first.data.sources[0].url,/#track-5517$/);
 const second=await ask({question:'ومدة التدريب كام؟',state:first.data.state},{bindings:{}});
 assert.match(second.data.answer,/294 ساعة/);
 assert.match(second.data.sources[0].url,/#track-5517$/);
});
test('published technical prerequisites are isolated from who may apply',async()=>{
 const answer=messages=>{
   const row=JSON.parse(messages[1].content).sources[0];
   assert.match(row.text,/CCNA/);
   assert.match(row.text,/Linux/);
   assert.doesNotMatch(row.text,/graduates|graduates of|audience|eligibility/i);
   return {claims:[[row.id,'CCNA and fundamentals of Linux and cloud concepts are listed.']]};
 };
 const result=await ask({question:'What are the prerequisites for Cloud DevOps Accelerator (D001)?'},{answer,verification:{supported:[1]}});
 assert.match(result.data.answer,/CCNA/);assert.match(result.data.sources[0].url,/#track-5301$/);
});

test('packed comparison keeps both programs on budget and rejects bad evidence IDs',()=>{
 const rows=[hire,creativa].flatMap((p,i)=>Array.from({length:7},(_,n)=>({
  chunkId:p.id+n,programId:p.id,title:p.name,url:nti+p.overview,factType:'overview',
  text:i?'The initiative prepares the Egyptian youth for the freelancing market. '+'In-campus training at selected innovation hubs. '.repeat(n+1):
         'The programme provides training and practical experience at industry partners. '+'A technical training programme provides training for university graduates. '.repeat(n+1)
 })));
 const packed=packEvidence(rows,{query:'compare programs training objectives and audience',tool:'compare_tracks',targets:[hire,creativa]});
 assert.ok(packed.length>=2);assert.equal(packed[0].programId,hire.id);assert.equal(packed[1].programId,creativa.id);
 const result=validateClaims({claims:[[packed[0].id,'The programme provides practical experience at industry partners.'],
    ['E99','The other programme guarantees employment.']]},packed,{tool:'compare_tracks',lang:'en'});
 assert.equal(result.accepted.length,1);assert.deepEqual(result.failures,['invalid_evidence_id']);
 assert.ok(packed.reduce((n,r)=>n+Buffer.byteLength(r.text)+95,0)<=4100);
});

test('evidence packing removes near-duplicate passages while preserving distinct numeric facts',()=>{
 const rows=[{title:'PCB facility',url:nti+'/pcbfab/',chunk_id:'pcb-near-duplicates',
  text:'PCB fabrication includes prototype design and assembly for electronic projects. PCB fabrication includes prototype design, assembly, and support for electronic projects. The antenna measurement capability reaches 20 GHz in this laboratory. The antenna measurement capability reaches 30 GHz in this laboratory.'}];
 const packed=packEvidence(rows,{query:'PCB fabrication and antenna measurement capability',tool:'find_official_service'});
 assert.equal(packed.filter(row=>/PCB fabrication includes prototype design/i.test(row.text)).length,1);
 assert.ok(packed.some(row=>/20 GHz/.test(row.text)));
 assert.ok(packed.some(row=>/30 GHz/.test(row.text)));
});

test('claim validation collapses paraphrase duplicates but preserves distinct numeric facts',()=>{
 const shared='PCB fabrication includes prototype design and assembly for electronic projects.';
 const rows=[
  {id:'E1',text:shared,anchored:true,factType:'service',url:nti+'/pcbfab/',sourceUrl:nti+'/pcbfab/'},
  {id:'E2',text:'The antenna measurement capability reaches 20 GHz in this laboratory.',anchored:true,factType:'service',url:nti+'/labs.html',sourceUrl:nti+'/labs.html'},
  {id:'E3',text:'The antenna measurement capability reaches 30 GHz in this laboratory.',anchored:true,factType:'service',url:nti+'/labs.html',sourceUrl:nti+'/labs.html'}
 ];
 const checked=validateClaims({claims:[
  ['E1',shared],
  ['E1','PCB fabrication includes prototype design, assembly, and support for electronic projects.'],
  ['E2','The antenna measurement capability reaches 20 GHz in this laboratory.'],
  ['E3','The antenna measurement capability reaches 30 GHz in this laboratory.']
 ]},rows,{tool:'find_official_service',lang:'en'});
 assert.equal(checked.accepted.length,3);
 assert.ok(checked.accepted.some(claim=>/20 GHz/.test(claim.text)));
 assert.ok(checked.accepted.some(claim=>/30 GHz/.test(claim.text)));
 const comparedRows=[
  {id:'C1',text:shared,anchored:true,factType:'info',trackId:'track-a',programId:'program-a',url:nti+'/dey/courses4m.php'},
  {id:'C2',text:shared,anchored:true,factType:'info',trackId:'track-b',programId:'program-b',url:nti+'/dey/courses6m.php'}
 ];
 const comparison=validateClaims({claims:[['C1',shared,'purpose'],['C2',shared,'purpose']]},comparedRows,{tool:'compare_tracks',lang:'en'});
 assert.equal(comparison.accepted.length,2);
});

test('published English audience is complete, separate from prerequisites, and takes no LLM calls',async()=>{
 const result=await ask({question:'Any prior knowledge for I017?'},{bindings:{}});
 assert.equal(result.data.disposition,'field_not_documented_with_eligibility');
 assert.match(result.data.answer,/No technical prerequisites are listed/);
 assert.match(result.data.answer,/Who can apply/);
 assert.match(result.data.answer,/Communications and Electronics Department/);
 assert.match(result.data.answer,/Computer Engineering Department/);
 assert.match(result.data.answer,/Computing and Data Science/);
 assert.match(result.data.sources[0].url,/#track-5517$/);
 assert.deepEqual(result.trace.calls,{understanding:0,generation:0,verification:0});
});


test('multi-part popup evidence does not blend module scopes or omit optional wording',()=>{
 const t=tracks.find(t=>/Machine Learning for Data Analysis/i.test(t.title));
 const rows=trackFacts(t,'prerequisites');
 assert.ok(rows.length>=2);
 assert.ok(rows.every(row=>row.factType==='prerequisites'));
 assert.ok(rows.some(row=>/optional/iu.test(row.text)));
 assert.ok(rows.some(row=>/Section:/u.test(row.text)));
 assert.equal(new Set(rows.map(row=>row.url)).size,1);
});

test('attached Arabic conjunction preserves all explicitly compared program scopes',async()=>{
 const queries=[
   ['إيه الفرق بين HireReady وUpskilling؟','dey-hireready','dey-upskilling-evening'],
   ['إيه الفرق بين Creativa وSummer Training؟','dey-creativa','nti-summer-training'],
   ['قارن بين هاير ريدي وكرياتيفا','dey-hireready','dey-creativa']
 ];
 for(const [question,p1,p2] of queries){
   const hits=[p1,p2].map((programId,i)=>({chunk_id:'selected-'+programId,title:programId,
      url:nti+entity(programId).overview,initiative_id:programId,text:i?
        'The official program offers training to prepare students for technical work.':
        'The official program provides industry-focused training and practical experience.'}));
   const rr={retrieve:async(query,opts)=>result(hits.filter(x=>x.initiative_id===opts.filters.initiative_id))};
   const actual=await ask({question},{plans:plan('search_knowledge',{ids:[p1],query:'compare training objectives'}),rr,
     answer:m=>({claims:JSON.parse(m[1].content).sources.map((s,i)=>[s.id,i?'البرنامج بيقدم تدريب فني للطلبة.':'البرنامج بيركز على التدريب العملي في الصناعة.'])}),
     verification:{supported:[1,2]}});
   assert.deepEqual(actual.trace.actions[0].entityIds,[p1,p2]);
   assert.deepEqual(actual.trace.actions[0].retrieval.filter(x=>x.variant==='scoped_recall').map(x=>x.filters.initiative_id),[p1,p2]);
   assert.equal(actual.data.sources.length,2);
 }
});
test('new eligibility paraphrases do not bypass scoped verification via lexical overlap',()=>{
 const t=tracks.find(x=>x.code==='I017');
 const packed=packEvidence(trackFacts(t,'eligibility'),{query:'Who may apply',tool:'get_eligibility'});
 const v=validateClaims({claims:[[packed[0].id,'Applicants must be graduates in engineering, computer science, statistics, mathematics, computing, informatics, artificial intelligence, or data science.']]},
   packed,{tool:'get_eligibility',lang:'en'});
 assert.equal(v.accepted.length,0);
 assert.equal(v.pending.length,1);
});

test('comparison repairs a missing side from its official, scoped overview, without inventing a result',async()=>{
 const upside=entity('dey-upskilling-evening');
 const payloads=[
  {chunk_id:'hire-overview',title:'About the initiative',url:nti+hire.overview,initiative_id:hire.id,section_type:'info',
   text:'HireReady combines technical training with practical experience at industry partner premises.'},
  {chunk_id:'up-overview',title:'About the initiative',url:nti+upside.overview,initiative_id:upside.id,section_type:'overview',
   text:'Upskilling offers flexible evening training for ICT professionals.'},
  {chunk_id:'up-faq',title:'What is the duration of the training unit?',url:nti+upside.overview,initiative_id:upside.id,section_type:'faq',
   text:'Training takes 12 hours per week.'},
 ];
 const rr={payloads,retrieve:async(q,opt)=>result(payloads.filter(r=>r.chunk_id==='up-faq'&&r.initiative_id===opt.filters.initiative_id))};
 let calls=0;
 const first=await ask({question:'Compare HireReady and Upskilling.'},{plans:plan('compare_tracks',{query:'training schedule',ids:[hire.id,upside.id]}),
   rr,answer:m=>{
    const payload=JSON.parse(m[1].content);calls++;
    if(calls===1){
      assert.ok(payload.sources.some(x=>x.programId===hire.id&&x.text.includes('industry partner')));
      const card=payload.sources.find(x=>x.text.includes('12 hours'));
      return {claims:[[card.id,'Upskilling training takes 12 hours per week.']]};
    }
    assert.ok(payload.sources.every(x=>x.programId===hire.id));
    return {claims:[[payload.sources[0].id,'HireReady combines technical training with practical experience at industry partner premises.']]};
   },verification:{supported:[1]}});
 assert.equal(first.trace.calls.generation,2);
 assert.ok(first.trace.actions[0].coverageRepair.covered.includes(hire.id));
 assert.match(first.data.answer,/industry partner/);
 assert.deepEqual(new Set(first.data.sources.map(x=>x.title)),new Set(['HireReady','Upskilling Programs']));
});

test('Arabic-layout recovery only runs when decoded text matches the catalog',async()=>{
 const recovered=await ask({question:'حغفاخى'},{bindings:{}});
 assert.equal(keyboardCandidate('حغفاخى'),'python');
 assert.equal(recovered.trace.keyboardRecovered,true);
 assert.match(recovered.data.answer,/Python/i);
 assert.equal(recovered.trace.calls.understanding,0);
 assert.equal(keyboardCandidate('كورسات الشبكات'), '');
 const gibberish=await ask({question:'ضضغغثث'},{
   plans:plan('search_knowledge',{query:'ضضغغثث'}),rr:{retrieve:async()=>result()}
 });
 assert.equal(gibberish.trace.keyboardRecovered,undefined);
 assert.equal(gibberish.data.disposition,'clarification_required');
 assert.equal(gibberish.data.sources.length,0);
});

test('casual personal statements answer briefly without calling retrieval or attaching a contact link',async()=>{
 const result=await ask({question:'أنا مرهق شوية بعد اليوم الطويل'},{
   plans:plan('social',{conversation:'تصبح على خير، نشوفك على خير.'}),
   rr:{retrieve:async()=>assert.fail('must not retrieve for casual conversation')}
 });
 assert.equal(result.data.answer,'تصبح على خير، نشوفك على خير.');
 assert.equal(result.data.disposition,'social');
 assert.equal(result.trace.calls.generation,0);
 assert.deepEqual(result.data.sources,[]);
 const unsafe=await ask({question:'Good night'},{
   plans:plan('social',{conversation:'Click https://example.com'})
 });
 assert.doesNotMatch(unsafe.data.answer,/example/);
});

test('comparison formatting pairs the same axis and flags mismatched axes',()=>{
 const p=[hire,creativa];const parts=[
  {axis:'audience',text:'HireReady targets recent graduates.',source:{programId:hire.id}},
  {axis:'duration',text:'HireReady spans four months.',source:{programId:hire.id}},
  {axis:'audience',text:'Creativa includes final-year students.',source:{programId:creativa.id}},
 ];
 const a=comparisonLayout(parts,p,false);
 assert.deepEqual(a.lines,['Audience:',parts[0].text,parts[2].text,parts[1].text]);
 assert.equal(a.comparable,true);
 assert.equal(comparisonLayout(parts.slice(1),p,false).comparable,false);
});

test('farewells are understood by the planner instead of a hardcoded phrase list',async()=>{
 for(const q of ['عاي انام','كان يوم طويل، هقوم أرتاح شوية','I am heading off','باي باي']){
  const result=await ask({question:q},{plans:plan('social',{conversation:'خد راحتك، ولو احتجت حاجة أنا معاك.'})});
  assert.equal(result.data.disposition,'social',q);
  assert.equal(result.data.sources.length,0);
  assert.equal(result.trace.calls.understanding,1);
  assert.equal(result.q.length,0);
 }
});

test('colloquial difference request takes the comparison path despite a knowledge-only planner output',async()=>{
 const summer=entity('nti-summer-training'),up=entity('dey-upskilling-evening');
 const hits=[summer,up].map((p,i)=>({initiative_id:p.id,chunk_id:p.id,title:p.name,url:nti+p.overview,section_type:'overview',
   text:i?'The programme offers evening training to students and graduates.':'The summer training programme offers practical education for undergraduate students.'}));
 const data=await ask({question:'إيه اللي يفرق بين مسائي Upskilling والتدريب الصيفي؟'},{
  plans:plan('search_knowledge',{query:'internship duration'}),
  rr:{payloads:hits,retrieve:async(q,o)=>result(hits.filter(h=>h.initiative_id===o.filters.initiative_id))},
  answer:m=>({claims:JSON.parse(m[1].content).sources.slice(0,2).map(s=>[s.id,
   s.programId===summer.id?'الصيفي بيستهدف الطلبة قبل التخرج.':'Upskilling بيستهدف الطلبة والخريجين.','audience'])}),
  verification:{supported:[1,2]}
 });
 assert.equal(data.trace.actions[0].tool,'compare_tracks');
 assert.deepEqual(new Set(data.trace.actions[0].entityIds),new Set([summer.id,up.id]));
 assert.equal(data.data.sources.length,2);
 assert.match(data.data.answer,/مين بيستهدف/);
});

test('a service cited beside an unsupported scholarship never confirms a course',async()=>{
 const facility={title:'Calibration and Measurements Laboratory',url:nti+'/calibration.html',text:
  'The Calibration and Measurements Laboratory performs equipment calibration and measurements for institutions.',
  metadata:{program_type:'laboratory'},chunk_id:'fixture-lab'};
 const plans=plan('find_official_service',{query:'calibration measurements',topic:'calibration'});
 const rr={payloads:[facility],retrieve:async()=>result([facility])};
 const r=await ask({question:'كورس Calibration موجود في منح إيه؟'},{plans,rr,answer:m=>{
   const card=JSON.parse(m[1].content).sources.find(x=>x.entityType==='facility');
   assert.ok(card);
   return {claims:[[card.id,'يوجد برنامج تدريبي خاص للمعايرة.'],[card.id,'المعمل بيقدم خدمات معايرة وقياسات.']]};
 },verification:{supported:[1]}});
 assert.equal(r.data.disposition,'partially_supported');
 assert.match(r.data.answer,/ما لقيتش.*دليل رسمي/);
 assert.match(r.data.answer,/خدمات معايرة/);
 assert.doesNotMatch(r.data.answer,/يوجد برنامج تدريبي/);
 assert.equal(r.data.sources[0].url,facility.url);
 assert.equal(r.trace.actions[0].tool,'search_catalog');
});

test('bare technical acronym preserves Arabic conversation language but explicit English stays English',async()=>{
 const state={ids:[],turns:[{user:'ممكن أعرف الخدمات؟',assistant:'تقدر تسألني عن الخدمات الفنية.'}]};
 const facility={title:'Measurements Lab',url:nti+'/labs.html',text:'This lab provides industrial laboratory tests.',
   metadata:{program_type:'laboratory'},chunk_id:'fixture-lang'};
 const opts={plans:plan('find_official_service',{query:'laboratory tests'}),rr:{retrieve:async()=>result([facility])},answer:{claims:[]}};
 const r=await ask({question:'PCB',state},opts);
 assert.equal(r.trace.language,'ar');assert.equal(r.trace.languageInherited,true);
 const eng=await ask({question:'Could you explain PCB fabrication?',state},opts);
 assert.equal(eng.trace.language,'en');
});

test('retrieval refuses to start work after the overall request deadline',async()=>{
 const trace={stages:{}};
 let calls=0;
 const retrieve=requestRetrieval(trace,performance.now()-1);
 const out=await retrieve({retrieve:async()=>{calls++;return result([]);}},
  {targets:[],tool:'search_knowledge',q:'test',retrievalQuery:'test',topic:'test',diag:{},budget:{}});
 assert.equal(calls,0);
 assert.equal(out.failed,true);
});
test('audience directory links each programme name inline and retains its official source',()=>{
 const eligible=matchingPrograms(programList,{audience:'graduates',funded:false});
 const reply=eligibility(eligible,true,{audience:'graduates'});
 assert.ok(eligible.length>0);
 for(const program of eligible){
  const name=program.title??program.name.split(' – ').at(-1);
  assert.ok(reply.answer.includes('['+name+'](https://www.nti.sci.eg/'),name+' should be an inline official link');
  assert.ok(reply.sources.some(source=>source.title===name&&source.url.startsWith('https://www.nti.sci.eg/')),name+' should retain its official source');
 }
});

test('track eligibility never infers faculty acceptance from unreviewed popup text',()=>{
 const track=tracks.find(t=>t.code==='I017');
 assert.ok(track);
 const assessment=assessTrackEligibility(track);
 assert.equal(assessment.status,'not_specified');
 assert.equal(assessment.review_state,'unreviewed');
 assert.ok(assessment.requirements.length>0);
 const reply=eligibility([track],true);
 assert.match(reply.answer,/غير محددة/);
 assert.deepEqual(reply.eligibility_assessments[0].requirements,assessment.requirements);
});
test('Agentic AI curriculum keeps every published evidence group within its dedicated budget',()=>{
 const track=tracks.find(t=>t.code==='I017');
 const rows=trackCurriculumEvidence(track);
 assert.ok(rows.length>=20);
 const expected=rows.length;
 const budget=budgets('What does the Agentic AI Developer curriculum cover?',{tool:'track_curriculum',targets:[track]});
 const packed=packEvidence(rows,{query:'Agentic AI Developer curriculum modules',tool:'track_curriculum',targets:[track],budget});
 assert.equal(new Set(packed.map(row=>row.chunkId)).size,expected);
 assert.equal(packed.length,expected);
});
test('an explicit contextual content question uses the selected track snapshot before planning or search',async()=>{
 const d=tracks.find(t=>t.code==='I016');
 const test=await ask({question:'What does this track cover?',selection:d.id,browseTracks:true,
   state:{ids:[d.id],turns:[{user:d.title,assistant:d.title}]}},{
   rr:{retrieve:async()=>assert.fail('no retrieval on the selected curriculum')},
   answer:m=>{
     const cards=JSON.parse(m[1].content).sources;
     assert.ok(cards.every(x=>x.trackId===d.id));
     const source=cards.find(x=>x.text.includes('Python for Data Engineering'));
     assert.ok(source);
     return {claims:[[source.id,'Modules include Python for Data Engineering and SQL.']]};
   },verification:{supported:[1]}});
 assert.equal(test.trace.calls.understanding,0);
 assert.equal(test.trace.calls.generation,1);
 assert.equal(test.data.sources[0].url,d.url);
});

test('invalid comparison card IDs fall back to shared, sourced catalog fields without another model call',async()=>{
 const up=entity('dey-upskilling-evening');
 const rows=[hire,up].map((p,i)=>({title:p.name,url:nti+p.overview,text:'The programme provides official technical training to applicants.',chunk_id:p.id,initiative_id:p.id,
   section_type:'overview',metadata:i?{mode:['online_live','onsite'],hours_per_week:12}:{mode:['onsite'],duration_months:4}}));
 const rr={payloads:rows,retrieve:async(q,o)=>result(rows.filter(h=>h.initiative_id===o.filters.initiative_id))};
 const r=await ask({question:'Compare HireReady and Upskilling.'},{
   plans:plan('compare_tracks',{query:'program format and audience',ids:[hire.id,up.id]}),rr,
   answer:{claims:[['E999','This could be anything.']]}
 });
 assert.equal(r.data.disposition,'partially_supported');
 assert.equal(r.trace.calls.generation,1);
 assert.match(r.data.answer,/Published audience/);
 assert.match(r.data.answer,/On-site/);
 assert.match(r.data.answer,/Total duration:[^]*4 months[^]*Unverified[^]*Weekly hours:[^]*Unverified/);
 assert.match(r.data.answer,/12 hours weekly/);
 assert.doesNotMatch(r.data.answer,/This could be anything/);
 assert.equal(r.data.sources.length,2);
 assert.equal(r.trace.actions[0].publishedComparisonFallback,true);
});

test('long answers validate each claim and audit every pending translation',async()=>{
 const {generationMessages,verificationMessages,verifiedTranslations}=await import('../src/chat/reliability/evidence.mjs');
 const rows=Array.from({length:6},(_,i)=>({id:'E'+(i+5),anchored:true,text:'The laboratory provides technical assistance for project '+i+'.'}));
 const prompt=generationMessages('What services?',rows,'en','search_knowledge');
 assert.match(prompt[0].content,/"E5"/);
 const local=validateClaims({claims:[...rows.map(r=>[r.id,r.text]),['E1','Invented detail.']]},rows,{lang:'en'});
 assert.equal(local.accepted.length,6);
 assert.deepEqual(local.failures,['invalid_evidence_id']);
 const {pending}=validateClaims({claims:rows.map((r,i)=>[r.id,'المعمل بيقدم دعم فني للمشروع '+i])},rows,{lang:'ar'});
 assert.equal(JSON.parse(verificationMessages('ما الخدمات؟',pending)[1].content).claims.length,6);
 assert.equal(verifiedTranslations({supported:[1,2,3,4,5,6]},pending).length,6);
 assert.deepEqual(verifiedTranslations({supported:[7]},pending),[]);
});

test('comparison shortcut preserves compound requests and sensitive scopes',async()=>{
 const {analyzeQuestion,resolveActions}=await import('../src/chat/reliability/routing.mjs');
 assert.equal(analyzeQuestion('إيه الفرق بين HireReady وUpskilling؟').bareComparison,true);
 const route=analyzeQuestion('Compare HireReady and Creativa and explain the labs');
 assert.equal(route.bareComparison,false);
 const actions=[{tool:'compare_tracks'},{tool:'search_knowledge'}];
 assert.deepEqual(resolveActions(route,{actions},{state:{}}),actions);
 assert.equal(analyzeQuestion('Compare HireReady and Creativa registration status').bareComparison,false);
});

test('adaptive context grows for detail and memoization isolates different scopes and requests',async()=>{
 const {requestRetrieval}=await import('../src/chat/reliability/retrieval.mjs');
 const {budgets}=await import('../src/chat/reliability/budgets.mjs');
 const simple=budgets('What is it?'),budget=budgets('اشرح بالتفصيل',{targets:[hire,creativa]});
 assert.ok(budget.packedBytes>simple.packedBytes&&budget.generation([pcb])>simple.generation([pcb]));
 const trace={stages:{}},search=requestRetrieval(trace);
 let calls=0;
 const rr={retrieve:async(q,o)=>{
   calls++;
   if(o.filters.initiative_id===creativa.id)throw Error('offline');
   return result([{...pcb,initiative_id:hire.id}]);
 }};
 const input={budget,diag:{},q:'test',retrievalQuery:'test',tool:'compare_tracks',targets:[hire,creativa]};
 const partial=await search(rr,input);
 assert.equal(partial.failed,true);
 assert.equal(partial.evidence.length,1);
 await search(rr,{...input,targets:[hire]});
 assert.equal(calls,3);
 await requestRetrieval(trace)(rr,{...input,targets:[hire]});
 assert.equal(calls,5);
});

test('schema uses only served IDs and truncated JSON never becomes an answer',async()=>{
 for(const finish_reason of ['length','stop']){
   let count=0;
   const AI={run:async(model,options)=>{
     count++;
     assert.ok(options.max_completion_tokens>0);
     if(count===1)return {response:plan('find_official_service',{query:'PCB fabrication'})};
     const ids=options.response_format.json_schema.properties.claims.items.properties.source.enum;
     assert.deepEqual(ids,JSON.parse(options.messages[1].content).sources.map(s=>s.id));
     const text=JSON.stringify({claims:[{source:finish_reason==='length'?ids[0]:'E404',text:'PCB fabrication includes prototype design and assembly.'}]});
     return {choices:[{finish_reason,message:{content:text}}]};
   }};
   const response=await reliabilityAsk(request({question:'How does PCB fabrication work at NTI?'}),{...env,AI,NTI_STRICT_CLAIMS:'enabled'},{},{
     getRetriever:async()=>({retrieve:async()=>result([pcb])}),log:()=>{}
   });
   const data=await response.json();
   assert.equal(count,2);
   assert.equal(data.disposition,finish_reason==='length'?'output_truncated':'invalid_generation');
   assert.deepEqual(data.sources,[]);
   assert.doesNotMatch(data.answer,/assembly/);
 }
});

test('structured claims still require exact grounding and pass the same number checks',()=>{
 const row={id:'E9',anchored:true,text:'The program runs for 12 weeks.'};
 const v=validateClaims({claims:[{source:'E9',text:row.text},{source:'E9',text:'The program runs for 22 weeks.'}]},[row],{lang:'en'});
 assert.equal(v.accepted.length,1);
 assert.deepEqual(v.failures,['number_not_in_evidence']);
});

test('conversation state keeps recent turns and constraints within a redacted UTF-8 budget',async()=>{
 const {conversationTurns}=await import('../src/chat/reliability/understanding.mjs');
 const turns=[{user:'I am a university graduate',assistant:'Contact me at user@example.org'}];
 for(let i=0;i<7;i++)turns.push({user:'السؤال '+i,assistant:'A short response'});
 const state=parseState({turns});
 assert.ok(state.turns.length>3);
 assert.doesNotMatch(JSON.stringify(state),/user@example/);
 const packed=conversationTurns([...turns,{user:'اشرح بالتفصيل',assistant:'تفاصيل '.repeat(250)}]);
 assert.ok(Buffer.byteLength(JSON.stringify(packed))<=3002);
 assert.ok(packed.at(-1).assistant.length>135);
 assert.equal(packed.at(-1).user,'اشرح بالتفصيل');
 const other=await ask({question:'How does PCB fabrication work at NTI?',state},{
   plans:plan('find_official_service',{query:'PCB fabrication'}),answer:{claims:[]}
 });
 assert.equal(other.data.state.turns.length,1);
});

test('duplicate semantic actions are executed once',async()=>{
 const p=plan('search_knowledge',{query:'technical assistance'});
 p.actions.push({...p.actions[0]});
 const r=await ask({question:'Describe technical assistance at NTI.'},{plans:p,answer:{claims:[]}});
 assert.equal(new Set(r.trace.actions.map(action=>action.tool)).size,r.trace.actions.length);
 assert.equal(r.trace.calls.generation,1);
});

test('technical concepts use one planner response and no NTI retrieval',async()=>{
 const conversation='An embedding represents related meanings as nearby vectors.';
 const plans=plan('explain_concept',{conversation});
 const general=await ask({question:'Explain embeddings in simple terms.'},{plans});
 assert.equal(general.data.answer,conversation);
 assert.equal(general.data.disposition,'general_explanation');
 assert.deepEqual(general.trace.calls,{understanding:1,generation:0,verification:0});
 assert.equal(general.q.length,0);
 assert.deepEqual(general.data.sources,[]);
 const blocked=await ask({question:'What does NTI teach about embeddings?'},{
   plans:plan('explain_concept',{conversation:'NTI offers guaranteed admission.'}),rr:{retrieve:async()=>result()}
 });
 assert.equal(blocked.data.disposition,'insufficient_evidence');
 assert.doesNotMatch(blocked.data.answer,/guaranteed/);
 const unsafe=await ask({question:'Explain embeddings.'},{plans:plan('explain_concept',{conversation:'HireReady offers guaranteed admission.'})});
 assert.equal(unsafe.data.disposition,'clarification_required');
});

test('separate unrelated conversation, unsupported premises and temporary outages',async()=>{
 const out=await ask({question:'Write a recipe for pasta.'},{plans:plan('out_of_scope')});
 assert.equal(out.data.disposition,'out_of_scope');
 assert.deepEqual(out.data.sources,[]);
 assert.equal(out.q.length,0);
 const question='Which scholarship has a course in underwater weaving?';
 const plans=plan('search_catalog',{entityKind:'training',topic:'underwater weaving'});
 const none=await ask({question},{plans,rr:{payloads:[],retrieve:async()=>result()}});
 assert.equal(none.data.disposition,'unsupported_assumption');
 const down=await ask({question},{plans,rr:{payloads:[],retrieve:async()=>{throw Error('offline')}}});
 assert.equal(down.data.disposition,'temporary_system_failure');
 assert.deepEqual(down.data.sources,[]);
});

test('vendor answers include every verified title match with popup links',async()=>{
 const records=JSON.parse(readFileSync(new URL('../src/chat/reliability/institutional-facts.json',import.meta.url)));
 const {data}=await ask({question:'عايز كورسات Cisco أو Huawei'},{bindings:{}});
 for(const group of data.trackList.groups){
   const rule=records.vendors.find(v=>v.name===group.name);
   const pattern=new RegExp(rule.trackTitle,'iu');
   assert.deepEqual(group.tracks.map(t=>t.url).sort(),tracks.filter(t=>pattern.test(t.title)).map(t=>t.url).sort());
 }
});

test('a long extract can pass locally but added detail needs review',()=>{
 const text='The laboratory supports design and assembly. '.repeat(9).trim();
 const rows=[{id:'E1',anchored:true,text}];
 assert.equal(validateClaims({claims:[['E1',text]]},rows).accepted.length,1);
 assert.equal(validateClaims({claims:[['E1',text+' It also supports inspection.']]},rows).pending.length,1);
});

test('browse requests expose each catalog choice once without enrollment claims',async()=>{
 for(const question of ['tracks','available tracks','What tracks do you offer?','البرامج المتاحة','ما هي المسارات المتاحة؟']){
   const {data,trace}=await ask({question});
   assert.deepEqual(data.choices?.map(c=>c.id),programList.map(p=>p.id),question);
   assert.ok(data.choices.every(c=>c.control==='browse'));
   assert.ok(data.answer.includes(String(tracks.length)));
   assert.ok(data.answer.includes(String(programList.length)));
   assert.deepEqual(data.sources,[]);
   assert.doesNotMatch(data.answer,/registration|applications|التقديم|التسجيل/iu);
   assert.equal(trace.calls.understanding,0);
 }
});

test('ambiguous track availability follows the semantic intent and preserves catalog evidence',async()=>{
 const question='هل متاح تراك Odoo';
 const listed=await ask({question},{plans:plan('search_catalog',{topic:'Odoo'})});
 assert.equal(listed.trace.calls.understanding,1);
 assert.ok(listed.data.trackList.groups.flatMap(g=>g.tracks).some(t=>t.title.includes('Odoo')));
 assert.doesNotMatch(listed.data.answer,/التقديم|التسجيل/);
 const status=await ask({question},{plans:plan('get_registration_status')});
 assert.equal(status.data.disposition,'status_unconfirmed');
 assert.ok(status.data.sources.length);
});

test('catalog follow-ups retain the selected program and mixed intents avoid duplicate program links',async()=>{
 const state={ids:[hire.id],turns:[{user:'HireReady',assistant:'HireReady'}]};
 const follow=await ask({question:'available tracks',state},{plans:plan('list_program_tracks',{followUp:true,ids:[hire.id]})});
 assert.equal(follow.data.trackList.groups.length,1);
 assert.equal(follow.data.trackList.groups[0].tracks.length,tracks.filter(t=>t.program.id===hire.id).length);
 const mixed=await ask({question:'Show the catalog and tell me whether enrollment has begun.'},{plans:plan('list_programs',{current:true})});
 assert.equal(mixed.data.choices.length,programList.length);
 assert.match(mixed.data.answer,/registration/);
 assert.deepEqual(mixed.data.sources,[]);
});

test('application subjects resolve catalog alternatives and keep both typed and button follow-ups',async()=>{
 const first=await ask({question:'عايز اقدم odoo'},{plans:plan('get_application_steps',{topic:'Odoo'})});
 assert.equal(first.data.choices.length,2);
 // Application intent is resolved locally against the verified catalog; no planner call is needed.
 assert.deepEqual(first.trace.calls,{understanding:0,generation:0,verification:0});
 const state=first.data.state;
 const again=await ask({question:'odoo',state});
 assert.deepEqual(again.data.choices,first.data.choices);
 for(const choice of first.data.choices){
   const {data,trace}=await ask({question:choice.question,state,selection:choice.id,control:choice.control});
   const t=entity(choice.id);
   assert.equal(data.selection,t.id);
   assert.equal(trace.language,'ar');
   assert.doesNotMatch(data.answer,/مش مؤكّد/);
   assert.ok(data.sources.some(s=>s.url===t.url));
   assert.ok(data.sources.some(s=>s.url===new URL(t.program.registration??t.program.overview??t.program.catalog,nti).href));
   const guide=portalList[t.program.portal]?.help;
   if(guide)assert.ok(data.sources.some(s=>new URL(s.url).pathname===new URL(guide,nti).pathname));
 }
 const typed=await ask({question:'HireReady',state});
 assert.equal(typed.data.selection,tracks.find(t=>t.code==='I019').id);
 const other=await ask({question:'I want to apply for DevOps'},{plans:plan('get_application_steps',{topic:'DevOps'})});
 assert.ok(other.data.choices.some(c=>c.title.includes('DevOps')));
});

test('audience discovery includes every published audience while funding remains a separate filter',async()=>{
 let state=(await ask({question:'عايز اقدم odoo'},{plans:plan('get_application_steps',{topic:'Odoo'})})).data.state;
 const again=await ask({question:'odoo',state});
 assert.equal(again.trace.calls.understanding,0);
 state=again.data.state;
 for(const [question,plans] of [
   ['المنح المخصصة للطلبة',plan('get_eligibility',{audience:'students',funded:false})],
   ['المنح المخصصة للخريجين',plan('list_programs',{audience:'graduates',funded:false})],
   ['في كل البرامج',plan('list_programs',{scope:'all',followUp:true})]
 ]){
   const {data,trace}=await ask({question,state},{plans});
   state=data.state;
   assert.deepEqual(trace.calls,{understanding:question==='في كل البرامج'?1:0,generation:0,verification:0});
   assert.ok(data.sources.length>=3);
   assert.match(data.answer,/Upskilling/);
   assert.match(data.answer,/Creativa/);
   assert.doesNotMatch(data.answer,/Odoo/);
   if(state.audience==='students'){
     assert.match(data.answer,/Summer Training/);
     assert.doesNotMatch(data.answer,/HireReady/);
     assert.doesNotMatch(data.answer,/مش مخصص للطلبة الحاليين/);
   }else{
     assert.equal(state.audience,'graduates');
     assert.match(data.answer,/HireReady/,JSON.stringify({trace,state:data.state}));
     assert.doesNotMatch(data.answer,/Summer Training/);
   }
 }
 const old=await ask({question:'في كل البرامج',state:{turns:[{user:'المنح المخصصة للخريجين'}]}},{plans:plan('get_eligibility',{followUp:true,audience:'graduates',funded:false,scope:'all'})});
 assert.match(old.data.answer,/HireReady/,JSON.stringify({trace:old.trace,state:old.data.state}));
 const english=await ask({question:'Which scholarships are available to students?'},{plans:plan('get_eligibility',{audience:'students',funded:false})});
 assert.match(english.data.answer,/Summer Training/);
 assert.doesNotMatch(english.data.answer,/HireReady/);
});


test('evidence generation defaults to concise answers without suppressing requested detail',()=>{
 const messages=generationMessages('What is this?',[
  {id:'S1',title:'NTI',text:'A published fact about the program.'}
 ],'en','search_knowledge');
 assert.match(messages[0].content,/1-3 short sentences/);
 assert.match(messages[0].content,/up to 4 bullets/);
 assert.match(messages[0].content,/Expand only when the user asks for detail/);
});

test('apply intent resolves a subject through the training catalog, not the facilities index',async()=>{
 for(const question of ['عايز اقدم security','أنا عايز أقدم على تراك security','عايز اقدم AI','I want to apply for security']){
   const {data,trace}=await ask({question},{bindings:{}});
   assert.equal(trace.actions[0].tool,'get_application_steps',question);
   assert.ok(data.trackList||data.choices?.length,JSON.stringify(data).slice(0,500));
   assert.ok(data.sources.length>0);
   assert.doesNotMatch(data.answer,/laborator(?:y|ies)|معامل الأمن/iu);
   assert.equal(trace.calls.generation,0);
   assert.equal(trace.calls.understanding,0);
 }
 const odoo=await ask({question:'عايز اقدم odoo'},{bindings:{}});
 assert.equal(odoo.trace.actions[0].tool,'get_application_steps');
 assert.equal(odoo.data.choices.length,2);
 assert.ok(odoo.data.choices.every(c=>/Odoo/i.test(c.title)));
});

test('ProGIG financing is answered from retrieved official evidence, not a fixed template',async()=>{
 const question='بروجيج الفايدة السنوية كام ومدة التمويل قد ايه؟';
 const chunk={title:'ProGIG Laptop Financing',url:nti+'/ProGIG/',chunk_id:'progig-financing-fixture',
  text:'معدل الفائدة السنوي 16%، والحد الأقصى للتمويل 65,000 جنيه، ومدة التمويل 24 شهرًا، مع خصم 50% من المصروفات الإدارية. التمويل مخصص للعاملين بالعمل الحر من خريجي ومتدربي مبادرات وزارة الاتصالات، وليس منحة مجانية.'};
 const {data,trace}=await ask({question},{plans:plan('search_knowledge',{query:'ProGIG laptop financing annual rate amount duration administration discount'}),
  rr:{payloads:[chunk],retrieve:async()=>result([chunk])},
  answer:{claims:[['E1','معدل الفائدة السنوي 16%، والحد الأقصى للتمويل 65,000 جنيه، ومدة التمويل 24 شهرًا، مع خصم 50% من المصروفات الإدارية.']]}});
 assert.equal(trace.actions[0].tool,'search_knowledge');
 assert.equal(trace.calls.generation,1);
 assert.match(data.answer,/65,000/);
 assert.match(data.answer,/16%/);
 assert.match(data.answer,/24 شهرًا/);
 assert.match(data.answer,/50%/);
 assert.ok(data.sources.some(source=>source.url.includes('/ProGIG/')));
});


test('equivalent plans execute independently of wording and language',async()=>{
 const plans=plan('get_application_steps',{topic:'Odoo'});
 for(const question of ['نفسي ألحق بدفعة أودو الجاية، أبدأ منين؟','Where do I submit my Odoo paperwork?','عايز أبدأ الـ application بتاع Odoo']){
   const {data,trace}=await ask({question},{plans});
   assert.deepEqual(data.choices.map(c=>c.id).sort(),tracks.filter(t=>t.title.startsWith('Odoo')).map(t=>t.id).sort());
   assert.equal(trace.actions[0].tool,'get_application_steps');
   assert.equal(trace.calls.generation,0);
 }
});

test('the planner receives prior filters, can widen scope, clear funding and change topics',async()=>{
 const state={ids:[hire.id],funded:true,audience:'graduates',turns:[{user:'Show funded options for graduates in HireReady'}]};
 const wide=await ask({question:'What else fits outside this one?',state},{
   plans:plan('list_programs',{ids:[hire.id],scope:'all',followUp:true})
 });
 const input=JSON.parse(wide.prompts[0][1].content);
 assert.equal(input.audience,'graduates');
 assert.equal(input.funded,true);
 assert.equal(wide.data.sources.length,3);
 assert.deepEqual(wide.data.state.ids,[]);
 const any=await ask({question:'ومش لازم تكون مجانية',state:wide.data.state},{
   plans:plan('get_eligibility',{followUp:true,scope:'all',funded:false})
 });
 assert.equal(any.data.state.funded,false);
 assert.equal(any.data.state.audience,'graduates');
 assert.ok(any.data.sources.length>wide.data.sources.length);
 const next=await ask({question:'Start over and show the directory',state:any.data.state},{plans:plan('list_programs')});
 assert.equal(next.data.choices.length,programList.length);
 assert.equal(next.data.state.audience,undefined);
});

test('clarification text is contextual and untrusted fields fail closed',async()=>{
 const question='Which one works better?';
 const conversation='What would you like to compare?';
 const {data,trace}=await ask({question},{plans:plan('clarify',{conversation})});
 assert.equal(data.answer,conversation,JSON.stringify({data,trace}));
 const bad=await ask({question},{plans:plan('clarify',{conversation:'Go to https://example.com'})});
 assert.doesNotMatch(bad.data.answer,/example/);
 for(const fields of [{scope:'unknown'},{funded:'false'},{audience:'anyone'}]){
   assert.equal(validateUnderstanding(plan('get_eligibility',fields),question,parseState(null)),null);
 }
});

test('funded audience filters exclude programs whose published audience does not match',()=>{
 const graduates=matchingPrograms(programList,{audience:'graduates',funded:true});
 const students=matchingPrograms(programList,{audience:'students',funded:true});
 assert.ok(graduates.length>0);
 assert.ok(students.length>0);
 assert.ok(graduates.some(p=>p.id==='dey-hireready'));
 assert.ok(!graduates.some(p=>p.id==='nti-summer-training'));
 assert.ok(students.some(p=>p.id==='nti-summer-training'));
 assert.ok(!students.some(p=>p.id==='dey-hireready'));
});

test('comparison resolves the programs represented by previous track choices',()=>{
 const chosen=tracks.filter(t=>['I017','I020','S015'].includes(t.code)).map(t=>t.id);
 const action=comparisonAction({programs:[],q:'ايه الفرق بين البرامج دي'},{ids:chosen});
 const ids=[...new Set(chosen.map(id=>tracks.find(t=>t.id===id).program.id))].sort();
 assert.deepEqual(action.ids.sort(),ids);
});

test('program comparison context survives state parsing and action resolution',()=>{
 const state=parseState({programIds:['dey-hireready','dey-creativa'],choices:[]});
 assert.deepEqual(state.programIds,['dey-hireready','dey-creativa']);
 const actions=resolveActions({q:'ايه الفرق بين البرامج دي',programs:[],compare:true,status:false,
   trackStatus:false,applicant:false,compound:false},
   {actions:[{tool:'compare_tracks',ids:[]}]},
   {browseTrack:null,state,field:null,wantedKind:null,direct:false});
 assert.deepEqual(actions[0].ids,['dey-hireready','dey-creativa']);
});

test('audience-only scholarship discovery uses the deterministic audience directory without a planner call',async()=>{
 for(const [question,audience] of [['المنح المخصصة للخريجين','graduates'],['منح للطلاب','students']]){
   const trace=[];
   const res=await reliabilityAsk(request({question}),{AI:{run:async()=>{throw Error('audience-only discovery should not need a planner call');}}},{},{log:x=>trace.push(x)});
   const data=await res.json();
   assert.equal(res.headers.get('x-nti-model-calls'),'0,0,0');
   assert.equal(data.state.audience,audience,JSON.stringify({trace,dataState:data.state}));
   assert.equal(data.state.funded,false);
   assert.ok(data.sources.length>0);
   assert.equal(data.sources.some(source=>source.url.includes('HireReady.html')),audience==='graduates');
   assert.equal(data.sources.some(source=>source.url.includes('summertraining')),audience==='students');
   assert.doesNotMatch(data.answer,audience==='graduates'?/Summer Training|التدريب الصيفي/:/HireReady/);
 }
});

test('incomplete provider plans recover safe defaults without accepting arbitrary fields',async()=>{
 const plans={topicChange:true,actions:[{tool:'get_application_steps',topic:'Odoo',audience:null,ids:null}]};
 const reply=await ask({question:'عايز اقدم odoo'},{plans});
 assert.equal(reply.data.choices.length,2);
 assert.equal(reply.trace.calls.generation,0);
 plans.actions[0].url=null;
 assert.equal(validateUnderstanding(plans,'example',parseState(null)),null);
});

test('subject variants preserve all popup links without unsolicited actions',async()=>{
 let state,urls;
 for(const question of ['devops','تراك devops','تراكات devops','DevOps tracks']){
   const {data,trace}=await ask({question,state});
   const links=data.trackList.groups.flatMap(g=>g.tracks.map(t=>t.url)).sort();
   assert.equal(links.length,3);
   assert.deepEqual(links,urls??links);
   assert.equal(data.choices,undefined);
   assert.equal(trace.calls.understanding,0);
   urls=links;state=data.state;
 }
});

test('track selections show published details and a single popup without registration boilerplate',async()=>{
 for(const t of tracks){
   const {data}=await ask({control:'browse',selection:t.id});
   assert.deepEqual(data.sources.map(s=>s.url),[t.url]);
   assert.ok(!data.choices?.length);
   assert.doesNotMatch(data.answer,/current registration|registration status is unverified/i);
 }
 for(const t of tracks.filter(t=>t.code==='S015'||t.title==='Odoo ERP Functional')){
   const {data}=await ask({question:t.title+(t.code?' ('+t.code+')':'')});
   assert.match(data.answer,/Curriculum highlights/);
   assert.equal(data.sources[0].url,t.url);
 }
});

test('compound catalog results preserve all popup links and notes in the rendered list',async()=>{
 const actions=['Python','cloud'].map(topic=>({tool:'search_catalog',topic,query:topic,ids:[]}));
 const singles=await Promise.all(actions.map(action=>ask({question:action.topic},{plans:{topicChange:true,actions:[action]}})));
 const {data,trace}=await ask({question:'Show Python and cloud options'},{plans:{topicChange:true,actions}});
 const urls=r=>r.trackList.groups.flatMap(g=>g.tracks.map(t=>t.url));
 const expected=new Set(singles.flatMap(r=>urls(r.data)));
 assert.deepEqual(new Set(urls(data)),expected);
 assert.equal(urls(data).length,expected.size);
 assert.equal(trace.calls.generation,0);
 const {combineReplies}=await import('../src/chat/reliability/responses.mjs');
 const mixed=combineReplies([data,{answer:'',trackList:{intro:'',groups:[],note:'The second scope could not be verified.'},refused:true}]);
 assert.equal(mixed.disposition,'partially_supported');
 assert.match(mixed.trackList.note,/second scope/);
 assert.match(mixed.answer,/second scope/);
});

test('a subject, funding and audience constrain the same catalog search across turns',async()=>{
 let state;
 for(const [question,audience,topic] of [['منح Python للطلبة','students','Python'],['طب وللخريجين؟','graduates','']]){
   const {data,trace,q}=await ask({question,state},{plans:{audience,topic,funded:true,followUp:!!state}});
   assert.ok(data.trackList,JSON.stringify(data).slice(0,400));
   assert.match(data.answer,/Upskilling/);
   assert.equal(data.answer.includes('Summer Training'),audience==='students');
   assert.match(data.trackList.note,/على مستوى البرنامج/);
   assert.equal(data.state.topic,'Python');
   assert.equal(q.length,0);
   assert.deepEqual(trace.calls,{understanding:1,generation:0,verification:0});
   state=data.state;
 }
});


test('compact identity spelling is normalized before intent routing',()=>{
 assert.equal(socialReply('اسمكايه').kind,'identity');
 assert.equal(socialReply('اسمك ايه').kind,'identity');
});
test('ambiguous short utterances use a conversational intent classifier instead of a fixed NTI refusal',async()=>{
 const answer=messages=>({kind:'social',answer:'ده من ذوقك! أنا مساعد NTI الافتراضي.'});
 const affection=await ask({question:'بحبك'},{answer});
 assert.equal(affection.data.disposition,'social');
 assert.match(affection.data.answer,/ذوقك/u);
 assert.equal(affection.data.sources.length,0);
 const circuit=await ask({question:'circuit'},{answer:messages=>({kind:'clarify',answer:'تقصد دائرة إلكترونية ولا خدمة أو مسار في NTI؟'})});
 assert.equal(circuit.data.disposition,'clarification_required');
 assert.match(circuit.data.answer,/دائرة إلكترونية/u);
});
test('out-of-scope planner choices are refined into social replies when the utterance is only a personal statement',async()=>{
 const casual=await ask({question:'انا جعان'},{plans:plan('out_of_scope'),answer:messages=>
  messages[0].content.includes('Classify the utterance before replying')
   ?{kind:'social',answer:'ربنا يهنيك!'}:null});
 assert.equal(casual.data.disposition,'social');
 assert.equal(casual.data.response_mode,'conversation');
 assert.match(casual.data.answer,/ربنا يهنيك/u);
});
test('failed general retrieval falls back to safe conversational classification, not evidence insufficiency',async()=>{
 const empty={payloads:[],retrieve:async()=>result([])};
 const answer=messages=>{
  const prompt=messages[0].content;
  if(prompt.includes('Classify the utterance before replying'))
   return {kind:'social',answer:'بالهنا والشفا! لو قصدك خدمة أو برنامج في NTI وضّحلي.'};
  return null;
 };
 const casual=await ask({question:'عايز اكل'},{plans:plan('search_knowledge'),answer,rr:empty});
 assert.equal(casual.data.disposition,'social');
 assert.match(casual.data.answer,/بالهنا/u);
 assert.equal(casual.data.sources.length,0);
 const unrelated=await ask({question:'طريقة المسقعة'},{plans:plan('search_knowledge'),answer:messages=>
  messages[0].content.includes('Classify the utterance before replying')
   ?{kind:'out_of_scope',answer:'أنا NTI Assistant، ومختص بمعلومات المعهد وبرامجه وخدماته.'}:null,rr:empty});
 assert.equal(unrelated.data.disposition,'out_of_scope');
 assert.doesNotMatch(unrelated.data.answer,/طريقة|وصفة|مكونات/u);
});
test('minor Arabic spelling errors do not break graduate programme discovery',async()=>{
 const question='البرامج الخصة بالخريجين';
 assert.equal(isGraduateProgramsRequest(question),true);
 const {data,trace}=await ask({question},{bindings:{}});
 assert.equal(trace.path,'graduate_program_directory');
 assert.equal(data.state.audience,'graduates');
 for(const id of ['dey-hireready','dey-upskilling-evening','dey-creativa','dey-career-launch','nti-erp-courses','nti-huawei-eta']){
   const program=programList.find(item=>item.id===id);
   assert.ok(data.answer.includes(program.title??program.name.split(' – ').at(-1)));
 }
});
test('British programme wording is treated as catalogue and audience intent',()=>{
 assert.equal(isCatalogBrowse('show all programmes'),true);
 assert.equal(analyzeQuestion('show all programmes').catalog,true);
 assert.equal(isGraduateProgramsRequest('programmes for graduates'),true);
 assert.equal(isStudentProgramsRequest('programmes for students'),true);
});
test('AI programme wording discovers the full AI subject catalogue rather than one programme track',async()=>{
 const result=await ask({question:'What tracks are under the AI programme?'});
 const count=result.data.choices?.length??result.data.trackList?.groups?.reduce((n,g)=>n+g.tracks.length,0)??0;
 assert.equal(count,15);
});
test('official link requests return links for a subject and for prior selected tracks',async()=>{
 const standalone=await ask({question:'Show me the official links for the AI track.'});
 assert.ok(standalone.data.sources.length>=1);
 assert.ok(standalone.data.sources.every(source=>source.url));
 const ai=await ask({question:'AI tracks at NTI'});
 const followup=await ask({question:'Show me the official links.',state:ai.data.state});
 assert.ok(followup.data.sources.length>=15);
 assert.ok(followup.data.sources.every(source=>source.url));
});
test('unspecified availability asks for the intended category instead of registration status',async()=>{
 const result=await ask({question:'ايه المتاح؟'});
 assert.equal(result.data.disposition,'clarification_required');
 assert.match(result.data.answer,/البرامج والمسارات/u);
});
test('unresolved single-word technical terms do not trigger lexical-only service answers',async()=>{
 const circuit=await ask({question:'circuit'});
 assert.equal(circuit.data.disposition,'clarification_required');
 assert.doesNotMatch(circuit.data.answer,/Closed Circuit Television|CCTV/u);
 const arabic=await ask({question:'دائرة'});
 assert.equal(arabic.data.disposition,'clarification_required');
});
test('generic training duration requests ask for a programme instead of mixing durations',async()=>{
 const result=await ask({question:'مدة التدريب كام؟'});
 assert.equal(result.data.disposition,'clarification_required');
 assert.match(result.data.answer,/تقصد أنهي برنامج أو تراك/u);
});

test('nearest-location flow persists the requested area and only lists all locations on request',async()=>{
 const first=await ask({question:'فين أقرب فرع للمعهد ليا؟'});
 assert.equal(first.data.state.pending_state.action,'nearest_location');
 assert.match(first.data.answer,/إنت موجود فين/u);
 const qena=await ask({question:'قنا',state:first.data.state});
 assert.equal(qena.data.completeness.returned,1);
 assert.match(qena.data.answer,/NTI Qena/u);
 assert.equal(qena.data.state.pending_state.action,null);

 const unknown=await ask({question:'فين أقرب فرع ليا؟'});
 const noMatch=await ask({question:'العريش',state:unknown.data.state});
 assert.equal(noMatch.data.disposition,'not_found');
 assert.equal(noMatch.data.completeness.returned,0);
 assert.equal(noMatch.data.state.pending_state.action,'location_directory_more');
 assert.match(noMatch.data.answer,/تحب أعرض لك باقي/u);
 const all=await ask({question:'أيوه',state:noMatch.data.state});
 assert.equal(all.data.completeness.returned,17);
 assert.equal(all.data.state.pending_state.action,null);
});

test('location directory context resolves a different governorate in a follow-up',async()=>{
 const cairo=await ask({question:'Where is NTI in Cairo?'});
 assert.equal(cairo.data.state.pending_state.action,'location_directory');
 const asyut=await ask({question:'What about Asyut?',state:cairo.data.state});
 assert.equal(asyut.data.completeness.returned,1);
 assert.match(asyut.data.answer,/NTI Asyut/u);
});

test('Creativa follow-ups inherit the locality from the previous location answer',async()=>{
 const cairo=await ask({question:'Where is NTI in Cairo?'});
 const asyut=await ask({question:'What about Asyut?',state:cairo.data.state});
 assert.equal(asyut.data.completeness.returned,1);
 const creativa=await ask({question:'Are there Creativa centers there?',state:asyut.data.state});
 assert.equal(creativa.data.completeness.returned,1);
 assert.match(creativa.data.answer,/NTI Asyut/u);
});

test('structured location lookup bypasses truncated retrieval and graduate faculty discovery uses published programme rules',async()=>{
 const location=await ask({question:'مقر المعهد في العاصمة الجديدة'},{
   rr:{payloads:[],retrieve:async()=>{throw Error('structured location lookup must not retrieve chunks');}}
 });
 assert.equal(location.trace.actions[0]?.tool,'list_locations');
 assert.match(location.data.answer,/B04 knowledge City/);
 assert.equal(location.data.completeness.complete,false);
 assert.equal(location.data.completeness.returned,1);

 const faculty=await ask({question:'أنا خريج آداب، إيه المسارات المناسبة ليا؟'});
 assert.equal(faculty.trace.localPlan,'graduate_faculty_discovery');
 assert.equal(faculty.trace.actions[0]?.tool,'get_eligibility');
 assert.equal(faculty.data.refused,false);
 assert.match(faculty.data.answer,/Creativa/);
 assert.match(faculty.data.answer,/HireReady/);
 assert.match(faculty.data.answer,/كليتك مقبولة في كل تراك/);
 assert.doesNotMatch(faculty.data.answer,/كلية بعينها/);
 assert.equal(faculty.data.trackList,undefined);
 assert.ok(faculty.data.sources.length>0);
});

test('general concept answers stay outside NTI retrieval when no institutional scope is present',()=>{
 const question='What causes seasons?';
 const route=analyzeQuestion(question);
 const answer="Earth's axial tilt changes how sunlight reaches each hemisphere during the year.";
 const action={tool:'explain_concept',ids:[],query:question,conversation:answer,followUp:false};
 const guarded=guardConversation(action,route,parseState(null),null);
 assert.equal(guarded.tool,'explain_concept');
 assert.equal(guarded.conversation,answer);
});

test('short Egyptian greeting, farewell and identity messages are handled directly',async()=>{
 const greeting=await ask({question:'هاي'},{plans:plan('social',{conversation:'أهلاً بيك!',endConversation:false})});
 assert.equal(greeting.data.disposition,'social');
 assert.match(greeting.data.answer,/أهلاً/);
 const farewell=await ask({question:'باي'},{plans:plan('social',{conversation:'مع السلامة، يومك سعيد.',endConversation:true})});
 assert.equal(farewell.data.disposition,'social');
 assert.match(farewell.data.answer,/مع السلامة/);
 const identity=await ask({question:'اسمك ايه'},{plans:plan('social',{conversation:'أنا NTI Assistant، مساعد المعهد.',endConversation:false})});
 assert.equal(identity.data.disposition,'social');
 assert.match(identity.data.answer,/NTI Assistant/);
});

test('known address questions use complete structured records before retrieval',async()=>{
 const {trace,q,data}=await ask({question:'عنوان فرع العاصمة'},{
   rr:{payloads:[],retrieve:async()=>assert.fail('known address must not use top-k retrieval')}
 });
 assert.equal(trace.actions[0]?.tool,'list_locations');
 assert.equal(trace.localPlan,'structured_contact_directory');
 assert.equal(trace.calls.generation,0);
 assert.equal(q.length,0);
 assert.ok(data.sources.some(s=>new URL(s.url).pathname.endsWith('/contact_us.html')));
 assert.match(data.answer,/B04 knowledge City/);
});
test('unverified branch addresses fail closed when no indexed chunk supports them',async()=>{
 const {data,trace}=await ask({question:'عنوان فرع العريش'},{
   rr:{payloads:[],retrieve:async()=>result([])}
 });
 assert.equal(trace.actions[0]?.tool,'list_locations');
 assert.equal(data.disposition,'not_found');
 assert.equal(data.refused,false);
 assert.ok(data.sources.some(source=>source.url===nti+'/contact_us.html'));
 assert.match(data.answer,/مش لاقي مقرًا/u);
});

test('assistant identity questions receive a natural model-authored reply',async()=>{
 const {data}=await ask({question:'مين اللي عملك؟'},{plans:plan('social',{conversation:'أنا مساعد ذكاء اصطناعي طوّرته OpenAI.'})});
 assert.equal(data.disposition,'social');
 assert.match(data.answer,/OpenAI/);
 assert.deepEqual(data.sources,[]);
});
test('Creativa programme browsing includes its official governorate directory',()=>{
 const result=listCatalog([creativa],true,url=>url);
 assert.ok(result.sources.some(source=>source.url==='/dey/catcrloc.html'));
 assert.match(result.answer,/عرض المسارات حسب المحافظة/);
});
test('graduate faculty statements are retained for track-specific evidence checks',()=>{
 const arts=applicantEligibility('انا خريج اداب ممكن اقدم AI For Business');
 assert.equal(arts.type,'graduate');
 assert.equal(arts.faculty,'اداب');
 const computing=applicantEligibility('انا خريج حاسبات ايه البرامج اللي ممكن اقدم عليها');
 assert.equal(computing.type,'graduate');
 assert.equal(computing.faculty,'حاسبات');
});


test('State v2 accepts validated active entities, result filters and pending options',()=>{
 const state=parseState({v:2,active:{programs:[hire.id],tracks:[devops.id]},
  result_set:{operation:'search_catalog',filters:{audience:'graduates',funded:true},data_version:'catalog-v1',count:4},
  pending_state:{action:'get_application_steps',missing:['track'],options:[devops.id]},
  profile:{faculty:'untrusted client value'},topic:'Odoo',
  turns:[{user:'I graduated from university',assistant:'You are a graduate.'}]});
 assert.ok(state.ids.includes(hire.id));
 assert.ok(state.ids.includes(devops.id));
 assert.deepEqual(state.choices,[devops.id]);
 assert.equal(state.pending,'get_application_steps');
 assert.equal(state.audience,'graduates');
 assert.equal(state.funded,true);
 assert.equal(state.result_set.operation,'search_catalog');
 assert.equal(state.result_set.count,4);
 assert.deepEqual(state.profile,{});
 assert.equal(state.topic,'Odoo');
});


test('State v2 never broadens missing offered choices to every track in a program',()=>{
 const legacy=parseState({result_set:{programs:[hire.id]},choices:[]});
 assert.ok(legacy.choices.length>0);
 const current=parseState({v:2,active:{programs:[],tracks:[]},
  result_set:{operation:'search',filters:{audience:'graduates',funded:true},programs:[hire.id],query:'AI For Business',count:1},
  pending_state:{action:null,missing:[],options:[]},turns:[]});
 assert.deepEqual(current.choices,[]);
 assert.deepEqual(current.pending_state.options,[]);
});

test('request traces include bounded state and source versions without raw question text',async()=>{
 const question='private trace fixture phrase';
 const {trace,data,status}=await ask({question,state:{v:2,active:{programs:[],tracks:[]},
  result_set:{operation:null,filters:{},programs:[],query:'',count:0},pending_state:{action:null,missing:[],options:[]},
  profile:{},turns:[]}});
 assert.equal(status,200);
 assert.equal(trace.pipeline,VERSION);
 assert.equal(trace.state.version,2);
 assert.equal(trace.state.turns,0);
 assert.equal(trace.state.offeredChoices,0);
 assert.equal(trace.dataVersions.locations,locationDataVersion);
 assert.match(trace.dataVersions.locations,/^[a-f0-9]{64}$/);
 assert.equal(JSON.stringify(trace).includes(question),false);
 assert.equal(data.state.v,2);
});

test('Arabic farewells are handled as social turns',()=>{
 for(const q of ['مع السلامة','سلام','في أمان الله','إلى اللقاء','باي','goodbye','see you later']){
  const reply=socialReply(q);
  assert.ok(reply,q);
  assert.match(reply.answer,/مع السلامة|Goodbye/);
 }
});

test('Arabic scholarship discovery preserves audience without inventing a funding filter',()=>{
 for(const q of ['المنح الخاصة بالخريجين','منح الخريجين']){
  const result=discoveryPlan({audience:'none',funded:false,followUp:false,topic:''},q);
  assert.equal(result.actions[0].audience,'graduates');
  assert.equal(result.actions[0].funded,false);
 }
 for(const q of ['المنح الخاصة بالطلبة','منح للطلاب']){
  const result=discoveryPlan({audience:'none',funded:false,followUp:false,topic:''},q);
  assert.equal(result.actions[0].audience,'students');
  assert.equal(result.actions[0].funded,false);
 }
});

test('graduate programme discovery handles audience-only wording without semantic search failure',async()=>{
 const question='البرامج الخاصة بالخريجين';
 const route=analyzeQuestion(question);
 assert.equal(route.audience,'graduates');
 assert.equal(route.audienceOnly,true);
 const logs=[];
 const response=await reliabilityAsk(request({question}),{AI:{run:async()=>{throw Error('audience discovery should not invoke the planner');}}},{},{log:x=>logs.push(x)});
 const data=await response.json();
 assert.equal(response.headers.get('x-nti-model-calls'),'0,0,0');
 assert.equal(data.state.audience,'graduates');
 assert.equal(data.state.funded,false);
 assert.ok(data.sources.length>0);
 assert.ok(data.choices.length>0);
 assert.match(data.answer,/HireReady|Upskilling|الخريجين/);
 assert.doesNotMatch(data.answer,/Summer Training|التدريب الصيفي/);
});

test('audience-only programme directories render each programme name as a direct official link',async()=>{
 const {data:graduates}=await ask({question:'البرامج الخاصة بالخريجين'},{bindings:{}});
 const {data:students}=await ask({question:'البرامج الخاصة بالطلبة'},{bindings:{}});
 const expected={
  graduates:['dey-hireready','dey-upskilling-evening','dey-creativa','dey-career-launch','nti-erp-courses','nti-huawei-eta'],
  students:['dey-upskilling-evening','dey-creativa','nti-erp-courses','nti-huawei-eta','nti-summer-training']
 };
 const links=answer=>[...answer.matchAll(/^- \[([^\]]+)\]\((https:\/\/[^)]+)\) — /gmu)].map(m=>({name:m[1],url:m[2]}));
 for(const [data,audience,ids] of [[graduates,'graduates',expected.graduates],[students,'students',expected.students]]){
  const rows=links(data.answer);
  assert.equal(data.state.audience,audience);
  assert.equal(rows.length,ids.length,data.answer);
  assert.match(data.answer,/^- \[[^\]]+\]\(https:\/\//mu);
  assert.doesNotMatch(data.answer,/\\\(|\\\)|<https:\/\//u);
  for(const id of ids){
   const program=programList.find(item=>item.id===id);
   assert.ok(program,id);
   const expectedPath=new URL(program.overview,'https://www.nti.sci.eg').pathname;
   assert.ok(rows.some(item=>new URL(item.url).pathname===expectedPath),'missing official link for '+id+' in '+data.answer);
  }
 }
 assert.doesNotMatch(graduates.answer,/Summer Training|التدريب الصيفي/u);
 assert.doesNotMatch(students.answer,/HireReady|Career Launch/u);
});

test('combined replies do not expose a generic refusal when another action has grounded content',async()=>{
 const {combineReplies}=await import('../src/chat/reliability/responses.mjs');
 const grounded={answer:'The NTI PCB Lab provides design and fabrication services.',sources:[{title:'NTI PCB Fabrication',url:nti+'/pcbfab/'}],refused:false,disposition:'supported'};
 const empty={answer:'The available NTI sources don’t verify that answer.',sources:[],refused:true,disposition:'insufficient_evidence'};
 const combined=combineReplies([empty,grounded]);
 assert.equal(combined.answer,grounded.answer);
 assert.deepEqual(combined.sources,grounded.sources);
 assert.equal(combined.refused,false);
 assert.equal(combined.disposition,'partially_supported');
});
test('out-of-scope prompt treats ordinary personal disclosures as conversation, not prohibited requests',()=>{
 const prompt=conversationMessages('want to sleep','en','out_of_scope')[0].content;
 assert.match(prompt,/simple personal statement or expression of an ordinary need/);
 assert.match(prompt,/without saying you are unable to help/);
});
test('generic NTI catalog browsing remains available after an unrelated conversation turn',async()=>{
 const {data,trace}=await ask({question:'nti tracks',state:{v:2,topic:'',result_set:{operation:'entity_facts'},
  turns:[{user:'دائرة pcb',assistant:'The NTI PCB Lab provides fabrication services.'}]}},{bindings:{}});
 assert.equal(trace.path,'list_programs');
 assert.equal(trace.calls.understanding,0);
 assert.equal(data.selection,'browse');
 assert.equal(data.choices.length,programList.length);
});
test('outside-scope replies are composed naturally when the planner omits conversation text',async()=>{
 const {data,trace,prompts}=await ask({question:'عايز أنام'},{plans:plan('out_of_scope',{conversation:'أنا NTI Assistant، أقدر أساعدك في معلومات المعهد وبرامجه وخدماته.'}),
   answer:()=>({answer:'واضح إنك محتاج ترتاح شوية. أنا NTI Assistant، أقدر أساعدك في برامج المعهد وخدماته.'})});
 assert.equal(data.disposition,'out_of_scope');
 assert.match(data.answer,/محتاج ترتاح/);
 assert.match(data.answer,/NTI Assistant/);
 assert.equal(trace.calls.generation,1);
 assert.match(prompts.at(-1)[0].content,/outside NTI scope/i);
});

test('unrelated practical how-to questions are redirected warmly without answering them',async()=>{
 const {data,trace}=await ask({question:'طريقة عمل المسقعة'},{plans:plan('out_of_scope',{conversation:'يا سلام على المسقعة! أنا NTI Assistant، متخصص في معلومات المعهد. للوصفة نفسها الأفضل ترجع لمصدر متخصص في الطبخ.'})});
 assert.equal(trace.actions[0].tool,'out_of_scope');
 assert.match(data.answer,/NTI Assistant/);
 assert.doesNotMatch(data.answer,/الباذنجان|صلصة الطماطم/);
 assert.equal(data.disposition,'out_of_scope');
});

test('outside-Cairo location requests ask for a city when none is supplied',()=>{
 const missing=locationReply('مقر المعهد خارج القاهرة',true,url=>url);
 assert.equal(missing.disposition,'clarification_required');
 const giza=locationReply('مقر المعهد خارج القاهرة في الجيزة',true,url=>url);
 assert.equal(giza.disposition,'supported');
 assert.ok(giza.completeness.returned>0);
});

test('location queries skip unrelated short-service retriever prefetch',async()=>{
 let loads=0;
 const trace=[];
 const response=await reliabilityAsk(request({question:'موقع فرع طنطا'}),{},siteRoutes,{
   log:x=>trace.push(x),
   getRetriever:async()=>{loads++;throw new Error('retriever should not initialize for a location directory query');},
   model:async()=>({payload:null})
 });
 const data=await response.json();
 assert.equal(response.status,200);
 assert.equal(loads,0);
 assert.equal(data.disposition,'not_found');
 assert.equal(trace[0].localPlan,'structured_contact_directory');
});

test('location requests stay on the structured directory path for exact user phrasings',async()=>{
 for(const [question,expected,disposition] of [
   ['موقع فرع العريش',0,'not_found'],
   ['موقع فرع طنطا',0,'not_found'],
   ['مركز فرع المعهد في طنطا',0,'not_found'],
   ['موقع فرع المعهد في اسوان',1,'supported']
 ]){
   const {data,trace,q}=await ask({question},{bindings:{}});
   assert.equal(trace.localPlan,'structured_contact_directory',question);
   assert.equal(trace.actions[0]?.tool,'list_locations',question);
   assert.equal(data.completeness.returned,expected,question);
   assert.equal(data.disposition,disposition,question);
   assert.equal(q.length,0,question);
 }
});

test('location follow-up accepts locality answers but rejects a new technical request',()=>{
 assert.equal(isLocationFollowUp('القاهرة'),true);
 assert.equal(isLocationFollowUp('المنصورة'),true);
 assert.equal(isLocationFollowUp('عايز اعمل دايرة pcb'),false);
 assert.equal(isLocationFollowUp('PCB circuit'),false);
});

test('a new technical request clears stale nearest-location memory before planning',async()=>{
 const state={pending:'nearest_location',turns:[{user:'فين أقرب مقر للمعهد ليا؟',assistant:'أكيد، إنت موجود فين؟'}]};
 const facility={title:'PCB Design and Fabrication Facility',url:nti+'/pcbfab/',
   text:'PCB fabrication includes prototype design and assembly.',chunk_id:'PCB-memory-fixture',
   entityType:'facility',metadata:{program_type:'facility'}};
 const rr={payloads:[facility],retrieve:async()=>result([facility])};
 const {data,trace}=await ask({question:'عايز اعمل دايرة pcb',state},{rr,
  answer:{claims:[['E1','المرفق الرسمي بيوضح إن خدمة PCB تشمل تصميم النموذج الأولي والتجميع.']]},
  verification:{supported:[1]},bindings:{}
 });
 assert.equal(trace.localPlan,'new_topic_after_location_prompt');
 assert.ok(trace.actions.some(action=>action.tool==='find_official_service'));
 assert.ok(!trace.actions.some(action=>action.tool==='list_locations'));
 assert.equal(data.disposition,'supported',JSON.stringify({data,trace}));
});

test('PCB facility-location questions do not become a false branch-directory miss',async()=>{
 const empty={payloads:[],retrieve:async()=>result([])};
 const {data,trace}=await ask({question:'فين معمل PCB؟'},{plans:plan('find_location'),rr:empty});
 assert.equal(trace.actions[0].tool,'find_location');
 assert.equal(data.disposition,'insufficient_evidence');
 assert.doesNotMatch(data.answer,/مش لاقي.*المنطقة/u);
});

test('empty retrieval allows NTI-adjacent technical explanations but not unrelated everyday answers',async()=>{
 const empty={payloads:[],retrieve:async()=>result([])};
 const {data,trace,prompts}=await ask({question:'PCB circuit'},{plans:plan('search_knowledge'),rr:empty,
  answer:messages=>messages[0].content.includes('Review the user question and any retrieved supporting evidence')
   ?{kind:'answer',answer:'A PCB circuit is an electronic circuit built on a printed circuit board.'}:null});
 assert.equal(trace.actions[0].tool,'search_knowledge');
 assert.equal(data.disposition,'model_knowledge');
 assert.match(data.answer,/printed circuit board/u);
 assert.deepEqual(data.sources,[]);
 assert.ok(prompts.some(messages=>messages[0].content.includes('Do not answer unrelated general-knowledge questions')));
});

test('unrelated everyday requests receive a role-boundary disposition instead of a generic evidence refusal',async()=>{
 const empty={payloads:[],retrieve:async()=>result([])};
 const answer=messages=>messages[0].content.includes('Apply one consistent scope policy')
   ?{kind:'out_of_scope',answer:'أنا NTI Assistant، والطبخ خارج نطاق خدماتي. الأفضل ترجع لمصدر متخصص في الطبخ.'}:null;
 for(const question of ['طريقة المسقعة','طريقة البطاطس']){
   const {data}=await ask({question},{plans:plan('search_knowledge'),rr:empty,answer});
   assert.equal(data.disposition,'out_of_scope');
   assert.match(data.answer,/خارج نطاق خدماتي/u);
 }
});
test('Cairo aliases include the Greater Cairo premises without changing their city identity',()=>{
 const cairo=locationReply('القاهرة',true,url=>url);
 assert.equal(cairo.completeness.returned,3);
 assert.match(cairo.answer,/Nasr City/u);
 assert.match(cairo.answer,/Smart Village/u);
 assert.match(cairo.answer,/New Capital/u);
 const giza=locationReply('الجيزة',true,url=>url);
 assert.ok(giza.answer.includes('Smart Village'));
 assert.doesNotMatch(giza.answer,/New Capital/u);
});
test('nearest premises wording asks for a city without initializing retrieval',async()=>{
 const {data,trace,q,status}=await ask({question:'فين أقرب مقر للمعهد ليا؟'},{bindings:{}});
 assert.equal(status,200);
 assert.equal(trace.localPlan,'structured_contact_directory');
 assert.equal(data.state.pending_state.action,'nearest_location');
 assert.match(data.answer,/إنت موجود فين/u);
 assert.equal(q.length,0);
});

test('specific unsupported cities never fall back to unrelated Cairo premises',()=>{
 for(const question of ['موقع فرع العريش','موقع فرع طنطا','مركز فرع المعهد في طنطا']){
   const reply=locationReply(question,true,url=>url);
   assert.equal(reply.disposition,'not_found',question);
   assert.equal(reply.completeness.returned,0,question);
   assert.doesNotMatch(reply.answer,/Nasr City|Smart Village|New Capital/u);
 }
 const aswan=locationReply('موقع فرع المعهد في اسوان',true,url=>url);
 assert.equal(aswan.completeness.returned,1);
 assert.match(aswan.answer,/NTI Aswan/u);
});

test('location matching uses branch identity and city, never road-name fragments',()=>{
 const cairo=locationReply('مقر القاهرة',true,url=>url);
 assert.equal(cairo.completeness.returned,3);
 assert.match(cairo.answer,/Nasr City/);
 assert.match(cairo.answer,/Smart Village/);
 assert.match(cairo.answer,/New Capital/);
 const greaterCairo=locationReply('مقار القاهرة الكبرى',true,url=>url);
 assert.equal(greaterCairo.completeness.returned,3);
 const university=locationReply('مقر جامعة القاهرة',true,url=>url);
 assert.equal(university.disposition,'not_found');
 assert.equal(university.completeness.returned,0);
 const qena=locationReply('مقر قنا',true,url=>url);
 assert.equal(qena.completeness.returned,1);
 assert.match(qena.answer,/جامعة جنوب الوادي/);
});

test('main-premises wording keeps the result scoped even when the planner requests the full directory',()=>{
 const questions=['مقرات المعهد الرئيسية','مقار المعهد الرئيسية','المقار الرئيسية للمعهد','NTI main premises','NTI headquarters'];
 for(const question of questions){
  const reply=locationReply(question,true,url=>url,'','all_locations');
  assert.equal(reply.completeness.returned,3,question);
  assert.match(reply.answer,/Nasr City/u);
  assert.match(reply.answer,/Smart Village/u);
  assert.match(reply.answer,/New Capital/u);
  assert.doesNotMatch(reply.answer,/Creativa|NTI Giza|NTI Mansoura/u);
 }
});
test('location scope hints are additive but cannot override explicit user scope',()=>{
 const premises=locationReply('Where are the NTI main premises?',false,url=>url,'','nti_premises');
 assert.equal(premises.completeness.returned,3);
 const hubs=locationReply('Where are the Creativa hubs?',false,url=>url,'','creativa_hub');
 assert.equal(hubs.completeness.returned,14);
 const full=locationReply('Show me all NTI locations',false,url=>url,'','all_locations');
 assert.equal(full.completeness.returned,17);
 const protectedScope=locationReply('مقرات المعهد الرئيسية',true,url=>url,'','creativa_hub');
 assert.equal(protectedScope.completeness.returned,3);
});
test('location directory distinguishes main premises from Creativa and resolves a named governorate',()=>{
 const all=locationReply('مقرات المعهد',true,url=>url);
 assert.equal(all.completeness.returned,17);
 assert.match(all.answer,/مقار المعهد الرئيسية \(3\)/);
 assert.match(all.answer,/مراكز إبداع مصر الرقمية \(Creativa\) \(14\)/);
 const monufia=locationReply('مقرات المعهد في المنوفية',true,url=>url);
 assert.equal(monufia.completeness.returned,1);
 assert.match(monufia.answer,/NTI Monufia/);
 assert.match(monufia.answer,/شبين الكوم/);
 const nearest=locationReply('فين أقرب مقر للمعهد ليا؟',true,url=>url);
 assert.equal(nearest.disposition,'clarification_required');
 assert.match(nearest.answer,/إنت موجود فين/);
});

test('farewell meaning is not stripped as a greeting prefix',async()=>{
 const {splitGreeting}=await import('../src/chat/baseline/preview-turn.mjs');
 assert.deepEqual(splitGreeting('باي باي'),{question:'باي باي',greeted:false});
 assert.deepEqual(splitGreeting('صباح الخير عايز اقدم AI'),{question:'عايز اقدم AI',greeted:true});
});


test('generic location directory requests discard the previous city scope',async()=>{
 const cairo=await ask({question:'مقر المعهد في القاهرة'});
 assert.equal(cairo.data.state.pending_state.action,'location_directory');
 const all=await ask({question:'المقرات',state:cairo.data.state});
 assert.equal(all.data.completeness.returned,17);
 assert.match(all.data.answer,/17 موقعًا/u);
 assert.match(all.data.answer,/NTI Qena/u);
});

test('goodnight after a location lookup remains conversational',async()=>{
 const location=await ask({question:'مقر المعهد في السويس'});
 const goodnight=await ask({question:'تصبح على خير',state:location.data.state});
 assert.equal(goodnight.data.disposition,'social');
 assert.match(goodnight.data.answer,/أحلام سعيدة/u);
});


test('persisted interaction traces include the sanitized user question for Observability',async()=>{
 const saved=[];
 const response=await reliabilityAsk(request({question:'تصبح على خير'}),{
  NTI_CORPUS:{put:async(name,value)=>saved.push(JSON.parse(value))}
 },siteRoutes,{log:()=>{}});
 assert.equal(response.status,200);
 assert.equal(saved.length,1);
 assert.equal(saved[0].question,'تصبح على خير');
 assert.equal(saved[0].path,'farewell');
 assert.match(saved[0].answer,/أحلام سعيدة/u);
});
