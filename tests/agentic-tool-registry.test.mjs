import test from 'node:test';
import assert from 'node:assert/strict';
import {createAgentToolRegistry} from '../src/chat/agentic/tool-registry.mjs';

const resolve=path=>'https://www.nti.sci.eg'+path;
const registry=(overrides={})=>createAgentToolRegistry({
  resolve,
  retrieve:async(query,program)=>[{title:'Official source',text:'Evidence for: '+query,source:{url:resolve('/dey/HireReady.html')}}],
  ...overrides
});

test('registry exposes an explicit allow-list and rejects unknown tools',()=>{
  const tools=registry();
  assert.equal(tools.has('search_knowledge'),true);
  assert.equal(tools.has('search_locations'),true);
  assert.equal(tools.has('run_shell'),false);
  assert.throws(()=>tools.validate('run_shell',{}),{code:'UNKNOWN_TOOL'});
});

test('registry validates arguments before calling any adapter',async()=>{
  let calls=0;
  const tools=registry({retrieve:async()=>{calls++;return []}});
  await assert.rejects(()=>tools.execute('search_knowledge',{query:''}),{code:'INVALID_TOOL_ARGUMENTS'});
  await assert.rejects(()=>tools.execute('search_knowledge',{query:'NTI',unexpected:true}),{code:'INVALID_TOOL_ARGUMENTS'});
  assert.equal(calls,0);
});

test('knowledge, policy, procedure and website tools share the existing broad retrieval adapter',async()=>{
  const queries=[];
  const tools=registry({retrieve:async query=>{queries.push(query);return [{title:'Source',text:'Verified text',source:{url:resolve('/contact_us.html')}}]}});
  for(const name of ['search_knowledge','search_website','search_policies','search_procedures']){
    const result=await tools.execute(name,{query:'What is the NTI application process?'});
    assert.equal(result.type,'knowledge');
    assert.match(result.evidence[0].text,/Verified text/);
  }
  assert.deepEqual(queries,['What is the NTI application process?']);
});


test('rewritten agent queries cannot suppress original-query broad retrieval',async()=>{
  const calls=[];
  const tools=registry({
    originalQuery:'What are the eligibility requirements for HireReady?',
    retrieve:async(query,program)=>{
      calls.push({query,program:program?.id??null});
      return [{id:query,title:'Source',text:query,source:{url:resolve('/dey/HireReady.html')}}];
    }
  });
  const first=await tools.execute('search_policies',{query:'HireReady applicant eligibility'});
  const second=await tools.execute('search_website',{query:'HireReady programme entry criteria'});
  assert.equal(first.type,'knowledge');
  assert.equal(second.type,'knowledge');
  assert.deepEqual(calls.map(x=>x.query).sort(),[
    'HireReady applicant eligibility',
    'HireReady programme entry criteria',
    'What are the eligibility requirements for HireReady?'
  ].sort());
  assert.equal(first.evidence.length,2);
  assert.equal(second.evidence.length,2);
});

test('parent-program queries preserve a narrower subject instead of expanding to every child track',async()=>{
  const tools=registry({originalQuery:'AI tracks in HireReady'});
  const result=await tools.execute('search_catalog',{topic:'HireReady'});
  assert.equal(result.type,'catalog_search');
  assert.ok(result.facts.length>0);
  assert.ok(result.facts.length<26);
  assert.ok(result.facts.every(item=>item.id.startsWith('dey-hireready/')));
});
test('catalog queries resolve provider-level course intent and avoid arbitrary child tracks for bare names',async()=>{
  const courseTools=registry({originalQuery:'ورسات هواوي'});
  const courses=await courseTools.execute('search_catalog',{topic:'Huawei'});
  assert.equal(courses.type,'catalog_search');
  assert.equal(courses.facts.length,6);
  assert.ok(courses.facts.some(item=>item.title==='Artificial Intelligence (AI)'));
  assert.ok(courses.facts.some(item=>item.title==='Cloud Computing'));

  const bareTools=registry({originalQuery:'Huawei'});
  const parent=await bareTools.execute('search_catalog',{topic:'Huawei'});
  assert.equal(parent.type,'browse');
  assert.ok(parent.choices.length>0);
  assert.equal(parent.facts.some(item=>/Huawei Big Data Associate|Huawei Enterprise Datacom Technologies/.test(item.title)),false);
});
test('catalog, eligibility, registration and portal tools adapt to existing semantic executor',async()=>{
  const tools=registry();
  const browse=await tools.execute('search_catalog',{topic:'artificial intelligence'});
  assert.equal(browse.type,'catalog_search');
  const registration=await tools.execute('get_registration_observations',{});
  assert.equal(registration.type,'registration');
  const portal=await tools.execute('get_portal_links',{actions:['sign_in']});
  assert.equal(portal.type,'portal_links');
});

