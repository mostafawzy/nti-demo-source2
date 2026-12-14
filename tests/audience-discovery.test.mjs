import test from 'node:test';
import assert from 'node:assert/strict';
import {compilePlan} from '../src/chat/reliability/orchestrator.mjs';
import {analyzeQuestion} from '../src/chat/reliability/routing.mjs';
import {plannerMessages} from '../src/chat/reliability/understanding.mjs';

function route(q,extra={}) {
  return {...analyzeQuestion(q),...extra};
}
async function compile(q,extra={}) {
  const trace={};
  const result=await compilePlan({route:route(q,extra),state:{pending:null,turns:[],ids:[],choices:[],
    audience:null,funded:false,programIds:[],topic:''},browseTrack:null,field:null,wantedKind:null,
    trace,run:null,direct:false,target:null,previousTracks:[],missingTechnical:false,personal:false});
  return {result,trace};
}
test('student scholarship discovery is a filtered programme directory, not a clarification',async()=>{
  const {result,trace}=await compile('منح مخصصة للطلبة');
  assert.equal(trace.localPlan,'audience_directory');
  assert.equal(result.plan.actions[0].tool,'get_eligibility');
  assert.equal(result.plan.actions[0].audience,'students');
  assert.equal(result.plan.actions[0].funded,false);
  assert.equal(result.plan.actions[0].scope,'all');
  assert.ok(result.steps[0].scope.length>0);
  const ids=result.steps[0].scope.map(program=>program.id);
  assert.equal(new Set(ids).size,ids.length);
  assert.ok(!ids.includes('postgraduate-diploma'));
  assert.ok(!ids.includes('wazeefa-tech'));
});
test('graduate programme discovery lists programmes without assuming scholarships',async()=>{
  const {result,trace}=await compile('برامج للخريجين');
  assert.equal(trace.localPlan,'audience_directory');
  assert.equal(result.plan.actions[0].tool,'get_eligibility');
  assert.equal(result.plan.actions[0].audience,'graduates');
  assert.equal(result.plan.actions[0].funded,false);
  assert.ok(result.steps[0].scope.length>0);
});
test('audience discovery does not override a personal eligibility question',async()=>{
  const {result,trace}=await compile('أنا خريج، هل ينفع أقدم؟',{applicant:true});
  assert.notEqual(trace.localPlan,'audience_directory');
  assert.equal(result.steps[0].action.tool,'get_eligibility');
  assert.equal(result.steps[0].action.audience,undefined);
});

test('graduate scholarship wording is audience discovery, not applicant eligibility',async()=>{
  const {result,trace}=await compile('المنح المخصصة للخريجين');
  assert.equal(trace.localPlan,'audience_directory');
  assert.equal(result.plan.actions[0].tool,'get_eligibility');
  assert.equal(result.plan.actions[0].audience,'graduates');
  assert.equal(result.plan.actions[0].funded,false);
  assert.ok(result.steps[0].scope.length>0);
});

test('semantic planner treats lexical routing output as hints, not the decision',()=>{
  const q='منح Python للطلبة';
  const parsed=route(q);
  const messages=plannerMessages(q,{ids:[],choices:[],turns:[],applicant:null,audience:null,funded:false,
    programIds:[],topic:'',pending:null},parsed);
  const payload=JSON.parse(messages[1].content);
  assert.match(messages[0].content,/semantic decision-maker, not a keyword router/i);
  assert.match(messages[0].content,/Routing hints are candidate signals only/i);
  assert.equal(payload.routingHints.audience,'students');
  assert.equal(payload.routingHints.audienceOnly,false);
  assert.equal(payload.routingHints.catalog,true);
});

test('a validated semantic plan is preserved by orchestration instead of being replaced by a local route guess',async()=>{
  const q='منح مخصصة للطلبة';
  const preplanned={topicChange:true,actions:[{tool:'search_knowledge',ids:[],query:q,followUp:false}]};
  const trace={};
  const result=await compilePlan({route:route(q),state:{pending:null,turns:[],ids:[],choices:[],
    audience:null,funded:false,programIds:[],topic:''},browseTrack:null,field:null,wantedKind:null,
    trace,run:async()=>assert.fail('a prevalidated plan must not invoke the planner twice'),
    direct:false,target:null,previousTracks:[],missingTechnical:false,personal:false,preplanned});
  assert.equal(result.plan.actions[0].tool,'search_knowledge');
  assert.equal(result.steps[0].action.tool,'search_knowledge');
});


test('semantic planner interprets multilingual and informal training discovery as catalog intent',()=>{
  const q='Devops تراكات';
  const parsed=route(q);
  const messages=plannerMessages(q,{ids:[],choices:[],turns:[],applicant:null,audience:null,funded:false,
    programIds:[],topic:'',pending:null},parsed);
  const system=messages[0].content;
  assert.match(system,/Arabic, Egyptian Arabic, English, Arabizi, transliteration, or mixed language/i);
  assert.match(system,/choose search_catalog and preserve the domain as the search topic/i);
  assert.match(system,/use list_programs only when the user asks for the programme directory without a subject/i);
  assert.match(system,/does not ask for labs, facilities, services/i);
});

test('catalog answer prompt keeps training discovery separate from related facilities',async()=>{
  const {generationMessages,verificationMessages}=await import('../src/chat/reliability/evidence.mjs');
  const rows=[{id:'c1',title:'DevOps track',text:'Official track details',trackId:'d1',programId:'p1',entityType:'track'}];
  const generation=generationMessages('Devops تراكات',rows,'ar','search_catalog')[0].content;
  assert.match(generation,/Answer that task directly before adding context/i);
  assert.match(generation,/Do not mix in laboratories, equipment, facilities, services/i);
  const verification=verificationMessages('Devops تراكات',[{id:1,text:'DevOps track',quote:'Official track details',source:rows[0]}])[0].content;
  assert.match(verification,/exact requested intent and scope/i);
  assert.match(verification,/training-track request is not supported by a laboratory or service card/i);
});
