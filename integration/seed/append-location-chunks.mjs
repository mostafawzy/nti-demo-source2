import {readFileSync,writeFileSync} from 'node:fs';
import {tokens,makeCorpus} from '../../src/chat/providers/cloud-retrieval.mjs';

const [basePath,locationPath,output]=process.argv.slice(2);
if(!output)throw Error('Usage: node append-location-chunks.mjs base-corpus.json location-chunks.jsonl output-corpus.json');
const docs=JSON.parse(readFileSync(basePath,'utf8'));
const rows=readFileSync(locationPath,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
const additions=rows.map(row=>{
  const url=new URL(row.source_url);
  if(url.protocol!=='https:'||!['www.nti.sci.eg','nti.sci.eg'].includes(url.hostname)||
    url.pathname!=='/contact_us.html'||row.record_type!=='location'||row.section_type!=='address'||
    row.metadata?.location_evidence!==true||!row.point_id||!row.chunk_id||!row.title?.trim()||!row.text?.trim())
    throw Error('Invalid Contact Us location chunk');
  const ts=tokens([row.title,row.text].join(' ')),freq=new Map();
  for(const token of ts)freq.set(token,(freq.get(token)||0)+1);
  return {id:row.point_id,chunk_id:row.chunk_id,title:row.title,text:row.text,url:url.href,source_url:url.href,
    language:row.language??'en',record_type:'location',section_type:'address',
    metadata:{location_evidence:true},len:ts.length,tf:[...freq]};
});
const combined=[...docs,...additions];
if(makeCorpus(combined).byId.size!==combined.length)throw Error('Duplicate corpus IDs');
writeFileSync(output,JSON.stringify(combined)+'\n');
console.log('Appended '+additions.length+' Contact Us address chunks; total KV rows: '+combined.length);
