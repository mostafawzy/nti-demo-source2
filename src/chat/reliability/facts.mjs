import institutional from './institutional-facts.json' with {type:'json'};
import locationKnowledge from './locations.json' with {type:'json'};
export const locationDataVersion=locationKnowledge.data_version;
import snapshots from '../generated-track-snapshots.json' with {type:'json'};
import {programList,tracks,ORIGIN} from '../semantic/entities.mjs';
import rules from '../generated-program-eligibility.json' with {type:'json'};
import requirements from '../generated-track-requirements.json' with {type:'json'};
import eligibilityReview from './eligibility-review.json' with {type:'json'};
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
// Track-level faculty/discipline matching is conservative: only reviewed,
// source-backed records may produce a positive or negative classification.
export function assessTrackEligibility(track){
  if(!isTrack(track))return {status:'not_specified',review_state:'unavailable',requirements:[]};
  const fact=policyFact(track),record=eligibilityReview.tracks?.[track.id];
  const validStatus=['matches_published_rule','excluded_by_published_rule'].includes(record?.status);
  const evidence=Array.isArray(record?.evidence)?record.evidence:[];
  const source=official(record?.source_url);
  const currentEvidence=evidence.length>0&&evidence.every(item=>typeof item==='string'&&item.trim()&&fact.lines.some(line=>line.includes(item)));
  const reviewed=record?.review_state==='reviewed'&&validStatus&&source===fact.url&&currentEvidence&&
    Array.isArray(record.faculties)&&Array.isArray(record.disciplines);
  return {status:reviewed?record.status:'not_specified',review_state:reviewed?'reviewed':'unreviewed',
    requirements:fact.lines,faculties:reviewed?record.faculties:[],disciplines:reviewed?record.disciplines:[],
    source_url:fact.url,evidence:reviewed?evidence:[]};
}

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
  const statusText=status=>status==='open'?(ar?'مفتوح':'open'):
    status==='closed'?(ar?'مغلق':'closed'):(ar?'غير محدد':'not specified');
  const lines=facts.flatMap((fact,index)=>{
    const name=label(scope[index]);
    if(fact.observedStatus==='mixed'){
      return [name+': '+(ar?'حالة التسجيل المسجلة تختلف حسب المسار:':'The catalog records different registration states by track:'),
        ...fact.trackStatuses.map(track=>'- '+track.title+': '+statusText(track.status))];
    }
    if(fact.observedStatus){
      return [name+': '+(ar?'الكتالوج يسجل حالة التسجيل':'The catalog records registration as')+' '+statusText(fact.observedStatus)+'.'];
    }
    return [name+': '+(ar?'حالة التسجيل غير محددة في بيانات الكتالوج.':'The catalog does not specify a registration state.')];
  });
  return {answer:lines.join('\n'),
    sources:facts.flatMap((f,i)=>f.url?[{title:label(scope[i]),url:f.url}]:[]),
    selection:entities.length===1?entities[0].id:'',refused:false,
    disposition:'status_unconfirmed'};
}

