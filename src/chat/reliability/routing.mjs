import {catalogProgramIds,catalogScope} from '../catalog-search.mjs';
import {entity} from '../semantic/entities.mjs';
import {literalTracks} from './understanding.mjs';
import {isProgram} from './facts.mjs';

const MAX_ACTIONS=3;
export const normalization=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f]/gu,'')
  .replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export const exactPrograms=q=>catalogProgramIds(q).map(entity).filter(isProgram);
export const exactTracks=literalTracks;
const withoutNames=(q,tracks)=>{
  const phrases=tracks.flatMap(t=>[t.title,t.code]).filter(Boolean).map(normalization).sort((a,b)=>b.length-a.length);
  let text=' '+normalization(catalogScope(q).text)+' ';
  for(const part of phrases)text=text.replaceAll(' '+part+' ',' ');
  return text.trim();
};
const statusGuard=remainder=>/\b(?:when (?:does|do|will|can)|next intake|deadline|accepting applications|registration status|still open|open for enrollment|open now|currently (?:open|closed))\b|(?:مفتوحه?|مقفوله?|مغلقه?|ميعاد|موعد|هتفتح|هيفتح|هتتفتح)(?:\s|$)|(?:التسجيل|التقديم).*?(?:امتي|متى|دلوقتي|حاليا)|(?:امتي|متى).*?(?:التقديم|التسجيل)/iu.test(remainder);
const simpleTrackStatus=remainder=>/\b(?:open|closed|available)\b|مفتوح|مغلق|مقفول|متاح/u.test(remainder);
const applicantGuard=q=>/\b(?:eligib\w*|qualify|previous scholarship|second scholarship|can i apply|who can apply|requirements|conscription|military service)\b|شروط|ينفع اقدم|اقدر اقدم|منحه (?:تانيه|ثانيه)|منحه من قبل|خريج|طلبه|طلاب|(?:^| )(?:جيش|تجنيد|الخدمه العسكريه)(?: |$)/u.test(normalization(q));
const catalogGuard=q=>/\b(?:tracks?|courses?|programs?|catalog)\b|تراك(?:ات)?|مسار(?:ات)?|برامج|كورس(?:ات)?|الدورات/u.test(normalization(q));
const comparisonIntent=q=>/\b(?:compare|vs|versus|difference between)\b|الفرق بين|يفرق بين|اختلاف بين|قارن|(?:^| )مقارنه(?: |$)/u.test(normalization(q));
const compound=(q,remainder)=>/\b(?:and|or|versus|vs)\b|(?:^| )او(?: |$)/u.test(remainder)||(q.match(/[؟?]/gu)?.length??0)>1;

// Resolve names once after keyboard recovery. Only a bare comparison can bypass planning.
export function analyzeQuestion(q){
  const programs=exactPrograms(q),tracks=exactTracks(q);
  const named=tracks.filter(t=>!programs.length||programs.some(p=>p.id===t.program.id));
  const remainder=withoutNames(q,tracks);
  const status=statusGuard(remainder),applicant=applicantGuard(q);
  const compare=programs.length>1&&programs.length<=MAX_ACTIONS&&comparisonIntent(q)&&!status;
  const bareComparison=compare&&!tracks.length&&!applicant&&
    /^(?:compare(?: and)?|vs|versus|(?:what is the )?difference between and|(?:ايه |ما )?الفرق بين(?: و)?|قارن بين(?: و)?)$/u.test(remainder);
  return {q,programs,tracks,named,remainder,status,applicant,compare,bareComparison,
    trackStatus:!!tracks.length&&simpleTrackStatus(remainder),catalog:catalogGuard(q),compound:compound(q,remainder)};
}

export function comparisonAction({programs,q},action){
  return {tool:'compare_tracks',ids:programs.map(p=>p.id),followUp:false,
    query:action?.query&&action.query!==q?action.query:'program objectives training audience eligibility duration delivery format'};
}

export function resolveActions(route,plan,{browseTrack,state,field,wantedKind,direct}){
  const {q,status,trackStatus,applicant,compound,compare}=route;
  const ids=browseTrack?[browseTrack.id]:[];
  const actions=plan?.actions??[{tool:'search_knowledge',ids,query:q,topic:browseTrack?state.topic:''}];
  const single=actions.length===1?actions[0]:null;
  const scoped=tool=>[{tool,query:q,ids:plan?[]:ids,followUp:actions.some(a=>a.followUp)}];
  if((status||trackStatus)&&(!plan||!compound)&&!actions.some(a=>a.tool==='get_registration_status'))
    return scoped('get_registration_status');
  if(applicant&&!compound&&(!plan||field!=='prerequisites')&&actions.every(a=>a.tool==='search_knowledge'))
    return scoped('get_eligibility');
  if(compare&&(single||route.bareComparison)&&actions.every(a=>['compare_tracks','search_knowledge','search_catalog','get_eligibility','get_track_details'].includes(a.tool)))
    return [comparisonAction(route,single)];
  if(wantedKind&&single&&!direct&&!status&&!applicant&&
    ['search_catalog','search_knowledge','find_official_service','list_programs','clarify'].includes(single.tool))
    return [{...single,tool:wantedKind==='training'?'search_catalog':'find_official_service'}];
  return actions.slice(0,MAX_ACTIONS);
}
