import {protectedFact} from './evidence.mjs';
import {catalogSubjectReply,catalogProgramIds,catalogScope,isCatalogBrowse} from '../catalog-search.mjs';
import {entity,tracks as directory} from '../semantic/entities.mjs';
import {literalTracks} from './understanding.mjs';
import {isProgram,isTrack,shortTrack} from './facts.mjs';

const MAX_ACTIONS=3;
const normalization=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f]/gu,'')
  .replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export const exactPrograms=q=>catalogProgramIds(q).map(entity).filter(isProgram);
export const exactTracks=literalTracks;
export function ordinalIndex(question){
  const q=normalization(question);
  const boundedNumber=q.match(/(?:^|\s)(\d+)(?:st|nd|rd|th)?\s+(?:one|option|choice|track|program|programme|course|واحد|واحده|اختيار|مسار|تراك|برنامج|كورس)(?=$|\s)/u);
  const labeledNumber=q.match(/(?:^|\s)(?:option|choice|track|program|programme|number|اختيار|رقم)\s+(\d+)(?=$|\s)/u);
  const numeric=boundedNumber??labeledNumber;
  if(numeric){
    const n=Number(numeric[1]);
    return Number.isInteger(n)&&n>0&&n<=40?n-1:-1;
  }
  const words={first:1,second:2,third:3,fourth:4,fifth:5,sixth:6,seventh:7,eighth:8,ninth:9,tenth:10,
    اول:1,الاول:1,اولي:1,الاولى:1,تاني:2,تانيه:2,التاني:2,الثاني:2,ثاني:2,ثانيه:2,تالت:3,تالته:3,التالت:3,الثالث:3,ثالث:3,ثالثه:3,
    رابع:4,رابعه:4,الرابع:4,خامس:5,خامسه:5,الخامس:5,سادس:6,سادسه:6,السادس:6};
  const exactWord=q.replace(/^ال/u,'');
  if(Object.hasOwn(words,q))return words[q]-1;
  if(Object.hasOwn(words,exactWord))return words[exactWord]-1;
  const wordMatch=q.match(/(?:^|\s)(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|اول|الاول|اولي|الاولى|تاني|تانيه|التاني|الثاني|ثاني|ثانيه|تالت|تالته|التالت|الثالث|ثالث|ثالثه|رابع|رابعه|الرابع|خامس|خامسه|الخامس|سادس|سادسه|السادس)\s+(?:one|option|choice|track|program|programme|course|واحد|واحده|اختيار|مسار|تراك|برنامج|كورس)(?=$|\s)/u);
  if(wordMatch)return words[wordMatch[1]]-1;
  const arabicTrailing=q.match(/(?:البرنامج|برنامج|المسار|مسار|التراك|تراك|الاختيار|اختيار)\s+(?:ال)?(اول|تاني|ثاني|تالت|ثالث|رابع|خامس|سادس)(?=$|\s)/u);
  if(arabicTrailing){
    const value={اول:1,تاني:2,ثاني:2,تالت:3,ثالث:3,رابع:4,خامس:5,سادس:6}[arabicTrailing[1]];
    return value-1;
  }
  return -1;
}
export const personalApplicationStatus=q=>/\b(?:my|personal)\s+(?:application|registration|enrollment)\s+(?:status|progress)\b|\b(?:status of|track|check)\s+my\s+(?:application|registration|enrollment)\b|\bhas my application been (?:accepted|approved)\b|\bdid i get accepted\b|حاله طلبي|حاله تقديمي|حاله التقديم بتاعي|حاله الطلب بتاعي|حاله التسجيل بتاعي/u.test(normalization(q));
const withoutNames=(catalogText,tracks)=>{
  const phrases=tracks.flatMap(t=>[t.title,t.code]).filter(Boolean).map(normalization).sort((a,b)=>b.length-a.length);
  let text=' '+catalogText+' ';
  for(const part of phrases)text=text.replaceAll(' '+part+' ',' ');
  return text.trim();
};
const statusGuard=remainder=>/\b(?:when (?:does|do|will|can)|next intake|deadline|accepting applications|registration status|still open|open for enrollment|open for registration|registration open|open now|currently (?:open|closed))\b|(?:بيفتح|بتفتح|كل قد ايه|ميعاد|موعد|هتفتح|هيفتح|هتتفتح)(?:\s|$)|(?:التسجيل|التقديم).*?(?:امتي|متى|دلوقتي|حاليا)|(?:امتي|متى).*?(?:التقديم|التسجيل)/iu.test(remainder);
const availabilityGuard=remainder=>/\b(?:available|availability|open|closed)\b|متاحه?|متوفره?|مفتوحه?|مقفوله?|مغلقه?/iu.test(remainder);
const simpleTrackStatus=remainder=>/\b(?:open|closed)\b|مفتوح|مغلق|مقفول/u.test(remainder);
const applicantGuard=q=>/\b(?:eligib\w*|qualify|previous scholarship|second scholarship|can i apply|who can apply|requirements|conscription|military service)\b|\b(?:available|eligible)\b.{0,35}\b(?:graduates?|students?|alumni)\b|\b(?:graduates?|students?|alumni)\b.{0,35}\b(?:eligible|available)\b|شروط|متاح.{0,24}(?:للخريجين|للطلاب|للطلبه)|مناسب.{0,24}(?:للخريجين|للطلاب)|ينفع اقدم|اقدر اقدم|منحه (?:تانيه|ثانيه)|منحه من قبل|اهليتي|مؤهل اقدم|(?:^| )(?:جيش|تجنيد|الخدمه العسكريه)(?: |$)/u.test(q);
const applicationIntentGuard=q=>/\b(?:i want to apply|i need to apply|i would like to apply|how (?:do|can) i apply|apply (?:for|to)|enroll (?:in|for)|register (?:for|in))\b|(?:^| )(?:عايز|عايزه|عاوزه|عاوز|محتاج|اريد|نفسي) اقدم(?: |$)|(?:^| )ازاي اقدم(?: |$)|(?:^| )التقديم على(?: |$)/u.test(q);
export const applicationTopic=q=>normalization(q).replace(/^(?:انا\s+)?(?:i want to apply(?: for| to)?|i need to apply(?: for| to)?|i would like to apply(?: for| to)?|how (?:do|can) i apply(?: for| to)?|apply(?: for| to)?|enroll(?: in| for)?|register(?: for| in)?|عايزه? اقدم(?: على| في| ف| ل)?|عاوزه? اقدم(?: على| في| ف| ل)?|عاوز اقدم(?: على| في| ف| ل)?|محتاج اقدم(?: على| في| ف| ل)?|اريد اقدم(?: على| في| ف| ل)?|نفسي اقدم(?: على| في| ف| ل)?|ازاي اقدم(?: على| في| ف| ل)?|التقديم على|التقديم في|التقديم ف)\s*/u,'').replace(/^(?:(?:the )?(?:track|course|program)|تراك|مسار|كورس|برنامج)\s+/u,'').replace(/^(?:ال\s*)?(?:nti|المعهد)$/u,'').trim();

