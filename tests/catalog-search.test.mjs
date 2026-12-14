import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogSubjectReply} from '../src/chat/catalog-search.mjs';

const scan=question=>catalogSubjectReply(question,url=>url,{language:'en',registrationNote:false});
const count=reply=>(reply?.trackList?.groups??[]).reduce((total,group)=>total+group.tracks.length,0);

test('catalog subject search includes every track in a matching published category',()=>{
  const security=scan('Security');
  assert.equal(count(security),30);
  assert.equal(security.completeness.expected,30);
  assert.equal(security.completeness.returned,30);
  assert.equal(security.completeness.complete,true);

  const cloud=scan('Cloud Computing');
  assert.equal(count(cloud),5);

  const dataScience=scan('Data Science');
  assert.equal(count(dataScience),5);

  const devops=scan('DevOps');
  assert.equal(count(devops),3);

  const software=scan('Software Engineering');
  assert.equal(count(software),11);
});

test('an unlisted modifier does not suppress matches for a field present in the catalog',()=>{
  const generativeAi=scan('Generative AI');
  assert.ok(count(generativeAi)>=15);
  assert.ok(generativeAi.trackList.groups.some(group=>group.tracks.some(track=>track.title.includes('Agentic AI Developer'))));
  assert.ok(generativeAi.trackList.groups.some(group=>group.tracks.some(track=>track.title.includes('Internet of Things (IoT)'))));
});

test('cybersecurity remains narrower than the parent security domain',()=>{
  const cybersecurity=scan('Cybersecurity');
  const security=scan('Security');
  assert.ok(count(cybersecurity)>0);
  assert.ok(count(cybersecurity)<count(security));
});
