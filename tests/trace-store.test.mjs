import test from 'node:test';
import assert from 'node:assert/strict';
import {clearAdminRecords,listAdminRecords,persistTrace,submitFeedback} from '../src/chat/reliability/trace-store.mjs';

test('trace listing uses one bounded KV page and bounded concurrent reads',async()=>{
  const calls=[];
  let active=0,maxActive=0,reads=0;
  const keys=Array.from({length:40},(_,i)=>({name:'ops:trace:'+i}));
  const kv={
    list:async options=>{calls.push(options);return {keys,cursor:'next-page-token',list_complete:false};},
    get:async name=>{
      reads++;active++;maxActive=Math.max(maxActive,active);
      await Promise.resolve();
      active--;
      return JSON.stringify({id:name,createdAt:'2026-12-14T00:00:00.000Z'});
    }
  };
  const request=new Request('https://example.test/api/admin/traces?cursor=prior-token',{
    headers:{Authorization:'Bearer test-token'}
  });
  const response=await listAdminRecords(request,{NTI_TRACE_TOKEN:'test-token',NTI_CORPUS:kv},'traces');
  const body=await response.json();
  assert.equal(response.status,200);
  assert.equal(calls.length,1);
  assert.equal(calls[0].limit,40);
  assert.equal(calls[0].cursor,'prior-token');
  assert.equal(reads,40);
  assert.ok(maxActive<=8);
  assert.equal(body.records.length,40);
  assert.equal(body.cursor,'next-page-token');
  assert.equal(body.complete,false);
  assert.equal(body.total,null);
});

test('trace persistence puts newest records first in KV key order',async()=>{
  let stored;
  const kv={put:async(name,value,options)=>{stored={name,value,options};}};
  const result=await persistTrace({NTI_CORPUS:kv},{id:'request-1',createdAt:'2026-12-14T17:00:00.000Z'});
  assert.equal(result,true);
  assert.match(stored.name,/^ops:trace:!\d{13}:request-1$/);
  assert.equal(JSON.parse(stored.value).id,'request-1');
  assert.equal(stored.options.expirationTtl,2592000);
});

test('trace listing rejects invalid oversized cursors before KV access',async()=>{
  let listed=false;
  const kv={list:async()=>{listed=true;return {keys:[],list_complete:true};},get:async()=>null};
  const response=await listAdminRecords(new Request('https://example.test/api/admin/traces?cursor='+('x'.repeat(2050)),{
    headers:{Authorization:'Bearer test-token'}
  }),{NTI_TRACE_TOKEN:'test-token',NTI_CORPUS:kv},'traces');
  assert.equal(response.status,400);
  assert.equal(listed,false);
});


test('feedback endpoint rejects oversized and cross-origin requests before KV writes',async()=>{
  let writes=0;
  const env={NTI_CORPUS:{put:async()=>{writes++;}}};
  const large=await submitFeedback(new Request('https://example.test/api/feedback',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({rating:5,comment:'x'.repeat(5000)})
  }),env);
  assert.equal(large.status,413);
  const crossOrigin=await submitFeedback(new Request('https://example.test/api/feedback',{
    method:'POST',headers:{origin:'https://attacker.test','content-type':'application/json'},
    body:JSON.stringify({rating:5})
  }),env);
  assert.equal(crossOrigin.status,403);
  assert.equal(writes,0);
});

test('feedback endpoint accepts bounded validated feedback and redacts contact details',async()=>{
  let saved;
  const response=await submitFeedback(new Request('https://example.test/api/feedback',{
    method:'POST',headers:{origin:'https://example.test','content-type':'application/json'},
    body:JSON.stringify({rating:5,category:'assistant',comment:'Contact me at user@example.com'})
  }),{NTI_CORPUS:{put:async(name,value,options)=>{saved={name,body:JSON.parse(value),options};}}});
  const result=await response.json();
  assert.equal(response.status,200);
  assert.equal(result.ok,true);
  assert.match(saved.name,/^ops:feedback:/);
  assert.equal(saved.body.comment,'Contact me at [email]');
  assert.equal(saved.options.expirationTtl,15552000);
});


test('trace history deletion requires the configured bearer token and same origin',async()=>{
  let listed=false;
  const kv={list:async()=>{listed=true;return {keys:[],list_complete:true};},delete:async()=>{}};
  const env={NTI_TRACE_TOKEN:'test-token',NTI_CORPUS:kv};
  const unauthorized=await clearAdminRecords(new Request('https://example.test/api/admin/traces',{method:'DELETE'}),env);
  assert.equal(unauthorized.status,401);
  const crossOrigin=await clearAdminRecords(new Request('https://example.test/api/admin/traces',{
    method:'DELETE',headers:{origin:'https://attacker.test',Authorization:'Bearer test-token'}
  }),env);
  assert.equal(crossOrigin.status,403);
  assert.equal(listed,false);
});

test('trace history deletion removes every paginated trace key and reports the count',async()=>{
  const pages=[
    {keys:[{name:'ops:trace:a'},{name:'ops:trace:b'}],cursor:'page-2',list_complete:false},
    {keys:[{name:'ops:trace:c'}],list_complete:true}
  ];
  const listed=[],deleted=[];
  const kv={
    list:async options=>{listed.push(options);return pages.shift();},
    delete:async name=>{deleted.push(name);}
  };
  const response=await clearAdminRecords(new Request('https://example.test/api/admin/traces',{
    method:'DELETE',headers:{origin:'https://example.test',Authorization:'Bearer test-token'}
  }),{NTI_TRACE_TOKEN:'test-token',NTI_CORPUS:kv},'traces');
  const body=await response.json();
  assert.equal(response.status,200);
  assert.deepEqual(listed.map(x=>x.prefix),['ops:trace:','ops:trace:']);
  assert.equal(listed[1].cursor,'page-2');
  assert.deepEqual(deleted.sort(),['ops:trace:a','ops:trace:b','ops:trace:c']);
  assert.equal(body.deleted,3);
  assert.equal(body.complete,true);
});

test('trace history deletion never targets feedback keys',async()=>{
  const deleted=[];
  const kv={
    list:async options=>({keys:[{name:options.prefix+'one'}],list_complete:true}),
    delete:async name=>{deleted.push(name);}
  };
  const response=await clearAdminRecords(new Request('https://example.test/api/admin/traces',{
    method:'DELETE',headers:{Authorization:'Bearer test-token'}
  }),{NTI_TRACE_TOKEN:'test-token',NTI_CORPUS:kv},'traces');
  assert.equal(response.status,200);
  assert.deepEqual(deleted,['ops:trace:one']);
});
