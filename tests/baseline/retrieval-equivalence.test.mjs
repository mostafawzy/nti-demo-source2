import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {BM25SparseIndex, Retriever, fuseRRF, matchesFilters, selectResults, toRetrievedChunks} from '../../src/chat/baseline/retrieval.mjs';

const row=(id,text,record_id,extra={})=>({chunk_id:id,record_id,title:'Network Security',url:'https://www.nti.sci.eg/'+id,
  kind:'page',text,initiative:'HireReady',initiative_id:'dey-hireready',category:'Cybersecurity',
  track_name:'Network Security',track_code:'I017',language:'en',record_type:'track',...extra});
const payloads=[
  row('a','security network security cloud','r1',{next_chunk_id:'only-neighbor',metadata:{audience_type:['students'],student_years_allowed:[2],max_years_since_graduation:4}}),
  row('b','security network VPN','r1'),
  row('c','security network routing','r1',{metadata:{audience_type:['graduates'],student_years_allowed:[3],max_years_since_graduation:1}}),
  row('d','security    network VPN','r2'), // normalized-text duplicate of b
  row('e','security cloud information','r2',{track_code:'N017'}),
  row('f','الامن سيكيورتي network VLAN وامان الشبكات','r3',{language:'ar',initiative_id:'other-program'}),
  row('only-neighbor','Additional material','r1',{chunk_index:8,table_header_repeated:true}),
  row('non-indexable','security security security network','r5',{indexable:false}),
  row('a','would change lexicon if indexed','r1'),
  row('g','network routing security','r8',{section_type:'requirements'}),
  row('h','network routing security','r9',{section_type:'requirements'}),
];
const dense=[['d',.8],['a',.61],['a',.6],['c',.52],['b',.5],['e',.34],['f',.3],['g',.29],['h',.27]];
const cases=[
  {label:'hybrid multilingual expansion, ties, dedup and diversity',question:'security network security'},
  {label:'hybrid en with explicit metadata',question:'I017 Hire Ready security',options:{filters:{track_code:' i017 ',language:'en'}}},
  {label:'hybrid unknown student eligibility preserved',question:'security',options:{filters:{audience:'students',student_year:2,years_since_graduation:3}}},
  {label:'sparse deterministic tie, zero threshold, unknown neighbors',question:'security routing',options:{mode:'sparse',filters:{section_type:'requirements'}}},
  {label:'sparse exact score cutoff',question:'security',options:{mode:'sparse',min_score:100}},
  {label:'dense threshold and doubled candidate request',question:'cloud',options:{mode:'dense',top_k:3}},
  {label:'dense explicit lower threshold',question:'cloud',options:{mode:'dense',min_score:.25}},
  {label:'hybrid default threshold is independent of dense',question:'VLAN',options:{filters:{language:'ar'}}},
  {label:'hybrid rejects below overridden fusion threshold',question:'security network',options:{min_score:.35}},
  {label:'hybrid dense failure degrades to sparse',question:'security',fail_dense:true},
  {label:'hybrid embedding failure degrades to sparse',question:'security',fail_embedding:true},
  {label:'hybrid sparse failure degrades to dense',question:'security',fail_sparse:true},
  {label:'hybrid double failure is degraded empty',question:'security',fail_dense:true,fail_sparse:true},
  {label:'hybrid double fail closed raises',question:'security',fail_dense:true,fail_sparse:true,fail_open:false},
  {label:'dense fail closed raises',question:'security',fail_dense:true,fail_open:false,options:{mode:'dense'}},
  {label:'sparse fail closed raises',question:'security',fail_sparse:true,fail_open:false,options:{mode:'sparse'}},
  {label:'empty query returns before retrieval',question:'  \u2009 '},
  {label:'follow-up with no verified context',question:'ومتطلباته ايه؟'},
  {label:'conversation-based rewrite',question:'شروطه ايه؟',options:{conversation_context:[{role:'user',content:'I017 HireReady'}]}},
  {label:'optional adjacent snippet',question:'a',options:{mode:'dense',top_k:2,expand_adjacent:true}},
];
const fixture={payloads,dense,cases};
const reference = spawnSync('python3',[fileURLToPath(new URL('./retrieval_oracle.py',import.meta.url))],
  {encoding:'utf8',input:JSON.stringify(fixture)});
assert.equal(reference.status,0,reference.stderr);
const expected = JSON.parse(reference.stdout);
const firstById=new Map([...payloads].reverse().map(p=>[p.chunk_id,p]));
const denseHits=dense.map(([id,score])=>({score,...firstById.get(id)}));

function equivalent(actual,wanted,path=''){
  if(typeof wanted==='number'&&typeof actual==='number'){
    // Absolute 1e-12 tolerates IEEE-754 log implementation differences.
    assert.ok(Math.abs(actual-wanted)<=1e-12,`${path}: ${actual} != ${wanted}`);
  } else if(Array.isArray(wanted)){
    assert.ok(Array.isArray(actual),path);
    assert.equal(actual.length,wanted.length,path);
    wanted.forEach((v,i)=>equivalent(actual[i],v,path+'['+i+']'));
  } else if(wanted&&typeof wanted==='object'){
    assert.deepEqual(Object.keys(actual).sort(),Object.keys(wanted).sort(),path);
    for(const key of Object.keys(wanted))equivalent(actual[key],wanted[key],path+'.'+key);
  } else assert.deepEqual(actual,wanted,path);
}

for(const [i,c] of cases.entries())test(c.label,async()=>{
  const calls=[];
  const store = (vector,options)=>{
    if(c.fail_dense)throw new Error('mock failure');
    assert.deepEqual(vector,[1,0]);calls.push(options);
    return denseHits.filter(p=>matchesFilters(p,options.filters)&&(options.min_score===null||p.score>=options.min_score)).slice(0,options.top_k);
  };
  const embed = ()=>{if(c.fail_embedding)throw new Error('mock failure');return [1,0];};
  const sparseIndex=c.fail_sparse?{source:'fixture_payloads',search(){throw new Error('mock failure');}}:new BM25SparseIndex(payloads,{source:'fixture_payloads'});
  const retriever=new Retriever({sparseIndex,embedQuery:embed,denseSearch:store,fail_open:c.fail_open??true});
  const wanted=expected.results[i];
  if(wanted.throws){await assert.rejects(retriever.retrieve(c.question,c.options));equivalent(calls,wanted.calls);return;}
  const {timings_ms,latency_ms,...response}=await retriever.retrieve(c.question,c.options);
  equivalent({response,calls,contract:toRetrievedChunks(response)},wanted);
});

test('RRF retains first duplicate and preserves independently measured scores',()=>{
  const fused=fuseRRF(denseHits,[...denseHits].reverse());
  equivalent(fused.map(h=>({id:h.chunk_id,score:h.score})),expected.fused);
  equivalent(selectResults(fused).map(x=>x.url),expected.urls);
  assert.equal(fused.find(x=>x.chunk_id==='a').dense_score,.61);
});
