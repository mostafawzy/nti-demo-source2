import test from 'node:test';
import assert from 'node:assert/strict';
import {answerNavigation,selectedCourse,trackCitation} from '../src/chat/navigation.mjs';
import {askTeamRag} from '../src/chat/providers/team-rag.mjs';

const base='https://team-rag-review.nti-sci-eg.pages.dev';
const env={TEAM_RAG_MODE:'cloud-native'};
const routes={'/dey/cat4m.php':'/dey/cat4m.html'};
const call=(question,selection,browseTracks=false)=>askTeamRag(new Request(base+'/api/ask',{
  method:'POST',headers:{'Content-Type':'application/json',origin:base},
  body:JSON.stringify({question,selection,browseTracks})}),env,routes,()=>{throw Error('Network must not be needed for navigation')});

test('exact reported HireReady question returns the six categories and full catalog',async()=>{
  const r=await call('What tracks does HireReady offer?','browse',true);
  assert.equal(r.status,200);
  const b=await r.json();
  assert.match(b.answer,/26 tracks across 6 categories/);
  assert.equal(b.sources[0].url,'/dey/cat4m.php');
  assert.equal(b.choices.length,6);
  assert.ok(b.choices.some(x=>x.title==='Software Engineering (11)'));
});

test('Arabic listing and catalog category/track buttons work without Gemma',async()=>{
  const r=await call('ايه مسارات HireReady؟','browse',true);
  assert.equal(r.status,200);
  assert.match((await r.json()).answer,/26 مسار/);
  const c=await call('','dey-hireready/306',true);
  assert.equal(c.status,200);
  const {choices}=await c.json();
  assert.equal(choices.length,12);
  const agentic=choices.find(x=>x.title.endsWith('(I017)'));
  assert.ok(agentic);
  const t=await call('',agentic.id,true);
  assert.equal(t.status,200);
  const d=await t.json();
  assert.ok(d.sources[0].url.endsWith('#track-5517'));
  assert.match(d.answer,/I017/);
  assert.equal(selectedCourse('What does this track cover?',agentic.id,x=>x).track.code,'I017');
});

test('reported sign in/sign up question stays on the DEY demo pages',async()=>{
  const r=await call('How do I sign in or sign up?');
  assert.equal(r.status,200);
  const b=await r.json();
  assert.deepEqual(b.sources.map(s=>s.url),['/dey/signin.php','/dey/help.html']);
  assert.match(b.answer,/sign in or create an account/i);
  assert.doesNotMatch(b.answer,/\bDEY\b/i);
  assert.doesNotMatch(b.answer,/national ID|ERP|ETA/);
});

test('account routes remain separate and substantive questions still reach RAG',async()=>{
  const eta=await (await call('How can I sign up for Huawei ETA?')).json();
  assert.deepEqual(eta.sources.map(s=>s.url),['/eta/help.html']);
  const pcb=await (await call('How do I sign in for PCB?')).json();
  assert.deepEqual(pcb.sources.map(s=>s.url),['/pcbfab/signin.php']);
  assert.equal(answerNavigation('What does I017 cover?','',x=>x),null);
  assert.equal(answerNavigation('What is the duration of the HireReady tracks?','',x=>x),null);
  assert.equal((await call('What does I017 cover?')).status,503);
});

test('track sources use their own popup instead of a shared category page',()=>{
  const url='https://www.nti.sci.eg/dey/courses4m.php?catID=306';
  assert.equal(trackCitation({track_code:'I017',url})?.url,url+'#track-5517');
  assert.equal(trackCitation({track_code:'S014',url})?.url,url+'#track-5214');
  assert.equal(trackCitation({track_code:'I010',url}),null);
  assert.equal(trackCitation({track_code:'I017',url:url+'#track-5214'}),null);
  assert.equal(trackCitation({track_code:'I017',url:'https://www.nti.sci.eg/dey/pages/modules/5517.html'})?.url,url+'#track-5517');
});

test('typed HireReady catalog question uses a list and a link, not interactive choices',async()=>{
  const r=await call('What tracks does HireReady offer?');
  assert.equal(r.status,200);
  const b=await r.json();
  assert.match(b.answer,/26 tracks across 6 categories/);
  assert.match(b.answer,/Software Engineering/);
  assert.equal(b.sources[0].url,'/dey/cat4m.php');
  assert.equal(b.choices,undefined);
  assert.equal(b.selection,'');
});

