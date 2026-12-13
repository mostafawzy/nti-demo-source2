const lexicalMap={أ:'ا',إ:'ا',آ:'ا',ٱ:'ا',ى:'ي',ة:'ه'};
const protectedToken=/https?:\/\/[^\s<>\])]+|\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b|\b[DEINSW]\d{3}\b|\b[A-Za-z]+[-./][A-Za-z0-9.-]+\b/gi;
const splitScript=s=>s.replace(/([\u0621-\u064a\u066e-\u06d3])([a-z0-9])/g,'$1 $2').replace(/([a-z0-9])([\u0621-\u064a\u066e-\u06d3])/g,'$1 $2');
const arBase=s=>s.normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g,'');
const lexical=s=>arBase(s).replace(/[أإآٱىة]/g,c=>lexicalMap[c]).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).toLowerCase();
const cmp=(a,b)=>a===b?0:a<b?-1:1;
const avg=xs=>xs.reduce((n,x)=>n+x,0)/Math.max(1,xs.length);
export function tokens(s){
 const e=[...s.matchAll(protectedToken)].map(x=>x[0].toLowerCase()).filter(x=>/[-./@]/.test(x));
 return [...(splitScript(lexical(s)).match(/[\p{L}\p{N}_]+/gu)||[]),...e];
}
export function prep(question,cfg){
 const acr=new Set(cfg.acronyms||[]);
 const hidden=[];
 let q=question.replace(protectedToken,v=>` __PROT_${hidden.push(v)-1}__ `);
 q=arBase(q).replace(/[أإآٱ]/g,'ا').replace(/([?!؟])\1+/g,'$1').replace(/\.{3,}/g,'...');
 const en=q.match(/[A-Za-z]+/g)||[];
 if(en.length>1&&en.every(s=>s===s.toUpperCase())) q=q.replace(/\b[A-Za-z]{2,}\b/g,w=>acr.has(w)?w:w.toLowerCase());
 hidden.forEach((t,i)=>{q=q.replace(`__PROT_${i}__`,/^[DEINSW]\d{3}$/i.test(t)?t.toUpperCase():t)});
 q=q.replace(/\s+/g,' ').trim();
 const raw=lexical(q), padded=` ${splitScript(raw)} `, have=new Set(tokens(q)), extra=[];
 for(const key of Object.keys(cfg.expansion).sort((a,b)=>b.length-a.length||cmp(a,b))){
   if(extra.length===cfg.max_expansion) break;
   const k=lexical(key);
   if(k.includes(' ')?!padded.includes(` ${k} `):!have.has(k)) continue;
   for(const item of cfg.expansion[key]){
     if(have.has(item.toLowerCase())) continue;
     extra.push(item);have.add(item.toLowerCase());if(extra.length===cfg.max_expansion) break;
   }
 }
 const filters={};
 const tags=[...new Set([...q.matchAll(/\b[DEINSW]\d{3}\b/gi)].map(x=>x[0].toUpperCase()).filter(x=>cfg.codes.includes(x)))];
 if(tags.length===1) filters.track_code=tags[0];
 const iText=` ${splitScript(raw).replace(/[^a-z0-9\u0621-\u064a\u066e-\u06d3-]+/g,' ').replace(/(?:^|\s)[وبفك](?=ال)/g,' ').replace(/(?:^|\s)لل(?=[\u0621-\u064a])/g,' ال').replace(/\s+/g,' ').trim()} `;
 const uniq=[...new Set(Object.entries(cfg.initiative_aliases).filter(([k])=>iText.includes(` ${lexical(k)} `)).map(([,v])=>v[0]))];
 if(uniq.length===1&&!/(?:مقارنه|قارن|الفرق بين|\bcompare\b|\bcomparison\b|\bvs\b|\bversus\b|انشاء حساب|حساب مستخدم|صفحه التاكيد|رفع المستندات|تسجيل الدخول|خطوات التسجيل|\buser profile\b|\bcreate account\b|\bconfirmation page\b|\bdocument upload\b|\bsign in\b|\badd course\b)/iu.test(raw)) filters.initiative_id=uniq[0];
 for(const [key,pattern] of [
 ['graduates',/(?:برامج|منح|منحه|مسارات|تراكات|كورسات|تدريب|programs?|tracks?|courses?|scholarships?)\s+(?:ل|لل)?(?:خريجين|graduates)(?![\p{L}\p{N}_])|\bfor\s+(?:fresh\s+)?graduates\b/u],
 ['students',/(?:برامج|منح|منحه|مسارات|تراكات|كورسات|تدريب|programs?|tracks?|courses?|scholarships?)\s+(?:ل|لل)?(?:طلاب|طلبه|students)(?![\p{L}\p{N}_])|\bfor\s+(?:university\s+)?students\b/u],
 ['employees',/(?:برامج|منح|منحه|مسارات|تراكات|كورسات|تدريب|programs?|tracks?|courses?|scholarships?)\s+(?:ل|لل)?(?:موظفين|employees)(?![\p{L}\p{N}_])|\bfor\s+employees\b/u]]){
   if(pattern.test(raw)){filters.audience=key;break}
 }
 const y=raw.match(/(?:سنه|الفرقه|السنه)\s*(?:رقم\s*)?([1-5])\b|\byear\s*([1-5])\b|\b([1-5])(?:st|nd|rd|th)\s+year\b/);
 const ord=raw.match(/(?:سنه|الفرقه)\s+(اولي|تانيه|ثانيه|تالته|ثالثه|رابعه|خامسه)(?!\p{L})/u);
 if(y)filters.student_year=Number(y[1]||y[2]||y[3]);
 else if(ord)filters.student_year={اولي:1,تانيه:2,ثانيه:2,تالته:3,ثالثه:3,رابعه:4,خامسه:5}[ord[1]];
 const g=raw.match(/(?:متخرج|اتخرجت|تخرجت)\s+(?:من|بقالي|منذ)?\s*(\d{1,2})\s*(?:سنين|سنه|اعوام|عام)|\bgraduated\s+(\d{1,2})\s+years?\s+ago\b/);
 if(g)filters.years_since_graduation=Number(g[1]||g[2]);
 // Expand acronyms before both retrieval paths so short queries match the
 // official wording used in the indexed NTI corpus.
 const expanded=[q,...extra].join(' ');
 return {dense:expanded,sparse:expanded,filters};
}
const list=x=>x==null||x===''?[]:Array.isArray(x)?x:[x];
export function allowed(doc,f){
 for(const key of ['language','initiative_id','record_type','section_type','category_id','track_code'])
   if(f[key]&&doc[key]!==f[key])return false;
 const m=doc.metadata||{};
 const a=list(m.audience_type),y=list(m.student_years_allowed);
 if(f.audience&&a.length&&!a.includes(f.audience))return false;
 if(f.student_year!=null&&y.length&&!y.map(Number).includes(f.student_year))return false;
 if(f.years_since_graduation!=null&&m.max_years_since_graduation!=null&&Number(m.max_years_since_graduation)<f.years_since_graduation)return false;
 return true;
}
export function makeCorpus(docs){
 const byId=new Map(),posting=new Map(),avgLen=avg(docs.map(x=>x.len))||1;
 for(const doc of docs){
   byId.set(doc.id,doc);
   for(const [term,tf] of doc.tf){
      if(!posting.has(term))posting.set(term,[]);
      posting.get(term).push([doc,tf]);
   }
 }
 return {byId,posting,avgLen};
}
export function sparseSearch(index,s,f){
 const scores=new Map(),N=index.byId.size;
 for(const term of new Set(tokens(s))){
   const hits=index.posting.get(term);if(!hits)continue;
   const idf=Math.log(1+(N-hits.length+0.5)/(hits.length+0.5));
   for(const [doc,tf] of hits) {
     if(!allowed(doc,f))continue;
     scores.set(doc,(scores.get(doc)||0)+idf*tf*2.2/(tf+1.2*(.25+.75*doc.len/index.avgLen)));
   }
 }
 return [...scores].sort(([a,x],[b,y])=>y-x||cmp(a.chunk_id,b.chunk_id)).slice(0,20).map(([doc,score])=>({id:doc.id,score}));
}
export function fuse(index,dense,sparse,topK=5){
 const hit=new Map();
 function put(xs,side){
   xs.forEach(({id,score},i)=>{
     const doc=index.byId.get(id);if(!doc)return;
     const row=hit.get(id)||{doc,rrf:0,best:Infinity,denseScore:null};
     row.rrf+=1/(61+i);row.best=Math.min(row.best,i+1);
     if(side==='dense')row.denseScore=score;hit.set(id,row);
   })
 }
 put(dense,'dense');put(sparse,'sparse');
 const seen=new Set(),count=new Map(),out=[];
 for(const r of [...hit.values()].sort((a,b)=>b.rrf-a.rrf||a.best-b.best||cmp(a.doc.chunk_id,b.doc.chunk_id))){
   const txt=r.doc.text.trim().replace(/\s+/g,' '),rec=r.doc.record_id;
   if((txt&&seen.has(txt))||(rec&&(count.get(rec)||0)>=2))continue;
   if(txt)seen.add(txt);if(rec)count.set(rec,(count.get(rec)||0)+1);out.push(r);
   if(out.length>=topK)break;
 }
 return out;
}

