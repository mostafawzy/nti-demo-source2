import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleResponse} from '../src/chat/reliability/response-assembly.mjs';

const presentReply=reply=>({...reply});
const makeTurns=turns=>turns.slice(-8);
const findEntity=id=>id==='track-1'?{id,program:{id:'program-1'}}:null;
const base={
  reply:{answer:'Grounded answer',sources:[],selection:'track-1'},
  lang:'en',question:'Tell me about this track',greeted:false,active:[],
  resetHistory:false,state:{turns:[{user:'Earlier',assistant:'Context'}],programIds:['program-1']},
  audienceFilter:{audience:'graduates'},pending:null,nextTopic:'AI',path:'semantic',
  trace:{actions:[{tool:'search_knowledge'}]},origin:'https://example.test',
  routes:[],resolveSource:value=>value,presentReply,conversationTurns:makeTurns,entity:findEntity
};

test('assembleResponse preserves legacy state fields and selected entities',()=>{
  const result=assembleResponse(base);
  assert.equal(result.disposition,'supported');
  assert.equal(result.body.answer,'Grounded answer');
  assert.deepEqual(result.body.state.ids,['track-1']);
  assert.deepEqual(result.body.state.pending_state.options,[]);
  assert.deepEqual(result.body.state.result_set.programs,['program-1']);
  assert.deepEqual(result.body.state.turns,[
    {user:'Earlier',assistant:'Context'},
    {user:'Tell me about this track',assistant:'Grounded answer'}
  ]);
});

test('assembleResponse emits State v2 operation, active entities and compatibility aliases',()=>{
  const result=assembleResponse({...base,active:[{id:'track-1',program:{id:'program-1'}}],
    reply:{answer:'Catalog results',sources:[],choices:[{id:'track-1',title:'Track'}]},
    trace:{actions:[{tool:'search_catalog'}]}});
  const state=result.body.state;
  assert.equal(state.v,2);
  assert.deepEqual(state.active.tracks,['track-1']);
  assert.equal(state.result_set.operation,'search');
  assert.deepEqual(state.result_set.filters,{audience:'graduates'});
  assert.equal(state.result_set.count,1);
  assert.deepEqual(state.pending_state,{action:null,missing:[],options:['track-1']});
  assert.deepEqual(state.ids,['track-1']);
  assert.deepEqual(state.pending_state.options,['track-1']);
});

test('assembleResponse derives general response mode from completed actions',()=>{
  const result=assembleResponse({...base,reply:{answer:'A general explanation',sources:[]},trace:{actions:[{tool:'explain_concept'}]}});
  assert.equal(result.body.response_mode,'general');
});

test('assembleResponse clears conversational state at a history boundary',()=>{
  const result=assembleResponse({...base,reply:{answer:'New conversation',historyBoundary:true,sources:[]}});
  assert.equal(result.body.state,null);
  assert.equal(result.body.response_mode,'conversation');
});


test('source links already present in Markdown answers are not rendered a second time',()=>{
  const result=assembleResponse({...base,
    origin:'https://preview.test',
    reply:{
      answer:'- [HireReady](https://www.nti.sci.eg/dey/HireReady.html) — graduates',
      sources:[
        {title:'HireReady',url:'https://preview.test/dey/HireReady.html'},
        {title:'Contact Us',url:'https://preview.test/contact_us.html'}
      ]
    }
  });
  assert.deepEqual(result.body.sources,[{title:'Contact Us',url:'https://preview.test/contact_us.html'}]);
});
