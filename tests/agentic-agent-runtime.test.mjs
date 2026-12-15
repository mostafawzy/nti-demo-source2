import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentDecider, runAgenticResearch, FINAL_TOOL, GENERAL_TOOL } from '../src/chat/agentic/agent-runtime.mjs';

const tool = { type: 'function', function: { name: 'search_knowledge', description: 'Search', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false } } };

test('agent decider translates native Cloudflare tool calls into bounded tool decisions', async () => {
  let payload;
  const decider = createAgentDecider({
    model: '@cf/test/model',
    ai: { run: async (model, options) => {
      payload = { model, options };
      return { choices: [{ message: { tool_calls: [{ function: { name: 'search_knowledge', arguments: '{"query":"eligibility"}' } }] } }] };
    } }
  });
  const decision = await decider({ request: 'Who can apply?', context: {}, tools: [tool], observations: [], remaining: { steps: 4 }, step: 0 });
  assert.deepEqual(decision, { action: 'tools', calls: [{ name: 'search_knowledge', arguments: { query: 'eligibility' } }] });
  assert.equal(payload.model, '@cf/test/model');
  assert.equal(payload.options.tool_choice, 'auto');
  assert.equal(payload.options.parallel_tool_calls, true);
  assert.ok(payload.options.tools.some(item => item.function.name === 'finish_research'));
  assert.match(payload.options.messages[0].content,/Understand intent semantically/);
  assert.match(payload.options.messages[0].content,/Resolve elliptical follow-ups/);
  assert.match(payload.options.messages[0].content,/check whether the evidence covers every material part/);
  assert.equal(payload.options.messages[0].content.includes('queryFamily'),false);
  assert.equal(payload.options.messages[0].content.includes('task_mismatch'),false);
});

test('general explanations require an explicit NTI-training concept scope',()=>{
  const schema=GENERAL_TOOL.function.parameters;
  assert.deepEqual(schema.required,['topic','scope']);
  assert.deepEqual(schema.properties.scope.enum,['nti_training_concept']);
});
test('finish_research requires an explicit scope and disposition decision',async()=>{
  const schema=FINAL_TOOL.function.parameters;
  assert.deepEqual(schema.required,['disposition']);
  assert.deepEqual(schema.properties.disposition.enum,
    ['evidence_ready','out_of_scope','insufficient_nti_evidence','social','assistant_identity','document_download','clarification_required']);
  let options;
  const decider=createAgentDecider({model:'@cf/test/model',ai:{run:async(model,payload)=>{
    options=payload;
    return {choices:[{message:{tool_calls:[{function:{name:'finish_research',
      arguments:JSON.stringify({disposition:'out_of_scope'})}}]}}]};
  }}});
  const result=await decider({request:'How do I cook moussaka?',context:{},tools:[],observations:[],remaining:{steps:1},step:0});
  assert.deepEqual(result,{action:'final',answer:JSON.stringify({kind:'out_of_scope',clarification:''})});
  assert.match(options.messages[0].content,/Do not use lack of retrieved evidence by itself to label a question out of scope/);
  assert.match(options.messages[0].content,/recipes, cooking instructions/);
});
test('substantive turns perform original-query retrieval before the first agent decision', async () => {
  const order = [];
  const registry = {
    tools: [tool],
    has: name => name === 'search_knowledge',
    validate: () => true,
    execute: async (name, args) => {
      order.push('retrieve:' + args.query);
      return { type: 'knowledge', evidence: [{ id: 'chunk-1', title: 'Source', text: 'Original evidence', source: { url: 'https://www.nti.sci.eg/about' } }] };
    }
  };
  const result = await runAgenticResearch({
    request: 'What does NTI do?',
    registry,
    decide: async state => {
      order.push('decide:' + state.observations.length);
      return { action: 'final', answer: 'Research complete' };
    },
    generate: async input => {
      order.push('generate:' + input.evidence.length);
      return { status: 'answered', answer: 'Verified answer', sources: [input.evidence[0].source] };
    }
  });
  assert.deepEqual(order, ['retrieve:What does NTI do?', 'decide:1', 'generate:1']);
  assert.equal(result.answer, 'Verified answer');
  assert.equal(result.evidence.length, 1);
  assert.equal(result.partial, false);
  assert.equal(result.agent.toolCalls, 1);
});

