import test from 'node:test';
import assert from 'node:assert/strict';
import {reliabilityAsk} from '../src/chat/reliability/worker.mjs';
import {tracks} from '../src/chat/semantic/entities.mjs';
import {routes as siteRoutes} from '../src/site.mjs';

const host='https://fix-live-rag-topic-routing.nti-demo-source2.pages.dev';
const odooTracks=tracks.filter(t=>/odoo/i.test(t.title));

test('catalog tracks remain available to Arabic curriculum follow-ups',async()=>{
  assert.ok(odooTracks.length>=2,'fixture must contain both Odoo tracks');
  const env={AI:{run(){} }};
  const records=[];
  const getRetriever=async()=>({payloads:[],retrieve:async()=>({hits:[],result_status:'degraded_empty',mode:'sparse',errors:[],timings_ms:{},candidates:0})});
  const model=async(_ai,_name,messages)=>{
    assert.match(messages[0].content,/You plan NTI requests/);
    return {payload:{topicChange:true,actions:[{
      tool:'search_catalog',ids:[],query:'Odoo',topic:'Odoo',entityKind:'training'
    }]}};
  };
  const first=await reliabilityAsk(new Request(host+'/api/ask',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({question:'Odoo'})
  }),env,siteRoutes, {model,getRetriever,log:record=>records.push(record)});
  const firstBody=await first.json();
  assert.equal(first.status,200,JSON.stringify(firstBody));
  assert.ok(firstBody.trackList?.groups?.length>=2,'Odoo discovery should return both program groups');
  assert.ok(firstBody.state.result_set.programs.length>=2,'result set should retain both Odoo program scopes');
  for(const track of odooTracks)assert.ok(firstBody.state.pending_state.options.includes(track.id),`missing offered track ${track.id}`);

  const second=await reliabilityAsk(new Request(host+'/api/ask',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({question:'ايه المحتوى؟',state:firstBody.state})
  }),env,siteRoutes, {model:async()=>{throw new Error('contextual curriculum follow-up should not need planner');},getRetriever,log:record=>records.push(record)});
  const secondBody=await second.json();
  assert.equal(second.status,200);
  assert.equal(secondBody.disposition,'supported');
  for(const track of odooTracks)assert.ok(secondBody.answer.includes(track.title),`answer omitted ${track.title}`);
  assert.match(secondBody.answer,/Python Development/i,'HireReady curriculum should come from its own track evidence');
  assert.match(secondBody.answer,/Communication & Presentation Skills/i,'ERP Functional curriculum should include its soft-skills section');
  assert.ok(secondBody.sources.length>=2,'each contextual track should retain its official source');
  assert.equal(records.at(-1)?.path,'track_field','curriculum follow-up should resolve from compact saved state');
});
