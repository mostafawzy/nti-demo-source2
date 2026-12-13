import institutional from './institutional-facts.json' with {type:'json'};
import contactDirectory from './locations.json' with {type:'json'};
import snapshots from '../generated-track-snapshots.json' with {type:'json'};
import {programList,tracks,ORIGIN} from '../semantic/entities.mjs';
import rules from '../generated-program-eligibility.json' with {type:'json'};
import requirements from '../generated-track-requirements.json' with {type:'json'};
import {catalogTurn} from '../../catalog.mjs';

export const label=e=>e.title??e.name.split(' – ').at(-1);
export const isTrack=e=>!!(e?.url&&e?.program);
export const isProgram=e=>!!(e?.name&&!e?.program);
export const official=path=>{
  if(typeof path!=='string'||!path.trim())return null;
  try{const u=new URL(path,ORIGIN);return u.origin===ORIGIN&&!u.username&&!u.password?u.href:null;}catch{return null;}
};
export const shortTrack=e=>label(e)+(e.code?' ('+e.code+')':'');
export const policyFact=e=>{
  if(isTrack(e)){
    const lines=(requirements[e.id]??[]).filter(s=>['eligibility','audience','prerequisites'].includes(s.kind)).flatMap(s=>s.lines);
    return {factType:'published_track_requirements',entityType:'track',programId:e.program.id,trackId:e.id,
      url:official(e.url),lines,observationDate:null,validThrough:null,verification:'published_snapshot'};
  }
  const rule=rules[e.id];
  return {factType:'published_program_audience',entityType:'program',programId:e.id,trackId:null,
    url:official(rule?.url??e.overview),rule,observationDate:null,validThrough:null,verification:'published_snapshot'};
};
export function registrationFact(e){
  // Read the catalog's recorded closed flag, but never present a snapshot as live status.
  const scopedTracks=isTrack(e)?[e]:tracks.filter(t=>t.program.id===e.id);
  const trackStatuses=scopedTracks.map(t=>({title:shortTrack(t),
    status:typeof t.closed==='boolean'?(t.closed?'closed':'open'):null}));
  const known=trackStatuses.map(t=>t.status).filter(Boolean);
  const observedStatus=!known.length||known.length!==trackStatuses.length?null:
    new Set(known).size===1?known[0]:'mixed';
  return {factType:'registration',entityType:isTrack(e)?'track':'program',programId:e.program?.id??e.id,
    trackId:isTrack(e)?e.id:null,existence:'listed',observedStatus,trackStatuses,
    currentStatus:'unknown',observationDate:null,validThrough:null,
    verification:observedStatus?'catalog_snapshot':'unverified_current',
    url:official(isTrack(e)?e.url:e.registration??e.catalog??e.overview)};
}
export function registration(entities,ar){
  const scope=entities.length?entities:programList;
  const facts=scope.map(registrationFact);
  const describe=(e,f)=>{
    const name=label(e);
    if(f.observedStatus==='closed')return ar
      ?name+': التقديم مغلق حسب الحالة المسجلة في كتالوج المعهد.'
      :name+': registration is recorded as closed in the NTI catalog.';
    if(f.observedStatus==='open')return ar
      ?name+': التقديم مفتوح حسب الحالة المسجلة في كتالوج المعهد.'
      :name+': registration is recorded as open in the NTI catalog.';
    if(f.observedStatus==='mixed'){
      const closed=f.trackStatuses.filter(t=>t.status==='closed').map(t=>t.title);
      const open=f.trackStatuses.filter(t=>t.status==='open').map(t=>t.title);
      return ar
        ?name+': حالة التقديم المسجلة تختلف حسب المسار. مغلق: '+closed.join('، ')+'؛ مفتوح: '+open.join('، ')+'.'
        :name+': recorded registration status differs by track. Closed: '+closed.join(', ')+'; open: '+open.join(', ')+'.';
    }
    return ar
      ?name+': حالة التقديم غير محددة في بيانات الكتالوج المتاحة.'
      :name+': registration status is not specified in the available catalog data.';
  };
  const known=facts.some(f=>f.observedStatus!==null);
  const caveat=ar
    ?'دي الحالة المسجلة في نسخة الكتالوج، ومش تأكيد لحظي من بوابة التقديم.'
    :'This is the status recorded in the catalog snapshot, not a live check of the application portal.';
  const answer=known?[...facts.map((f,i)=>describe(scope[i],f)),caveat].join('\n\n'):
    (ar?'ما لقيتش حالة تقديم مسجلة أقدر أعتمد عليها في الكتالوج.':'The catalog does not contain a registration status I can verify.');
  return {answer,
    sources:facts.flatMap((f,i)=>f.url?[{title:label(scope[i]),url:f.url}]:[]),
    selection:entities.length===1?entities[0].id:'',refused:false,
    disposition:known?'status_from_catalog_snapshot':'status_unconfirmed'};
}

