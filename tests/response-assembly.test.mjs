import test from 'node:test';
import assert from 'node:assert/strict';
import {trackIdsFromList,programIdsFromList,safeSources} from '../src/chat/reliability/response-assembly.mjs';
import {tracks} from '../src/chat/semantic/entities.mjs';

test('ordered track and program IDs are reconstructed from a rendered catalogue list',()=>{
  const track=tracks.find(item=>item.code==='I017');
  assert.ok(track);
  const reply={trackList:{groups:[{name:track.program.name,tracks:[{title:track.title,url:track.url}]}]}};
  assert.deepEqual(trackIdsFromList(reply),[track.id]);
  assert.deepEqual(programIdsFromList(reply),[track.program.id]);
});

test('response sources allow only official NTI links or same-origin official paths',()=>{
  const origin='https://fix-live-rag-topic-routing.nti-demo-source2.pages.dev';
  const resolve=(value,_routes,base)=>new URL(value,base).href;
  const rows=safeSources([
    {title:'official',url:'https://www.nti.sci.eg/contact_us.html'},
    {title:'relative',url:'/dey/help.html'},
    {title:'duplicate',url:'https://www.nti.sci.eg/contact_us.html'},
    {title:'external',url:'https://example.com/phishing'},
    {title:'javascript',url:'javascript:alert(1)'}
  ],origin,{},resolve);
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(row=>row.title),['official','relative']);
  assert.equal(rows[0].url,'https://www.nti.sci.eg/contact_us.html');
  assert.equal(rows[1].url,origin+'/dey/help.html');
});