export function listCatalog(entities,ar,resolve,{filteredTracks=null}={}){
  const programs=entities.length?entities:programList;
  if(!filteredTracks&&!entities.length){
    const answer=ar?tracks.length+' مسار · '+programs.length+' برامج':
      tracks.length+' tracks · '+programs.length+' programs';
    return {answer,
      choices:programs.map(p=>({title:label(p),id:p.id,kind:'clarification',control:'browse'})),sources:[],refused:false,selection:'browse'};
  }
  const listed=filteredTracks??tracks.filter(t=>programs.some(p=>p.id===t.program.id));
  const groups=programs.map(p=>({name:label(p),tracks:listed.filter(t=>t.program.id===p.id).map(t=>({title:shortTrack(t),url:resolve(t.url)}))})).filter(g=>g.tracks.length);
  if(!groups.length)return null;
  const intro=filteredTracks?(ar?'دي المسارات المطابقة، حسب البرنامج:':'Matching tracks by program:'):(ar?'دي كل المسارات المدرجة للبرنامج:':'All listed tracks for the selected program:');
  const locationPrograms=programs.filter(p=>p.locations);
  const locationNote=locationPrograms.length
    ?(ar?'لعرض المسارات حسب المحافظة، افتح دليل المحافظات.':'To view tracks by governorate, open the governorate directory.')
    :'';
  const locationSources=locationPrograms.map(p=>({title:label(p)+(ar?' · المسارات حسب المحافظة':' · Tracks by Governorate'),url:resolve(p.locations)}));
  const note=locationNote;
  return {answer:[intro,...groups.map(g=>g.name+'\n'+g.tracks.map(t=>'- '+t.title).join('\n')),note].filter(Boolean).join('\n\n'),trackList:{intro,groups,note},
    sources:[...groups.flatMap(g=>g.tracks),...locationSources],selection:entities.length===1?entities[0].id:'',refused:false};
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
    // Audience discovery is a filtered directory, not a comparison of every
    // funded programme. Include only programmes with a published compatible
    // audience rule; unknown or conflicting audiences must not be presented
    // as matches.
    const rule=rules[p.id];
    if(audience==='graduates')return ['graduates','graduatesOrFinalStudents'].includes(rule?.audience);
    if(audience==='students')return ['studentYears','graduatesOrFinalStudents'].includes(rule?.audience);
    return false;
  });
}

