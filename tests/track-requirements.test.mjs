import test from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../src/catalog.json' with {type:'json'};
import {askTeamRag} from '../src/chat/providers/team-rag.mjs';
import {trackRequirements} from '../src/chat/track-requirements.mjs';
const base='https://team-rag-review.nti-sci-eg.pages.dev';
const routeMap={'/dey/courses4m.php?catID=306':'/dey/courses4m-1c087d1251e8.html'};
const noModels={TEAM_RAG_MODE:'cloud-native'};
function lookup(code){
  for(const [pid,program] of Object.entries(catalog))for(const [cid,category] of Object.entries(program.categories)){
    for(const [tid,track] of Object.entries(category.tracks))if(track.code===code)return pid+'/'+cid+'/'+tid;
  }
  throw new Error('Track missing: '+code);
}
const request=(question,selection,browseTracks)=>askTeamRag(new Request(base+'/api/ask',{
  method:'POST',headers:{'content-type':'application/json',origin:base},
  body:JSON.stringify({question,selection,browseTracks})
}),noModels,routeMap,()=>{throw Error('No network or model used for requirements');});

test('DataOps Entry requirements comes from its published popup, not RAG',async()=>{
  const res=await request('What are the entry requirements?',lookup('I016'),true);
  assert.equal(res.status,200);const b=await res.json();
  assert.match(b.answer,/DataOps Engineering \(I016\)/);
  assert.match(b.answer,/Engineering or Science/);
  assert.match(b.answer,/Computing and Data Science/);
  assert.doesNotMatch(b.answer,/Contact Us|I could not find|Pandas/);
  assert.equal(b.sources[0].url,'/dey/courses4m.php?catID=306#track-5523');
  assert.equal(b.choices.length,3);
});
test('Java Developer and Agentic AI show their distinct source requirements',async()=>{
  const java=await (await request('What are the entry requirements?',lookup('S014'),true)).json();
  assert.match(java.answer,/Basic SQL knowledge/i);
  assert.match(java.answer,/Target audience:/i);
  assert.match(java.answer,/Prerequisites:/i);
  assert.ok(java.sources[0].url.endsWith('#track-5214'));
  const agent=await (await request('What are the entry requirements?',lookup('I017'),true)).json();
  assert.match(agent.answer,/Engineering Department/);
  assert.ok(agent.sources[0].url.endsWith('#track-5517'));
});
test('Typed requirements keep only the track popup link',async()=>{
  const b=await (await request('ايه شروط DataOps Engineering I016؟','',false)).json();
  assert.match(b.answer,/Computing and Informatics/);
  assert.equal(b.choices,undefined);
  assert.ok(b.sources[0].url.endsWith('#track-5523'));
});
test('No published requirements gives a track-specific fallback without claims',()=>{
  const b=trackRequirements('What are the entry requirements?',{id:'not-in-snapshot',track:{title:'Test track',url:'/dey/courses4m.php?catID=306#track-5523'}},x=>x);
  assert.match(b.answer,/does not list track-specific/);
  assert.ok(b.sources[0].url.endsWith('#track-5523'));
  assert.ok(!b.choices);
});

const summer='nti-summer-training/508/track-dd6f7d9410989f48b4f1';
const creativa='dey-creativa/403/track-e73e4a28438c23cd59de';
const graphic='/summertraining/modulesSumm.php?catID=508#track-9013';
const withRoutes={...routeMap,[graphic.split('#')[0]]:'/summertraining/catalog-508.html'};
function askGraphic(question,selection,browseTracks,ai){
  return askTeamRag(new Request(base+'/api/ask',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({question,selection,browseTracks})}),
    {...noModels, AI:ai},withRoutes);
}

test('Summer Graphic Design requirements cite only the selected popup',async()=>{
  const {answer,sources}=await (await askGraphic('What are the entry requirements?',summer,true)).json();
  assert.match(answer,/First, Second- and Third-Year Students/);
  assert.match(answer,/Basic Computer Literacy/);
  assert.doesNotMatch(answer,/Windows|graduates/i);
  assert.deepEqual(sources.map(x=>x.url),[graphic]);
});

