import test from 'node:test';
import assert from 'node:assert/strict';
import {runAgent} from '../src/chat/agentic/agent-loop.mjs';


test('agent loop validates tool names and arguments through the registry before execution',async()=>{
  const executed=[];
  const registry={
    tools:[{type:'function',function:{name:'search_knowledge'}}],
    has:name=>name==='search_knowledge',
    validate:(name,args)=>{
      if(name!=='search_knowledge'||typeof args.query!=='string'||!args.query.trim()||Object.keys(args).some(k=>k!=='query'))
        throw Object.assign(new Error('Invalid registered tool call'),{code:'INVALID_TOOL_ARGUMENTS'});
    },
    execute:async(name,args)=>{executed.push({name,args});return {type:'knowledge'};}
  };
  const result=await runAgent({
    request:'What does NTI offer?',
    registry,
    decide:async state=>{
      assert.equal(state.tools[0].function.name,'search_knowledge');
      return {action:'tools',calls:[
      {name:'search_knowledge',arguments:{query:'NTI programmes'}},
      {name:'unregistered_tool',arguments:{}},
      {name:'search_knowledge',arguments:{query:'',extra:true}}
    ]};
    },
    maxSteps:1
  });
  assert.equal(result.status,'step_budget_exhausted');
  assert.equal(result.toolCalls,1);
  assert.equal(executed.length,1);
  assert.equal(result.observations.filter(x=>x.type==='tool_validation_error').length,2);
});

test('agent loop fails closed when every proposed tool is rejected by the registry',async()=>{
  const result=await runAgent({
    request:'Find NTI locations',
    registry:{has:()=>false,validate:()=>{},execute:async()=>{throw new Error('must not execute');}},
    decide:async()=>({action:'tools',calls:[{name:'unsafe',arguments:{}}]}),
    maxSteps:2
  });
  assert.equal(result.status,'tool_validation_failed');
  assert.equal(result.toolCalls,0);
});

test('agent can inspect retrieval and call another tool in a later iteration', async () => {
  const decisions = [];
  const calls = [];
  const result = await runAgent({
    request: 'Compare two NTI programmes and their eligibility',
    decide: async state => {
      decisions.push(state.observations.length);
      if (decisions.length === 1) return {action:'tools',calls:[{name:'search_programs',arguments:{query:'HireReady and Summer Training'}}]};
      if (decisions.length === 2) return {action:'tools',calls:[
        {name:'search_knowledge',arguments:{query:'HireReady eligibility'}},
        {name:'search_knowledge',arguments:{query:'Summer Training eligibility'}}
      ]};
      return {action:'final',answer:'Evidence gathered'};
    },
    execute: async (name,args) => { calls.push({name,args}); return {items:[name]}; }
  });
  assert.equal(result.status,'final');
  assert.equal(result.answer,'Evidence gathered');
  assert.deepEqual(decisions,[0,1,3]);
  assert.equal(calls.length,3);
});

test('independent tools execute in parallel and failures do not erase successful observations', async () => {
  let active = 0;
  let peak = 0;
  const result = await runAgent({
    request:'Find locations and contacts',
    decide:async()=>({action:'tools',calls:[
      {name:'search_locations',arguments:{}},{name:'search_contacts',arguments:{}}
    ]}),
    execute:async name=>{
      active++; peak=Math.max(peak,active);
      await new Promise(resolve=>setTimeout(resolve,5));
      active--;
      if(name==='search_contacts')throw Object.assign(new Error('offline'),{code:'UPSTREAM_OFFLINE'});
      return {locations:[]};
    },
    maxSteps:1
  });
  assert.equal(peak,2);
  assert.equal(result.observations.filter(x=>x.type==='tool_result').length,1);
  assert.equal(result.observations.find(x=>x.type==='tool_error').code,'UPSTREAM_OFFLINE');
});

test('duplicate calls are suppressed and the loop is bounded', async () => {
  let runs=0;
  const result=await runAgent({
    request:'Find NTI details',
    decide:async()=>({action:'tools',calls:[{name:'search_knowledge',arguments:{query:'NTI'}}]}),
    execute:async()=>{runs++;return {ok:true};},
    maxSteps:4
  });
  assert.equal(runs,1);
  assert.equal(result.status,'no_new_tool_calls');
});

test('invalid decisions fail closed and final decisions return the answer', async () => {
  const invalid=await runAgent({request:'x',decide:async()=>({action:'tool',calls:[]}),execute:async()=>{}});
  assert.equal(invalid.status,'invalid_decision');
  const final=await runAgent({request:'x',decide:async()=>({action:'final',answer:'ok'}),execute:async()=>{}});
  assert.equal(final.status,'final');
  assert.equal(final.answer,'ok');
});

test('step budget prevents unbounded model/tool loops', async () => {
  let queryNumber=0;
  const result=await runAgent({
    request:'x',
    decide:async()=>({action:'tools',calls:[{name:'lookup',arguments:{q:String(queryNumber++)}}]}),
    execute:async()=>({ok:true}),
    maxSteps:2
  });
  assert.equal(result.status,'step_budget_exhausted');
  assert.equal(result.toolCalls,2);
});