// A sparse hit is useful when it overlaps at least one query term that is
// uncommon in this corpus. This keeps acronym/single-keyword searches useful
// without allowing generic words to become evidence on their own.
function specificSparseTerms(index,query){
  const maxFrequency=Math.max(2,Math.floor(index.byId.size*.18));
  const rare=[...new Set(tokens(query))].filter(t=>t.length>=3
    && index.posting.has(t)&&index.posting.get(t).length<=maxFrequency);
  // A single-token query may use one rare term. Multi-term queries need
  // at least two rare terms so one accidental overlap cannot rescue a loose match.
  const queryTerms=new Set(tokens(query));
  return queryTerms.size===1?rare.length?rare:[]:rare.length>=2?rare:[];
}
export function hasSpecificSparseMatch(index,query,doc){
  const specific=specificSparseTerms(index,query);
  if(!specific.length)return false;
  const terms=new Set(doc.tf.map(x=>x[0]));
  return specific.some(term=>terms.has(term));
}
export function sparseFallbackEvidence(index,query,hits){
  const specific=specificSparseTerms(index,query);
  if(!specific.length)return [];
  const seen=new Set(), docs=[];
  for(const {id} of hits){
    const d=index.byId.get(id);
    if(!d||seen.has(d.record_id||id)||!d.text?.trim())continue;
    const terms=new Set(d.tf.map(x=>x[0]));
    if(!specific.some(term=>terms.has(term)))continue;
    seen.add(d.record_id||id);docs.push(d);
    if(docs.length>=4)break;
  }
  return docs;
}

// Promote a relevant exact-program FAQ when the question was program-scoped.
// Do not promote unscoped FAQs or bypass the existing similarity gate.
const weakFaqTokens=new Set('what who how when where which does do can is are a an of the in i it to nti for from and about this that training course program module unit egypt egyptian initiative scholarship offered available مدته معهد القومي اتصالات تدريب مدة بخصوص'.split(' '));
export function preferScopedFaq(query,ranked){
  const scope=query.filters?.initiative_id;
  if(!scope||query.filters.track_code)return ranked;
  const q=new Set(tokens(query.sparse));
  const score=doc=>[...new Set(tokens(String(doc.title??'')))].reduce((n,t)=>n+Number(t.length>=3&&!weakFaqTokens.has(t)&&q.has(t)),0);
  const faq=ranked.filter(d=>d.record_type==='faq_pair'&&d.initiative_id===scope)
    .map(d=>[d,score(d)]).filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1]);
  if(!faq.length)return ranked;
  const top=faq.filter(([,n])=>n===faq[0][1]).slice(0,2).map(([d])=>d);
  // Prefer the authoritative FAQ for the requested policy; avoid unrelated examples
  // from the same program which can distract from the shared rule.
  return top;
}
