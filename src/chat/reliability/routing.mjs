import {protectedFact} from './evidence.mjs';
import {catalogSubjectReply,catalogProgramIds,catalogScope,isCatalogBrowse} from '../catalog-search.mjs';
import {entity,tracks as directory} from '../semantic/entities.mjs';
import {literalTracks} from './understanding.mjs';
import {isProgram} from './facts.mjs';

const MAX_ACTIONS=3;
const normalization=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f]/gu,'')
  .replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export const exactPrograms=q=>catalogProgramIds(q).map(entity).filter(isProgram);
export const exactTracks=literalTracks;
const withoutNames=(catalogText,tracks)=>{
  const phrases=tracks.flatMap(t=>[t.title,t.code]).filter(Boolean).map(normalization).sort((a,b)=>b.length-a.length);
  let text=' '+catalogText+' ';
  for(const part of phrases)text=text.replaceAll(' '+part+' ',' ');
  return text.trim();
};
const statusGuard=remainder=>/\b(?:when (?:does|do|will|can)|next intake|deadline|accepting applications|registration status|still open|open for enrollment|open now|currently (?:open|closed))\b|(?:مفتوحه?|مقفوله?|مغلقه?|ميعاد|موعد|هتفتح|هيفتح|هتتفتح)(?:\s|$)|(?:التسجيل|التقديم).*?(?:امتي|متى|دلوقتي|حاليا)|(?:امتي|متى).*?(?:التقديم|التسجيل)/iu.test(remainder);
const simpleTrackStatus=remainder=>/\b(?:open|closed)\b|مفتوح|مغلق|مقفول/u.test(remainder);
const applicantGuard=q=>/\b(?:eligib\w*|qualify|previous scholarship|second scholarship|can i apply|who can apply|requirements|conscription|military service)\b|شروط|ينفع اقدم|اقدر اقدم|منحه (?:تانيه|ثانيه)|منحه من قبل|خريج|طلبه|طلاب|(?:^| )(?:جيش|تجنيد|الخدمه العسكريه)(?: |$)/u.test(q);
const catalogGuard=q=>/\b(?:tracks?|courses?|programs?|catalog)\b|تراك(?:ات)?|مسار(?:ات)?|برامج|كورس(?:ات)?|الدورات/u.test(q);
const comparisonIntent=q=>/\b(?:compare|vs|versus|difference between)\b|الفرق بين|يفرق بين|اختلاف بين|قارن|(?:^| )مقارنه(?: |$)/u.test(q);
const compound=(q,remainder)=>/\b(?:and|or|versus|vs)\b|(?:^| )او(?: |$)/u.test(remainder)||(q.match(/[؟?]/gu)?.length??0)>1;

// Resolve application subjects through the same catalog used for discovery.
const applyVerb=/\b(?:apply|enrol|enroll|register|join)\b|(?:^| )(?:اقدم|اسجل|التحق)(?= |$)/u;
export function applicationTracks(route,topic){
  if(route.named.length)return route.named;
  const subject=route.remainder.replace(applyVerb,' ').replace(/\b(?:i|want|to|for|in|how|do|can|please)\b|(?:^| )(?:عايزه?|عاوزه?|انا|اريد|ازاي|في|علي|على|ل)(?= |$)/gu,' ').trim();
  const terms=subject||topic;
  if(!terms)return [];
  const groups=catalogSubjectReply(terms,url=>url,{subject:terms,registrationNote:false})?.trackList?.groups??[];
  const urls=new Set(groups.flatMap(g=>g.tracks.map(t=>t.url)));
  return directory.filter(t=>urls.has(t.url)&&(!route.programs.length||route.programs.some(p=>p.id===t.program.id)));
}

function audienceSearch(text){
  const students=/\b(?:students?|undergraduates?)\b|طلاب|طلبه|طالبات/u.test(text);
  const graduates=/\bgraduates?\b|خريج/u.test(text);
  if(students===graduates)return null;
  return students?'students':'graduates';
}

