import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {reliabilityAsk,VERSION} from '../src/chat/reliability/worker.mjs';
import {validateUnderstanding,parseState} from '../src/chat/reliability/understanding.mjs';
import {selectEvidence,validateClaims} from '../src/chat/reliability/evidence.mjs';
import {registrationFact} from '../src/chat/reliability/facts.mjs';
import {tracks,programList,entity} from '../src/chat/semantic/entities.mjs';
import {Retriever} from '../src/chat/baseline/retrieval.mjs';
import {corpus} from '../src/chat/baseline/cloudflare.mjs';
import worker from '../src/worker.mjs';

const host='https://rag-confidence-experiment.nti-demo-source2.pages.dev';
const nti='https://www.nti.sci.eg';
const root=new URL('../',import.meta.url);
const raw=gunzipSync(readFileSync(new URL('integration/seed/corpus.json.gz',root))).toString('utf8');
const kb=await corpus({get:async()=>raw});
const r=new Retriever({payloads:kb.payloads,embedQuery:async()=>Array(1024).fill(0),denseSearch:async()=>[]});
const env={AI:{run(){}},NTI_INDEX:{query(){},describe:async()=>({vectorCount:1123})},NTI_CORPUS:{get:async()=>raw}};
const plan=(tool,args={})=>({topicChange:!args.followUp,actions:[{tool,ids:[],query:'',...args}]});
const request=(body,opts={})=>new Request(host+'/api/ask',{method:'POST',body:JSON.stringify(body),...opts});
const hire=entity('dey-hireready'),creativa=entity('dey-creativa');
const devops=tracks.find(t=>t.title==='DevOps Engineer'),pcb={title:'PCB Lab',url:nti+'/pcbfab/',text:'PCB fabrication includes prototype design and assembly. Contact PCB@nti.sci.eg.',chunk_id:'PCB-fixture',score:0.031};
const result=(hits=[])=>({hits,mode:'hybrid',timings_ms:{},errors:[],result_status:hits.length?'ok':'no_results'});
async function ask(body,{plans,answer,rr,bindings=env}={}){
 const trace=[], q=[],prompts=[];
 const response=await reliabilityAsk(request(body),bindings,{},{
  log:x=>trace.push(x),getRetriever:async()=>rr??{retrieve:async(query,options)=>{q.push([query,options]);return result([pcb]);}},
  model:async(ai,m,messages)=>{
    prompts.push(messages);
    const payload=messages[0].content.startsWith('You plan')?plans:typeof answer==='function'?answer(messages):answer;
    return {payload,usage:{input:20,output:10}};
  }
 });
 return {data:await response.json(),trace:trace[0],q,prompts,status:response.status,version:response.headers.get('x-nti-pipeline')};
}

