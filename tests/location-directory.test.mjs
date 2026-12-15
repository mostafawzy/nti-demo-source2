import test from 'node:test';
import assert from 'node:assert/strict';
import {locationReply,isLocationQuestion,isLocationFollowUp,locationContextFromTurns} from '../src/chat/reliability/facts.mjs';
import {parseState} from '../src/chat/reliability/understanding.mjs';

const identity=url=>url;

test('Creativa center discovery returns the structured hub directory',()=>{
  assert.equal(isLocationQuestion('Creativa centers'),true);
  const result=locationReply('Creativa centers',false,identity);
  assert.equal(result.completeness.expected,17);
  assert.equal(result.completeness.returned,14);
  assert.equal(result.completeness.complete,false);
  assert.match(result.answer,/Creativa Digital Egypt Innovation Hubs \(14\)/);
  assert.doesNotMatch(result.answer,/NTI premises/);
});

test('location count questions are answered from directory records',()=>{
  const result=locationReply('How many locations are listed?',false,identity);
  assert.match(result.answer,/17 published locations/);
  assert.match(result.answer,/3 NTI premises and 14 Creativa hubs/);
  assert.equal(result.completeness.expected,17);
  assert.equal(result.completeness.returned,17);
});

test('count queries respect a requested location category and locality',()=>{
  const hubs=locationReply('How many Creativa centers are listed?',false,identity);
  assert.match(hubs.answer,/14 Creativa hubs/);
  const asyut=locationReply('How many locations are listed in Asyut?',false,identity);
  assert.match(asyut.answer,/1 published location/);
  assert.equal(asyut.completeness.returned,1);
});

test('Greater Cairo aliases include Smart Village and New Capital without changing their city identity',()=>{
  const cairo=locationReply('مقار القاهرة الكبرى',true,identity);
  assert.equal(cairo.completeness.returned,3);
  assert.match(cairo.answer,/Nasr City/);
  assert.match(cairo.answer,/Smart Village/);
  assert.match(cairo.answer,/New Capital/);
  const giza=locationReply('مقر الجيزة',true,identity);
  assert.equal(giza.completeness.returned,2);
  assert.match(giza.answer,/Smart Village|NTI Giza/);
});
test('a specific branch address comes from one structured location record',()=>{
  const result=locationReply('What is the address of the Nasr City branch?',false,identity);
  assert.match(result.answer,/5 Mahmoud El Miligui Street/);
  assert.doesNotMatch(result.answer,/B04 knowledge City|B147/);
  assert.equal(result.completeness.returned,1);
});

test('location directory context survives and resolves locality follow-ups',()=>{
  const state=parseState({pending:'location_directory',turns:[
    {user:'Where is NTI in Cairo?',assistant:'NTI premises in Cairo.'}
  ]});
  assert.equal(state.pending,'location_directory');
  assert.equal(isLocationFollowUp('What about Asyut?'),true);
});


test('location context resolves deictic references from the last location turn',()=>{
  const turns=[{user:'What about Asyut?',assistant:'NTI Asyut'}];
  assert.equal(locationContextFromTurns(turns),'nti asyut');
  const cairo=[{user:'Where is NTI in Cairo?',assistant:'NTI premises in Cairo.'}];
  assert.equal(locationContextFromTurns(cairo),'cairo');
});


test('generic premises wording opens the complete directory without carrying a prior city',()=>{
  for(const question of ['العناوين','عناوين المعهد','المقرات','أماكن المعهد']){
    assert.equal(isLocationQuestion(question),true,question);
    const result=locationReply(question,true,identity,'cairo');
    assert.equal(result.completeness.returned,17,question);
    assert.match(result.answer,/17 موقعًا/u);
  }
});

test('only a known locality is inherited as a location follow-up',()=>{
  assert.equal(isLocationFollowUp('What about Asyut?'),true);
  assert.equal(isLocationFollowUp('تصبح على خير'),false);
  assert.equal(isLocationFollowUp('عايز أنام'),false);
  assert.equal(isLocationFollowUp('المقرات'),false);
});

test('fuzzy location matching does not map unsupported cities to unrelated known places',()=>{
  const unsupported=locationReply('مقر المعهد في العريش',true,url=>url);
  assert.equal(unsupported.disposition,'not_found');
  assert.equal(unsupported.completeness.returned,0);
  assert.doesNotMatch(unsupported.answer,/Smart Village|Nasr City|Cairo/u);

  const typo=locationReply('مقر المعهد في المنصورا',true,url=>url);
  assert.equal(typo.disposition,'supported');
  assert.equal(typo.completeness.returned,1);
  assert.match(typo.answer,/Mansoura/u);
});
