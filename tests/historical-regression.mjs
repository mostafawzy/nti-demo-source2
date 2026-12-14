import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {reliabilityAsk} from '../src/chat/reliability/worker.mjs';
import {selectEvidence,packEvidence,programOverviewHits,rankCatalogEvidence} from '../src/chat/reliability/evidence.mjs';
import {catalogProgramIds} from '../src/chat/catalog-search.mjs';
import {entity,tracks} from '../src/chat/semantic/entities.mjs';
import {corpus} from '../src/chat/baseline/cloudflare.mjs';
import {Retriever} from '../src/chat/baseline/retrieval.mjs';
import {routes as siteRoutes} from '../src/site.mjs';

const dataset=JSON.parse(readFileSync(new URL('./fixtures/historical-questions.json',import.meta.url),'utf8'));
assert.equal(dataset.length,91);
assert.equal(new Set(dataset.map(x=>x.question)).size,91);
const raw=gunzipSync(readFileSync(new URL('../integration/seed/corpus.json.gz',import.meta.url))).toString('utf8');
const locationChunks=JSON.parse(readFileSync(new URL('./fixtures/location-chunks.json',import.meta.url),'utf8'));
const baseCorpus=await corpus({get:async()=>raw});
const payloads=[...baseCorpus.payloads,...locationChunks.map(row=>({...row,url:row.url,source_url:row.url,kind:'page'}))];
const retrieval=new Retriever({payloads});
const env={AI:{run(){}},NTI_INDEX:{query(){}},NTI_CORPUS:{get:async()=>raw}};
const host='https://www.nti.sci.eg';
const planFor={
 vendor:'search_catalog', funding:'get_funding', fees_summer:'get_funding', fees_diploma:'get_funding', accounts:'account_links',
 status:'get_registration_status',status_hire:'get_registration_status',status_summer:'get_registration_status',
 network_status:'get_registration_status',network_follow:'get_registration_status',schedule:'get_registration_status',cadence:'get_registration_status',
 students:'get_eligibility',eligibility:'get_eligibility',policy:'get_eligibility',inadmission:'get_eligibility',
 location:'find_location', offscope:'out_of_scope',social:'social',farewell:'social',clarify:'clarify',apply:'get_application_steps',
 programs:'list_programs',summer:'list_program_tracks',all_hire:'list_program_tracks',duration_follow:'get_track_details',
 browse_content:'get_track_details',prereq:'get_track_details',prereq_missing:'get_track_details',
 catalog:'search_catalog',ai:'search_catalog',ai_scope:'search_catalog',devops:'search_catalog',keyboard:'search_catalog',
 pcb_course:'find_official_service',
};
const topicFor=q=>/security/i.test(q)?'security':/network/i.test(q)?'network':/devops/i.test(q)?'devops':/machine learning/i.test(q)?'machine learning':
 /graphic design/i.test(q)?'graphic design':/cloud/i.test(q)?'cloud':/agentic/i.test(q)?'agentic AI':/business/i.test(q)?'AI in business':/ai|ذكاء/i.test(q)?'AI':q;
const sourceQueries={pcb:'PCB fabrication printed circuit board design manufacturing',services:'Egypt NTI technical services companies industry consultation testing laboratories'};
const dataops=tracks.find(t=>t.code==='I016'),agentic=tracks.find(t=>t.code==='I017');
const network=tracks.filter(t=>t.title==='Network Security').map(t=>t.id);
const direct=(condition,msg)=>assert.ok(condition,msg);