test('dedicated original-query retrieval stays independent of specialist tool choice and does not consume tool budget',async()=>{
  let planned;
  const registry={tools:[tool],has:()=>true,validate:()=>true,
    retrieveOriginal:async query=>[{id:'broad-phone',title:'Contact page',text:'Phone numbers and office addresses are published here.',source:{url:'https://www.nti.sci.eg/contact_us.html'}}],
    execute:async(name,args)=>({evidence:[{id:'specialist-location',title:'Locations',text:'Office address only.',source:{url:'https://www.nti.sci.eg/contact_us.html'}}]})};
  const result=await runAgenticResearch({request:'Give me NTI addresses and phone numbers',registry,
    decide:async snapshot=>{if(snapshot.step===0)planned=snapshot.observations;return snapshot.step===0
      ?{action:'tools',calls:[{name:'search_knowledge',arguments:{query:'phone numbers and addresses'}}]}
      :{action:'final',answer:'complete'};},
    generate:async input=>({status:'answered',answer:'Grounded answer',count:input.evidence.length})});
  assert.equal(planned[0].type,'retrieval_result');
  assert.equal(planned[0].name,'initial_original_query_retrieval');
  assert.equal(result.agent.toolCalls,1);
  assert.ok(result.evidence.some(item=>item.id==='broad-phone'));
  assert.ok(result.evidence.some(item=>item.id==='specialist-location'));
});

test('agent may retrieve again after inspecting initial evidence and evidence is deduplicated', async () => {
  let count = 0;
  const registry = {
    tools: [tool],
    has: name => name === 'search_knowledge',
    validate: () => true,
    execute: async (name, args) => {
      count++;
      return { type: 'knowledge', evidence: [{ id: count === 1 ? 'chunk-a' : 'chunk-a', title: 'Source', text: args.query, source: { url: 'https://www.nti.sci.eg/about' } }] };
    }
  };
  const result = await runAgenticResearch({
    request: 'Compare two NTI programs',
    registry,
    decide: async state => state.step === 0
      ? { action: 'tools', calls: [{ name: 'search_knowledge', arguments: { query: 'programme comparison details' } }] }
      : { action: 'final', answer: 'Enough evidence' },
    generate: async input => ({ status: 'answered', answer: 'Partial', evidenceCount: input.evidence.length })
  });
  assert.equal(count, 2);
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidenceCount, 1);
});

test('clarification is returned without generating an unsupported factual answer', async () => {
  let generated = false;
  const registry = { tools: [tool], has: () => true, validate: () => true, execute: async () => ({ evidence: [] }) };
  const result = await runAgenticResearch({
    request: 'Which one?',
    registry,
    decide: async () => ({ action: 'clarify', question: 'Which NTI programme do you mean?' }),
    generate: async () => { generated = true; return {}; }
  });
  assert.equal(result.status, 'clarify');
  assert.equal(result.answer, 'Which NTI programme do you mean?');
  assert.equal(generated, false);
});

test('planner clarification cannot suppress available original-query evidence',async()=>{
  const registry={
    tools:[tool],has:name=>name==='search_knowledge',validate:()=>true,
    execute:async()=>({type:'knowledge',evidence:[{id:'relevant',title:'Official NTI source',
      text:'NTI publishes the relevant programme declaration and requirements.',
      source:{url:'https://www.nti.sci.eg/dey/HireReady.html'}}]})
  };
  let generated=false;
  const result=await runAgenticResearch({
    request:'Where can I find the HireReady declaration?',
    registry,
    decide:async()=>({action:'clarify',question:'Which programme do you mean?'}),
    generate:async input=>{generated=true;assert.equal(input.evidence.length,1);return {status:'answered',answer:'Evidence-backed answer'};}
  });
  assert.equal(generated,true);
  assert.equal(result.answer,'Evidence-backed answer');
  assert.equal(result.evidence.length,1);
});
test('greetings can opt out of initial retrieval', async () => {
  let calls = 0;
  const registry = { tools: [tool], has: () => true, validate: () => true, execute: async () => { calls++; return { evidence: [] }; } };
  await runAgenticResearch({
    request: 'Hello',
    registry,
    initialRetrieval: false,
    decide: async () => ({ action: 'final', answer: 'Hello' }),
    generate: async () => ({ status: 'answered', answer: 'Hello' })
  });
  assert.equal(calls, 0);
});