export function listCatalog(entities,ar,resolve,{filteredTracks=null}={}){
  const programs=entities.length?entities:programList;
  if(!filteredTracks&&!entities.length){
    const answer=ar?`${tracks.length} مسار · ${programs.length} برامج`:
      `${tracks.length} tracks · ${programs.length} programs`;
    return {answer,
      choices:programs.map(p=>({title:label(p),id:p.id,kind:'clarification',control:'browse'})),sources:[],refused:false,selection:'browse'};
  }
  const listed=filteredTracks??tracks.filter(t=>programs.some(p=>p.id===t.program.id));
  const groups=programs.map(p=>({name:label(p),tracks:listed.filter(t=>t.program.id===p.id).map(t=>({title:shortTrack(t),url:resolve(t.url)}))})).filter(g=>g.tracks.length);
  if(!groups.length)return null;
  const intro=filteredTracks?(ar?'دي المسارات المطابقة، حسب البرنامج:':'Matching tracks by program:'):(ar?'دي كل المسارات المدرجة للبرنامج:':'All listed tracks for the selected program:');
  const note='';
  return {answer:[intro,...groups.map(g=>g.name+'\n'+g.tracks.map(t=>'- '+t.title).join('\n')),note].filter(Boolean).join('\n\n'),trackList:{intro,groups,note},
    sources:groups.flatMap(g=>g.tracks),selection:entities.length===1?entities[0].id:'',refused:false};
}

