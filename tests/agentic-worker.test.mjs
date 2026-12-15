import test from 'node:test';
import assert from 'node:assert/strict';
import { agenticAsk, extractOfficialPdfLinks, classifyNoEvidence } from '../src/chat/agentic/worker.mjs';

test('independent no-evidence adjudication distinguishes off-topic, unsupported NTI facts, social and unclear input',async()=>{
  const cases=[
    ['طريقة البطاطس','out_of_scope'],
    ['ما آخر موعد للتقديم في NTI؟','insufficient_nti_evidence'],
    ['عامل يه','social'],
    ['عندك كام سنة','assistant_identity'],
    ['؟؟','clarification_required']
  ];
  for(const [question,kind] of cases){
    const result=await classifyNoEvidence({model:'@cf/test/model',question,language:'ar',ai:{
      run:async(model,options)=>{
        assert.equal(options.temperature,0);
        assert.match(options.messages[0].content,/Missing evidence alone does not make a request out of scope/);
        return {choices:[{message:{content:JSON.stringify({kind,clarification:'ممكن توضح قصدك؟'})}}]};
      }
    }});
    assert.equal(result.kind,kind,question);
  }
});
test('official declaration PDF links are extracted only from retrieved NTI evidence',()=>{
  const evidence=[{title:'HireReady terms',text:'The signed declaration is required.',source:{url:'https://www.nti.sci.eg/dey/forms/HireReady-declaration.pdf'}}];
  const links=extractOfficialPdfLinks(evidence,url=>url);
  assert.equal(links.length,1);
  assert.equal(links[0].url,'https://www.nti.sci.eg/dey/forms/HireReady-declaration.pdf');
  const unsafe=extractOfficialPdfLinks([{text:'https://example.com/declaration.pdf'}],url=>url);
  assert.deepEqual(unsafe,[]);
});
test('declaration requests surface an exact PDF URL present in official retrieved evidence',async()=>{
  let plannerCalls=0;
  const env={
    AI:{run:async(model,options)=>{
      if(options.tools){
        plannerCalls++;
        return {choices:[{message:{tool_calls:[{function:{name:'finish_research',arguments:JSON.stringify({disposition:'document_download'})}}]}}]};
      }
      throw new Error('Generation should not be needed when an exact official PDF is available.');
    }},
    NTI_INDEX:{query:async()=>({matches:[]})},
    NTI_CORPUS:{get:async()=>null}
  };
  const request=new Request('https://preview.nti-demo-source2.pages.dev/api/ask',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({question:'إقرار HireReady'})
  });
  const response=await agenticAsk(request,env,{},{getRetriever:async()=>({retrieve:async()=>({
    hits:[{chunk_id:'pledge-1',title:'HireReady declaration',text:'Official declaration PDF: https://www.nti.sci.eg/dey/forms/HireReady-declaration.pdf',
      url:'https://www.nti.sci.eg/dey/HireReady.html'}],candidates:1,degraded:false,errors:[]
  })}),log:()=>{}});
  const body=await response.json();
  assert.equal(response.status,200);
  assert.equal(body.disposition,'document_download');
  assert.equal(body.sources[0].url,'https://www.nti.sci.eg/dey/forms/HireReady-declaration.pdf');
  assert.equal(plannerCalls,1);
});
test('independent no-evidence adjudication overrides an incorrect planner disposition',async()=>{
  const run=async(question,plannerDisposition,adjudicatedKind)=>{
    const env={AI:{run:async(model,options)=>{
      if(options.tools)return {choices:[{message:{tool_calls:[{function:{name:'finish_research',
        arguments:JSON.stringify({disposition:plannerDisposition})}}]}}]};
      return {choices:[{message:{content:JSON.stringify({kind:adjudicatedKind,clarification:'ممكن توضح قصدك؟',...(adjudicatedKind==='social'?{conversation:'الحمد لله، تمام! تسلم على سؤالك.'}:{})})}}]};
    }},NTI_INDEX:{query:async()=>({matches:[]})},NTI_CORPUS:{get:async()=>null}};
    const request=new Request('https://preview.nti-demo-source2.pages.dev/api/ask',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({question})
    });
    const response=await agenticAsk(request,env,{},{getRetriever:async()=>({retrieve:async()=>({
      hits:[],candidates:0,degraded:false,errors:[]
    })}),log:()=>{}});
    return response.json();
  };
  const recipe=await run('طريقة البطاطس','insufficient_nti_evidence','out_of_scope');
  assert.equal(recipe.disposition,'out_of_scope');
  assert.match(recipe.answer,/بعيد عن نطاق معلومات NTI/u);
  const missing=await run('ما آخر موعد رسمي للتقديم في برنامج NTI؟','out_of_scope','insufficient_nti_evidence');
  assert.equal(missing.disposition,'insufficient_evidence');
  assert.match(missing.answer,/المصادر الرسمية المتاحة عن NTI/u);
  const social=await run('عامل يه','insufficient_nti_evidence','social');
  assert.equal(social.disposition,'social');
  assert.match(social.answer,/الحمد لله، تمام/u);
});
test('Preview agentic API retrieves first, validates citations, and returns the normal widget contract', async () => {
  const calls = [];
  const persisted = [];
  const evidenceText = 'The National Telecommunication Institute provides training programmes and technical services.';
  const env = {
    AI: {
      run: async (model, options) => {
        calls.push(options);
        if (options.tools) {
          return { choices: [{ message: { tool_calls: [{ function: { name: 'finish_research', arguments: JSON.stringify({disposition:'evidence_ready'}) } }] } }] };
        }
        return { choices: [{ message: { content: JSON.stringify({
          status: 'answered',
          points: [{
            text: 'The National Telecommunication Institute provides training programmes.',
            citations: [{ id: 1, quote: 'provides training programmes' }]
          }]
        }) } }] };
      }
    },
    NTI_INDEX: { query: async () => ({ matches: [] }) },
    NTI_CORPUS: {
      get: async () => null,
      put: async (key, value) => { persisted.push({ key, value: JSON.parse(value) }); }
    }
  };
  const request = new Request('https://preview.nti-demo-source2.pages.dev/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question: 'What does NTI provide?' })
  });
  const response = await agenticAsk(request, env, {}, {
    getRetriever: async () => ({
      retrieve: async (query, options) => {
        assert.equal(options.auto_filters, false);
        assert.deepEqual(options.filters, {});
        return { hits: [{
          chunk_id: 'chunk-1',
          title: 'About NTI',
          text: evidenceText,
          url: 'https://www.nti.sci.eg/about',
          score: 0.91
        }], candidates: 1, degraded: false, errors: [] };
      }
    }),
    ctx: { waitUntil: promise => { void promise; } },
    log: () => {}
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-nti-pipeline'), 'agentic-rag-v1');
  assert.match(body.answer, /provides training programmes/);
  assert.equal(body.sources.length, 1);
  assert.equal(calls.length, 2);
  assert.ok(persisted.length <= 1);
  if (persisted.length) {
    assert.equal(Object.hasOwn(persisted[0].value, 'question'), false);
    assert.equal(Object.hasOwn(persisted[0].value, 'answer'), false);
  }
});

test('partial evidence coverage is traced and disclosed instead of presented as complete',async()=>{
  const traces=[];
  const env={
    AI:{run:async(model,options)=>{
      if(options.tools)return {choices:[{message:{tool_calls:[{function:{name:'finish_research',
        arguments:JSON.stringify({disposition:'evidence_ready'})}}]}}]};
      return {choices:[{message:{content:JSON.stringify({
        status:'answered',
        points:[{text:'HireReady requires applicants to be graduates.',citations:[{id:1,quote:'Applicants must be graduates.'}]}],
        coverage:{complete:false,missing:['The published graduation-year window was not found.']}
      })}}]};
    }},
    NTI_INDEX:{query:async()=>({matches:[]})},
    NTI_CORPUS:{get:async()=>null}
  };
  const request=new Request('https://preview.nti-demo-source2.pages.dev/api/ask',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({question:'What are all HireReady eligibility requirements?'})
  });
  const response=await agenticAsk(request,env,{},{
    getRetriever:async()=>({retrieve:async()=>({hits:[{
      chunk_id:'eligibility-1',title:'HireReady eligibility',text:'Applicants must be graduates.',
      url:'https://www.nti.sci.eg/dey/HireReady.html'
    }],candidates:1,degraded:false,errors:[]})}),
    log:record=>traces.push(record)
  });
  const body=await response.json();
  assert.equal(response.status,200);
  assert.equal(body.disposition,'partial_evidence');
  assert.match(body.answer,/الإجابة جزئية|partial answer/u);
  assert.equal(traces.length,1);
  assert.equal(traces[0].coverage.complete,false);
  assert.equal(traces[0].stages.coverage.status,'completed');
});
test('programme comparison runs an unfiltered recall pass and separately filtered programme retrievals',async()=>{
  const filters=[];
  let plannerCalls=0;
  const env={
    AI:{run:async(model,options)=>{
      if(options.tools){
        plannerCalls++;
        const call=plannerCalls===1
          ?{name:'compare_programs',arguments:JSON.stringify({
            program_ids:['dey-hireready','dey-upskilling-evening'],aspect:'overview',
            query:'Compare HireReady and Upskilling'
          })}
          :{name:'finish_research',arguments:JSON.stringify({disposition:'evidence_ready'})};
        return {choices:[{message:{tool_calls:[{function:{name:call.name,arguments:call.arguments}}]}}]};
      }
      return {choices:[{message:{content:JSON.stringify({
        status:'answered',
        points:[{text:'HireReady and Upskilling are NTI training programmes.',
          citations:[{id:1,quote:'HireReady and Upskilling are NTI training programmes.'}]}]
      })}}]};
    }},
    NTI_INDEX:{query:async()=>({matches:[]})},
    NTI_CORPUS:{get:async()=>null}
  };
  const request=new Request('https://preview.nti-demo-source2.pages.dev/api/ask',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({question:'Compare HireReady and Upskilling'})
  });
  const response=await agenticAsk(request,env,{},{
    getRetriever:async()=>({retrieve:async(query,options)=>{
      filters.push(options.filters);
      const text=options.filters?.initiative_id
        ?'Programme-specific published information for '+options.filters.initiative_id+'.'
        :'HireReady and Upskilling are NTI training programmes.';
      return {hits:[{chunk_id:'chunk-'+filters.length,title:'Official programme source',text,
        url:'https://www.nti.sci.eg/dey/HireReady.html'}],candidates:1,degraded:false,errors:[]};
    }}),
    log:()=>{}
  });
  assert.equal(response.status,200);
  assert.ok(filters.some(value=>Object.keys(value).length===0),'the original query must be retrieved without filters');
  assert.ok(filters.some(value=>value.initiative_id==='dey-hireready'));
  assert.ok(filters.some(value=>value.initiative_id==='dey-upskilling-evening'));
});

