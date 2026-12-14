import test from 'node:test';
import assert from 'node:assert/strict';
import {ordinalIndex,analyzeQuestion} from '../src/chat/reliability/routing.mjs';
import {parseState,validateUnderstanding,plannerMessages} from '../src/chat/reliability/understanding.mjs';
import {tracks,entity} from '../src/chat/semantic/entities.mjs';

const track=tracks.find(item=>item.title==='DevOps Engineer');

test('ordinal references resolve inside natural follow-up sentences',()=>{
  assert.equal(ordinalIndex('Tell me more about the first one.'),0);
  assert.equal(ordinalIndex('What about the 2nd option?'),1);
  assert.equal(ordinalIndex('تفاصيل البرنامج الأول'),0);
  assert.equal(ordinalIndex('اختيار رقم 3'),2);
  assert.equal(ordinalIndex('I am in my first year'),-1);
});

test('planner and validator can resolve an entity from the previous offered choices',()=>{
  const state=parseState({
    choices:[track.id],
    turns:[{user:'Does NTI offer a related track?',assistant:'DevOps Engineer.'}]
  });
  const input='What are its requirements?';
  const route=analyzeQuestion(input);
  const prompt=plannerMessages(input,state,route);
  const context=JSON.parse(prompt[1].content);
  assert.ok(context.previousEntities.includes(track.id));
  assert.ok(context.candidateTracks.some(row=>row[1]===track.id));
  const plan=validateUnderstanding({
    topicChange:false,
    actions:[{tool:'get_eligibility',ids:[track.id],query:'requirements',followUp:true}]
  },input,state,route);
  assert.deepEqual(plan.actions[0].ids,[track.id]);
});

test('contextual references remain restricted to entities previously offered or selected',()=>{
  const unrelated=entity('dey-hireready');
  const state=parseState({choices:[track.id]});
  const plan=validateUnderstanding({
    topicChange:false,
    actions:[{tool:'get_eligibility',ids:[unrelated.id],query:'requirements',followUp:true}]
  },'What are its requirements?',state,analyzeQuestion('What are its requirements?'));
  assert.deepEqual(plan.actions[0].ids,[]);
});