test('All selected-track detail requests use the exact popup without broad retrieval',async()=>{
  const ai={run(model,options){
    assert.match(model,/gemma/);
    const {evidence}=JSON.parse(options.messages[1].content);
    assert.match(evidence[0].title,/NTI Summer Training/);
    const prompt=evidence[0].text;
    assert.match(prompt,/Basic Computer Literacy/);
    assert.match(prompt,/Adobe In-Design CC/);
    assert.doesNotMatch(prompt,/Windows 8 or 10|Upskilling|Creativa/i);
    return {response:JSON.stringify({status:'answered',points:[{text:'The popup has the relevant details.',evidence:[1]}]})};
  }};
  for (const [q,id,browse] of [
    ['What does this track cover?',summer,true],
    ['What is included in Graphic Design in Summer Training?',creativa,false],
    ['محتوى Graphic Design في التدريب الصيفي ايه؟','',false]
  ]) {
    const b=await (await askGraphic(q,id,browse,ai)).json();
    assert.equal(b.refused,false);
    assert.deepEqual(b.sources.map(x=>x.url),[graphic]);
    assert.equal(Boolean(b.choices),browse);
  }
});

test('Unscoped duplicate names clarify; missing answers never fall back to another program',async()=>{
  const ambiguous=await (await askGraphic('What does Graphic Design cover?','',false)).json();
  assert.match(ambiguous.answer,/more than one track/);
  assert.equal(ambiguous.sources.length,2);
  const b=await (await askGraphic('Are there evening classes for this track?',summer,true,
    {run:()=>({response:'{"status":"unsupported","points":[]}'})})).json();
  assert.equal(b.refused,true);
  assert.deepEqual(b.sources.map(x=>x.url),[graphic]);
});

test('personal eligibility uses published Summer popup years, not inherited metadata',async()=>{
  const cv=await (await request('أنا في أولى، ينفع أقدم Computer Vision في Summer Training؟','',false)).json();
  assert.match(cv.answer,/الفرقة 1 مش ضمن/);
  assert.match(cv.answer,/Second and Third.Year Students/);
  assert.ok(cv.sources[0].url.endsWith('#track-9028'));
  assert.equal(cv.choices,undefined);
  const nlp=await (await request('Can I apply for Natural Language Processing in Summer Training as a second-year student?','',false)).json();
  assert.match(nlp.answer,/Year 2 appears/);
  assert.match(nlp.answer,/does not confirm admission/);
  assert.ok(nlp.sources[0].url.endsWith('#track-9029'));
  const ml=await (await request('أنا في سنة ١، ينفع أقدم Machine Learning في Summer Training؟','',false)).json();
  assert.match(ml.answer,/الفرقة 1 من الفرق المذكورة/);
  assert.ok(ml.sources[0].url.endsWith('#track-9027'));
});
test('missing study-year or age evidence never turns into confirmed eligibility',async()=>{
  const noYear=await (await request('Can I apply for I017 as a first-year student?','',false)).json();
  assert.match(noYear.answer,/is for graduates of Egyptian universities/);
  assert.ok(noYear.sources.some(s=>s.url.endsWith('#track-5517')));
  const age=await (await request('هل فيه شرط سن عشان أقدم I017؟','',false)).json();
  assert.match(age.answer,/ما بتذكرش حد سن صريح/);
  const noTrack=await (await request('أنا في أولى، ينفع أقدم في Summer Training؟','',false)).json();
  assert.match(noTrack.answer,/بيستهدف طلبة الفرق 1، 2، 3/);
  assert.match(noTrack.answer,/أنهي تراك/);
  assert.ok(noTrack.sources[0].url.endsWith('/summertraining/'));
});

test('a program-level graduate gate uses the published program page without asking for a track',async()=>{
  const hire=await (await request('انا في سنة تانية ممكن اقدم على hireready','',false)).json();
  assert.match(hire.answer,/HireReady مخصص لخريجي الجامعات المصرية.*5 سنوات/);
  assert.doesNotMatch(hire.answer,/أنهي تراك/);
  assert.ok(hire.sources[0].url.endsWith('/dey/HireReady.html'));
  const career=await (await request('Can I apply for Career Launch as a second-year student?','',false)).json();
  assert.match(career.answer,/is for graduates of Egyptian universities/);
  assert.ok(career.sources[0].url.endsWith('/dey/CareerLaunch.html'));
  assert.doesNotMatch(career.answer,/5 years/);
  const grad=await (await request('انا متخرج من ٦ سنين ينفع أقدم في HireReady؟','',false)).json();
  assert.match(grad.answer,/6 سنوات بيتجاوز الشرط/);
});
test('mixed audiences do not turn final years into an assumed exact year',async()=>{
  const b=await (await request('أنا في سنة تانية ينفع أقدم في Upskilling؟','',false)).json();
  assert.match(b.answer,/طلبة السنوات النهائية/);
  assert.match(b.answer,/ما نقدرش نأكد/);
  assert.ok(b.sources[0].url.endsWith('/dey/specialized_programs.html'));
});