test('typed AI courses lists 15 actual catalog tracks grouped across five programs',async()=>{
  const b=await (await call('كورسات ai')).json();
  for(const name of ['HireReady','Upskilling','Creativa','NTI–Huawei ETA','Summer Training',
    'Agentic AI Developer (I017)','Computer Vision and LLM Engineering (I020)','Natural Language Processing (NLP)']){
    assert.ok(b.answer.includes(name),name);
  }
  assert.match(b.answer,/مش معناه إن التقديم مفتوح/);
  assert.equal(b.choices,undefined);
  assert.equal(b.sources.length,15);
  assert.doesNotMatch(b.answer,/ديمو|demo/i);
  assert.deepEqual(b.trackList.groups.map(g=>g.tracks.length),[4,4,2,1,4]);
  assert.deepEqual(b.trackList.groups.flatMap(g=>g.tracks.map(t=>t.url)),b.sources.map(s=>s.url));
  assert.ok(b.sources.every(s=>/#track-\d+$/.test(s.url)));
  assert.ok(b.sources.some(s=>s.url.endsWith('/summertraining/modulesSumm.php?catID=506#track-9028')));
  assert.ok(b.sources.some(s=>s.url.endsWith('/dey/coursescr.php?catID=403#track-8102')));
});
test('an exact category title takes precedence over a colliding individual track title',async()=>{
  const b=await (await call('Cloud Computing')).json();
  assert.equal(b.trackList.groups.flatMap(g=>g.tracks).length,6);
  assert.deepEqual(b.trackList.groups.map(g=>g.name),['Upskilling','NTI–Huawei ETA','Summer Training']);
  assert.ok(b.answer.includes('Amazon Public Cloud Practitioner'));
  assert.ok(b.answer.includes('Cloud Essentials'));
  assert.ok(b.answer.includes('Cloud Computing'));
});
test('Generative AI resolves to the published AI catalog subject instead of one title match',async()=>{
  const b=await (await call('Generative AI')).json();
  assert.equal(b.trackList.groups.length,5);
  assert.equal(b.trackList.groups.flatMap(g=>g.tracks).length,15);
  assert.ok(b.sources.every(s=>/#track-\d+$/.test(s.url)));
  assert.ok(b.answer.includes('Agentic AI Developer'));
  assert.ok(b.answer.includes('Natural Language Processing'));
});
test('AI catalog scope respects a named program without adding other program links',async()=>{
  for(const q of ['كورسات الذكاء الاصطناعي في التدريب الصيفي','Which AI courses does Summer Training offer?']){
    const b=await (await call(q)).json();
    assert.match(b.answer,/Summer Training/);
    assert.doesNotMatch(b.answer,/HireReady|Upskilling/);
    assert.equal(b.sources.length,4);
    assert.ok(b.sources.every(s=>s.url.includes('/summertraining/')));
    assert.equal(b.choices,undefined);
  }
});
test('track questions about details are not treated as general AI catalog listings',()=>{
  assert.equal(answerNavigation('What does Agentic AI Developer cover?','',x=>x),null);
  assert.equal(answerNavigation('ايه شروط كورسات AI؟','',x=>x),null);
  assert.equal(answerNavigation('Can I apply for the AI courses now?','',x=>x),null);
});

test('same catalog route renders network and security listings with popup links',async()=>{
  for(const [q,expected] of [
    ['كورسات network',['CCNA v7','Core Data Network Infrastructure','Telecommunication Networks']],
    ['كورسات الشبكات',['CCNA v7','Network Infrastructure']],
    ['كورسات security',['Network Security','Fortinet Cybersecurity','Cybersecurity Operations']],
    ['دورات الأمن السيبراني',['Network Security','Blue Team Cyber Security']],
    ['كورسات graphic design',['Graphic Design']],
    ['كورسات linux',['Linux Administration','Linux Red hat Administration']],
    ['Automation courses',['NOC (Network Operations Center) Automation Engineer']]
  ]) {
    const b=await (await call(q)).json();
    for(const term of expected)assert.ok(b.answer.includes(term),q+': '+term);
    assert.doesNotMatch(b.answer,/البرنامج مفتوح|متاح للتقديم/);
    assert.equal(b.choices,undefined);
    assert.ok(b.sources.every(s=>/#track-\d+$/.test(s.url)));
    assert.deepEqual(b.trackList.groups.flatMap(g=>g.tracks.map(t=>t.url)),b.sources.map(s=>s.url));
  }
});
test('mixed categories do not leak unrelated courses and scope stays program-specific',async()=>{
  const b=await (await call('كورسات security في التدريب الصيفي')).json();
  assert.deepEqual(b.trackList.groups.map(x=>x.name),['Summer Training']);
  assert.deepEqual(b.trackList.groups[0].tracks.map(x=>x.title),['Network Security','Fortinet Cybersecurity']);
  assert.ok(b.sources.every(s=>s.url.includes('/summertraining/')));
  const net=await (await call('كورسات network')).json();
  assert.doesNotMatch(net.answer,/Python for Data Analysis|VMware vSphere/);
});
test('catalog never invents a link for unmatched names and leaves detail questions to their own path',async()=>{
  const missing=await (await call('كورسات Martian cooking')).json();
  assert.equal(missing.sources.length,0);
  assert.match(missing.answer,/ملقيتش/);
  assert.equal(answerNavigation('مدة كورس Network Security في Summer Training','',x=>x),null);
  assert.equal(answerNavigation('كورس pcb موجود في منح ايه','',x=>x),null);
});
test('uncoded course citations require exact title and category, or explicit known module',()=>{
  const url='https://www.nti.sci.eg/summertraining/modulesSumm.php?catID=501';
  assert.equal(trackCitation({title:'Network Security',url})?.url,url+'#track-9015');
  assert.equal(trackCitation({title:'Unrelated course',url}),null);
  assert.equal(trackCitation({title:'Overview',url:'https://www.nti.sci.eg/summertraining/modules/9015.html'})?.url,url+'#track-9015');
  assert.equal(trackCitation({title:'Network Security',url:url+'#track-7777'}),null);
});

test('short topic words use the same real catalog without calling a model',async()=>{
  for(const [q,term] of [['networks','CCNA v7'],['الشبكات','Network Infrastructure'],['security','Cybersecurity Operations']]){
    const b=await (await call(q)).json();
    assert.ok(b.answer.includes(term));
    assert.ok(b.sources.every(s=>/#track-\d+$/.test(s.url)));
  }
});
test('Gemma recognises a differently phrased listing but cannot supply track names or links',async()=>{
  const q='عايز أبدأ في حتة الشبكات، عندكم حاجة للتعلم؟';
  const req=()=>new Request(base+'/api/ask',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({question:q})});
  const AI={run(model,options){
    assert.match(model,/gemma/);
    assert.match(options.messages[0].content,/Classify/);
    assert.equal(options.messages[1].content,q);
    return {response:'{"intent":"catalog","subject":"networking","url":"https://wrong.example/"}'};
  }};
  const b=await (await askTeamRag(req(),{...env,AI},routes)).json();
  assert.match(b.answer,/CCNA/);
  assert.ok(b.sources.every(s=>/#track-\d+$/.test(s.url)&&!s.url.includes('wrong.example')));
  assert.equal((await askTeamRag(req(),{...env,AI:{run:()=>({response:'{"intent":"other","subject":""}'})}},routes)).status,503);
});

test('registration status questions cannot fall back to HireReady or claim live openings',async()=>{
  for(const q of ['ايه البرامج المفتوحة حاليا','ايه الكورسات المتاحة دلوقتي','Are any tracks open for registration?','Which programs are accepting applications?']){
    const b=await (await call(q)).json();
    assert.match(b.answer,/الكتالوج ما فيهوش أي مسار متأكد|does not confirm any open/);
    assert.match(b.answer,/HireReady.*26/);
    assert.match(b.answer,/Creativa.*20/);
    assert.ok(b.sources.length>1);
    assert.ok(b.sources.every(s=>s.url.startsWith('https://www.nti.sci.eg/')||s.url.startsWith('/')));
    assert.ok(b.sources.some(s=>s.url==='https://www.nti.sci.eg/summertraining/register.php'));
    assert.equal(b.choices,undefined);
  }
});
test('program-specific status stays scoped, with no false assumption that listings are open',async()=>{
  const status=await (await call('هل التدريب الصيفي مفتوح للتقديم دلوقتي؟')).json();
  assert.deepEqual(status.sources.map(x=>x.url),['https://www.nti.sci.eg/summertraining/register.php']);
  assert.match(status.answer,/Summer Training.*مش مؤكدة.*26/);
  const browse=await (await call('ايه البرامج')).json();
  assert.ok(browse.sources.length>1);
  assert.doesNotMatch(browse.answer,/التقديم مغلق/);
});

test('registration status reads actual flags for named programs and tracks',async()=>{
  const hire=await (await call('هل hireready مفتوح')).json();
  assert.match(hire.answer,/التقديم مغلق.*HireReady.*26/);
  assert.equal(hire.sources.length,1);
  const agentic=await (await call('هل I017 مفتوح؟')).json();
  assert.match(agentic.answer,/I017.*مغلق/);
  assert.ok(agentic.sources[0].url.endsWith('#track-5517'));
  const named=await (await call('هل Network Security في Summer Training مفتوح؟')).json();
  assert.match(named.answer,/Network Security.*مش مؤكدة/);
  assert.ok(named.sources[0].url.endsWith('#track-9015'));
  const up=await (await call('هل Network Security في Upskilling مفتوح؟')).json();
  assert.match(up.answer,/Network Security.*مغلق/);
  assert.ok(up.sources[0].url.endsWith('#track-2472'));
  const ambiguous=await (await call('هل Network Security مفتوح؟')).json();
  assert.match(ambiguous.answer,/تقصد أنهي برنامج/);
  assert.equal(ambiguous.sources.length,2);
});

test('account-specific questions do not guess why an applicant only sees some tracks',async()=>{
  for(const q of ['أنا في تانية، ليه Cloud Computing مش ظاهر لي في تقديم التدريب الصيفي؟',
    'قدمت في التدريب الصيفي وما وصلنيش أي إيميل للمقابلة. أعرف الحالة منين؟']){
    const b=await (await call(q)).json();
    assert.match(b.answer,/ما أقدرش أشوف حسابك|ما أقدرش.*حالة طلبك/);
    assert.equal(b.sources[0].url,'https://www.nti.sci.eg/summertraining/help.html');
    assert.doesNotMatch(b.answer,/انت مش مؤهل|الفرقة 2 مش ضمن/);
  }
});
test('duration phrasing is not routed to a subject catalog',()=>{
  assert.equal(answerNavigation('تدريب Huawei ETA مدته قد إيه؟','',x=>x),null);
});