export function eligibility(entities,ar,{applicant=null,audience=null,funded=false}={}){
  const scope=!entities.length&&(audience||funded)?matchingPrograms([],{audience,funded}):entities;
  const rows=scope.map(e=>({e,f:policyFact(e)}));
  if(!rows.length)return null;
  const unknown=ar?'الشروط دي مش مؤكدة في المصادر المتاحة.':'The available sources do not confirm these requirements.';
  const assessments=rows.filter(({e})=>isTrack(e)).map(({e})=>({entity_id:e.id,...assessTrackEligibility(e)}));
  const line=({e,f})=>{
    const base=isTrack(e)?f.lines.join('\n'):audienceDescription(f,ar);
    const assessment=isTrack(e)?assessTrackEligibility(e):null;
    const reviewNote=assessment?.status==='not_specified'
      ?(ar?'مطابقة الكلية أو التخصص لهذا المسار غير محددة؛ الشروط المنشورة معروضة كما وردت دون استنتاج قبول أو استبعاد.':'Faculty or discipline match for this track is not specified; published criteria are shown as written without inferring acceptance or exclusion.')
      :assessment?.status==='matches_published_rule'?(ar?'مطابق للشروط المنشورة التي تمت مراجعتها.':'Matches the reviewed published rule.')
      :assessment?.status==='excluded_by_published_rule'?(ar?'غير مطابق للشروط المنشورة التي تمت مراجعتها.':'Does not match the reviewed published rule.'):'';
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
    const name=label(e);
    const safeName=name.replaceAll('\\\\','\\\\\\\\').replaceAll('[','\\\\[').replaceAll(']','\\\\]');
    const linkedName=f.url?'['+safeName+']('+f.url+')':safeName;
    return '- '+linkedName+' — '+(grant?grant[ar?'ar':'en']+' · ':'')+(base||unknown)+mismatchNote+(reviewNote?'\\n  '+reviewNote:'')+(notMet?(ar?'؛ الشرط المنشور ده مش متحقق في الحالة اللي ذكرتها.':'; this published criterion is not met in the situation you described.'):'');
  };
  return {answer:rows.map(line).join('\n\n'),
    sources:rows.flatMap(({e,f})=>f.url?[{title:label(e),url:f.url}]:[]),
    ...(assessments.length?{eligibility_assessments:assessments}:{}),selection:entities.length===1?entities[0].id:'',refused:false};
}
const normalizeLocationText=s=>String(s??'').normalize('NFKC').toLowerCase()
  .replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
  .replace(/[\u064b-\u065f]/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();

export const isStudentProgramsRequest=question=>{
  const text=normalizeLocationText(question);
  return /\b(?:programs?|programmes?|courses?|tracks?)\s+(?:for|available to)\s+students?\b|\bstudents?\s+(?:programs?|programmes?|courses?|tracks?)\b|البرامج?\s+(?:\p{L}+\s+)?بالطلبه|برامج?\s+الطلبه|مسارات?\s+الطلبه|برامج?\s+للطلاب|برامج?\s+للطلبه/u.test(text);
};

export const isGraduateProgramsRequest=question=>{
  const text=normalizeLocationText(question);
  return /\b(?:programs?|programmes?|courses?|tracks?)\s+(?:for|available to)\s+graduates?\b|\bgraduates?\s+(?:programs?|programmes?|courses?|tracks?)\b|البرامج?\s+(?:\p{L}+\s+)?بالخريجين|برامج?\s+الخريجين|مسارات?\s+الخريجين|برامج?\s+للخريجين/u.test(text);
};

export const isContactQuestion=question=>{
  const text=normalizeLocationText(question);
  return /\b(?:phone|telephone|tel|call|fax|contact)\b|(?:رقم.{0,18}(?:تليفون|هاتف|اتصال|تواصل)|(?:تليفون|هاتف|فاكس).{0,18}رقم)/u.test(text);
};
export function contactReply(question,payloads,ar,resolve){
  if(!isContactQuestion(question))return null;
  const source='https://www.nti.sci.eg/contact_us.html';
  const pages=(payloads??[]).filter(row=>official(row.url)?.split('#')[0]===source);
  if(!pages.length)return null;
  const text=pages.map(row=>String(row.text??'')).join('\n\n');
  const matches=[...text.matchAll(/(?:telephone|phone|tel)\s*:\s*([\d][\d\s-]*?)(?=\n\s*(?:fax|address|creativa)\s*:|\n\s*#|$)/giu)];
  const entries=matches.map(match=>{
    const before=text.slice(0,match.index);
    const headings=[...before.matchAll(/(?:^|\n)([A-Z][A-Za-z ]{2,35})\s*\n\s*Address\s*:/gu)];
    const heading=headings.at(-1)?.[1]?.trim()??'NTI';
    const numbers=match[1].match(/\d{7,}/gu)??[];
    return {heading,numbers};
  }).filter(row=>row.numbers.length);
  if(!entries.length)return null;
  const answer=entries.map(row=>row.heading+'\n'+row.numbers.join(' · ')).join('\n\n');
  return {answer:ar?'أرقام التليفون المنشورة على صفحة التواصل الرسمية:\n\n'+answer:
    'Telephone numbers published on the official Contact Us page:\n\n'+answer,
    sources:[{title:ar?'صفحة التواصل الرسمية للمعهد':'Official NTI Contact Us page',url:resolve(source)}],
    refused:false,disposition:'supported'};
}

const locationAnswerNames=new Set((locationKnowledge.locations??[]).flatMap(row=>[
  row.name,row.city,row.city_ar,...(row.aliases??[])
].filter(Boolean).map(normalizeLocationText)));
export const isLocationFollowUp=question=>{
  const raw=String(question??'').trim();
  const text=normalizeLocationText(raw).replace(/^(?:(?:what|how) about|and|also|طب|طيب|بالنسبه(?: ل)?|وبالنسبه(?: ل)?)\s+/u,'').replace(/^(?:انا )?(?:في|ب|من) /u,'').trim();
  if(!text)return false;
  if(locationAnswerNames.has(text))return true;
  // Match a known multi-word city or locality after conversational prepositions.
  if([...locationAnswerNames].some(name=>name.length>=3&&(text===name||text.endsWith(' '+name)||name.endsWith(' '+text))))return true;
  // Only a known locality is a valid location follow-up; arbitrary Arabic messages start a new topic.
  return false;
};

export const isLocationQuestion=question=>{
  const text=normalizeLocationText(question);
  return /\b(?:addresses?|adresses?|adress|addreses|locations?|sites?|branches?|campuses|offices|headquarters)\b|\bwhere\s+(?:is|are)\b|\bcreativa\s+(?:innovation\s+)?(?:hubs?|centers?|centres?)\b|عناوين|عنوان|مواقع|موقع|اماكن|مكان|مقرات|المقرات|المقار|مقر|فروع|فرع|مكاتب|مكتب|مراكز\s+ابداع|مراكز\s+كريتيفا|فين.{0,30}(?:فرع|مقر|مركز|معمل|مختبر)|(?:فرع|مقر|مركز|معمل|مختبر).{0,30}فين/u.test(text);
};

const locationStopWords=new Set(['nti','institute','national','telecommunication','address','addresses','location','locations',
  'site','sites','branch','branches','campus','campuses','office','offices','headquarters','where','located','what','is','the','of','in','at',
  'how','many','number','count','listed','total','all','every','rest','remaining','about','are','there','show','me','give','provide','please','display','find','list','here','that','area','center','centers','centre','centres','premises','main','طب','طيب','بالنسبه','بالنسبة',
  'عنوان','عناوين','العناوين','موقع','مواقع','مكان','اماكن','مقر','مقار','مقرات','المقار','الرئيسي','الرئيسية','الرئيسيه','رئيسي','رئيسية','رئيسيه','مراكز','المراكز','مركز','المقرات','المقر','محافظه','محافظة','خارج','برا','outside','فروع','الفروع','فرع','مكاتب','مكتب','المعهد','للمعهد','في','من','عن','كل','كلها','كلهم','جميع','كافه','كافة','باقي','الباقي','creativa','hub','hubs','digital','egypt','مصر','misr','innovation','كريتيفا','كرياتيفا','كرياتيڤا','ابداع','اين','يقع','adresses','adress','addreses']);
export function locationContextFromTurns(turns){
  for(const turn of [...(Array.isArray(turns)?turns:[])].reverse()){
    const question=normalizeLocationText(turn?.user??'');
    if(!question||!isLocationQuestion(turn?.user??'')&&!isLocationFollowUp(turn?.user??''))continue;
    const names=[...locationAnswerNames].filter(name=>name.length>=3).sort((a,b)=>b.length-a.length);
    const exact=names.find(name=>question===name||question.includes(name)||question.endsWith(' '+name));
    if(exact)return exact;
    const words=question.split(/\s+/u).filter(word=>word.length>=3);
    const suffix=names.find(name=>words.some(word=>name.endsWith(' '+word)));
    if(suffix)return suffix;
  }
  return '';
}
function locationEditDistance(a,b){
  const previous=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    let diagonal=previous[0];previous[0]=i;
    for(let j=1;j<=b.length;j++){
      const above=previous[j];
      previous[j]=Math.min(previous[j]+1,previous[j-1]+1,diagonal+(a[i-1]===b[j-1]?0:1));
      diagonal=above;
    }
  }
  return previous[b.length];
}
function resolveLocationTerm(term,rows){
  // Fuzzy correction is limited to canonical city fields. Matching against
  // descriptive aliases (e.g. "القرية الذكية") can turn an unrelated city
  // into a false positive such as العريش -> القرية.
  const vocabulary=[...new Set(rows.flatMap(row=>[row.city,row.city_ar]
    .flatMap(value=>normalizeLocationText(value).split(/\s+/u)).filter(token=>token.length>=3)))];
  if(vocabulary.includes(term))return term;
  if(term.length<6)return term;
  // Permit two edits only for longer tokens, and only against canonical
  // city names. Short unsupported names such as العريش must not map to a hub.
  const maxDistance=term.length>=7?2:1;
  const candidates=vocabulary.filter(candidate=>{
    const distance=locationEditDistance(term,candidate);
    return Math.abs(candidate.length-term.length)<=2&&distance<=maxDistance&&
      distance/Math.max(term.length,candidate.length)<=0.3;
  });
  return candidates.length===1?candidates[0]:term;
}

export function explicitLocationScope(question){
  const normalized=normalizeLocationText(question);
  const tokens=new Set(normalized.split(/\s+/u));
  const creativa=/\b(?:creativa|hubs?|centers?|centres?)\b|مراكز ابداع|مركز ابداع|كريتيفا/u.test(normalized);
  const hasPremisesNoun=[...tokens].some(token=>['premise','premises','headquarters','مقر','مقار','مقرات','المقر','المقرات','المقار'].includes(token));
  const hasMainModifier=[...tokens].some(token=>['main','principal','الرئيسي','الرئيسية','الرئيسيه','رئيسي','رئيسية','رئيسيه'].includes(token));
  const premises=/\b(?:premises|headquarters|main offices?)\b|المقار الرئيسية|مقار المعهد الرئيسية|مقرات المعهد الرئيسية|المقر الرئيسي|المقار الرئيسيه/u.test(normalized)
    ||hasPremisesNoun&&hasMainModifier;
  if(creativa&&premises)return 'all_locations';
  if(premises)return 'nti_premises';
  if(creativa)return 'creativa_hub';
  return null;
}
export function locationReply(question,ar,resolve,context='',scopeHint=null){
  const rawQuestion=normalizeLocationText(question);
  const deictic=/\b(?:there|here|that area|that location)\b|هناك|فيها|فيه|بالمنطقه/u.test(rawQuestion);
  const normalized=normalizeLocationText([question,deictic?context:''].filter(Boolean).join(' '));
  const rows=locationKnowledge.locations??[];
  const countOnly=/\b(?:how many|number of|count of|total number of)\b|عدد|كام/u.test(normalized);
  const creativaRequested=/\b(?:creativa|hubs?|centers?|centres?)\b|مراكز ابداع|مركز ابداع|كريتيفا/u.test(normalized);
  const explicitScope=explicitLocationScope(normalized);
  const premisesRequested=explicitScope==='nti_premises';
  const validScope=['nti_premises','creativa_hub','all_locations'].includes(scopeHint)?scopeHint:null;
  // Explicit category wording in the original question outranks the agent's
  // hint. The hint resolves only requests whose category is genuinely unclear.
  const requestedScope=explicitScope??validScope;
  const categoryRows=requestedScope==='nti_premises'?rows.filter(row=>row.kind==='nti_premises')
    :requestedScope==='creativa_hub'?rows.filter(row=>row.kind==='creativa_hub'):rows;
  const terms=normalized.split(/\s+/u).filter(x=>x.length>1&&!locationStopWords.has(x));
  const nearest=/\b(?:nearest|closest|near me)\b|اقرب|الاقرب/u.test(normalized);
  const outsideCairo=/خارج القاهره|برا القاهره|outside cairo/u.test(normalized);
  const searchTerms=(outsideCairo?terms.filter(term=>!['القاهره','cairo'].includes(term)):terms)
    .map(term=>resolveLocationTerm(term,rows));
  if(outsideCairo&&!searchTerms.length)return {
    answer:ar?'تقصد أنهي محافظة أو مدينة؟':'Which governorate or city do you mean?',
    sources:[],refused:false,disposition:'clarification_required'
  };
  if(nearest)return {
    answer:ar?'أكيد، إنت موجود فين؟ اكتب اسم المحافظة أو المدينة، زي القاهرة أو المنصورة أو قنا.':'Sure — where are you located? Enter your city or governorate.',
    sources:[],refused:false,disposition:'clarification_required'
  };
  const explicitAll=/\b(?:all|every|rest|remaining)\b|كل|جميع|كافه|كافة|كلها|كلهم|باقي|الباقي/u.test(normalized);
  const allRequested=explicitAll||!!requestedScope||countOnly&&!searchTerms.length||
    !searchTerms.length&&(/\b(?:list|addresses|locations|branches|sites|hubs?|centers?|centres?)\b|عناوين|فروع|مواقع|مراكز|مقار|مقرات|المقرات|المراكز|اماكن|اماكن المعهد/u.test(normalized));
  let matched=searchTerms.length?categoryRows.filter(row=>{
    const haystack=normalizeLocationText([row.name,row.city,row.city_ar,...(row.aliases??[])].join(' '));
    return searchTerms.every(term=>haystack.includes(term));
  }):(allRequested||creativaRequested||premisesRequested?categoryRows:[]);
  if(!matched.length){
    // A filtered request must never fall back to the entire directory.
    if(allRequested&&!searchTerms.length)matched=categoryRows;
    else if(searchTerms.length){
      const source=locationKnowledge.source_url;
      return {
        answer:ar
          ?'مش لاقي مقرًا أو مركزًا منشورًا للمعهد في المنطقة دي ضمن دليل العناوين الرسمي. تحب أعرض لك باقي مقار المعهد ومراكز Creativa؟'
          :'I could not find a published NTI premises or Creativa hub in that area. Would you like me to show the remaining locations?',
        sources:[{title:ar?'صفحة عناوين المعهد الرسمية':'Official NTI Contact Us page',url:resolve(source)}],
        refused:false,disposition:'not_found',requested_match:false,fallback:'offer_full_directory',
        completeness:{expected:categoryRows.length,returned:0,complete:false},data_version:locationKnowledge.data_version
      };
    }else return null;
  }
  const premises=matched.filter(row=>row.kind==='nti_premises');
  const hubs=matched.filter(row=>row.kind==='creativa_hub');
  const source=locationKnowledge.source_url;
  const sourceRow={title:ar?'صفحة عناوين المعهد الرسمية':'Official NTI Contact Us page',url:resolve(source)};
  if(countOnly){
    const detail=creativaRequested
      ?(ar?'مراكز Creativa':'Creativa hubs')
      :premisesRequested?(ar?'مقار NTI الرئيسية':'NTI premises')
      :(ar?'المواقع المنشورة':'published location'+(matched.length===1?'':'s'));
    const breakdown=!creativaRequested&&!premisesRequested
      ?(ar?' ('+premises.length+' مقار رئيسية و'+hubs.length+' مركز Creativa)':' ('+premises.length+' NTI premises and '+hubs.length+' Creativa hubs)')
      :'';
    return {
      answer:ar?'الدليل الرسمي يضم '+matched.length+' '+detail+breakdown+'.':'The official directory lists '+matched.length+' '+detail+breakdown+'.',
      sources:[sourceRow],refused:false,disposition:'supported',
      completeness:{expected:rows.length,returned:matched.length,complete:matched.length===rows.length},
      scope:requestedScope??'all_locations',data_version:locationKnowledge.data_version
    };
  }
  const render=row=>row.name+'\n'+(ar?'العنوان: ':'Address: ')+row.address_raw;
  const sections=[];
  if(allRequested){
    if(searchTerms.length)sections.push(ar?'دي كل المواقع المطابقة للمنطقة المطلوبة: '+matched.length+' موقعًا.':'All '+matched.length+' published locations matching the requested area.');
    else if(creativaRequested)sections.push(ar?'دي كل مراكز Creativa المنشورة: '+matched.length+' مركزًا.':'All '+matched.length+' published Creativa hubs.');
    else if(premisesRequested)sections.push(ar?'دي كل مقار NTI الرئيسية المنشورة: '+matched.length+' مقار.':'All '+matched.length+' published NTI premises.');
    else sections.push(ar
      ?'دي كل العناوين المنشورة في صفحة المعهد: '+matched.length+' موقعًا ('+premises.length+' مقار رئيسية و'+hubs.length+' مركز Creativa).'
      :'All '+matched.length+' locations published on the Contact Us page ('+premises.length+' NTI premises and '+hubs.length+' Creativa hubs).');
  }
  if(premises.length)sections.push((ar?'مقار المعهد الرئيسية':'NTI premises')+' ('+premises.length+')\n'+premises.map(render).join('\n\n'));
  if(hubs.length)sections.push((ar?'مراكز إبداع مصر الرقمية (Creativa)':'Creativa Digital Egypt Innovation Hubs')+' ('+hubs.length+')\n'+hubs.map(render).join('\n\n'));
  return {answer:sections.join('\n\n'),sources:[sourceRow],refused:false,disposition:'supported',
    completeness:{expected:rows.length,returned:matched.length,complete:matched.length===rows.length},
    scope:requestedScope??'all_locations',data_version:locationKnowledge.data_version};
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