export function browse(choose,ar,resolve,navigation=''){
  if(isTrack(choose)&&navigation){
    const category=catalogTurn('',choose.program.id+'/'+choose.categoryId,resolve).reply;
    const back=category.choices?.find(c=>c.id===choose.program.id);
    if(back?.title===navigation)return browse(choose.program,ar,resolve);
  }
  if(isTrack(choose)){
    const snapshot=snapshots[choose.id]??'';
    const sections=snapshot.split(/(?=^#{1,6}\s)/mu);
    const overview=sections.find(s=>/^#+\s*(?:(?:course|track|program) )?(?:overview|scope|description)\b/iu.test(s));
    const intro=overview?.split('\n').slice(1).find(x=>x.trim())?.replace(/^\s*[-*+]\s*/u,'').split(/(?<=\.)\s+/u)[0];
    const topics=curriculumLines(choose).slice(0,5).map(x=>x.replace(/^[-*+]+\s*/u,''));
    const duration=trackDuration(choose,ar,resolve);
    const audience=publishedAudienceLines(choose);
    const answer=[shortTrack(choose)+' · '+label(choose.program),intro,duration?.answer,
      topics?.length&&[(ar?'من محتوى المسار':'Curriculum highlights'),...topics.map(x=>'- '+x)].join('\n'),
      audience.length?[(ar?'الفئات المذكورة في شروط المسار':'Published entry criteria'),...audience.map(x=>'- '+x)].join('\n'):''
    ].filter(Boolean).join('\n\n');
    return {answer,selection:choose.id,refused:false,sources:[{title:ar?'للتقديم وتفاصيل أكتر':'Application and track details',url:resolve(choose.url)}]};
  }
  if(!choose)return listCatalog([],ar,resolve);
  return {...catalogTurn('',choose.id,resolve).reply,refused:false};
}

export function audienceDescription(fact,ar){
  const r=fact.rule;
  if(!r)return '';
  const max=r.maxYearsSinceGraduation;
  const grads=ar?'الخريجين'+(max?' خلال آخر '+max+' سنوات':''):'Graduates'+(max?' within '+max+' years of graduation':'');
  const students=ar?(r.finalYearOnly?'طلبة السنة الأخيرة':'طلبة السنوات النهائية'):(r.finalYearOnly?'Final-year students':'Students in their final years');
  return r.audience==='graduates'?grads:r.audience==='graduatesOrFinalStudents'?grads+(ar?' أو ':' or ')+students:
    r.audience==='studentYears'&&r.years?.length?(ar?'طلبة الفرق ':'Students in years ')+r.years.join(ar?'، ':', '):'';
}
const funding=new Map(institutional.funding.filter(f=>f.type==='funded').map(f=>[f.id,f]));
export function matchingPrograms(programs,{audience,funded}){
  return (programs.length?programs:programList).filter(p=>{
    if(funded&&!funding.has(p.id))return false;
    if(!audience)return true;
    // Audience discovery is comprehensive: keep programmes with and without
    // a structured audience rule, and render missing policy evidence as unknown.
    // Do not silently hide graduate-only programmes from student comparisons.
    return true;
  });
}

export function eligibility(entities,ar,{applicant=null,audience=null,funded=false}={}){
  const scope=!entities.length&&(audience||funded)?matchingPrograms([],{audience,funded}):entities;
  const rows=scope.map(e=>({e,f:policyFact(e)}));
  if(!rows.length)return null;
  const unknown=ar?'الشروط دي مش مؤكدة في المصادر المتاحة.':'The available sources do not confirm these requirements.';
  const line=({e,f})=>{
    const base=isTrack(e)?f.lines.join('\n'):audienceDescription(f,ar);
    const a=f.rule;
    const notMet=a&&((applicant?.type==='student'||applicant?.type==='studentYear')&&a.audience==='graduates'
      ||applicant?.type==='studentYear'&&a.audience==='studentYears'&&a.years?.length&&!a.years.includes(applicant.year)
      ||applicant?.type==='graduateYears'&&Number.isInteger(a.maxYearsSinceGraduation)&&applicant.years>a.maxYearsSinceGraduation);
    const grant=funded?funding.get(e.id):null;
    const graduateOnlyMismatch=audience==='students'&&a?.audience==='graduates';
    const studentOnlyMismatch=audience==='graduates'&&a?.audience==='studentYears';
    const mismatchNote=graduateOnlyMismatch
      ?(ar?' (مخصص للخريجين، وليس للطلبة الحاليين)':' (for graduates, not current students)')
      :studentOnlyMismatch?(ar?' (مش مخصص للخريجين)':' (for students, not graduates)'):'';
    return label(e)+': '+(grant?grant[ar?'ar':'en']+' · ':'')+(base||unknown)+mismatchNote+(notMet?(ar?'؛ الشرط المنشور ده مش متحقق في الحالة اللي ذكرتها.':'; this published criterion is not met in the situation you described.'):'');
  };
  return {answer:[...rows.map(line),ar?'الشروط المعروضة مش تأكيد قبول أو فتح التقديم.':'These published requirements do not confirm admission or open registration.'].join('\n\n'),
    sources:rows.filter(({f})=>f.url).map(({e,f})=>({title:label(e),url:f.url})),selection:entities.length===1?entities[0].id:'',refused:false};
}
const normalizeLocationText=s=>String(s??'').normalize('NFKC').toLowerCase()
  .replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
  .replace(/[\u064b-\u065f]/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();

export const isLocationQuestion=question=>
  /\b(?:where|address|location|located)\b|فين|اين|عنوان|مقر|يقع|مكان/u.test(normalizeLocationText(question));

export function lookupLocation(question,ar,resolve){
  const normalized=normalizeLocationText(question);
  const text=' '+normalized+' ';
  // "العاصمة" alone is not a unique NTI location. Do not let semantic
  // retrieval silently turn it into Smart Village or the New Capital.
  if(text.includes(' العاصمه ')&&
     !text.includes(' العاصمه الجديده ')&&!text.includes(' العاصمه الاداريه ')){
    return {fact:{id:'location:ambiguous-capital'},reply:{
      answer:ar?'تقصد فرع القرية الذكية (مبنى B147) ولا فرع العاصمة الجديدة في مدينة المعرفة (B04)؟':'Do you mean the Smart Village branch (Building B147) or the New Capital branch in Knowledge City (B04)?',
      sources:[],selection:'',refused:false,disposition:'needs_clarification'
    }};
  }
  const matches=contactDirectory.records.flatMap(record=>
    record.aliases.map(alias=>({record,alias:normalizeLocationText(alias)}))
      .filter(match=>match.alias&&text.includes(' '+match.alias+' ')));
  // Repeated aliases for the same record are harmless; different places are
  // ambiguous and must not be guessed.
  const places=[...new Map(matches.map(match=>[match.record.id,match.record])).values()];
  if(places.length!==1)return null;
  const p=places[0];
  return {fact:p,reply:{answer:(ar?'العنوان المنشور على صفحة المعهد: ':'NTI’s published address for '+p.name+': ')+p.evidenceText,
    sources:[{title:ar?'صفحة عناوين المعهد':'NTI Contact and Locations',url:resolve(p.sourceUrl)}],selection:'',refused:false}};
}

export function trackFacts(track,field){
  if(!isTrack(track))return [];
  const common={chunkId:track.id+':'+field,title:shortTrack(track),inline_title:shortTrack(track),
    url:official(track.url),programId:track.program.id,trackId:track.id,entityType:'track',verification:'published_snapshot'};
  if(['requirements','prerequisites','eligibility'].includes(field)){
    const groups=(requirements[track.id]??[]).filter(g=>field==='requirements'||g.kind===field||
      field==='eligibility'&&g.kind==='audience');
    return groups.map((g,i)=>{
      const lines=g.lines.map(line=>g.kind+': '+line.trim().replace(/^[-*+]\s*/u,''));
      return {...common,chunkId:common.chunkId+':'+i,id:'S'+(i+1),
        text:[g.part?'Section: '+g.part:'',...lines].filter(Boolean).join('\n'),factType:field};
    }).filter(row=>row.text);
  }
  return [];
}

// Published structured audience lines are complete enough to render as
// an exhaustive list; do not have a model merge distinct faculties.
export function publishedAudienceLines(track){
  if(!isTrack(track))return [];
  return [...new Set((requirements[track.id]??[]).filter(g=>g.kind==='eligibility'||g.kind==='audience')
    .flatMap(g=>g.lines).map(x=>String(x).trim().replace(/^[-*+]\s*/u,''))
    .filter(x=>x&&!/^graduates of\s*:?[\s]*$/iu.test(x)))];
}

function curriculumLines(track){
  const parts=String(snapshots[track.id]??'').split(/(?=^#{1,6}\s)/mu);
  const curriculum=parts.filter(p=>/^#{1,6}\s*(?:course |track |module |technical )?(?:contents?|curriculum|syllabus|modules?|learning objectives)(?:[\s:\-]|$)/iu.test(p));
  const lines=curriculum.flatMap(x=>x.split('\n').map(s=>s.trim()).filter(s=>s&&!s.startsWith('#')));
  if(!lines.length)return [];
  const modules=lines.map(l=>l.replace(/^[-*+]\s*/u,'')).filter(l=>/^module\s+[0-9ivx]+\b/iu.test(l));
  return modules.length>=2?modules:lines;
}
export function trackCurriculumEvidence(track){
  if(!isTrack(track))return [];
  const url=official(track.url);
  if(!url)return [];
  const payload=curriculumLines(track);
  const chunks=[];
  for(let i=0;i<payload.length;i+=5)chunks.push({chunkId:track.id+':curriculum:'+i,id:'S'+(chunks.length+1),
    title:shortTrack(track),inline_title:shortTrack(track),url,programId:track.program.id,trackId:track.id,
    entityType:'track',factType:'curriculum',text:payload.slice(i,i+5).join(' • '),verification:'published_snapshot'});
  return chunks;
}

// Read exact durations only from the official, track-scoped popup headings;
// do not infer a course total from a component or borrow another track's hours.
export function trackDuration(track,ar,resolve){
  if(!isTrack(track))return null;
  const units={hours:'ساعة',weeks:'أسابيع',days:'أيام',months:'شهور'};
  const headings=String(snapshots[track.id]??'').split('\n').filter(l=>/^#{1,6}\s/u.test(l));
  const facts=headings.flatMap(line=>{
    const m=line.match(/^#+\s*(.*?)\s*[-–:]?\s*Duration\s*[:=-]\s*(\d{1,4})\s*(hours?|days?|weeks?|months?)\b/iu);
    if(!m)return [];
    const key=m[3].toLowerCase().replace(/s?$/u,'s');
    const part=m[1].replace(/[-–:\s]+$/u,'');
    const labelAr=/technical/u.test(part.toLowerCase())?'الجزء التقني':/career|soft skills/u.test(part.toLowerCase())?'جزء التطوير المهني':'المدة المنشورة';
    return [{part,labelAr,num:m[2],key}];
  });
  if(!facts.length)return null;
  const rows=[...new Map(facts.map(x=>[x.part+'|'+x.num+'|'+x.key,x])).values()];
  return {answer:rows.map(x=>(ar?x.labelAr:x.part||'Published duration')+': '+x.num+' '+(ar?units[x.key]:x.key)+'.').join('\n'),
    sources:[{title:shortTrack(track),url:resolve(track.url)}],selection:track.id,refused:false};
}

// Fall back to structured published fields only after composition has failed.
// Values come from program policy records/official overview metadata, never
// a stored answer for a pair of programs or an inferred intake status.
export function publishedComparison(targets,overviewHitsFor,ar,resolve){
  if(targets.length<2||targets.some(p=>!isProgram(p)))return null;
  const tr=(a,e)=>ar?a:e;
  const unit={onsite:tr('حضوري','On-site'),online_live:tr('أونلاين مباشر','Live online')};
  const rows=targets.map(p=>{
    const fact=policyFact(p);
    const hits=overviewHitsFor(p).filter(h=>h.metadata?.mode||h.metadata?.duration_weeks||h.metadata?.duration_months||h.metadata?.hours_per_week);
    const uniqueValue=k=>{
      const values=[...new Set(hits.map(h=>h.metadata?.[k]).filter(v=>Number.isInteger(v)&&v>0&&v<600))];
      return values.length===1?values[0]:null;
    };
    const modes=[...new Set(hits.flatMap(h=>Array.isArray(h.metadata?.mode)?h.metadata.mode:[]).filter(k=>Object.hasOwn(unit,k)))];
    const months=uniqueValue('duration_months'),weeks=uniqueValue('duration_weeks'),weekly=uniqueValue('hours_per_week');
    const duration=months?months+tr(' شهور',' months'):weeks?weeks+tr(' أسابيع',' weeks'):'';
    const workload=weekly?weekly+tr(' ساعة أسبوعيًا',' hours weekly'):'';
    return {p,url:official(p.overview)??fact.url,audience:audienceDescription(fact,ar),mode:modes.map(k=>unit[k]).join(tr(' أو ',' or ')),duration,workload};
  });
  const axes=[['audience',tr('الفئة المذكورة في الشروط','Published audience')],
    ['mode',tr('طريقة الدراسة','Delivery format')],['duration',tr('المدة الكلية','Total duration')],
    ['workload',tr('ساعات التدريب الأسبوعية','Weekly hours')]]
    .filter(([k])=>rows.every(r=>r.url)&&rows.some(r=>r[k]));
  if(!axes.length)return null;
  return {answer:axes.map(([k,title])=>title+':\n'+rows.map(r=>'- '+label(r.p)+': '+(r[k]||tr('غير مؤكّد','Unverified'))).join('\n')).join('\n\n'),
    sources:rows.map(r=>({title:label(r.p),url:resolve(r.url)})),
    selection:'',refused:false,disposition:'partially_supported'};
}
