import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeQuestion,resolveActions} from '../src/chat/reliability/routing.mjs';
import {relatedServiceHits} from '../src/chat/reliability/evidence.mjs';
import {socialReply} from '../src/chat/api.mjs';
import {parseState} from '../src/chat/reliability/understanding.mjs';

test('generic availability is not misclassified as registration status',()=>{
  const initiatives=analyzeQuestion('المبادرات المتاحة');
  assert.equal(initiatives.status,false);
  const generic=analyzeQuestion('ايه المتاح؟');
  assert.equal(generic.status,false);
  const named=analyzeQuestion('Is HireReady available?');
  assert.equal(named.status,false);
  const namedStatus=resolveActions(named,{actions:[{tool:'get_registration_status',ids:[],query:'availability'}]},{
    browseTrack:null,state:parseState(null),field:null,wantedKind:null,direct:false
  });
  assert.equal(namedStatus[0].tool,'get_registration_status');
  const registration=analyzeQuestion('هل التسجيل مفتوح دلوقتي؟');
  assert.equal(registration.status,true);
});

test('planner distinguishes institutional initiatives from registration status',()=>{
  const prompt=plannerMessages('المبادرات المتاحة',parseState(null),analyzeQuestion('المبادرات المتاحة'));
  assert.match(prompt[0].content,/initiatives.*not a training programme or track/u);
  assert.match(prompt[0].content,/Do not treat the word available by itself as registration status/u);
});
test('planner registration-status actions are rejected without a status intent',()=>{
  const route=analyzeQuestion('المبادرات المتاحة');
  const actions=resolveActions(route,{actions:[{tool:'get_registration_status',ids:[],query:'availability'}]},{
    browseTrack:null,state:parseState(null),field:null,wantedKind:null,direct:false
  });
  assert.equal(actions[0].tool,'search_knowledge');
});

test('service retrieval can surface lexical candidates for the worker to validate',()=>{
  const cctv={entityType:'service',title:'Closed Circuit Television',text:'Closed circuit television services and systems.'};
  assert.equal(relatedServiceHits([cctv],'circuit','circuit').length,1);
  assert.equal(relatedServiceHits([cctv],'closed circuit television','closed circuit television').length,1);
});

test('explicit service category terms remain discoverable',()=>{
  const lab={entityType:'facility',title:'NTI Labs',text:'NTI labs and laboratories provide technical training and testing.'};
  assert.equal(relatedServiceHits([lab],'NTI labs','NTI labs').length,1);
});

test('help requests receive a useful assistant introduction',()=>{
  const reply=socialReply('Can you help me?');
  assert.match(reply.answer,/I can help with NTI programmes/);
  assert.equal(reply.kind,'help');
});


test('graduate availability is classified as eligibility rather than registration',()=>{
  const route=analyzeQuestion('هل البرنامج متاح للخريجين؟');
  assert.equal(route.audience,'graduates');
  assert.equal(route.applicant,true);
  assert.equal(route.status,false);
  const actions=resolveActions(route,{actions:[{tool:'get_registration_status',ids:[],query:'availability'}]},{browseTrack:null,state:parseState(null),field:null,wantedKind:null,direct:false});
  assert.equal(actions[0].tool,'get_eligibility');
  assert.equal(actions[0].audience,'graduates');
});


test('ambiguous availability on a named track can be routed to registration status by the planner',()=>{
  const route=analyzeQuestion('هل متاح تراك Odoo');
  assert.equal(route.status,false);
  const actions=resolveActions(route,{actions:[{tool:'get_registration_status',ids:[],query:'availability'}]},{browseTrack:null,state:parseState(null),field:null,wantedKind:null,direct:false});
  assert.equal(actions[0].tool,'get_registration_status');
});