const catalogGuard=q=>/\b(?:tracks?|courses?|programs?|programmes?|catalog|scholarships?|grants?)\b|تراك(?:ات)?|مسار(?:ات)?|برامج|كورس(?:ات)?|الدورات|منح(?:ه)?/u.test(q);
const conceptIntentGuard=q=>/^(?:what(?:'s| is)\s+|explain(?:\s+the)?\s+|define\s+|meaning of\s+|يعني\s+ايه\s+|اشرح(?:لي)?\s+|ما\s+هو\s+|ما\s+هي\s+|ايه\s+هو\s+|ايه\s+معني\s+|معني\s+)/iu.test(q);
const comparisonIntent=q=>/\b(?:compare|vs|versus|difference between)\b|الفرق بين|يفرق بين|اختلاف بين|قارن|(?:^| )مقارنه(?: |$)/u.test(q);
const compound=(q,remainder)=>/\b(?:and|or|versus|vs)\b|(?:^| )او(?: |$)/u.test(remainder)||(q.match(/[؟?]/gu)?.length??0)>1;

// Resolve application subjects through the same catalog used for discovery.
export function catalogTracks(route,terms){
  if(route.named.length)return route.named;
  if(!terms)return [];
  const groups=catalogSubjectReply(terms,url=>url,{subject:terms,registrationNote:false})?.trackList?.groups??[];
  const urls=new Set(groups.flatMap(g=>g.tracks.map(t=>t.url)));
  return directory.filter(t=>urls.has(t.url)&&(!route.programs.length||route.programs.some(p=>p.id===t.program.id)));
}

// Resolve names once after keyboard recovery. Only a bare comparison can bypass planning.
const durationTerms=/\b(?:duration|how long|how many hours)\b|مده|مدته|مدتها|مدتهم|كام ساعه|قد ايه التدريب/u;
const prereqTerms=/\b(?:prerequisites?|required skills|prior knowledge|prior experience)\b|متطلبات فنيه|مهارات مطلوبه قبل|خلفيه مطلوبه/u;
const requirementTerms=/\b(?:prerequisites?|requirements?|entry criteria)\b|شروط|متطلبات/u;
const curriculumTerms=/\b(?:what (?:does|will) (?:this|the) (?:track|course|module) (?:cover|include)|course content|track content|curriculum|syllabus)\b|محتو[ىي]|المحتو[ىي]|المواد|بيتشرح|بيغطي|بيشرح|بندرس|بيتدرس/u;
export const trackField=q=>curriculumTerms.test(q)?'curriculum':durationTerms.test(q)?'duration':prereqTerms.test(q)?'prerequisites':requirementTerms.test(q)?'requirements':null;
export const shortFollowUp=(q,field)=>!!field&&q.trim().split(/\s+/u).length<=7;
export const requirementDimension=q=>/\b(?:military|age|nationality|previous|before|work experience|faculty|degree|documents)\b|جيش|عسكريه|السن|العمر|جنسيه|قبل|ثانيه|تانيه|كليه|مستندات/u.test(q);

export function analyzeQuestion(q){
  const {ids,text}=catalogScope(q);
  const programs=[...ids].map(entity).filter(isProgram),tracks=exactTracks(q);
  // A title prefix can scope a status check, but never identifies a unique track.
  if(!tracks.length&&catalogGuard(normalization(q))&&simpleTrackStatus(normalization(q))){
    const terms=new Set(normalization(text).split(' '));
    const candidates=directory.filter(t=>{
      const prefix=normalization(t.title).split(' ')[0];
      return prefix.length>=4&&terms.has(prefix);
    });
    if(new Set(candidates.map(t=>normalization(t.title).split(' ')[0])).size===1)tracks.push(...candidates);
  }
  const named=tracks.filter(t=>!programs.length||programs.some(p=>p.id===t.program.id));
  const normalized=normalization(q);
  const catalogText=normalization(text);
  const audience=/\b(?:graduates?|alumni|degree holders)\b|الخريجين|خريجين|الخريجات|خريجات/.test(normalized)?'graduates':
    /\b(?:students?|undergraduates?)\b|الطلبه|الطلاب|الطالبات|طلبه|طلاب|طالبات/.test(normalized)?'students':null;
  const audienceRemainder=normalized.replace(/\b(?:scholarships?|grants?|programs?|programmes?|courses?|training|opportunities?|students?|undergraduates?|graduates?|alumni|degree holders|for|the|of)\b|المنح|منح|منحه|منحة|البرامج|البرنامج|برامج|برنامج|كورس|تدريب|فرص|مسارات|المخصصه|مخصصه|الخاصه|بالخريجين|للخريجين|الخريجين|خريجين|الخريجات|خريجات|للطلاب|للطلبه|الطلبه|الطلاب|الطالبات|طلبه|طلاب|طالبات|مموله|ممول|مجاني|مجانيه|مجانية|رسوم|تكلفه|بكام|funded|free|paid|fees|tuition|cost|ل|لل/gu,' ').replace(/\s+/gu,' ').trim();
  const audienceOnly=!!audience&&catalogGuard(normalized)&&!audienceRemainder;
  const remainder=withoutNames(catalogText,tracks);
  const browse=isCatalogBrowse(text);
  const registrationIntent=/\b(?:registration|enrollment|application|intake)\b|التسجيل|التقديم|القبول|باب التقديم/u.test(remainder);
  const status=(statusGuard(remainder)||registrationIntent&&availabilityGuard(remainder))&&!browse,applicant=applicantGuard(normalized);
  const applicationIntent=applicationIntentGuard(normalized);
  const compare=programs.length>1&&programs.length<=MAX_ACTIONS&&comparisonIntent(normalized)&&!status;
  const bareComparison=compare&&!tracks.length&&!applicant&&
    /^(?:compare(?:\s+and)*|vs|versus|(?:what is the )?difference between(?:\s+and)*|(?:ايه |ما )?الفرق بين(?:\s+و)*|قارن بين(?:\s+و)*)$/u.test(remainder);
  return {q,normalized,browse,programs,tracks,named,remainder,status,applicant,applicationIntent,compare,bareComparison,audience,audienceOnly,
    conceptIntent:conceptIntentGuard(normalized)&&!catalogGuard(normalized)&&!!catalogSubjectReply(q,()=>'',{registrationNote:false})?.trackList?.groups.length,
    trackStatus:!!tracks.length&&simpleTrackStatus(remainder),catalog:catalogGuard(normalized),compound:compound(q,remainder)};
}

export function comparisonAction({programs,q},action){
  const explicit=programs;
  const contextual=(action?.ids??[]).map(entity).filter(x=>isProgram(x)||isTrack(x))
    .map(x=>isTrack(x)?x.program:x);
  const selected=explicit.length?explicit:contextual;
  const uniquePrograms=[...new Map(selected.map(p=>[p.id,p])).values()];
  return {tool:'compare_tracks',ids:uniquePrograms.map(p=>p.id),followUp:false,
    query:action?.query&&action.query!==q?action.query:'program objectives training audience eligibility duration delivery format'};
}

// Conversational text has no evidence. Never use it to answer an institutional request.
const institutional=/\b(?:nti|institute|our|we|us|tuition|enrol\w*|offers?|certificates?|courses?|tracks?|scholarships?)\b|المعهد|عندنا|بنقدم|التقديم|المنح|الشهادات|التسجيل|تراك|كورس|منحة/iu;
const unsafe=/[<>@{}]|https?:|www\.|\]\s*\(|(?:javascript|data|mailto):|\b[A-Z]\d{3,5}\b/iu;
export function guardConversation(action,route,state,browseTrack){
  if(!['explain_concept','social','out_of_scope','clarify'].includes(action.tool))return action;
  const answer=action.conversation??'';
  const unsafeAnswer=unsafe.test(answer)||/\d{7,}|(?:\w+\.)+(?:com|eg|org|net)\b/iu.test(answer)||protectedFact.test(answer)||institutional.test(answer)||catalogProgramIds(answer).length;
  if(action.tool!=='explain_concept')return unsafeAnswer?{...action,conversation:''}:action;
  if(route.status||route.applicant||route.catalog||route.programs.length||route.tracks.length||
     institutional.test(route.q)||protectedFact.test(route.q)||browseTrack||action.ids.length||
     action.followUp&&state.ids.length)
    return {...action,tool:'search_knowledge',query:route.q,conversation:''};
  if(!answer||unsafeAnswer)return {...action,tool:'clarify',conversation:''};
  return action;
}

// Carry filters only across a validated continuation. An explicit false
// clears a funding constraint without losing the selected audience.
function resolveContext(action,state){
  const {followUp,tool}=action;
  const inherited=followUp&&state.audience;
  const discovery=['list_programs','list_program_tracks','search_catalog','get_eligibility'];
  if(!discovery.includes(tool))return action;
  const audience=action.audience||inherited;
  const funded=action.funded??(followUp&&state.funded===true);
  if(!audience&&!funded)return action;
  const topic=action.topic||(followUp?state.topic:'');
  return {...action,audience:audience||undefined,funded,topic,tool:topic?'search_catalog':'get_eligibility'};
}

export function resolveActions(route,plan,{browseTrack,state,field,wantedKind,direct}){
  const {q,status,trackStatus,applicant,compound,compare}=route;
  const ids=browseTrack?[browseTrack.id]:[];
  const availabilityTarget=/\b(?:tracks?|courses?|programs?|scholarships?|grants?)\b|مسار(?:ات)?|تراك(?:ات)?|كورس(?:ات)?|برامج|برنامج|منح|منحه/u.test(q);
  const statusActionAllowed=status||trackStatus||availabilityGuard(q)&&!route.audience&&(route.catalog||route.programs?.length>0||route.tracks?.length>0||availabilityTarget);
  const actions=(plan?.actions.map(a=>resolveContext(guardConversation(a,route,state,browseTrack),state))??[{tool:'search_knowledge',ids,query:q,topic:browseTrack?state.topic:''}]).map(action=>
    action.tool==='get_registration_status'&&!statusActionAllowed
      ?{...action,tool:route.audience?'get_eligibility':route.catalog?'search_catalog':'search_knowledge',ids:[],query:q,followUp:false,...(route.audience?{audience:route.audience}:{})}
      :action);
  const single=actions.length===1?actions[0]:null;
  const scoped=tool=>[{tool,query:q,ids:plan?[]:ids,followUp:actions.some(a=>a.followUp)}];
  if((status||trackStatus)&&(!plan||!compound)&&!actions.some(a=>a.tool==='get_registration_status')&&!actions.some(a=>a.tool==='search_catalog'))
    return scoped('get_registration_status');
  if(route.applicationIntent&&!applicant&&!status&&!compound)
    return [{tool:'get_application_steps',query:q,topic:applicationTopic(q),ids:plan?[]:ids,followUp:false}];
  if(!plan&&applicant&&!compound&&field!=='prerequisites')
    return scoped('get_eligibility');
  if(compare&&(single||route.bareComparison)&&actions.every(a=>['compare_tracks','search_knowledge','search_catalog','get_eligibility','get_track_details'].includes(a.tool))){
    const contextualIds=single?.ids?.length?single.ids:state.programIds;
    return [comparisonAction(route,{...single,ids:contextualIds})];
  }
  if(direct||status||applicant)return actions.slice(0,MAX_ACTIONS);
  return actions.slice(0,MAX_ACTIONS).map(action=>{
    if(action.audience||action.funded)return action;
    // A request framed as a course/track/program search needs catalog evidence
    // even when the planner also recognizes a related official service. The
    // catalog path can then distinguish an absent course from a documented
    // service without treating the service as proof of training.
    if(route.catalog&&action.tool==='find_official_service')
      return {...action,tool:'search_catalog',entityKind:'training',query:q,topic:action.topic||q};
    // The planner's selected tool is intentional: do not coerce a general
    // knowledge action into catalog or service retrieval from a broad turn-level hint.
    // Entity kind only annotates the evidence domain; it does not replace the tool.
    if(action.tool==='search_catalog'&&action.entityKind==='services')
      return {...action,tool:'find_official_service'};
    if(action.tool==='find_official_service')return {...action,entityKind:'services'};
    if(action.tool==='search_catalog')return {...action,entityKind:'training'};
    return action;
  });
}

// Resolve all actions against the same immutable turn context. A result from
// one subquestion must never change the scope of another in this turn.