test('deployed Worker entry hands off to the experimental reliability pipeline',async()=>{
 const response=await worker.fetch(request({question:'Hello!'}),{});
 assert.equal(response.headers.get('x-nti-pipeline'),VERSION);
 assert.equal((await response.json()).disposition,'social');
 const status=await worker.fetch(new Request(host+'/preview-status'),env);
 assert.equal((await status.json()).activePipeline,VERSION);
});
test('scope and freshness are different from snapshot status, even for old closed tracks',async()=>{
 const closed=tracks.find(t=>t.closed);
 const f=registrationFact(closed);
 assert.equal(f.observedStatus,'closed');
 assert.equal(f.observationDate,null);
 assert.equal(f.currentStatus,'unknown');
 const {data,trace}=await ask({question:'هل متاح تراك Odoo'});
 assert.equal(data.disposition,'status_unconfirmed');assert.ok(data.sources.length>=1);
 assert.deepEqual(data.sources.map(s=>s.url).sort(),tracks.filter(t=>t.title.startsWith('Odoo')).map(t=>t.url).sort());
 assert.doesNotMatch(data.answer,/مغلق|مفتوح الآن/);
 assert.equal(trace.calls.generation,0);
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
test('generic student eligibility includes programs without confirming admission',async()=>{
 const {data}=await ask({question:'المنح المخصصة للطلبة'},{plans:plan('get_eligibility',{audience:'students'})});
 assert.match(data.answer,/Summer Training/);assert.doesNotMatch(data.answer,/HireReady/);
 assert.match(data.answer,/مش تأكيد قبول/);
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
 const hello=await ask({question:'أهلا',state});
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
 const {data,trace}=await ask({question:'عمل دائرة PCB'},{plans:plan('find_official_service',{query:'PCB fabrication'}),answer:{status:'supported',claims:[
  {text:'PCB fabrication includes prototype design and assembly.',quote:'PCB fabrication includes prototype design and assembly.',source:'S1'},
  {text:'Contact PCB@nti.sci.eg.',quote:'Contact PCB@nti.sci.eg.',source:'S1'},
  {text:'PCB enrollment is open now.',quote:'PCB fabrication includes prototype design and assembly.',source:'S1'}
 ]}});
 assert.match(data.answer,/prototype design/);assert.doesNotMatch(data.answer,/open now|mailto:/);
 assert.equal(data.disposition,'partially_supported');
 assert.deepEqual(data.contacts,['PCB@nti.sci.eg']);
 assert.equal(trace.actions[0].validation.accepted,2);
});
test('location snippet needs a street or address proof, not a governorate heading',()=>{
 const rows=selectEvidence([{...pcb,text:'Creativa has offices in the Menoufia governorate.'}],[]);
 assert.equal(validateClaims({status:'supported',claims:[{text:rows[0].text,quote:rows[0].text,source:'S1'}]},rows,{tool:'find_location'}).accepted.length,0);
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

test('observed official branch address is returned from the structured directory without model calls',async()=>{
 const {data,trace}=await ask({question:'اين يقع مقر كريتيفا المنوفية'},{bindings:{}});
 assert.match(data.answer,/استاد الجامعه.*شبين الكوم/);
 assert.equal(trace.actions[0].evidenceId,'location:monufia');
 assert.equal(trace.calls.understanding,0);
});
test('unseen Arabic and code-switching plain catalog list variants are cheap and complete',async()=>{
 for(const q of ['ما المسارات المدرجة لبرنامج هاير ريدي؟','هاتلي كل التراكات بتاعة هاير ريدي','إيه ال tracks listed تحت HireReady؟']){
  const {data,trace}=await ask({question:q},{bindings:{}});
  assert.equal(data.trackList.groups[0].tracks.length,tracks.filter(t=>t.program.id===hire.id).length,q);
  assert.equal(trace.calls.understanding,0);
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
 assert.deepEqual(trace.calls,{understanding:0,generation:0});
});
test('one bounded corrective pass can recover scoped evidence',async()=>{
 let n=0;const asks=[];
 const rr={retrieve:async(q,o)=>{asks.push([q,o.mode]);n++;return result(n===1?[]:[pcb]);}};
 const {data,trace}=await ask({question:'عمل لوحة PCB'},{plans:plan('find_official_service',{query:'printed board'}),rr,answer:{status:'supported',claims:[{
  text:'PCB fabrication includes prototype design and assembly.',quote:'PCB fabrication includes prototype design and assembly.',source:'S1'
 }]}});
 assert.equal(data.refused,false);
 assert.deepEqual(asks,[['printed board',undefined],['عمل لوحة PCB','sparse']]);
 assert.equal(trace.actions[0].retrieval[1].variant,'original_sparse_retry');
});
test('named service result can safely quote the real source even if generation is unavailable',async()=>{
 const {data,trace}=await ask({question:'اريد عمل دائرة الكترونية مطبوعة PCB'},{
  plans:plan('find_official_service',{query:'PCB fabrication'}),rr:r
 });
 assert.match(data.answer,/الدوائر المطبوعة/);
 assert.equal(data.sources[0].url,nti+'/pcbfab/');
 assert.equal(trace.calls.generation,0);
});

test('field recommendation plus applicant background does not exclude an entire field',async()=>{
 const {data}=await ask({question:'انا خريج اداب رشحلي تراك ai'},{plans:plan('get_eligibility',{topic:'artificial intelligence',query:'artificial intelligence'})});
 assert.ok(data.trackList.groups.length>1);
 assert.match(data.trackList.note,/مش تأكيد قبول/);
 assert.doesNotMatch(data.answer,/لا توجد مسارات|غير مؤهل/);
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
test('unscoped explicit application request gives official program paths, without admission claims',async()=>{
 const {data,trace}=await ask({question:'عايزه اقدم ف ال nti'},{bindings:{}});
 assert.equal(data.sources.length,programList.length);
 assert.ok(data.choices.length);
 assert.equal(trace.calls.understanding,0);
});

test('singular track lookup and topic connector variants reuse generic catalog ranking',async()=>{
 const dev=await ask({question:'تراك devops'},{bindings:{}});
 assert.ok(dev.data.trackList.groups.flatMap(g=>g.tracks).some(t=>t.title==='DevOps Engineer'));
 const ai=await ask({question:'عايز تراكات ليها علاقة بالذكاء الاصطناعي'},{bindings:{}});
 assert.ok(ai.data.trackList.groups.length>1);
});

test('directly stated career goal uses named job-profile evidence from the pinned corpus',async()=>{
 const {data,trace}=await ask({question:'ايه التراكات المناسبة لحد عايز يشتغل Data Engineer؟'},{
  plans:plan('search_knowledge',{query:'data engineer career'}),rr:r
 });
 assert.match(data.answer,/DataOps Engineering/);
 assert.match(data.answer,/Big Data Engineering/);
 assert.equal(trace.calls.generation,0);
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
test('advisor asks a targeted question, preserves quoted profile and follows the selected field',async()=>{
 const first=await ask({question:'ممكن تساعدني أختار مسار؟'},{plans:plan('advise')});
 assert.equal(first.data.state.pending,'advise');assert.match(first.data.answer,/طالب/);
 const second=await ask({question:'أنا طالب في سنة تانية حاسبات',state:first.data.state},
  {plans:{...plan('advise',{followUp:true}),profile:{status:{value:'student',quote:'أنا طالب'},academicYear:{value:2,quote:'سنة تانية'},
    faculty:{value:'حاسبات',quote:'حاسبات'},graduationYear:{value:2025,quote:'حاسبات'}}}});
 assert.deepEqual(second.data.state.profile,{status:'student',academicYear:2,faculty:'حاسبات'});
 assert.doesNotMatch(second.data.answer,/أنت لسه طالب/);
 const result=await ask({question:'مهتم بالـ Machine Learning',state:second.data.state},
  {plans:plan('advise',{topic:'Machine Learning',followUp:true})});
 assert.ok(result.data.trackList?.groups.some(g=>g.name.includes('Summer')),JSON.stringify(result));
 assert.ok(!result.data.trackList.groups.some(g=>g.name==='HireReady'));
 assert.match(result.data.answer,/مش تأكيد قبول/);
 assert.equal(result.trace.calls.generation,0);
 const unknown=await ask({question:'أهلا',state:result.data.state});assert.equal(unknown.data.state,null);
});
test('cannot turn a hypothetical into the applicant profile',()=>{
 const q='لو حد اتخرج سنة 2024 ممكن يقدم؟';
 const raw={...plan('get_eligibility'),profile:{status:{value:'graduate',quote:'اتخرج'},graduationYear:{value:2024,quote:'اتخرج سنة 2024'}}};
 assert.deepEqual(validateUnderstanding(raw,q,parseState({pending:'advise'})).profile,{});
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
test('fallback advisor repairs vague model routing and handles a changed skill',async()=>{
 const first=await ask({question:'ممكن ترشحلي مسار مناسب؟'}, {plans:plan('search_knowledge',{query:'NTI training'})});
 assert.equal(first.data.state.pending,'advise');
 assert.match(first.data.answer,/طالب.*مجال/u);
 const second=await ask({question:'ولا بايثون',state:first.data.state}, {plans:null});
 assert.ok(second.data.trackList?.groups.some(g=>g.tracks.some(t=>/Python/i.test(t.title))));
 assert.equal(second.trace.calls.generation,0);
});
