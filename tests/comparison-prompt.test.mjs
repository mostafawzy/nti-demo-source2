import test from 'node:test';
import assert from 'node:assert/strict';
import {generationMessages} from '../src/chat/reliability/evidence.mjs';

test('multi-programme comparison prompt preserves programme identity and sub-programme hierarchy', () => {
  const rows = [
    {id:'E1',title:'HireReady',text:'Industry partnership and employment preparation.',programId:'dey-hireready'},
    {id:'E2',title:'Upskilling',text:'Evening technical training for students and graduates.',programId:'dey-upskilling-evening'},
    {id:'E3',title:'Creativa',text:'Personal skills and freelancing readiness.',programId:'dey-creativa'},
    {id:'E4',title:'Creativa',text:'Technical scholarships funded by MCIT.',programId:'dey-creativa'}
  ];
  const prompt = generationMessages('Compare HireReady, Upskilling and Creativa', rows, 'en', 'compare_tracks')[0].content;
  assert.match(prompt, /never transfer facts between different programmes/i);
  assert.match(prompt, /same parent programme ID/i);
  assert.match(prompt, /not as duplicate top-level programmes/i);
  assert.match(prompt, /preserve every named programme/i);
});
