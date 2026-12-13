import {budgets} from './budgets.mjs';
import {protectedFact} from './evidence.mjs';
import {catalogSubjectReply,catalogProgramIds,catalogScope,isCatalogBrowse} from '../catalog-search.mjs';
import {entity,programList,tracks as directory} from '../semantic/entities.mjs';
import {discoveryMessages,discoveryPlan,plannerMessages,selectEntities,validateUnderstanding,literalTracks} from './understanding.mjs';
import {isProgram,isTrack,shortTrack,matchingPrograms} from './facts.mjs';
import {applicantEligibility} from '../track-eligibility.mjs';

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
const applicationIntentGuard=q=>/\b(?:i want to apply|i need to apply|i would like to apply|how (?:do|can) i apply|apply (?:for|to)|enroll (?:in|for)|register (?:for|in))\b|(?:^| )(?:عايز|عايزه|عاوزه|عاوز|محتاج|اريد|نفسي) اقدم(?: |$)|(?:^| )ازاي اقدم(?: |$)|(?:^| )التقديم على(?: |$)/u.test(q);
const applicationTopic=q=>normalization(q).replace(/^(?:انا\s+)?(?:i want to apply(?: for| to)?|i need to apply(?: for| to)?|i would like to apply(?: for| to)?|how (?:do|can) i apply(?: for| to)?|apply(?: for| to)?|enroll(?: in| for)?|register(?: for| in)?|عايزه? اقدم(?: على| في| ل)?|عاوزه? اقدم(?: على| في| ل)?|عاوز اقدم(?: على| في| ل)?|محتاج اقدم(?: على| في| ل)?|اريد اقدم(?: على| في| ل)?|نفسي اقدم(?: على| في| ل)?|ازاي اقدم(?: على| في| ل)?|التقديم على|التقديم في)\s*/u,'').replace(/^(?:(?:the )?(?:track|course|program)|تراك|مسار|كورس|برنامج)\s+/u,'').trim();

const catalogGuard=q=>/\b(?:tracks?|courses?|programs?|catalog)\b|تراك(?:ات)?|مسار(?:ات)?|برامج|كورس(?:ات)?|الدورات/u.test(q);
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
  const remainder=withoutNames(catalogText,tracks);
  const status=statusGuard(remainder),applicant=applicantGuard(normalized);
  const applicationIntent=applicationIntentGuard(normalized);
  const compare=programs.length>1&&programs.length<=MAX_ACTIONS&&comparisonIntent(normalized)&&!status;
  const bareComparison=compare&&!tracks.length&&!applicant&&
    /^(?:compare(?: and)?|vs|versus|(?:what is the )?difference between and|(?:ايه |ما )?الفرق بين(?: و)?|قارن بين(?: و)?)$/u.test(remainder);
  return {q,normalized,browse:isCatalogBrowse(text),programs,tracks,named,remainder,status,applicant,applicationIntent,compare,bareComparison,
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
function guardConversation(action,route,state,browseTrack){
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
  const actions=plan?.actions.map(a=>resolveContext(guardConversation(a,route,state,browseTrack),state))??[{tool:'search_knowledge',ids,query:q,topic:browseTrack?state.topic:''}];
  const single=actions.length===1?actions[0]:null;
  const scoped=tool=>[{tool,query:q,ids:plan?[]:ids,followUp:actions.some(a=>a.followUp)}];
  if((status||trackStatus)&&(!plan||!compound)&&!actions.some(a=>a.tool==='get_registration_status'))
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
    const entityKind=(single&&wantedKind)||action.entityKind;
    if(!entityKind||!['search_catalog','search_knowledge','find_official_service','list_programs','clarify'].includes(action.tool))return action;
    if(!wantedKind&&['list_programs','clarify'].includes(action.tool))return action;
    return {...action,entityKind,tool:entityKind==='training'?'search_catalog':'find_official_service'};
  });
}