test('greetings are classified semantically by the agent instead of a regex fast path', async () => {
  let retrieverCalls = 0;
  let modelCalls = 0;
  const request = new Request('https://preview.nti-demo-source2.pages.dev/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question: 'تصبح على خير' })
  });
  const response = await agenticAsk(request, {
    AI: { run: async (model, options) => {
      modelCalls++;
      if (options.tools) return {choices:[{message:{tool_calls:[{function:{
        name:'finish_research',arguments:JSON.stringify({disposition:'social',conversation:'تصبح على خير، ليلة هادية وأحلام سعيدة!',endConversation:true})
      }}]}}]};
      throw new Error('No grounded generation should run for a social turn.');
    }},
    NTI_INDEX: { query: async () => ({ matches: [] }) },
    NTI_CORPUS: { get: async () => null }
  }, {}, {
    getRetriever: async () => ({retrieve: async () => {
      retrieverCalls++;
      return {hits:[],candidates:0,degraded:false,errors:[]};
    }}),
    log: () => {}
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.disposition, 'social');
  assert.equal(body.answer, 'تصبح على خير، ليلة هادية وأحلام سعيدة!');
  assert.equal(body.endConversation, true);
  assert.equal(retrieverCalls, 1);
  assert.equal(modelCalls, 1);
});
