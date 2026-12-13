import test from 'node:test';
import assert from 'node:assert/strict';
import {compilePlan} from '../src/chat/reliability/orchestrator.mjs';

function route(q,extra={}) {
  return {q,programs:[],named:[],tracks:[],status:false,trackStatus:false,applicant:false,
    compound:false,compare:false,applicationIntent:false,bareComparison:false,...extra};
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
  assert.equal(result.plan.actions[0].funded,true);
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

test('graduate scholarship directory still works when routing marks graduate wording as applicant-related',async()=>{
  const {result,trace}=await compile('المنح امخصصة للخريجين',{applicant:true});
  assert.equal(trace.localPlan,'audience_directory');
  assert.equal(result.plan.actions[0].tool,'get_eligibility');
  assert.equal(result.plan.actions[0].audience,'graduates');
  assert.equal(result.plan.actions[0].funded,true);
  assert.ok(result.steps[0].scope.length>0);
});