// Resolve all actions against the same immutable turn context. A result from
// one subquestion must never change the scope of another in this turn.
export async function compilePlan({route,state,browseTrack,field,wantedKind,trace,run,direct,target,previousTracks,missingTechnical,personal}){
    const {q,programs:knownPrograms,named:namedTracks}=route;
    let plan=direct?{topicChange:!previousTracks.some(t=>t.id===target?.id),actions:[
      {tool:field==='curriculum'||field==='prerequisites'&&!missingTechnical?'get_track_details':'get_eligibility',ids:[target.id],
        query:missingTechnical?'Who may apply for '+shortTrack(target)+'? Summarize the published applicant audience only.':q,followUp:!namedTracks.length}]}:null;
    const applicant=applicantEligibility(q);
    if(!plan&&applicant?.type==='graduate'&&applicant.faculty&&!knownPrograms.length&&!namedTracks.length&&!route.status&&!route.compound){
      plan={topicChange:true,actions:[{tool:'get_eligibility',ids:[],query:q,audience:'graduates',followUp:false}]};
      trace.localPlan='graduate_faculty_discovery';
    }
    if(!plan&&route.applicationIntent&&!route.applicant&&!route.status&&!route.compound){
      plan={topicChange:true,actions:[{tool:'get_application_steps',ids:[],query:q,topic:applicationTopic(q)}]};
      trace.localPlan='application_intent';
    }
    if(!plan&&!browseTrack&&!state.pending&&route.bareComparison){
      trace.localPlan='program_comparison';
      plan={topicChange:true,actions:[comparisonAction(route)]};
    }
    if(!plan&&run)try{
      const discovery=(route.applicant||state.audience&&route.browse)&&!route.status&&!route.compound&&!browseTrack&&!knownPrograms.length&&
        !namedTracks.length&&!personal;
      if(discovery){
        const raw=await run('understanding',discoveryMessages(q,state),128);
        plan=discoveryPlan(raw,q)??validateUnderstanding(raw,q,state,route);
        if(plan)trace.localPlan='audience_filter';
      }
      if(!plan){
        const budget=budgets(q,{targets:knownPrograms,parts:route.compound?2:1});
        const raw=await run('understanding',plannerMessages(q,state,route),budget.planner);
        plan=validateUnderstanding(raw,q,state,route);
        if(!plan)trace.understandingFailure=raw?'invalid_plan':trace.format.at(-1)?.status??'empty';
      }
    }catch(error){trace.understandingFailure=error.truncated?'output_truncated':'provider_error';}
    const actions=resolveActions(route,plan,{browseTrack,state,field,wantedKind,direct});
    const steps=actions.map(original=>{
      const action={...original};
      const independent=actions.length>1&&['search_catalog','search_knowledge','get_track_details','find_official_service','find_location'].includes(action.tool);
      let targets=selectEntities(action,q,state,route);
      if(independent)targets=action.ids.map(entity).filter(Boolean);
      if(action.scope!=='all'&&browseTrack&&!route.tracks.length&&!knownPrograms.length&&!['social','out_of_scope'].includes(action.tool))
        targets=[browseTrack];
      const offered=action.scope!=='all'&&action.followUp&&state.pending&&state.choices.length?state.choices.map(entity).filter(Boolean):[];
      if(offered.length){
        const explicit=targets.filter(isProgram);
        const scoped=state.pending==='get_registration_status'?offered.filter(x=>explicit.some(p=>x.program?.id===p.id)):[];
        if(scoped.length===1){targets=scoped;action.tool=state.pending;}
      }
      if(plan?.topicChange===false&&action.followUp&&targets.length){
        const specific=targets.filter(isTrack);
        if(specific.length)targets=specific;
      }
      const programs=[...new Set(targets.map(e=>e.program??e))].filter(isProgram);
      const filtered=action.tool==='search_catalog'&&!!(action.audience||action.funded);
      const audienceEligibility=action.tool==='get_eligibility'&&!!(action.audience||action.funded);
      const facultyDiscovery=action.tool==='get_eligibility'&&applicant?.type==='graduate'&&!!applicant.faculty&&!knownPrograms.length&&!namedTracks.length;
      // Faculty suitability is a track-level question. Search all programme scopes
      // for explicit track evidence instead of excluding programmes via broad rules.
      const scope=facultyDiscovery?programList:filtered||audienceEligibility?matchingPrograms(programs,action):programs;
      return {action,independent,offered,targets,scope,filtered};
    });
    return {plan,steps};
}