async function execute(c,prior=null){
 const {question:q,kind}=c;
 const search=(q,o={})=>retrieval.retrieve(q,{top_k:10,auto_filters:false,...o,mode:'sparse'});
 if(kind==='comparative'){
   const ids=catalogProgramIds(q), targets=ids.map(entity).filter(Boolean);
   const rows=targets.flatMap(p=>selectEvidence(programOverviewHits(payloads,p),[p]));
   const cards=packEvidence(rows,{query:'program purpose duration audience delivery',tool:'compare_tracks',targets});
   assert.equal(ids.length,2);
   direct(ids.every(id=>cards.some(c=>c.programId===id)),'both official program scopes must have evidence');
   return null;
 }
 if(sourceQueries[kind]){
   const urls=(await search(sourceQueries[kind])).hits.map(h=>h.url);
   if(kind==='pcb')direct(urls.some(x=>x.endsWith('/pcbfab/')),'official fabrication evidence');
   else direct(urls.some(x=>x.includes('consultation'))&&urls.some(x=>x.includes('labs')),'consultancy and technical lab evidence');
   return null;
 }
 if(kind==='career'){
   const query=/data engineer/i.test(q)?'data engineer data pipelines ETL data warehouses':/cloud computing/i.test(q)?'cloud computing AWS virtualization':'data analysis Python Power BI statistics';
   direct(rankCatalogEvidence((await search(query,{top_k:16})).hits,query,[]).length,'technical track candidates in corpus, not a personal recommendation');
   return null;
 }
 const tool=planFor[kind]??'search_knowledge';
 let state=prior;
 if(kind==='network_follow')state={ids:network,choices:network,pending:'get_registration_status',turns:[{user:'هل Network Security مفتوح؟',assistant:'تقصد أنهي برنامج؟'}]};
 if(kind==='duration_follow'&&!state)state={ids:[agentic.id],turns:[{user:'I017 prerequisites',assistant:'No prerequisites are listed.'}]};
 const body={question:q,...(state?{state}:{})};
 if(kind.startsWith('browse_'))Object.assign(body,{selection:dataops.id,browseTracks:true,
   control:kind==='browse_req'?'track_requirements':kind==='browse_back'?'browse':undefined,
   ...(kind==='browse_content'?{question:'What does this track cover?'}:{})});
 const timing=[];
 const response=await reliabilityAsk(new Request(host+'/api/ask',{method:'POST',body:JSON.stringify(body)}),env,{},
   {log:x=>timing.push(x),getRetriever:async()=>({payloads,retrieve:search}),model:async(ai,m,msg)=>{
     if(msg[0].content.includes('retrieval planner'))return {payload:{topicChange:!kind.endsWith('_follow'),actions:[{
       tool,ids:catalogProgramIds(q),query:kind==='location'?'Monufia branch address':kind==='pcb_course'?'PCB fabrication':q,
       ...(['search_catalog','list_program_tracks','find_official_service'].includes(tool)?{topic:topicFor(q)}:{}),
       ...(kind==='students'?{audience:'students'}:{}),...(kind.endsWith('_follow')?{followUp:true}:{})
     }]}};
     if(kind==='prereq'||kind==='browse_content'){
       const cards=JSON.parse(msg[1].content).sources??[];
       const card=kind==='browse_content'?cards.find(x=>x.text.includes('Python for Data Engineering')):cards[0];
       if(card)return {payload:{claims:[[card.id,kind==='browse_content'?'Modules include Python for Data Engineering and SQL.':'Prerequisites include CCNA, Linux fundamentals, and cloud concepts.']]}};
     }
     if(kind==='location'){
       const card=(JSON.parse(msg[1].content).sources??[])[0];
       if(card)return {payload:{claims:[[card.id,card.text]]}};
     }
     if(msg[0].content.startsWith('You audit'))return {payload:{supported:[1]}};
     return {payload:{claims:[]}};
   }});
 const r=await response.json(),a=r.answer??'',links=(r.sources??[]).map(s=>s.url),groups=r.trackList?.groups??[];
 assert.equal(response.status,200,JSON.stringify(r));
 direct(links.every(x=>new URL(x,'https://www.nti.sci.eg').hostname==='www.nti.sci.eg'),'only official links');
 if(['vendor','catalog','ai','ai_scope','devops','keyboard','summer','all_hire'].includes(kind)){
   const expected=kind==='vendor'?['Cisco','Huawei']:kind==='ai_scope'||kind==='all_hire'?['HireReady']:kind==='devops'?['HireReady','Career Launch']:[];
   direct(groups.length&&expected.every(n=>groups.some(g=>g.name.includes(n))), 'catalog groups');
   direct(groups.every(g=>g.tracks.every(t=>t.url.includes('#track-'))),'track popups');
   if(kind==='all_hire'||kind==='summer')assert.equal(groups[0].tracks.length,26);
   if(kind==='ai_scope'){assert.equal(groups.length,1);assert.equal(groups[0].tracks.length,4);}
   if(kind==='keyboard')assert.equal(timing[0].calls.understanding,0);
 }else if(['funding','fees_summer','fees_diploma'].includes(kind))direct(!r.refused&&(kind==='fees_summer'?links.some(x=>x.includes('summertraining')):kind==='fees_diploma'?links.some(x=>x.includes('/dip')):links.length>=3),'scoped funding');
 else if(['status','schedule','cadence','status_hire','status_summer','network_follow'].includes(kind)){assert.equal(r.disposition,'status_unconfirmed');direct(links.length,'official status link');}
 else if(kind==='network_status')assert.equal(r.choices?.length,2);
 else if(kind==='eligibility')assert.equal(r.disposition,'clarification_required');
 else if(kind==='policy'){assert.doesNotMatch(a,/معفي|معفى|يحق لك/u);direct(links.some(x=>x.includes('HireReady')),'policy source');}
 else if(kind==='students'){direct(links.some(x=>x.includes('summertraining')),'student program coverage');direct(!links.some(x=>x.includes('HireReady')),'no graduate-only program for students');}
 else if(kind==='inadmission'){assert.match(a,/الخريج/u);assert.match(a,/مش متحقق/u);}
 else if(kind==='location'){assert.match(a,/شبين الكوم/u);direct(links.some(x=>x.includes('contact_us')),'location source');}
 else if(kind==='programs')assert.equal(r.choices?.length,7);
 else if(kind==='apply')direct(r.choices?.length&&links.length,'application directory');
 else if(kind==='accounts')direct(links.some(x=>/help|signin|register/i.test(x)),'account link');
 else if(['social','offscope','farewell'].includes(kind)){direct(['social','out_of_scope'].includes(r.disposition),'courtesy or scope');assert.deepEqual(links,[]);}
 else if(kind==='clarify'){assert.equal(r.disposition,'clarification_required');assert.deepEqual(links,[]);}
 else if(kind==='prereq_missing'){assert.match(a,/No technical prerequisites are listed/);assert.match(a,/Communications and Electronics Department/);direct(links.some(x=>x.includes('#track-5517')),'Agentic AI popup');}
 else if(kind==='prereq'){assert.match(a,/CCNA/);assert.match(a,/Linux/);direct(links.some(x=>x.includes('#track-5301')),'Cloud DevOps popup');}
 else if(kind==='duration_follow'){assert.match(a,/294/);assert.match(a,/126/);direct(links.some(x=>x.includes('#track-5517')),'follow-up scoped to I017');}
 else if(kind==='browse_req')direct(!r.refused&&links.length,'track requirements via chosen track');
 else if(kind==='browse_back')direct(Array.isArray(r.choices),'browse choices');
 else if(kind==='browse_content'){assert.match(a,/Python for Data Engineering/);assert.equal(timing[0].calls.understanding,0);direct(links.some(x=>x.includes('#track-5523')),'I016 popup');}
 else if(kind==='pcb_course'){assert.equal(r.disposition,'partially_supported');assert.match(a,/ما لقيتش.*دليل رسمي/);direct(links.some(x=>x.endsWith('/pcbfab/')),'related lab link only');assert.doesNotMatch(a,/يوجد برنامج خاص|منحة متاحة/u);}
 else assert.fail('Unhandled historical case '+kind);
 return r.state??null;
}

for(const c of dataset)test('historic '+c.id+' '+c.question,{skip:c.kind.startsWith('advisor')?'personalized advisor deferred':false},()=>execute(c));
test('original 18 preserve turn order and skip deferred advisor requests',async t=>{
 let state=null;
 for(const c of dataset.slice(0,18)){
   if(c.kind.startsWith('advisor'))continue;
   await t.test(c.id+' '+c.kind,async()=>{state=(await execute(c,state))??null;});
 }
});