// Resolve names once after keyboard recovery. Only a bare comparison can bypass planning.
export function analyzeQuestion(q){
  const {ids,text}=catalogScope(q);
  const programs=[...ids].map(entity).filter(isProgram),tracks=exactTracks(q);
  const named=tracks.filter(t=>!programs.length||programs.some(p=>p.id===t.program.id));
  const normalized=normalization(q);
  const catalogText=normalization(text);
  const remainder=withoutNames(catalogText,tracks);
  const audience=audienceSearch(normalized);
  // Only take the audience-wide shortcut when no subject, year or other constraint remains.
  const audienceOnly=audience&&isCatalogBrowse(text.replace(/\b(?:to|students?|undergraduates?|graduates?)\b|(?:^| )ل{0,2}(?:ال)?(?:طلاب|طلبه|طالبات|خريجين|خريجون|مخصصه)(?= |$)/gu,' ').replace(/\s+/gu,' ').trim());
  const funded=/\bscholarships?\b|(?:^| )(?:ال)?منح(?:ه)?(?= |$)/u.test(normalized);
  const allPrograms=/\b(?:all|every) programs?\b|(?:كل|جميع) البرامج/u.test(normalized);
  const status=statusGuard(remainder),applicant=applicantGuard(normalized);
  const compare=programs.length>1&&programs.length<=MAX_ACTIONS&&comparisonIntent(normalized)&&!status;
  const bareComparison=compare&&!tracks.length&&!applicant&&
    /^(?:compare(?: and)?|vs|versus|(?:what is the )?difference between and|(?:ايه |ما )?الفرق بين(?: و)?|قارن بين(?: و)?)$/u.test(remainder);
  return {q,normalized,audience,audienceOnly,funded,allPrograms,apply:applyVerb.test(normalized),browse:isCatalogBrowse(text),programs,tracks,named,remainder,status,applicant,compare,bareComparison,
    trackStatus:!!tracks.length&&simpleTrackStatus(remainder),catalog:catalogGuard(normalized),compound:compound(q,remainder)};
}

export function comparisonAction({programs,q},action){
  return {tool:'compare_tracks',ids:programs.map(p=>p.id),followUp:false,
    query:action?.query&&action.query!==q?action.query:'program objectives training audience eligibility duration delivery format'};
}

// Conversational text has no evidence. Never use it to answer an institutional request.
const institutional=/\b(?:nti|institute|our|we|us|tuition|enrol\w*|offers?|certificates?|courses?|tracks?|scholarships?)\b|المعهد|عندنا|بنقدم|التقديم|المنح|الشهادات|التسجيل|تراك|كورس|منحة/iu;
const unsafe=/[<>@{}]|https?:|www\.|\]\s*\(|(?:javascript|data|mailto):|\b[A-Z]\d{3,5}\b/iu;
function guardConversation(action,route,state,browseTrack){
  if(!['explain_concept','social','out_of_scope'].includes(action.tool))return action;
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

export function resolveActions(route,plan,{browseTrack,state,field,wantedKind,direct}){
  const {q,status,trackStatus,applicant,compound,compare}=route;
  const ids=browseTrack?[browseTrack.id]:[];
  const actions=plan?.actions.map(a=>guardConversation(a,route,state,browseTrack))??[{tool:'search_knowledge',ids,query:q,topic:browseTrack?state.topic:''}];
  const single=actions.length===1?actions[0]:null;
  const scoped=tool=>[{tool,query:q,ids:plan?[]:ids,followUp:actions.some(a=>a.followUp)}];
  if((status||trackStatus)&&(!plan||!compound)&&!actions.some(a=>a.tool==='get_registration_status'))
    return scoped('get_registration_status');
  if(applicant&&!compound&&(!plan||field!=='prerequisites')&&actions.every(a=>a.tool==='search_knowledge'))
    return scoped('get_eligibility');
  if(compare&&(single||route.bareComparison)&&actions.every(a=>['compare_tracks','search_knowledge','search_catalog','get_eligibility','get_track_details'].includes(a.tool)))
    return [comparisonAction(route,single)];
  if(direct||status||applicant)return actions.slice(0,MAX_ACTIONS);
  return actions.slice(0,MAX_ACTIONS).map(action=>{
    const entityKind=(single&&wantedKind)||action.entityKind;
    if(!entityKind||!['search_catalog','search_knowledge','find_official_service','list_programs','clarify'].includes(action.tool))return action;
    if(!wantedKind&&['list_programs','clarify'].includes(action.tool))return action;
    return {...action,entityKind,tool:entityKind==='training'?'search_catalog':'find_official_service'};
  });
}
