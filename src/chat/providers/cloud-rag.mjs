import {sourceLink} from '../api.mjs';
import {trackCitation} from '../navigation.mjs';
import {generateEvidenceAnswer} from '../grounded-answer.mjs';
import cfg from './nti-query-config.json' with {type:'json'};
import {allowed,makeCorpus,prep,sparseSearch,sparseFallbackEvidence,hasSpecificSparseMatch,preferScopedFaq,fuse} from './cloud-retrieval.mjs';

const key='nti-main-v1:corpus';
let cache;
async function getCorpus(namespace) {
  if(!cache||cache.ns!==namespace) {
    const loading=namespace.get(key,'json').then(rows=>{
      if(!Array.isArray(rows)||rows.length!==1123)throw new Error('Corpus is not seeded.');
      const i=makeCorpus(rows);
      if(i.byId.size!==1123)throw new Error('Duplicate corpus identifiers.');
      return i;
    });
    cache={ns:namespace,loading};
    loading.catch(()=>{if(cache?.loading===loading)cache=undefined});
  }
  return cache.loading;
}

async function denseSearch(env,p,index){
  const raw=await env.AI.run('@cf/baai/bge-m3',{text:[p.dense]});
  const values=raw?.data?.[0]?.embedding??raw?.data?.[0];
  if(!Array.isArray(values)||values.length!==1024||!values.every(Number.isFinite))throw new Error('Wrong query embedding shape.');
  const norm=Math.hypot(...values);
  if(!norm)throw new Error('Empty query embedding.');
  const opts={topK:100,returnValues:false,returnMetadata:'none'};
  const f=Object.fromEntries(Object.entries(p.filters).filter(([k])=>['initiative_id','track_code'].includes(k)));
  if(Object.keys(f).length)opts.filter=f;
  const result=await env.NTI_INDEX.query(values.map(x=>x/norm),opts);
  return result.matches.filter(h=>index.byId.has(h.id)&&allowed(index.byId.get(h.id),p.filters)).slice(0,20);
}

export async function cloudAnswer(question,env,routes){
  const ar=/\p{Script=Arabic}/u.test(question);
  const noAnswer=()=>({
    answer:ar?'ملقيتش في المصادر الرسمية معلومات كفاية أأكد بيها الإجابة.':'I couldn’t verify an answer from the available official NTI sources.',
    refused:true,sources:[{title:ar?'تواصل معنا':'Contact Us',url:sourceLink('/contact_us.html',routes)}]
  });
  const {evidence, alternate}=await retrieveCloudEvidence(question,env,routes);
  try {
    let reply=await generateEvidenceAnswer(env.AI,question,evidence);
    if(!reply&&alternate.length) {
      reply=await generateEvidenceAnswer(env.AI,question,alternate);
    }
    return reply?{...reply,refused:false}:noAnswer();
  } catch {return noAnswer();}
}

export async function retrieveCloudEvidence(question,env,routes,scope){
  const p=prep(question,cfg);
  if(scope?.initiative){p.filters.initiative_id=scope.initiative;if(scope.clearTrackCode)delete p.filters.track_code;}
  const index=await getCorpus(env.NTI_CORPUS);
  const sparse=sparseSearch(index,p.sparse,p.filters);
  let docs, generalEvidence=[];
  try {
    const dense=await denseSearch(env,p,index);
    const sparseIds=new Set(sparse.map(hit=>hit.id));
    const ranked=fuse(index,dense,sparse,10).filter(r=>
      (r.denseScore!==null&&r.denseScore>=0.35) ||
      (sparseIds.has(r.doc.id)&&hasSpecificSparseMatch(index,p.sparse,r.doc))
    ).map(r=>r.doc);
    docs=preferScopedFaq(p, ranked).slice(0,5);
    if(docs.length&&docs.length<ranked.length&&docs.some(d=>d.record_type==='faq_pair'))generalEvidence=ranked.slice(0,5);
  } catch {
    docs=sparseFallbackEvidence(index,p.sparse,sparse);
  }
  const context=rows=>rows.flatMap(doc=>{
    const track=trackCitation(doc);
    const url=sourceLink(track?.url||doc.url,routes);
    return url&&doc.text?.trim()?[{title:doc.title,text:doc.text,source:{title:track?.title||doc.title,url}}]:[];
  });
  return {evidence:context(docs), alternate:generalEvidence.some(d=>!docs.includes(d))?context(generalEvidence):[]};
}
