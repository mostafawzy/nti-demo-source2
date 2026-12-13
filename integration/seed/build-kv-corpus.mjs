import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tokens,makeCorpus} from '../../src/chat/providers/cloud-retrieval.mjs';

const [chunksPath,rowsPath,manifestPath,output,locationChunksPath]=process.argv.slice(2);
if(!output) throw Error('Usage: node build-kv-corpus.mjs chunks.jsonl rows.jsonl manifest.json corpus.json [location-chunks.jsonl]');
const sha=(data)=>createHash('sha256').update(data).digest('hex');
const jsonl=(path)=>readFileSync(path,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
if(sha(readFileSync(chunksPath))!==manifest.source_sha256)throw Error('Wrong source snapshot');
const chunks=jsonl(chunksPath), rows=jsonl(rowsPath);
if(chunks.length!==1128||rows.length!==1123)throw Error('Unexpected input row count');
const textFields=['language','initiative_id','record_type','section_type','category_id','track_code'];
const docs=rows.map((r,index)=>{
  const c=chunks[r.source_line-1];
  if(r.row!==index||r.chunk_id!==c?.chunk_id||sha(c.embedding_text)!==r.embedding_text_sha256)
    throw Error('Embedding-to-chunk mismatch at row '+index);
  if(!c.text?.trim()||!c.title?.trim()||!r.point_id)throw Error('Invalid source row '+index);
  const url=new URL(c.source_url||c.source_page_url);
  if(url.protocol!=='https:'||!['www.nti.sci.eg','nti.sci.eg'].includes(url.hostname))throw Error('Non-NTI citation at '+index);
  const ts=tokens([c.title,c.text].join(' '));
  const freq=new Map();for(const t of ts)freq.set(t,(freq.get(t)||0)+1);
  const metadata=Object.fromEntries(['audience_type','student_years_allowed','max_years_since_graduation'].filter(k=>c.metadata?.[k]!=null).map(k=>[k,c.metadata[k]]));
  if(c.metadata?.location_evidence===true)metadata.location_evidence=true;
  // This is a derived retrieval hint only. The indexed chunk text and its
  // original URL remain the sole source of any address shown to the user.
  if(url.pathname.endsWith('/contact_us.html') && /عنوان|مركز|جامعة|address|branch|location/iu.test([c.title,c.text].join(' ')))
    metadata.location_evidence=true;
  return {id:r.point_id,chunk_id:c.chunk_id,title:c.title,text:c.text,url:url.href,
    ...Object.fromEntries(textFields.filter(k=>typeof c[k]==='string'&&c[k]).map(k=>[k,c[k]])),
    metadata,len:ts.length,tf:[...freq]};
});
const locationDocs=(locationChunksPath?jsonl(locationChunksPath):[]).map(c=>{
  const url=new URL(c.source_url);
  if(url.protocol!=='https:'||!['www.nti.sci.eg','nti.sci.eg'].includes(url.hostname)||
    c.record_type!=='location'||c.section_type!=='address'||c.metadata?.location_evidence!==true||
    !c.point_id||!c.chunk_id||!c.title?.trim()||!c.text?.trim())
    throw Error('Invalid source-linked location chunk');
  const ts=tokens([c.title,c.text].join(' ')),freq=new Map();
  for(const t of ts)freq.set(t,(freq.get(t)||0)+1);
  return {id:c.point_id,chunk_id:c.chunk_id,title:c.title,text:c.text,url:url.href,source_url:url.href,
    language:c.language??'en',record_type:'location',section_type:'address',
    metadata:{location_evidence:true},len:ts.length,tf:[...freq]};
});
const allDocs=[...docs,...locationDocs];
if(makeCorpus(allDocs).byId.size!==allDocs.length)throw Error('Duplicate corpus IDs');
writeFileSync(output,JSON.stringify(allDocs)+'\n');
console.log('KV seed validated: '+docs.length+' matched source chunks + '+locationDocs.length+' extracted location chunks');
