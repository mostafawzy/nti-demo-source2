import test from 'node:test';
import assert from 'node:assert/strict';
import {applicationDirectory,applicationReply} from '../src/chat/reliability/applications.mjs';
import {tracks,programList} from '../src/chat/semantic/entities.mjs';

const resolve=value=>value;

test('application directory lists published program pages without claiming current intake status',()=>{
  const reply=applicationDirectory(true,resolve);
  assert.equal(reply.sources.length,programList.length);
  assert.match(reply.answer,/اختار البرنامج/);
  assert.doesNotMatch(reply.answer,/التقديم مفتوح|open for registration/i);
});

test('one selected track links its popup, program page and available portal guide',()=>{
  const track=tracks.find(item=>item.code==='I017');
  assert.ok(track);
  const reply=applicationReply([track],true,resolve);
  assert.equal(reply.selection,track.id);
  assert.ok(reply.sources.some(source=>source.url===track.url));
  assert.ok(reply.sources.some(source=>source.url===track.program.registration||source.url===track.program.overview||source.url===track.program.catalog));
  assert.doesNotMatch(reply.answer,/التقديم مفتوح|open for registration/i);
});

test('multiple tracks ask the user to choose instead of guessing an application path',()=>{
  const selected=tracks.filter(item=>item.program.id==='dey-hireready').slice(0,3);
  assert.equal(selected.length,3);
  const reply=applicationReply(selected,true,resolve);
  assert.equal(reply.disposition,'clarification_required');
  assert.equal(reply.choices.length,3);
  assert.equal(reply.sources.length,0);
});
