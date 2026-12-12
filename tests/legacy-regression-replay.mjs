import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {baselineAsk} from '../src/chat/baseline/cloudflare.mjs';
import catalog from '../src/catalog.json' with {type:'json'};

const endpoint='https://rag-confidence-experiment.nti-demo-source2.pages.dev/api/ask';
const url='https://www.nti.sci.eg/dey/HireReady.html';
const fixture={chunk_id:'example',score:0.028,url,title:'Example NTI catalog evidence',text:'Program catalog evidence.'};
const tracks=Object.entries(catalog).flatMap(([p,v])=>Object.entries(v.categories).flatMap(([c,w])=>Object.entries(w.tracks).map(([id,t])=>({id:[p,c,id].join('/'),...t}))));
const routes={'/pcbfab/':'/pcbfab/index.html'};
const results=[];
const route=(name,args={})=>'ROUTE '+JSON.stringify({name,args});
const site=await import('../src/site.mjs');
Object.assign(routes,site.routes);
const log=console.info;
console.info=()=>{};
async function call(body,{raw='NO_ANSWER',hits=[fixture]}={}){
  let gemma=0, retrieve=0, query='';
  const env={AI:{run:async()=>{gemma++;return {response:raw};}},NTI_INDEX:{query(){}},NTI_CORPUS:{get(){}}};
  const r=await baselineAsk(new Request(endpoint,{method:'POST',body:JSON.stringify(body)}),env,routes,{
    getRetriever:()=>({retrieve:async q=>{query=q;retrieve++;return {query:{dense_query:q,sparse_query:q},hits};}})
  });
  return {status:r.status,data:await r.json(),gemma,retrieve,query};
}
async function check(name,mode,fn){try{await fn();results.push({name,mode,pass:true});}catch(e){results.push({name,mode,pass:false,reason:e.message.split('\n')[0]});}}
const verify=(value,message)=>assert.ok(value,message);
const archived=JSON.parse(await readFile(new URL('../integration/confidence-experiment/live-traces.json',import.meta.url),'utf-8'));
const replays=archived.caseResults.map(x=>({question:x.question,hits:x.hybrid.hits,model:x.E02.rawModelOutput}));
for(const r of replays)await check(r.question,'archived replay',async()=>{
  const {data}=await call({question:r.question},{raw:r.model,hits:r.hits});
  verify(!data.refused,'Recorded answer refused.');
  const signature=/pcb/i.test(r.question)?/PCB/i:/devops/i.test(r.question)?/DevOps Engineer/i:/DataOps Engineering/i;
  verify(signature.test(data.answer),'Expected subject absent.');
  verify(data.sources.length>0,'Expected at least one source.');
  verify(!/\[\p{Nd}+\]/u.test(data.answer),'Simple numeric citations still rendered.');
});
await check('Network Security context → أهلا','actual application logic, no inference',async()=>{
  const t=tracks.find(x=>x.title==='Network Security');
  const {data,gemma,retrieve}=await call({question:'أهلا',selection:t.id,recentUserTurns:['هل network security مفتوح؟']});
  verify(!gemma&&!retrieve&&data.historyBoundary&&data.selection===''&& !/Network Security/i.test(data.answer),'Previous track leaked into the greeting.');
});
await check('Browse → Summer Training → Digital Arts → Graphic Design','actual catalog logic, no inference',async()=>{
  const {data,gemma}=await call({question:'Browse programs and tracks',control:'browse',browseTracks:true,selection:'browse'});
  verify(!gemma&&data.choices.length===7,'Browse should return the seven structured choices.');
  const p=await call({question:'',browseTracks:true,selection:'nti-summer-training'});
  const c=await call({question:'',browseTracks:true,selection:p.data.choices.find(x=>/Digital Arts/i.test(x.title)).id});
  const t=await call({question:'',browseTracks:true,selection:c.data.choices.find(x=>/Graphic Design/i.test(x.title)).id});
  verify(t.data.sources[0].url.includes('/summertraining/') && /#track-\d+$/u.test(t.data.sources[0].url),'Wrong program or missing popup.');
  verify(t.data.choices.some(x=>/Entry requirements/i.test(x.title)),'Missing track details controls.');
});
await check('أين يقع مقر كرياتيفا المنوفية مع سياق تراك سابق؟','mock generation, actual API contract',async()=>{
  const {data,query}=await call({question:'أين يقع مقر كرياتيفا المنوفية؟',selection:tracks[0].id},{raw:'مقر المنوفية في شبين الكوم [1].',hits:[{...fixture,url:'https://www.nti.sci.eg/contact_us.html'}]});
  verify(!data.choices?.length && !query.includes('Selected track:'),'Typed question inherited the browse path or controls.');
});
await check('Graphic Design → Entry requirements scoped to Summer Training','actual retrieval-input contract',async()=>{
  const t=tracks.find(x=>x.id.startsWith('nti-summer-training/')&&/Graphic Design/i.test(x.title));
  const {query}=await call({question:'What are the entry requirements?',selection:t.id,browseTracks:true});
  verify(query.includes(t.title)&&query.includes(catalog['nti-summer-training'].title),'Selected track and program are not passed to retrieval.');
});
await check('صباح الخير عايز اعرف تراكات ال devops','replay reported model routing decision',async()=>{
  const {data}=await call({question:'صباح الخير عايز اعرف تراكات ال devops'},{raw:'SOCIAL'});
  verify(/DevOps/i.test(data.answer)||data.trackList,'A greeting-only model decision swallowed the substantive request.');
});
await check('هل Network Security مفتوح؟','structured routing contract; no fresh inference',async()=>{
  const {data}=await call({question:'هل Network Security مفتوح؟'},{raw:route('registration_status')});
  verify(data.choices?.some(x=>/Upskilling/i.test(x.title))&&data.choices?.some(x=>/Summer Training/i.test(x.title)),'Missing disambiguation between Upskilling and Summer Training.');
  const choice=data.choices.find(x=>/Upskilling/i.test(x.title));
  const detail=await call({question:choice.question,selection:choice.id,control:choice.control});
  verify(!detail.gemma&&detail.data.selection===choice.id&&/الحالة الحالية مش مؤكدة/.test(detail.data.answer),'Choice did not resume registration lookup or overstated snapshot freshness.');
});
await check('How do I sign in or sign up? / عايز اعمل حساب','structured account-link contract; no fresh inference',async()=>{
  const a=await call({question:'How do I sign in or sign up?',control:'account_links'});
  const b=await call({question:'عايز اعمل حساب'},{raw:route('portal_links',{actions:['create_account']}),hits:[]});
  verify(!a.gemma,'Explicit account shortcut burned model quota.');
  verify(a.data.sources.some(x=>x.url.endsWith('/dey/signin.php'))&&b.data.sources.every(x=>x.url.endsWith('/dey/help.html')),'Expected site-level account links.');
  verify(a.data.sources?.length===2&&b.data.sources?.length===1&& !a.data.refused&&!b.data.refused,'No independent account route returning the requested site-level action links.');
});
await check('تراكات AI / كورسات network / كورسات security','structured catalog-search contract; no fresh inference',async()=>{
  const subjects=[['تراكات ال ai','artificial intelligence'],['كورسات network','networking'],['كورسات security','cybersecurity'],['تراكات cloud','cloud']];
  const answers=await Promise.all(subjects.map(([question,topic])=>call({question},{raw:route('catalog_search',{topic}),hits:[]})));
  verify(answers.every(x=>x.data.trackList?.groups?.length&&x.gemma===0),'No verified catalog-backed lists across the subjects.');
  const ai=answers[0].data.trackList.groups.flatMap(g=>g.tracks);
  verify(ai.length>=10&&!ai.some(t=>/Embedded C|AVR|Internet of Things/i.test(t.title)),'AI list missed subjects or included unrelated tracks.');
  verify(answers.every(x=>x.data.trackList.groups.flatMap(g=>g.tracks).every(t=>/#track-\d+$/.test(t.url))),'Expected popup hashes.');
});
await check('combined citations [1, 3] user-reported','model output replay, actual validator',async()=>{
  const {data}=await call({question:'How to apply?'},{raw:'Sources confirm the details [1, 3].',hits:[fixture,{...fixture,url:'https://www.nti.sci.eg/dey/creativa.html'},{...fixture,url:'https://www.nti.sci.eg/summertraining/'}]});
  verify(!data.refused && data.citations.length===2 && !/\[\d/.test(data.answer),'Combined references are not parsed as two valid citations.');
});
await check('Grouped citations: ignore invalid and untrusted references','validator',async()=>{
  const {data}=await call({question:'عمل دائرة pcb'},{raw:'PCB is offered [1, ٢, 9].',hits:[{...fixture,url:'https://www.nti.sci.eg/pcbfab/'},{...fixture,url:'https://example.org/'}]});
  verify(data.citations.length===1&&data.citations[0].url.endsWith('/pcbfab/')&&data.answer==='PCB is offered.','Invalid citations survived or valid citation was lost.');
});
await check('No guessed portal or catalog entity','validated model routes',async()=>{
  const reject=await call({question:'How do I sign in?'},{raw:route('portal_links',{actions:['sign_in'],portal_id:'pcb'})});
  verify(!reject.gemma&&reject.data.sources.length===1&&reject.data.sources[0].url.endsWith('/dey/signin.php'),'An unapproved portal override passed validation.');
});
await check('Morning greeting with no separator space','actual application logic and routing',async()=>{
  const {data,query}=await call({question:'صباح الخير،عايز اعرف تراكات ال devops'},{raw:route('catalog_search',{topic:'devops'})});
  verify(query.length===0&&data.trackList.groups.length>=2&&data.trackList.intro.includes('أهلاً بيك'),'Greeting prefixed to content hid the request.');
});
console.info=log;
console.log(JSON.stringify(results,null,2));
console.log('PASS '+results.filter(x=>x.pass).length+' / '+results.length);
if(results.some(x=>!x.pass))process.exitCode=1;