test('location scope argument is schema-validated and original wording protects explicit main-premises scope',async()=>{
 const tools=registry({originalQuery:'مقرات المعهد الرئيسية'});
 const result=await tools.execute('search_locations',{query:'مقرات المعهد الرئيسية',scope:'all_locations'});
 assert.equal(result.type,'locations');
 assert.equal(result.completeness.returned,3);
 assert.doesNotMatch(result.answer,/Creativa|NTI Giza/u);
 await assert.rejects(()=>tools.execute('search_locations',{query:'NTI locations',scope:'everything'}),{code:'INVALID_TOOL_ARGUMENTS'});
});
test('location tool combines the verified directory with original-query knowledge retrieval',async()=>{
  const retrievedQueries=[];
  const tools=registry({retrieve:async query=>{
    retrievedQueries.push(query);
    return [{id:'location-chunk-1',title:'Creativa source',text:'Additional published hub details',source:{url:resolve('/contact_us.html')}}];
  }});
  const result=await tools.execute('search_locations',{query:'How many Creativa hubs are listed?'});
  assert.equal(result.type,'locations');
  assert.match(result.answer,/Creativa hubs/i);
  assert.equal(result.sources.length,1);
  assert.equal(result.completeness.complete,false);
  assert.ok(result.data_version);
  assert.ok(retrievedQueries.includes('How many Creativa hubs are listed?'));
  assert.ok(result.evidence.some(item=>item.id==='location-chunk-1'));
  assert.ok(result.evidence.some(item=>item.evidenceType==='structured_location_directory'));
});

test('explicit location scope is reported for evidence validation',async()=>{
 const tools=registry({originalQuery:'مقرات المعهد الرئيسية'});
 const result=await tools.execute('search_locations',{query:'مقرات المعهد الرئيسية',scope:'all_locations'});
 assert.equal(result.scope,'nti_premises');
 assert.equal(result.independent_retrieval.comparison.expected_scope,'nti_premises');
 assert.equal(result.independent_retrieval.comparison.actual_scope,'nti_premises');
 assert.equal(result.independent_retrieval.comparison.scope_mismatch,false);
});
test('wrong tool selection is cross-checked against an independent original-query chunk search',async()=>{
  const calls=[];
  const tools=registry({
    originalQuery:'إيه الفرق بين HireReady و Upskilling و Creativa؟',
    retrieve:async(query,program)=>{
      calls.push({query,program:program?.id??null});
      return [{id:'comparison-chunk',title:'Programme comparison',text:'HireReady and Upskilling and Creativa have different eligibility requirements and delivery modes.',source:{url:resolve('/dey/HireReady.html')}}];
    }
  });
  // Simulate a planner incorrectly selecting the location tool for a comparison.
  const result=await tools.execute('search_locations',{query:'إيه الفرق بين HireReady و Upskilling و Creativa؟'});
  assert.equal(result.type,'locations');
  assert.ok(result.independent_retrieval);
  assert.equal(result.independent_retrieval.query,'إيه الفرق بين HireReady و Upskilling و Creativa؟');
  assert.equal(result.independent_retrieval.evidence[0].id,'comparison-chunk');
  assert.equal(result.independent_retrieval.comparison.status,'possible_tool_misroute');
  assert.equal(result.independent_retrieval.comparison.expected_task,'comparison');
  assert.equal(result.independent_retrieval.comparison.selected_tool_family,'location');
  assert.ok(calls.some(call=>call.query==='إيه الفرق بين HireReady و Upskilling و Creativa؟'&&call.program===null));
});

test('tool output and independent chunks are both preserved for downstream evidence comparison',async()=>{
  const tools=registry({
    originalQuery:'What is the HireReady duration?',
    retrieve:async(query,program)=>[{id:'duration-chunk',title:'HireReady duration',text:'Each track has a duration of four months.',source:{url:resolve('/dey/HireReady.html')}}]
  });
  const result=await tools.execute('search_knowledge',{query:'HireReady duration'});
  assert.equal(result.type,'knowledge');
  assert.ok(result.evidence.length>0);
  assert.equal(result.independent_retrieval.evidence_count,1);
  assert.equal(result.independent_retrieval.evidence[0].id,'duration-chunk');
  assert.equal(result.independent_retrieval.comparison.requires_model_review,true);
});

test('programme comparison keeps broad original-query chunks unassigned and scoped chunks attributed',async()=>{
  const calls=[];
  const tools=registry({
    originalQuery:'Compare HireReady and Upskilling eligibility and duration',
    retrieve:async(query,program)=>{
      calls.push({query,program:program?.id??null});
      return [{id:program?'scoped-'+program.id:'broad-original',title:'Official comparison evidence',
        text:program?'Programme-specific published duration and eligibility.':'Shared programme comparison context.',
        source:{url:resolve('/dey/HireReady.html')}}];
    }
  });
  const result=await tools.execute('compare_programs',{
    program_ids:['dey-hireready','dey-upskilling-evening'],
    aspect:'overview',
    query:'Compare HireReady and Upskilling eligibility and duration'
  });
  assert.equal(result.type,'programme_comparison');
  assert.ok(result.evidence.some(item=>item.id==='broad-original'&&!item.comparisonProgram));
  assert.ok(result.evidence.some(item=>item.id==='scoped-dey-hireready'&&item.comparisonProgram==='dey-hireready'));
  assert.ok(result.evidence.some(item=>item.id==='scoped-dey-upskilling-evening'&&item.comparisonProgram==='dey-upskilling-evening'));
  assert.equal(calls.filter(call=>call.program===null).length,1);
  assert.equal(calls.filter(call=>call.program!==null).length,2);
});

test('each registry owns its own request state',async()=>{
  const firstState={question:'first request'};
  const secondState={question:'second request'};
  const first=registry({state:firstState});
  const second=registry({state:secondState});
  assert.notEqual(first,second);
});

test('original-query retrieval accepts the full supported user-message length',()=>{
  const tools=registry();
  assert.equal(tools.validate('search_knowledge',{query:'x'.repeat(500)}),true);
});
