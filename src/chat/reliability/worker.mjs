import {combineReplies} from './responses.mjs';
import {composer,modelRunner} from './generation.mjs';
import {budgets} from './budgets.mjs';
import {requestRetrieval} from './retrieval.mjs';
import {catalogTracks,analyzeQuestion,exactPrograms,exactTracks,personalApplicationStatus,ordinalIndex,trackField,shortFollowUp,requirementDimension} from './routing.mjs';
import {compilePlan} from './orchestrator.mjs';
import {sourceLink,socialReply} from '../api.mjs';
import {entity,programList,portalList,tracks} from '../semantic/entities.mjs';
import {applicantEligibility} from '../track-eligibility.mjs';
import {catalogScope,catalogSubjectReply,isCatalogBrowse} from '../catalog-search.mjs';
import {accountLinks,publicAccountAction,splitGreeting,present} from '../baseline/preview-turn.mjs';
import {retriever} from '../baseline/cloudflare.mjs';
import {callModel,conversationTurns,parseState,keyboardCandidate,redact,safeConversationText,conversationMessages,plannerMessages,discoveryPlan,validateUnderstanding} from './understanding.mjs';
import {browse,eligibility,isTrack,isProgram,label,listCatalog,isLocationQuestion,locationReply,isContactQuestion,contactReply,official,registration,shortTrack,trackDuration,trackFacts,publishedAudienceLines,trackCurriculumEvidence,publishedComparison,matchingPrograms,isStudentProgramsRequest,isGraduateProgramsRequest,locationDataVersion,isLocationFollowUp,locationContextFromTurns} from './facts.mjs';
import {emailsIn,rankCatalogEvidence,selectEvidence,packEvidence,programOverviewHits,comparisonLayout,relatedServiceHits,broadServiceHits} from './evidence.mjs';

import {requestedEntityKind,isServiceEvidence} from './entity-kind.mjs';
import {institutionalReply,programDuration} from './institutional.mjs';
import {applicationDirectory,applicationReply} from './applications.mjs';
import {assembleResponse,trackIdsFromList} from './response-assembly.mjs';
import {readJsonBody} from './http.mjs';
import {persistTrace} from './trace-store.mjs';
import {resolveEvidenceTask,selectResponseStrategy} from './task-resolution.mjs';
import {isInteractionCandidate} from './interaction-gate.mjs';

export const VERSION='reliability-performance-v4-intent-first';
export const HOST='fix-live-rag-topic-routing.nti-demo-source2.pages.dev';
const MODEL='@cf/google/gemma-4-26b-a4b-it';
const UNKNOWN={ar:'المصادر المتاحة مش كفاية عشان أأكد الإجابة.',en:'The available NTI sources don’t verify that answer.'};
const SOCIAL={ar:'أهلاً بيك! أنا NTI Assistant، أقدر أساعدك في معلومات المعهد وبرامجه ومساراته وشروط التقديم.',en:'Hello! I’m NTI Assistant, here to help with NTI information, programmes, tracks and applications.'};
const OUT={ar:'أنا NTI Assistant، أقدر أساعدك في معلومات المعهد وبرامجه وخدماته. للموضوع ده الأفضل ترجع لمصدر متخصص.',en:'I’m NTI Assistant, focused on NTI information, programmes and services. A specialist source would be better for that topic.'};

const uniq=s=>[...new Set(s)];
const textFor=(ar,a,e)=>ar?a:e;
const clarification=(ar,entities=[],tool='clarify',input='')=>{
  const uniqueEntities=[...new Map(entities.filter(e=>e?.id).map(e=>[e.id,e])).values()];
  const labels=[...new Set(uniqueEntities.map(e=>isTrack(e)?label(e)+' · '+label(e.program):label(e.program??e)))];
  return {
    answer:labels.length
      ?textFor(ar,'تقصد أنهي اختيار: '+labels.join('، ')+'؟','Which do you mean: '+labels.join(', ')+'?')
      :textFor(ar,'تقصد أنهي برنامج أو تراك؟ لو لسه بتختار، قولّي المجال اللي مهتم بيه.','Which program or track do you mean? If you’re still exploring, tell me what field interests you.'),
    sources:[],selection:'',refused:false,disposition:'clarification_required',
    ...(tool==='get_registration_status'&&uniqueEntities.every(isTrack)
      ?{choices:uniqueEntities.map(e=>({id:e.id,title:label(e)+' · '+label(e.program),kind:'clarification',control:'registration_status',question:input}))}
      :{})
  };
};
const fallbackText={
  insufficient_evidence:UNKNOWN,
  temporary_system_failure:{ar:'في مشكلة مؤقتة في الخدمة. جرّب مرة تانية.',en:'The service is temporarily unavailable. Please try again.'},
  unsupported_assumption:{ar:'ما لقيتش في الكتالوج ما يؤكد إن الموضوع ده متاح ككورس أو ضمن منحة.',en:'I couldn’t verify a course or scholarship listing for this subject in the catalog.'},
  output_truncated:{ar:'الرد ما اكتملش. ممكن نبدأ بجزء من السؤال؟',en:'The response was cut off. Could we start with one part of the question?'},
  invalid_generation:{ar:'ما قدرتش أصيغ إجابة موثوقة من المعلومات المتاحة. جرّب إعادة السؤال.',en:'I could not produce a verified answer. Please try asking again.'},
};
const missing=(ar,disposition='insufficient_evidence')=>({
  answer:fallbackText[disposition][ar?'ar':'en'],sources:[],selection:'',refused:true,disposition
});
const safeMessage=s=>redact(s).slice(0,500);
const sameAsInput=(reply,input)=>{
  const normalize=value=>String(value??'').normalize('NFKC').toLowerCase()
    .replace(/[\u064b-\u065f\u0670]/gu,'').replace(/[أإآ]/gu,'ا').replace(/ى/gu,'ي')
    .replace(/[^\p{L}\p{N}]+/gu,'').trim();
  const a=normalize(reply),b=normalize(input);
  return !!a&&!!b&&a===b;
};
const toolTopic=(action,state,current)=>action.tool==='search_catalog'?action.topic||(action.followUp?state.topic:''):action.followUp?state.topic:'';


function isTrackTitle(input,t){
  const key=input.trim().toLowerCase();
  return [t.title,shortTrack(t),t.code].some(x=>x&&x.toLowerCase()===key);
}
function trackLink(t,resolve){
  const title=shortTrack(t);
  return {answer:title+' · '+label(t.program),sources:[{title,url:resolve(t.url)}],selection:t.id,refused:false};
}
function exactFast(route,ar,resolve,state){
  const question=route.q;
  const {programs,named,remainder}=route;
  const q=route.normalized;
  const account=publicAccountAction(question);
  if(account&&(!route.compound||account.length===2))return {tool:'account_links',reply:accountLinks(account,ar,resolve)};
  if(route.trackStatus&&!route.compound&&!route.applicant){
    const found=named;
    if(found.length===1||found.length>1&&new Set(found.map(t=>t.program.id)).size===1)return {tool:'get_registration_status',reply:registration(found,ar),entities:found};
    if(found.length>1&&new Set(found.map(t=>t.title)).size===1)return {tool:'get_registration_status',reply:clarification(ar,found,'get_registration_status',safeMessage(question)),entities:found};
  }
  if(named.length===1&&!route.compound&&!route.applicant&&!route.status&&
      (/\b(?:official|link|page|website)\b|لينك|رابط|الصفحه الرسميه|التفاصيل الرسميه/u.test(remainder)||
       /^(?:هل )?(?:ده|دا) (?:تراك|مسار|كورس)(?: عند (?:المعهد|nti))?(?: في)?$/u.test(remainder))&&
      !/\b(?:fees?|duration|cost|hours?|requirement|curriculum|content|start|enrollment)\b|رسوم|سعر|مده|محتوي|مواعيد/u.test(q)){
    return {tool:'get_track_details',entities:named,reply:trackLink(named[0],resolve)};
  }

  if(!programs.length&&!named.length&&!route.compound&&
      /^(?:(?:how (?:do|can) i|i want to) apply(?: (?:at|to|for)(?: the)? (?:nti|institute|training))?|(?:(?:انا )?(?:عايز|عاوزه|عايزه|عاوز|اريد|محتاج)|ازاي) (?:اقدم|التقديم)(?: (?:في|ف|ل|على) (?:ال )?(?:المعهد|nti))?)$/u.test(q))
    return {tool:'get_application_steps',reply:applicationDirectory(ar,resolve)};
  if(route.compound||route.applicant||route.status)return null;
  if(route.browse&&programs.length<=1&&!state.pending&&!state.ids.length&&!state.audience&&!state.turns.length){
    return {tool:programs.length?'list_program_tracks':'list_programs',reply:listCatalog(programs,ar,resolve),entities:programs};
  }
  if(route.browse&&!programs.length)return null;
  const catalogRequest=route.catalog&&programs.length<=1;
  if(catalogRequest||state.pending!=='get_registration_status'&&q.split(' ').length<=4){
    const reply=catalogSubjectReply(question,resolve,{language:ar?'ar':'en',registrationNote:false});
    if(reply?.trackList)return {tool:'search_catalog',reply,entities:programs,topic:catalogRequest?'':remainder||question};
  }
  return null;
}
export async function reliabilityAsk(request,env,routes,{getRetriever=retriever,log=record=>console.info(JSON.stringify(record)),model=callModel,ctx}={}){
  const url=new URL(request.url), started=performance.now(), id=crypto.randomUUID();
  const deadline=started+25000;
  const remainingMs=()=>Math.max(0,deadline-performance.now());
  const trace={id,createdAt:new Date().toISOString(),pipeline:VERSION,model:MODEL,dataVersions:{locations:locationDataVersion},actions:[],format:[],calls:{understanding:0,generation:0,verification:0},stages:{},usage:[]};
  const json=(body,status=200)=>Response.json({message_id:id,...body},{status,headers:{
    'cache-control':'no-store','x-nti-pipeline':VERSION,'x-request-id':id,
    'x-nti-model-calls':Object.values(trace.calls).join(','),
    'x-nti-plan':trace.localPlan??trace.understanding??path,
    'x-nti-compose-bytes':String(trace.composeBytes??0),
    ...(trace.format.find(x=>x.stage==='generation')?.status?{'x-nti-generation-shape':trace.format.find(x=>x.stage==='generation').status}:{}),
    ...(trace.format.find(x=>x.stage==='generation')?.finish?{'x-nti-generation-finish':trace.format.find(x=>x.stage==='generation').finish}:{}),
    ...(trace.actions.find(x=>x.validation)?.validation.failures?.length?{'x-nti-validation':trace.actions.find(x=>x.validation).validation.failures.slice(0,4).join(',')}:{}),
    'server-timing':[['worker',performance.now()-started],['request',trace.stages.request_ms],['plan',trace.stages.understanding_ms],['init',trace.stages.initialization_ms],['rag',trace.stages.retrieval_ms],
      ['compose',trace.stages.generation_ms],['verify',trace.stages.verification_ms],['checks',trace.stages.local_validation_ms]].filter(([,v])=>Number.isFinite(v)).map(([k,v])=>k+';dur='+Math.round(v)).join(', ')}});
  let resetHistory=false,path='invalid',end='validation_error',state,active=[],nextTopic='',pending=null;
  let audienceFilter=null;
  const resolve=value=>sourceLink(value,routes,url.origin);
  const invokeModel=modelRunner(env,model,trace);
  const run=async(...args)=>{
    const remaining=remainingMs();
    if(remaining<=0)throw Object.assign(new Error('Request deadline exceeded'),{code:'REQUEST_DEADLINE_EXCEEDED'});
    let timer;
    try{
      return await Promise.race([invokeModel(...args),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Object.assign(new Error('Request deadline exceeded'),{code:'REQUEST_DEADLINE_EXCEEDED'})),remaining);
      })]);
    }finally{clearTimeout(timer);}
  };
  const finish=(reply,lang,question,greeted=false)=>{
    const assembled=assembleResponse({
      reply,lang,question,greeted,active,resetHistory,state,audienceFilter,
      pending,nextTopic,path,trace,origin:url.origin,routes,
      resolveSource:sourceLink,presentReply:present,conversationTurns,entity
    });
    trace.answer=redact(assembled.body.answer??'').slice(0,4000); trace.sources=(assembled.body.sources??[]).map(x=>({title:x.title,url:x.url})); trace.endConversation=assembled.body.endConversation===true;
    end=assembled.disposition;
    trace.disposition=end;trace.path=path;
    return json(assembled.body);
  };
  const resolveInteraction=async (question,language,stage='generation')=>{
    if(!env.AI?.run)return null;
    try{
      const drafted=await run(stage,conversationMessages(question,language,'interaction'),budgets(question).generation([]));
      const kind=['social','clarify','out_of_scope'].includes(drafted?.kind)?drafted.kind:'';
      const answer=safeConversationText(drafted?.answer);
      if(!kind||!answer||sameAsInput(answer,question))return null;
      return {kind,answer};
    }catch(error){
      trace.interactionFallbackFailure=error.truncated?'output_truncated':'provider_error';
      return null;
    }
  };
  const resolveUnverifiedAnswer=async(question,language,evidence=[])=>{
    if(!env.AI?.run)return null;
    const messages=[
      {role:'system',content:[
        'You are NTI Assistant. Review the user question and any retrieved supporting evidence included below. Evidence may be relevant but incomplete. Use it as the primary basis for NTI-specific facts; never invent official NTI details that it does not establish.',
        'Understand the actual request before deciding how to respond. Handle greetings and ordinary conversational statements naturally. If a short or misspelled message has a clear conversational meaning, interpret it; if its meaning remains unclear, ask one concise clarification rather than assuming it is a greeting.',
        'Apply one consistent scope policy across every page and topic. NTI scope includes official institutional information, programmes, tracks, application and portal procedures, locations, services, and technical or learning concepts materially related to NTI training. Clearly unrelated everyday requests such as recipes, cooking instructions, entertainment, or unrelated personal advice are outside scope: do not answer the unrelated request; give a brief, friendly NTI role boundary and direct the user to a specialist source.',
        'Do not confuse missing evidence with an unrelated request. If the user asks for an NTI-specific policy, address, programme condition, registration status, contact detail or other institutional fact that is not established by the supplied evidence, never invent or guess it; explain briefly that the specific NTI fact could not be verified or ask one useful clarification.',
        'For technical concepts materially related to NTI training, a concise general explanation is allowed when clearly labelled as general information, not an official NTI statement. Do not answer unrelated general-knowledge questions merely because the NTI corpus has no matching chunk. Do not invent citations or links.',
        'Use the user language. Return JSON only: {"kind":"answer|social|clarify|unsupported|out_of_scope","answer":"..."}. Keep the answer concise and directly responsive.'
      ].join(' ')},
      {role:'user',content:JSON.stringify({question:redact(question).slice(0,500),language:language==='ar'?'Arabic':'English',recentConversation:conversationTurns(state.turns),supportingEvidence:evidence.slice(0,8).map(row=>({title:row.title,text:String(row.text??'').slice(0,1200)}))})}
    ];
    try{
      const result=await run('generation',messages,budgets(question).generation([]));
      const kind=['answer','social','clarify','unsupported','out_of_scope'].includes(result?.kind)?result.kind:'';
      const answer=typeof result?.answer==='string'?redact(result.answer).trim().slice(0,2200):'';
      if(!kind||!answer||sameAsInput(answer,question))return null;
      return {kind,answer};
    }catch(error){
      trace.unverifiedAnswerFallbackFailure=error.truncated?'output_truncated':'provider_error';
      return null;
    }
  };
  const interactionResponse=interaction=>({
    answer:interaction.answer,sources:[],refused:false,
    disposition:interaction.kind==='clarify'?'clarification_required':interaction.kind,
    ...(interaction.kind==='clarify'?{}:{historyBoundary:true})
  });
  try{
    if(request.method!=='POST')return json({error:'Send questions using POST.'},405);
    const origin=request.headers.get('origin');
    if(origin&&origin!==url.origin)return json({error:'Origin not allowed.'},403);
    const {status,body}=await readJsonBody(request);
    trace.stages.request_ms=performance.now()-started;
    if(status)return json({error:status===413?'Question is too long.':'Enter a question.'},status);
    if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Enter a question.'},400);
    const raw=body?.question??body?.message??'';
    if(typeof raw!=='string'||raw.length>500)return json({error:'Enter a question of up to 500 characters.'},400);
    const input=raw.trim();
    // Persist the sanitized user message so Observability can display the actual question.
    trace.question=safeMessage(input);
    if(typeof body.eval_id==='string'&&/^NTI_EVAL_\d{4}$/u.test(body.eval_id))trace.eval_id=body.eval_id;
    state=parseState(body.state,body.recentUserTurns);
    trace.state={version:state.v,serializedBytes:new TextEncoder().encode(JSON.stringify(body.state??{})).length,
      turns:state.turns.length,activePrograms:state.active.programs.length,activeTracks:state.active.tracks.length,
      resultPrograms:state.result_set.programs.length,offeredChoices:state.choices.length,
      pending:state.pending??null,resultOperation:state.result_set.operation,
      audience:state.audience??null,funded:state.funded};
    const prev=state.turns?.at(-1);
    const bareCandidate=/^[A-Za-z][A-Za-z0-9+#.-]{1,20}$/u.test(input);
    const bareSubject=bareCandidate?catalogSubjectReply(input,()=>'',{registrationNote:false}):null;
    const bareSubjectCount=bareSubject?.trackList?.groups?.reduce((count,group)=>count+group.tracks.length,0)??0;
    const bareTechnical=bareCandidate&&(/^[A-Z][A-Z\d+#.-]{1,16}$/u.test(input)||exactTracks(input).length||exactPrograms(input).length||bareSubjectCount>=2);
    const selectionTurn=body.control==='application_steps'||body.control==='browse'||body.browseTracks===true;
    const previousArabic=/\p{Script=Arabic}/u.test(prev?.assistant||prev?.user||'');
    const inherited=previousArabic&&(selectionTurn||bareTechnical||exactTracks(input).some(t=>isTrackTitle(input,t)));
    const lang=['ar','en'].includes(body.lang)?body.lang:/\p{Script=Arabic}/u.test(input)||inherited?'ar':'en',ar=lang==='ar';
    trace.language=lang;
    if(inherited&&!['ar','en'].includes(body.lang))trace.languageInherited=true;
    const selected=entity(body.selection), browseTrack=body.browseTracks===true&&isTrack(selected)?selected:null;
    if(body.control==='browse'||body.browseTracks===true&&!input&&selected){
      path='browse';active=selected?[selected.program??selected,...(isTrack(selected)?[selected]:[])]:[];
      return finish(browse(selected,ar,resolve,browseTrack?input:''),lang,input);
    }
    if(body.control==='account_links'){path='account';return finish(accountLinks(['sign_in','create_account'],ar,resolve),lang,input);}
    if(body.control==='registration_status'&&isTrack(selected)){
      path='registration_control';active=[selected];return finish(registration([selected],ar),lang,input);
    }
    if(!input)return json({error:'Enter a question.'},400);
    const continueDirectory=state.pending==='location_directory_more'&&/\b(?:yes|show|list|all|sure|okay|ok)\b|اه|أه|أيوه|ايوه|نعم|وريني|اعرض|اعرضلي|هات|باقي|الباقي|كل/u.test(input);
    const social=socialReply(input);
    if(social&&!continueDirectory){path=social.kind==='farewell'?'farewell':'social';return finish({answer:social.answer,historyBoundary:true,endConversation:social.endConversation===true,sources:[],refused:false,disposition:'social'},lang,input);}
    const turn=splitGreeting(input);
    let q=safeMessage(turn.question);
    const accountAction=/\b(?:sign\s*up|create\s+(?:an?\s+)?account|register\s+account)\b|(?:حساب|اكونت|إنشاء حساب|انشاء حساب)/iu.test(q);
    const serviceAction=!accountAction&&(/\b(?:(?:i want|i need|i'd like|looking)\s+to\s+|need to\s+)(?:make|build|design|fabricate|manufacture|prototype)\b|(?:عايز|عاوزه|عايزه|عاوز|محتاج|محتاجه)\s+(?:اعمل|أعمل|اصمم|أصمم|اصنع|أصنع|انفذ|أنفذ|اطبع|أطبع)/iu.test(q));
    const explicitFacilityReference=/\b(?:nti|national telecommunication institute)\b.{0,50}\b(?:service|facility|lab|laboratory|fabrication|manufacturing)\b|\b(?:service|facility|lab|laboratory)\b.{0,50}\b(?:nti|pcb)\b|خدمات|خدمه|خدمة|معمل|مصنع|تصنيع.{0,30}(?:المعهد|nti|pcb)|(?:المعهد|nti).{0,40}(?:بيقدم|بتقدم|يوفر|خدمات|معمل|تصنيع)/iu.test(q);
    const locationPending=['nearest_location','location_directory','location_directory_more'].includes(state.pending);
    const locationAnswer=isLocationFollowUp(q)||state.pending==='nearest_location'&&/^[\p{Script=Arabic}]{3,24}$/u.test(q.trim());
    const locationRequest=(isLocationQuestion(q)||locationAnswer)&&!continueDirectory;
    const refersToPriorLocation=/\b(?:there|here|that area|that location)\b|هناك|فيها|فيه|بالمنطقه/u.test(q);
    const priorLocation=refersToPriorLocation?locationContextFromTurns(state.turns):'';
    const directory=locationPending&&locationRequest?locationReply(q,ar,resolve,priorLocation):null;
    if(directory&&!explicitFacilityReference){
      path='location_directory';resetHistory=true;active=[];pending=directory.disposition==='not_found'?'location_directory_more':directory.disposition==='supported'&&state.pending!=='nearest_location'?'location_directory':null;nextTopic='';
      trace.localPlan='nearest_location_follow_up';
      trace.actions.push({tool:'match_location_from_follow_up',returned:directory.completeness?.returned??0});
      return finish(directory,lang,input,turn.greeted);
    }
    if(locationPending&&!continueDirectory&&(!locationRequest||explicitFacilityReference||serviceAction)){
      state={...state,pending:null,pending_state:{...state.pending_state,action:null,options:[]},
        turns:[],topic:'',ids:[],choices:[],programIds:[],active:{programs:[],tracks:[]},
        result_set:{...state.result_set,operation:null,programs:[],query:''},audience:null,funded:false,applicant:null};
      resetHistory=true;
      trace.localPlan='new_topic_after_location_prompt';
    }
    if(state.pending==='location_directory_more'){
      const wantsAll=/\b(?:yes|show|list|all|sure|okay|ok)\b|اه|أه|أيوه|ايوه|نعم|وريني|اعرض|اعرضلي|هات|باقي|الباقي|كل/u.test(q);
      if(wantsAll){
        const directory=locationReply(ar?'عناوين المعهد كلها':'all NTI locations',ar,resolve);
        path='location_directory';resetHistory=true;active=[];pending=null;nextTopic='';
        trace.localPlan='location_directory_requested';
        trace.actions.push({tool:'list_locations',returned:directory.completeness.returned,expected:directory.completeness.expected});
        return finish(directory,lang,input,turn.greeted);
      }
    }
    const decoded=keyboardCandidate(q);
    if(decoded&&!catalogSubjectReply(q,resolve,{registrationNote:false})?.trackList&&!exactTracks(q).length&&!exactPrograms(q).length){
      const aliasOnly=exactPrograms(decoded).length===1&&!catalogScope(decoded).text.trim();
      const knownSubject=catalogSubjectReply(decoded,resolve,{language:lang,registrationNote:false})?.trackList;
      if(aliasOnly||knownSubject||exactTracks(decoded).length){
        trace.keyboardRecovered=true;
        q=decoded;
      }
    }
    const route=analyzeQuestion(q);
    const {programs:knownPrograms,named:namedTracks}=route;
    // Classify plain declarative utterances before retrieval. This prevents
    // incidental vector hits from turning everyday statements into RAG
    // insufficiency failures; NTI/training questions remain on the RAG path.
    if(isInteractionCandidate(q,route,{bareTechnical})){
      const interaction=await resolveInteraction(q,lang,'understanding');
      if(interaction){
        path='interaction_'+interaction.kind;active=[];pending=null;nextTopic='';resetHistory=true;
        trace.actions.push({tool:interaction.kind,stage:'pre_retrieval',reason:'non_question_utterance'});
        return finish(interactionResponse(interaction),lang,input,turn.greeted);
      }
    }
    const selectedTrackContext=[...state.ids,...state.choices].some(id=>isTrack(entity(id)));
    const localTrackFact=!!trackField(route.remainder||q)&&(namedTracks.length>0||selectedTrackContext);
    const availabilityQuestion=/\b(?:available|availability|open|closed)\b|متاحه?|متوفره?|مفتوحه?|مقفوله?|مغلقه?/u.test(q);
    const availabilityCategory=/\b(?:initiatives?|services?|labs?|laboratories|facilities|scholarships?|grants?|locations?|branches?)\b|مبادرات|خدمات|معامل|معمل|مختبر|مراكز|مواقع|فروع|منح/u.test(q);
    if(availabilityQuestion&&!route.catalog&&!route.programs.length&&!route.tracks.length&&!route.audience&&!route.status&&!route.trackStatus&&!route.applicant&&!route.applicationIntent&&!availabilityCategory){
      path='clarify_availability';active=[];pending=null;nextTopic='';
      trace.actions.push({tool:'clarify',reason:'unspecified_availability_scope'});
      return finish({answer:textFor(ar,'تقصد إيه بالمتاح في المعهد: البرامج والمسارات، ولا المبادرات والخدمات، ولا حالة التقديم لبرنامج معين؟','Do you mean available programmes and tracks, NTI initiatives and services, or the registration status of a specific programme?'),sources:[],choices:[],selection:'',refused:false,disposition:'clarification_required'},lang,input,turn.greeted);
    }
    const exactCatalog=route.catalog&&!route.audience&&!route.compound&&!route.applicant&&!route.status&&!availabilityQuestion;
    const applicationRequest=route.applicationIntent&&!route.compound&&!route.status;
    const shortUnknown=!knownPrograms.length&&!namedTracks.length&&q.trim().split(/\s+/u).length===1;
    const shortUnresolvedTerm=shortUnknown&&!bareTechnical&&!trace.keyboardRecovered&&!route.catalog&&!route.status&&!route.trackStatus&&!route.applicant&&!route.applicationIntent&&!state.ids.length&&!state.choices.length&&!state.turns.length;
    if(shortUnresolvedTerm){
      const interaction=await resolveInteraction(q,lang);
      if(interaction){
        path='interaction_'+interaction.kind;active=[];pending=null;nextTopic='';
        trace.actions.push({tool:interaction.kind,reason:'semantic_short_input_classification'});
        return finish(interactionResponse(interaction),lang,input,turn.greeted);
      }
      path='clarify_ambiguous_term';active=[];pending=null;nextTopic='';
      trace.actions.push({tool:'clarify',reason:'unresolved_single_term'});
      return finish({
        answer:textFor(ar,'ممكن تكمل سؤالك وتوضح تقصد مسار تدريبي في NTI ولا معمل أو خدمة تابعة للمعهد؟','Could you complete the question and clarify whether you mean an NTI training track, or an institute lab or service?'),
        sources:[],choices:[],selection:'',refused:false,disposition:'clarification_required'
      },lang,input,turn.greeted);
    }
    const applicationContinuation=(state.pending==='get_application_steps'||state.result_set.operation==='application')&&(bareTechnical||route.catalog||namedTracks.length>0);
    const ordinalInput=ordinalIndex(q);
    const hasOrdinalTarget=ordinalInput>=0&&!!entity(state.choices[ordinalInput]);
    const semanticDecisionNeeded=!hasOrdinalTarget&&!route.audienceOnly&&!exactCatalog&&!applicationRequest&&!localTrackFact&&
      !route.bareComparison&&!shortUnknown&&!applicationContinuation&&!isStudentProgramsRequest(q)&&!isGraduateProgramsRequest(q)&&(
        route.compound||(knownPrograms.length>0&&!!route.remainder)||(namedTracks.length>0&&!!route.remainder)||
        (state.turns.length>0&&(knownPrograms.length>0||namedTracks.length>0))||
        (!knownPrograms.length&&!namedTracks.length&&!route.status&&!route.trackStatus&&!route.browse));
    let semanticPlan=null;
    if(semanticDecisionNeeded&&env.AI?.run){
      try{
        const budget=budgets(q,{targets:knownPrograms,parts:route.compound?2:1});
        const raw=await run('understanding',plannerMessages(q,state,route),budget.planner);
        semanticPlan=discoveryPlan(raw,q)??validateUnderstanding(raw,q,state,route);
        trace.semanticDecision=semanticPlan?'planner_selected':'planner_unavailable_or_invalid';
      }catch(error){trace.semanticDecision=error.truncated?'planner_output_truncated':'planner_failed';}
    }
    const semanticTools=new Set(semanticPlan?.actions?.map(action=>action.tool)??[]);
    const semanticAllows=(...tools)=>!semanticPlan||tools.some(tool=>semanticTools.has(tool));
    const studentProgramsRequest=isStudentProgramsRequest(q);
    if(studentProgramsRequest&&!route.compound&&!route.status&&!route.applicant){
      const eligible=matchingPrograms(programList,{audience:'students',funded:false});
      const details=eligibility(eligible,ar,{audience:'students'});
      if(details){
        path='student_program_directory';resetHistory=true;active=eligible;pending=null;nextTopic='';audienceFilter={audience:'students',funded:false};
        const follow=ar?'تحب تعرف تفاصيل أنهي برنامج أو مجال تدريبي؟':'Which programme or training field would you like to explore?';
        const choices=eligible.map(p=>({title:label(p),id:p.id,kind:'clarification',control:'browse'}));
        return finish({...details,answer:details.answer+'\n\n'+follow,choices,selection:'browse'},lang,input,turn.greeted);
      }
    }
    const graduateProgramsRequest=isGraduateProgramsRequest(q);
    if(graduateProgramsRequest&&!route.compound&&!route.status&&!route.applicant){
      const eligible=matchingPrograms(programList,{audience:'graduates',funded:false});
      const details=eligibility(eligible,ar,{audience:'graduates'});
      if(details){
        path='graduate_program_directory';resetHistory=true;active=eligible;pending=null;nextTopic='';
        audienceFilter={audience:'graduates',funded:false};
        const follow=ar?'تحب تعرف تفاصيل أنهي برنامج أو مجال تدريبي؟':'Which programme or training field would you like to explore?';
        const choices=eligible.map(p=>({title:label(p),id:p.id,kind:'clarification',control:'browse'}));
        return finish({...details,answer:details.answer+'\n\n'+follow,choices,selection:'browse'},lang,input,turn.greeted);
      }
    }
    if(personalApplicationStatus(q)){
      path='personal_application_status';resetHistory=true;active=[];pending=null;nextTopic='';
      const signIn=accountLinks(['sign_in'],ar,resolve);
      const help=resolve('/dey/help.html');
      trace.actions.push({tool:'get_personal_application_status',outcome:'not_accessible'});
      return finish({answer:textFor(ar,
        'ماقدرش أوصل لسجلات التقديم الشخصية أو أعرف حالة طلبك من الشات بوت. راجع حسابك على بوابة المعهد أو تواصل مع الدعم من صفحة المساعدة الرسمية.',
        'I can’t access personal application records or check your individual application status here. Sign in to the NTI portal or contact support through the official help page.'),
        sources:[...(signIn?.sources??[]),...(help?[{title:textFor(ar,'مساعدة التقديم الرسمية','Official application help'),url:help}]:[])],
        refused:false,disposition:'not_accessible'},lang,input,turn.greeted);
    }
    const ordinal=ordinalInput;
    const ordinalTarget=ordinal>=0?entity(state.choices[ordinal]):null;
    if(ordinalTarget&&!route.compound&&!route.status&&!route.applicant){
      active=[ordinalTarget];nextTopic='';
      trace.actions.push({tool:'select_ordinal',index:ordinal+1,entityId:ordinalTarget.id});
      if(state.pending==='get_application_steps'&&isTrack(ordinalTarget)){
        path='application_ordinal';pending=null;
        return finish(applicationReply([ordinalTarget],ar,resolve),lang,input,turn.greeted);
      }
      if(isTrack(ordinalTarget)){
        path='track_ordinal';return finish(browse(ordinalTarget,ar,resolve),lang,input,turn.greeted);
      }
      if(isProgram(ordinalTarget)){
        path='program_ordinal';return finish(listCatalog([ordinalTarget],ar,resolve),lang,input,turn.greeted);
      }
    }
    const previousTurn=state.turns.at(-1);
    const previousRoute=previousTurn?.user?analyzeQuestion(previousTurn.user):null;
    const previousCatalogContext=state.ids.length>0||state.choices.length>0||state.audience!==null||!!state.topic||
      !!previousRoute?.audience||!!(previousRoute?.catalog&&previousRoute?.applicant)||
      ['directory','search','search_catalog','eligibility','get_eligibility','application','get_application_steps',
       'get_registration_status','compare'].includes(state.result_set.operation);
    if(!state.pending&&!previousCatalogContext&&!route.compound&&!route.status&&!route.applicant&&
       !knownPrograms.length&&!namedTracks.length&&isCatalogBrowse(q)&&semanticAllows('list_programs','search_catalog','list_program_tracks')){
      path='list_programs';
      return finish(listCatalog([],ar,resolve),lang,input,turn.greeted);
    }
    if(/^\p{Script=Arabic}{1,2}$/u.test(q.trim())&&!knownPrograms.length&&!namedTracks.length){
      path='clarify_short_input';
      return finish({answer:textFor(ar,'ممكن تكمل سؤالك أو تكتب اسم البرنامج أو المسار؟','Could you complete the question or enter a program or track name?'),
        sources:[],selection:'',refused:false,disposition:'clarification_required'},lang,input,turn.greeted);
    }
    if(browseTrack&&body.control==='track_requirements'){
      path='requirements_control';active=[browseTrack];return finish(eligibility([browseTrack],ar),lang,input);
    }
    const applicationChoice=body.control==='application_steps'&&
      isTrack(selected)&&state.choices.includes(selected.id)?selected:null;
    let applicationTargets=applicationChoice?[applicationChoice]:[];
    if(!applicationChoice&&state.pending==='get_application_steps'&&knownPrograms.length===1){
      applicationTargets=state.choices.map(entity).filter(t=>t?.program?.id===knownPrograms[0].id);
    }
    if(state.pending==='get_application_steps'&&!applicationTargets.length&&(bareTechnical||namedTracks.length&&!route.remainder)){
      applicationTargets=catalogTracks(route,q).filter(t=>state.choices.includes(t.id));
    }
    if(applicationTargets.length){
      path='application_catalog';active=applicationTargets;
      const reply=applicationReply(applicationTargets,ar,resolve);
      if(reply.choices)pending='get_application_steps';
      trace.actions.push({tool:'get_application_steps',entityIds:active.map(t=>t.id)});
      return finish(reply,lang,input,turn.greeted);
    }
    const pendingProgram=state.pending==='get_registration_status'&&q.split(/\s+/u).length<=7
      ?knownPrograms:[];
    if(pendingProgram.length===1&&!route.tracks.length&&!route.applicant){
      const found=state.choices.map(entity).filter(t=>t?.program?.id===pendingProgram[0].id);
      if(found.length===1){
        path='registration_follow_up';active=found;
        return finish(registration(found,ar),lang,input,turn.greeted);
      }
    }

    if(!state.pending&&!state.audience&&!route.audience&&!route.compound&&!route.status&&!route.applicant&&!route.conceptIntent&&semanticAllows('search_catalog','list_program_tracks','get_track_details')){
      const listed=catalogSubjectReply(q,resolve,{language:lang,registrationNote:false});
      if(listed?.trackList?.categoryExact){
        const listedIds=trackIdsFromList(listed);
        if(state.turns.length&&!listedIds.some(id=>state.ids.includes(id)||state.choices.includes(id)))resetHistory=true;
        return finishExact({tool:'search_catalog',entities:knownPrograms,topic:q,reply:listed});
      }
      const t=namedTracks.length===1&&namedTracks[0];
      if(t&&isTrackTitle(q,t)){
        path='track_overview';active=[t];
        return finish(browse(t,ar,resolve),lang,input,turn.greeted);
      }
      const shortTopic=q.split(/\s+/u).length<=3&&!/[؟?]/u.test(q)&&!route.status&&!route.applicant&&!route.compound;
      if(shortTopic&&!route.browse&&!knownPrograms.length&&listed?.trackList?.groups.length){
        const listedIds=trackIdsFromList(listed);
        if(state.turns.length&&!listedIds.some(id=>state.ids.includes(id)||state.choices.includes(id)))resetHistory=true;
        return finishExact({tool:'search_catalog',entities:knownPrograms,topic:q,reply:listed});
      }
    }
    if(!browseTrack&&!route.status&&!route.applicant&&!route.compound&&semanticAllows('get_funding')){
      const institutional=institutionalReply(q,knownPrograms,ar,resolve,{hadTrack:route.tracks.length>0,allowFunding:true});
      if(institutional?.tool==='get_funding')return finishExact({...institutional,entities:knownPrograms});
    }
    const shortCatalog=catalogSubjectReply(q,resolve,{language:lang,registrationNote:false})?.trackList;
    const trackFieldFollowUp=!!trackField(route.normalized)&&state.ids.length>0;
    const shortServiceQuery=q.split(/\s+/u).length<=3&&!trackFieldFollowUp&&!knownPrograms.length&&!namedTracks.length&&!route.status&&!route.applicant&&!route.applicationIntent&&!route.catalog&&!route.browse&&!accountAction;
    let r, serviceMatches=[];
    if(isContactQuestion(q)){
      try{
        r=await getRetriever(env);
        const contact=contactReply(q,r.payloads,ar,resolve);
        if(contact){
          path='contact_directory';resetHistory=true;active=[];
          trace.localPlan='official_contact_fact';
          trace.actions.push({tool:'read_official_contact_directory',source:'contact_us.html'});
          return finish(contact,lang,input,turn.greeted);
        }
      }catch(error){
        trace.contactDirectoryFailure=typeof error?.code==='string'?error.code:'retrieval_failed';
      }
    }
    if((serviceAction||shortServiceQuery)&&!isLocationQuestion(q)){
      try{
        r=await getRetriever(env);
        serviceMatches=relatedServiceHits(r.payloads??[],q,q);
      }catch{}
    }
    const explicitServiceIntent=explicitFacilityReference||(serviceAction&&serviceMatches.length>0);
    const forceService=explicitServiceIntent&&!isLocationQuestion(q)&&semanticAllows('find_official_service');
    const wantedKind=forceService?'services':requestedEntityKind(q);
    const previousQuestion=state.turns.at(-1)?.user??'';
    const currentRequirement=trackField(q);
    const previousRequirement=trackField(previousQuestion);
    const programRequirementField=['requirements','prerequisites'].includes(currentRequirement)||
      route.programs.length===1&&!route.remainder&&!route.tracks.length&&
      ['requirements','prerequisites'].includes(previousRequirement);
    if(route.programs.length===1&&!route.tracks.length&&programRequirementField&&!route.compound&&semanticAllows('get_eligibility','get_registration_status','get_track_details')){
      const program=route.programs[0];
      const criteria=eligibility([program],ar);
      const status=registration([program],ar);
      const reply={answer:[criteria?.answer,status.answer].filter(Boolean).join('\n\n'),
        sources:[...(criteria?.sources??[]),...(status.sources??[])],
        selection:program.id,refused:false,
        disposition:criteria?.disposition==='supported'?'partially_supported':criteria?.disposition??status.disposition};
      path='program_requirements';active=[program];resetHistory=!state.ids.includes(program.id);
      pending=null;nextTopic='requirements';
      trace.actions.push({tool:'get_eligibility',entityIds:[program.id],source:'published_program_policy'});
      trace.actions.push({tool:'get_registration_status',entityIds:[program.id],source:'catalog_registration_snapshot'});
      return finish(reply,lang,input,turn.greeted);
    }
    if(!state.pending&&!state.audience&&!route.compound&&!route.status&&!route.applicant&&
       route.programs.length===1&&!route.remainder&&!route.tracks.length&&semanticAllows('list_program_tracks','search_catalog','list_programs')){
      const reply=listCatalog(route.programs,ar,resolve);
      if(reply){
        const programId=route.programs[0].id;
        resetHistory=![...state.ids,...state.choices].some(id=>{
          const prior=entity(id);
          return prior&&(prior.program?.id??prior.id)===programId;
        });
        path='list_program_tracks';active=route.programs;return finish(reply,lang,input,turn.greeted);
      }
    }

    const previousTracks=uniq([...state.ids,...state.choices]).map(entity).filter(isTrack);
    if(knownPrograms.length||namedTracks.length){
      resetHistory=!knownPrograms.some(p=>state.ids.includes(p.id))&&!namedTracks.some(t=>state.ids.includes(t.id));
    }
    const field=trackField(route.remainder);
    const contextual=field&&!namedTracks.length&&!knownPrograms.length&&shortFollowUp(route.normalized,field);
    const previous=previousTracks.length===1?previousTracks[0]:browseTrack;
    const target=namedTracks.length===1?namedTracks[0]:contextual?previous:null;
    const linkRequest=/\b(?:official\s+)?(?:links?|urls?|websites?)\b|روابط|الروابط|لينكات?|الرابط/u.test(q);
    if(linkRequest){
      const linkTracks=uniq([...previousTracks,...namedTracks]).filter(isTrack);
      const linkSources=[...new Map(linkTracks.filter(track=>track.url).map(track=>({
        title:label(track)+' · '+label(track.program),url:resolve(track.url)
      })).filter(source=>source.url).map(source=>[source.url,source])).values()];
      if(linkSources.length){
        path='track_links';active=linkTracks;nextTopic=state.topic;
        trace.actions.push({tool:'get_track_details',field:'official_links',entityIds:linkTracks.map(track=>track.id)});
        return finish({answer:textFor(ar,'دي الروابط الرسمية للمسارات اللي اتكلمنا عنها:','Here are the official links for the tracks we discussed:'),sources:linkSources,choices:[],selection:'',refused:false,disposition:'supported'},lang,input,turn.greeted);
      }
      const linkQuery=q.replace(/\b(?:show|me|the|official|links?|urls?|websites?|for|please|give|provide|send)\b|روابط|الروابط|لينكات?|الرابط|الرسمية|الرسميه|الرسمي|ممكن|هات|اعرض|وريني|ابعت/giu,' ').replace(/\s+/gu,' ').trim();
      const subjectLinks=linkQuery?catalogSubjectReply(linkQuery,resolve,{language:lang,registrationNote:false}):null;
      if(subjectLinks?.trackList&&subjectLinks.sources?.length){
        path='catalog_links';active=[];nextTopic=linkQuery;
        trace.actions.push({tool:'search_catalog',query:linkQuery,reason:'official_links'});
        return finish({...subjectLinks,disposition:'supported'},lang,input,turn.greeted);
      }
      if(knownPrograms.length===1){
        const programReply=browse(knownPrograms[0],ar,resolve);
        if(programReply){
          path='program_links';active=[knownPrograms[0]];nextTopic=knownPrograms[0].title;
          trace.actions.push({tool:'list_program_tracks',entityIds:[knownPrograms[0].id],reason:'official_links'});
          return finish({...programReply,disposition:'supported'},lang,input,turn.greeted);
        }
      }
      path='clarify_links';active=[];
      return finish(clarification(ar,knownPrograms),lang,input,turn.greeted);
    }

    if(contextual&&previousTracks.length>1&&!route.compound&&!route.status){
      path='track_field';active=previousTracks;
      if(field==='curriculum'){
        const rows=previousTracks.map(track=>({track,evidence:trackCurriculumEvidence(track)}));
        if(rows.every(row=>row.evidence.length)){
          return finish({answer:rows.map(({track,evidence})=>shortTrack(track)+'\n'+evidence.map(x=>x.text).join('\n')).join('\n\n'),
            sources:rows.map(({track})=>({title:shortTrack(track),url:resolve(track.url)})),
            refused:false,disposition:'supported'},lang,input,turn.greeted);
        }
        return finish(clarification(ar,previousTracks),lang,input,turn.greeted);
      }
      if(field==='duration'){
        const replies=previousTracks.map(t=>({track:t,reply:trackDuration(t,ar,resolve)})).filter(x=>x.reply);
        if(replies.length)return finish({answer:replies.map(x=>shortTrack(x.track)+'\n'+x.reply.answer).join('\n\n'),
          sources:replies.flatMap(x=>x.reply.sources??[]),refused:false,disposition:'supported'},lang,input,turn.greeted);
      }
      if(['requirements','prerequisites'].includes(field))
        return finish(clarification(ar,previousTracks),lang,input,turn.greeted);
    }
    const previousPrograms=uniq([...state.ids,...state.choices]).map(entity).filter(isProgram);
    const factMarkers=q.match(/\b(?:rate|interest|amount|price|cost|duration|length|requirements|prerequisites|documents)\b|الفايده|الفايدة|الفائدة|الفائده|المبلغ|السعر|التكلفه|التكلفة|المدة|مدة|مده|الشروط|المتطلبات|المستندات/gu)??[];
    const multipleFactRequest=factMarkers.length>1;
    if(field==='duration'&&!target&&!previousTracks.length&&!route.compound&&!multipleFactRequest){
      const durationPrograms=knownPrograms.length?knownPrograms:previousPrograms;
      if(durationPrograms.length===1){
        const duration=programDuration(durationPrograms[0].id,ar,resolve);
        if(duration){
          path='program_duration';active=[durationPrograms[0]];nextTopic='duration';
          trace.actions.push({tool:'get_track_details',field:'duration',entityIds:[durationPrograms[0].id],contextUsed:!knownPrograms.length});
          return finish({answer:duration.text,sources:[duration.source],refused:false,disposition:'supported',selection:durationPrograms[0].id},lang,input,turn.greeted);
        }
      }
      path='track_field';active=durationPrograms;
      trace.actions.push({tool:'get_track_details',field:'duration',outcome:'missing_programme_or_track_context'});
      return finish(clarification(ar,durationPrograms),lang,input,turn.greeted);
    }
    if(field&&target&&!route.compound&&!route.status){
      const duration=field==='duration'&&trackDuration(target,ar,resolve);
      if(duration){
        const overall=programDuration(target.program.id,ar,resolve);
        if(overall){duration.answer+='\n'+overall.text;duration.sources.push(overall.source);}
        path='track_field';active=[target];
        trace.actions.push({tool:'get_track_details',field,contextUsed:!namedTracks.length,entityIds:[target.id]});
        return finish(duration,lang,input,turn.greeted);
      }
    }
    const canReadRequirement=['requirements','prerequisites'].includes(field)&&target&&!route.compound&&!route.status&&!requirementDimension(route.normalized);
    const requestedTrackEvidence=canReadRequirement?trackFacts(target,field):[];
    const missingTechnical=!!(canReadRequirement&&field==='prerequisites'&&!requestedTrackEvidence.length);
    const besideTechnical=missingTechnical?trackFacts(target,'eligibility'):[];
    const directTrackEvidence=field==='curriculum'&&target&&!route.compound&&!route.status?trackCurriculumEvidence(target):[...requestedTrackEvidence,...besideTechnical];
    const noTechnical=missingTechnical?textFor(ar,'مفيش متطلبات فنية مسبقة مذكورة لـ '+shortTrack(target)+'.',
      'No technical prerequisites are listed for '+shortTrack(target)+'.'):'';
    if(missingTechnical&&!ar){
      const audience=publishedAudienceLines(target);
      path='track_field';active=[target];
      trace.actions.push({tool:'get_track_details',field,entityIds:[target.id],outcome:'field_not_documented',audienceRows:audience.length});
      return finish({answer:[noTechnical,...(audience.length?['Who can apply?\n'+audience.map(x=>'- '+x).join('\n')]:[])].join('\n\n'),
        sources:[{title:shortTrack(target),url:resolve(target.url)}],selection:target.id,refused:false,
        disposition:audience.length?'field_not_documented_with_eligibility':'field_not_documented'},lang,input,turn.greeted);
    }
    if(missingTechnical&&(!besideTechnical.length||!env.AI?.run)){
      path='track_field';active=[target];
      trace.actions.push({tool:'get_track_details',field,entityIds:[target.id],outcome:'field_not_documented'});
      return finish({answer:noTechnical,sources:[{title:shortTrack(target),url:resolve(target.url)}],
        selection:target.id,refused:false,disposition:'field_not_documented'},lang,input,turn.greeted);
    }

    const directoryOnly=(route.browse||route.catalog)&&!route.audience&&!state.turns.length&&!state.pending&&!state.audience&&!state.ids.length||
      trace.keyboardRecovered||route.trackStatus&&namedTracks.length&&!route.compound;
    if(directoryOnly&&!directTrackEvidence.length&&!browseTrack&&semanticAllows('account_links','get_registration_status','get_track_details','list_programs','list_program_tracks','search_catalog')){
      const exact=exactFast(route,ar,resolve,state);
      if(exact)return finishExact(exact);
    }
    function finishExact(exact){
      path=exact.tool;active=exact.entities??[];nextTopic=exact.topic??'';
      pending=exact.reply.disposition==='clarification_required'?exact.tool:null;
      trace.actions.push({tool:path,entityIds:active.map(e=>e.id),evidenceId:exact.evidenceId,factIds:exact.factIds,outcome:exact.reply.disposition??'supported'});
      return finish(exact.reply,lang,input,turn.greeted);
    }
    let plan,steps;
    if(forceService){
      const action={tool:'find_official_service',ids:[],query:q,topic:q,entityKind:'services',followUp:false};
      plan={topicChange:true,actions:[action]};
      steps=[{action,independent:false,offered:[],targets:[],scope:[],filtered:false}];
      trace.localPlan??='matched_official_service';
    }else if(isLocationQuestion(q)&&!route.compound&&!directTrackEvidence.length&&!browseTrack){
      const directory=locationReply(q,ar,resolve);
      if(directory&&!(directory.disposition==='not_found'&&explicitServiceIntent)){
        path='location_directory';resetHistory=true;active=[];const normalizedLocationQuery=q.replace(/[أإآ]/g,'ا');
        pending=directory.disposition==='clarification_required'&&(/\b(?:nearest|closest|near me)\b|اقرب|الاقرب/u.test(normalizedLocationQuery))?'nearest_location':directory.disposition==='not_found'?'location_directory_more':directory.disposition==='supported'?'location_directory':null;nextTopic='';
        trace.localPlan='structured_contact_directory';
        trace.actions.push({tool:'list_locations',returned:directory.completeness?.returned??0,
          expected:directory.completeness?.expected??null,complete:directory.completeness?.complete??false});
        return finish(directory,lang,input,turn.greeted);
      }
      const action={tool:'find_location',ids:[],query:q,followUp:false};
      plan={topicChange:true,actions:[action]};
      steps=[{action,independent:false,offered:[],targets:[],scope:[],filtered:false}];
      trace.localPlan='indexed_location_retrieval';
    }else{
      ({plan,steps}=await compilePlan({
        route,state,browseTrack,field,wantedKind,trace,
        direct:directTrackEvidence.length>0,target,previousTracks,missingTechnical,
        personal:!!applicantEligibility(q)||requirementDimension(route.normalized),preplanned:semanticPlan,run:semanticDecisionNeeded?null:(env.AI?.run?run:null)
      }));
      const resolvedFilter=steps.map(step=>step.action).find(action=>action.audience||typeof action.funded==='boolean');
      if(resolvedFilter)audienceFilter={...(resolvedFilter.audience?{audience:resolvedFilter.audience}:{}),
        funded:resolvedFilter.funded??state.funded??false};
      const plannerRequestedClarification=plan?.actions?.length===1&&plan.actions[0].tool==='clarify';
      const technicalEvidenceTurn=!route.catalog&&!route.browse&&!knownPrograms.length&&!namedTracks.length&&!route.applicationIntent&&!route.status;
      if(technicalEvidenceTurn&&serviceMatches.length&&plannerRequestedClarification){
        const recovered={tool:'find_official_service',ids:[],query:q,topic:q,entityKind:'services',followUp:false};
        plan={...plan,actions:[recovered]};
        steps=[{action:recovered,independent:false,offered:[],targets:[],scope:[],filtered:false}];
        trace.clarificationRecovery='matched_official_service_evidence';
      }else if(technicalEvidenceTurn&&serviceMatches.length&&plan?.actions?.some(action=>['search_knowledge','search_catalog'].includes(action.tool))){
        const actions=[...plan.actions];
        if(!actions.some(action=>action.tool==='find_official_service'))actions.push({tool:'find_official_service',ids:[],query:q,topic:'',entityKind:'services',followUp:false});
        plan={...plan,actions:actions.slice(0,3)};
        steps=plan.actions.map(action=>({action,independent:true,offered:[],targets:[],scope:[],filtered:false}));
        trace.serviceEvidenceAugmentation={matched:serviceMatches.length,actions:plan.actions.map(action=>action.tool)};
      }
      const clarificationOnly=plan?.actions?.length===1&&plan.actions[0].tool==='clarify';
      if(clarificationOnly&&!serviceMatches.length){
        try{
          if(!r)r=await getRetriever(env);
          const recovered=await r.retrieve(q,{top_k:12,parallel:true,auto_filters:false,mode:'hybrid'});
          const semanticServices=(recovered.hits??[]).filter(hit=>isServiceEvidence(hit)&&official(hit.url));
          serviceMatches=relatedServiceHits([...semanticServices,...(r.payloads??[])],q,q);
          trace.clarificationRetrieval={candidates:(recovered.hits??[]).length,officialServices:semanticServices.length};
        }catch(error){
          trace.clarificationRetrieval={outcome:'failed',code:typeof error?.code==='string'?error.code:'retrieval_failed'};
        }
      }
      if(clarificationOnly&&serviceMatches.length){
        const recovered={tool:'find_official_service',ids:[],query:q,topic:q,
          entityKind:'services',followUp:false};
        plan={...plan,actions:[recovered]};
        steps=[{action:recovered,independent:false,offered:[],targets:[],scope:[],filtered:false}];
        trace.clarificationRecovery='matched_official_service_evidence';
      }
      if(plan?.actions?.some(action=>action.tool==='social')&&!socialReply(q)&&q.split(/\s+/u).length===1){
        const replacement={tool:'clarify',ids:[],query:q,topic:'',careerGoal:'',followUp:false,
          conversation:ar?'تقصد إيه بكلمة «'+q+'»؟':'What do you mean by "'+q+'"?'}; 
        const replaced=new Map();
        plan={...plan,actions:plan.actions.map(action=>{
          if(action.tool!=='social')return action;
          replaced.set(action,replacement);return replacement;
        })};
        steps=steps.map(step=>step.action?.tool==='social'?{...step,action:replacement}:step);
        trace.socialIntentGuard='non_social_input_reclassified';
      }
    }
    // Deduplicate identical planner actions and their corresponding execution
    // steps before tracing or running tools.
    if(plan?.actions?.length&&steps?.length){
      const seen=new Set();
      steps=steps.filter(step=>{
        const action=step.action??{};
        const key=JSON.stringify([action.tool,action.ids??[],action.query??'',action.topic??'',action.scope??null,
          action.audience??null,action.funded??null,action.followUp===true]);
        if(seen.has(key))return false;
        seen.add(key);return true;
      });
      plan={...plan,actions:steps.map(step=>step.action)};
    }
    if(!browseTrack&&!directTrackEvidence.length){
      const single=plan?.actions.length===1?plan.actions[0]:null;
      if(!plan||single&&['get_funding','get_registration_status','search_catalog'].includes(single.tool)){
        const institution=institutionalReply(q,knownPrograms,ar,resolve,{hadTrack:route.tracks.length>0,allowFunding:!route.status&&!route.applicant});
        if(institution&&(!plan||institution.tool===single.tool))return finishExact({...institution,entities:knownPrograms});
      }
      if(!plan&&!state.audience&&!wantedKind){
        const exact=exactFast(route,ar,resolve,state);
        if(exact)return finishExact(exact);
      }
    }
    resetHistory=plan?.topicChange??resetHistory;
    trace.plan=plan?{topicChange:plan.topicChange,actions:plan.actions.map(action=>({tool:action.tool,entityIds:(action.ids??[]).slice(0,12),queryLength:String(action.query??'').length,topicLength:String(action.topic??'').length,followUp:!!action.followUp,scope:action.scope??null,audience:action.audience??null,funded:action.funded??null}))}:null;
    trace.context={pending:state.pending,topicChange:plan?.topicChange??null};
    trace.understanding=plan?'validated':trace.understandingFailure??'invalid_or_missing';
    path=directTrackEvidence.length?'track_field':plan?'semantic':'fallback';
    const result=[];
    const retrieve=requestRetrieval(trace,deadline);
    for(const step of steps){
      if(remainingMs()<=0){
        trace.deadlineExceeded=true;
        result.push(missing(ar,'temporary_system_failure'));
        break;
      }
      const t=performance.now();
      const {action,independent,offered,scope,filtered}=step;
      let targets=step.targets;
      const diag={tool:action.tool,entityIds:targets.map(e=>e.id),contextUsed:action.followUp===true,
        rewritten:action.query!==q,rewrittenLength:action.query.length,topicLength:action.topic?.length??0};
      trace.actions.push(diag);
      nextTopic=toolTopic(action, state, nextTopic);
      let reply=null,facultyReview=false;
      try{
      const tool=action.tool;
      const kind=action.entityKind;
      if(filtered){
        audienceFilter={audience:action.audience,funded:action.funded};
        diag.programScope=scope.map(p=>p.id);
        if(!scope.length)reply=missing(ar);
      }
      if(tool==='explain_concept'){
        reply={answer:action.conversation,sources:[],refused:false,disposition:'general_explanation'};
      }else if(tool==='social'||tool==='out_of_scope'){
        let conversational=action.conversation;
        let conversationalKind=tool==='social'?'social':'out_of_scope';
        if((tool==='out_of_scope'||!conversational)&&env.AI?.run){
          try{
            const drafted=await run('generation',conversationMessages(q,lang,tool==='out_of_scope'?'interaction':'social'),budgets(q).generation([]));
            if(['social','clarify','out_of_scope'].includes(drafted?.kind))conversationalKind=drafted.kind;
            conversational=safeConversationText(drafted?.answer)||conversational;
          }catch(error){
            diag.conversationGenerationFailure=error.truncated?'output_truncated':'provider_error';
          }
        }
        if(sameAsInput(conversational,q))conversational='';
        const socialFallback=conversationalKind==='social'&&!conversational?socialReply(q):null;
        const disposition=conversationalKind==='clarify'?'clarification_required':conversationalKind;
        reply={answer:conversational||socialFallback?.answer||(conversationalKind==='social'?SOCIAL[lang]:OUT[lang]),sources:[],
          historyBoundary:conversationalKind!=='clarify',
          endConversation:conversationalKind==='social'&&(action.endConversation===true||socialFallback?.endConversation===true),
          refused:false,disposition};
      }else if(tool==='clarify')reply=targets.length?clarification(ar,targets):{...clarification(ar),
        answer:action.conversation||textFor(ar,'ممكن توضّح قصدك؟ ممكن تكتب اسم البرنامج أو التراك لو بتسأل عن حاجة في المعهد.','Could you clarify? If it’s about NTI, a program or track name may help.')};
      else if(tool==='get_funding'){
        const fact=institutionalReply(action.query,scope,ar,resolve,{hadTrack:targets.some(isTrack),onlyFunding:true});
        if(fact){reply=fact.reply;diag.factIds=fact.factIds;}
        else reply={answer:textFor(ar,'ما لقيتش تكلفة مؤكدة للنطاق اللي بتسأل عنه. راجع صفحة المسار أو البرنامج.','I couldn’t verify the cost for this track or program. Check its official page.'),
          sources:targets.flatMap(e=>official(e.url??e.overview)?[{title:label(e),url:resolve(e.url??e.overview)}]:[]),refused:false,disposition:'partially_supported'};
      }
      else if(tool==='account_links'){
        const a=action.account;
        reply=accountLinks(a==='sign_in'||a==='create_account'?[a]:['sign_in','create_account'],ar,resolve);
      }else if(tool==='list_programs')reply=listCatalog([],ar,resolve);
      else if(tool==='get_track_details'&&!directTrackEvidence.length&&targets.length===1&&isTrack(targets[0])&&!/\b(?:duration|cover|syllabus|curriculum|cost|length|prerequisites?|hours?|requirements)\b|مدته|مده|محتوي|شروط|رسوم|بفلوس|كام ساعه/u.test(route.normalized)&&!action.followUp){
        reply=browse(targets[0],ar,resolve);
      }
      else if(tool==='list_program_tracks'){
        reply=scope.length?listCatalog(scope,ar,resolve):clarification(ar);
      }else if(tool==='get_registration_status'){
        const ambiguous=targets.length>1&&targets.every(isTrack)&&new Set(targets.map(e=>e.title)).size===1;
        if(ambiguous&&!offered.length){pending=tool;reply=clarification(ar,targets,tool,q);}
        else{
          reply=registration(targets,ar);
          if(/\b(?:when|deadline|next intake|dates?)\b|امتي|متى|ميعاد|موعد|هيفتح|هتفتح/u.test(route.normalized)){
            reply={...reply,answer:textFor(ar,'ما لقيتش موعد مؤكد لفتح التقديم'+(targets.length?' لـ '+targets.map(label).join('، '):'')+'. تابع إعلان المعهد على الصفحة الرسمية.',
              'I couldn’t verify the next application date'+(targets.length?' for '+targets.map(label).join(', '):'')+'. Check the official page for announcements.')};
          }
        }
      }else if(tool==='get_eligibility'&&!directTrackEvidence.length){
        const applicant=applicantEligibility(q)??(action.followUp?state.applicant:null);
        const {audience,funded}=action;
        if(audience)audienceFilter={audience,funded};
        const facultyDiscovery=applicant?.type==='graduate'&&!!applicant.faculty&&!targets.length;
        facultyReview=false;
        if(facultyDiscovery){
          const eligible=matchingPrograms(programList,{audience:'graduates',funded});
          const requirements=eligibility(eligible,ar,{applicant,audience:'graduates',funded});
          if(requirements){
            const note=textFor(ar,
              'مهم: دي شروط على مستوى البرنامج فقط، ومش تأكيد إن كليتك مقبولة في كل تراك. بعض المسارات ممكن تحدد كليات أو تخصصات بعينها؛ لذلك مش هاعرضها كمسارات مناسبة إلا لو شروط التراك المنشورة بتدعم ده صراحة. اختار تراك محدد لو عايز أراجع شروطه.',
              'Important: these are programme-level graduate criteria, not confirmation that your faculty is accepted for every track. Individual tracks may specify faculties or disciplines, so I will not label a track as suitable unless its published requirements explicitly support that. Name a track if you want its requirements checked.');
            reply={...requirements,answer:requirements.answer+'\n\n'+note};
          }else reply=requirements;
        }else reply=eligibility(targets,ar,{applicant,audience,funded});
        const preciseApplicant=applicant||audience;
        const questionIsAboutNonAudienceConstraint=requirementDimension(route.normalized);
        if(questionIsAboutNonAudienceConstraint&&!preciseApplicant){
          reply=targets.length?null:clarification(ar);
        }else if(!reply&&!facultyReview)reply=clarification(ar);
      }else if(tool==='get_application_steps'){
        const matches=targets.some(isTrack)?targets.filter(isTrack):
          catalogTracks(route,action.topic||action.query).filter(t=>!scope.length||scope.some(p=>p.id===t.program.id));
        if(matches.length){
          targets=matches;reply=applicationReply(matches,ar,resolve);
          if(reply.choices||matches.length>1)pending=tool;
        }else if(action.topic&&scope.length!==1){
          reply=clarification(ar,scope);
        }else if(scope.length===1){
          const p=scope[0], portal=portalList[p.portal];
          const sources=[{title:label(p),url:resolve(p.registration??p.overview??p.catalog)}];
          const guide=official(portal?.help);
          if(guide)sources.push({title:textFor(ar,'مساعدة التقديم','Application help'),url:guide});
          reply={answer:textFor(ar,'ابدأ من صفحة '+label(p)+' الرسمية وشوف شروط المسار وطريقة التقديم.',
            'Start on the official '+label(p)+' page for requirements and how to apply.'),sources,refused:false,selection:p.id};
        }else if(scope.length>1)reply=clarification(ar,scope);
        else{
          reply=applicationDirectory(ar,resolve);
        }
      }
      if(tool==='search_catalog'&&!reply){
        const topic=action.topic||action.query;
        if(filtered){
          const candidates=catalogTracks({...route,named:[],programs:scope},topic);
          if(candidates.length)reply=listCatalog(scope,ar,resolve,{filteredTracks:candidates});
        }else{
          const matches=targets.filter(t=>isTrack(t)&&namedTracks.some(n=>n.id===t.id));
          if(matches.length&&!independent){
            reply=listCatalog(scope,ar,resolve,{filteredTracks:matches});
          }else if(scope.length<=1){
            const listed=catalogSubjectReply(topic,resolve,{subject:topic,programId:scope[0]?.id,
              overrideScope:true,language:lang,registrationNote:false});
            if(listed?.trackList)reply=listed;
          }
        }
      }
      if(!reply){
        if(!r&&(!env.AI?.run||(!directTrackEvidence.length&&(!env.NTI_INDEX?.query||!env.NTI_CORPUS?.get)))){
          diag.outcome='missing_bindings';result.push(missing(ar,'temporary_system_failure'));continue;
        }
        if(!directTrackEvidence.length&&!r){
          const load=performance.now();
          r=await getRetriever(env);
          trace.stages.initialization_ms=performance.now()-load;
        }
        const retrievalTool=(route.compare||route.bareComparison)&&targets.length>1?'compare_tracks':tool;
        const comparison=retrievalTool==='compare_tracks';
        diag.resolvedRetrievalTool=retrievalTool;
        let fallback;
        const fallbackComparison=()=>fallback===undefined
          ?(fallback=publishedComparison(targets,p=>programOverviewHits(r?.payloads,p),ar,resolve)):fallback;
        const retrievalQuery=facultyReview?q:action.query||q;
        const topic=action.topic||retrievalQuery;
        const budget=budgets(q,{targets,tool:field==='curriculum'?'track_curriculum':retrievalTool,parts:steps.length});
        const {hits:retrievedHits,evidence:retrieved,failed}=directTrackEvidence.length
          ?{hits:[],evidence:directTrackEvidence,failed:false}
          :await retrieve(r,{targets,tool:retrievalTool,q,retrievalQuery,topic,diag,budget});
        const hits=tool==='find_official_service'&&serviceMatches.length
          ?[...new Map([...retrievedHits,...serviceMatches].map(hit=>[hit.chunk_id??hit.id,hit])).values()]
          :retrievedHits;
        const taskResolution=resolveEvidenceTask({route,tool,targets,evidence:retrieved,hits:retrievedHits});
        const responseStrategy=selectResponseStrategy(taskResolution,{tool,field});
        diag.taskResolution=taskResolution;
        diag.responseStrategy=responseStrategy;
        let evidence=retrieved;
        let evidenceTargets=targets;
        if(tool==='get_eligibility'){
          evidenceTargets=facultyReview&&!targets.length?scope:targets;
          diag.programScope=evidenceTargets.map(e=>e.id);
        }
        if(tool==='find_official_service'&&kind==='services'){
          const broad=broadServiceHits(r.payloads??[]);
          const typed=[...new Map([...hits.filter(isServiceEvidence),...broad].map(h=>[h.chunk_id,h])).values()];
          if(typed.length)evidence=selectEvidence(typed,targets,budget.contextBytes,{diversity:true,limits:budget});
        }
        let relatedOnly=false;
        if(tool==='search_catalog'){
          const found=rankCatalogEvidence(hits,topic,scope);
          if(!filtered&&kind==='training'&&!found.length){
            const related=relatedServiceHits([...hits,...(r.payloads??[])],q,action.topic||action.query);
            if(related.length){evidence=selectEvidence(related,[]);relatedOnly=evidence.length>0;}
          }
          reply=filtered&&!found.length?missing(ar):kind==='training'&&!found.length?null:listCatalog(scope,ar,resolve,{filteredTracks:found.map(x=>x.track)});
          if(reply)diag.catalogMatches=found.map(x=>({id:x.track.id,chunk:x.hit.chunk_id}));
        }
        if(!reply&&(tool!=='search_catalog'||relatedOnly)&&evidence.length){
          const answerTool=relatedOnly?'related_service':responseStrategy.tool==='compare_tracks'&&targets.length>1?'compare_tracks':field==='curriculum'&&directTrackEvidence.length?'track_curriculum':tool;
          if(tool==='get_eligibility'){
            evidence=evidence.filter(e=>(evidenceTargets.length
              ?evidenceTargets.some(target=>isTrack(target)?e.trackId===target.id:e.programId===target.id)
              :scope.some(program=>isProgram(program)&&e.programId===program.id))&&
              /faq|requirement|eligib|terms|prerequis|audience/iu.test(e.factType));
          }
          const packStarted=performance.now();
          evidence=packEvidence(evidence,{query:retrievalQuery,budget,tool:answerTool,targets:relatedOnly?[]:evidenceTargets});
          diag.evidence=evidence.map(e=>({chunk:e.chunkId,program:e.programId,track:e.trackId,fact:e.factType}));
          diag.confidenceSignals={evidenceCount:evidence.length,
            targetCount:evidenceTargets.length,coveredTargetCount:evidenceTargets.filter(e=>evidence.some(x=>isTrack(e)?x.trackId===e.id:x.programId===e.id)).length,
            agreeingCandidates:hits.filter(h=>Number.isFinite(h.dense_rank)&&Number.isFinite(h.sparse_rank)).length,
            maxDenseSimilarity:hits.reduce((v,h)=>typeof h.dense_score==='number'?(v==null?h.dense_score:Math.max(v,h.dense_score)):v,null),
            freshness:'no_live_registration_source',reranker:'not_enabled'};
          const composedQuestion=missingTechnical?action.query:action.followUp?retrievalQuery:steps.length>1?q+'\nAnswer only this part: '+retrievalQuery:q;
          trace.stages.local_validation_ms=(trace.stages.local_validation_ms??0)+Math.round(performance.now()-packStarted);
          const compose=composer({run,trace,budget,diag,tool:answerTool,lang,strict:env.NTI_STRICT_CLAIMS==='enabled'});
          const v=await compose(composedQuestion,evidence,action.followUp);
          const covered=()=>uniq(v.accepted.flatMap(c=>[c.source.trackId,c.source.programId]).filter(Boolean));
          const missingTargets=comparison?targets.filter(e=>!covered().includes(e.id)&&evidence.some(c=>c.trackId===e.id||c.programId===e.id)):[];
          const unusableComposition=v.accepted.length===0&&
            v.failures.some(e=>['invalid_answer_schema','invalid_evidence_id'].includes(e));
          const groundedFallbackReady=comparison&&unusableComposition&&fallbackComparison();
          if(missingTargets.length&&!diag.verificationFailure&&!v.failures.includes('output_truncated')&&!groundedFallbackReady&&steps.length===1&&trace.calls.generation<2&&performance.now()-started<9000){
            const repairIds=new Set(missingTargets.map(e=>e.id));
            const repairEvidence=evidence.filter(c=>repairIds.has(c.trackId??c.programId)).slice(0,6);
            const repairQuestion=composedQuestion+'\nOnly fill the still-missing comparison rows, using cards for: '+missingTargets.map(label).join(', ')+'. State the program name and a relevant purpose or audience fact. Do not make up a parallel detail.';
            try{
              const repair=await compose(repairQuestion,repairEvidence);
              v.accepted.push(...repair.accepted);
              v.pendingCount+=repair.pendingCount;
              v.verified+=repair.verified;
              v.partial||=repair.partial;
              v.failures.push(...repair.failures);
              diag.coverageRepair={requested:[...repairIds],covered:covered().filter(id=>repairIds.has(id)),validation:repair.failures};
            }catch{diag.coverageRepair={requested:[...repairIds],outcome:'provider_error'};}
          }
          const coverage=covered();
          diag.validation={accepted:v.accepted.length,verifiedParaphrases:v.verified,unverifiedParaphrases:v.pendingCount-v.verified,failures:v.failures,coveredEntities:coverage};
          if(v.accepted.length){
            const uncovered=comparison?targets.filter(e=>!coverage.includes(e.id)):[];
            const layout=comparison&&targets.length>1?comparisonLayout(v.accepted,targets,ar):null;
            const rest=v.partial||uncovered.length>0||v.pendingCount>v.verified||
              !!(layout&&!layout.comparable);
            const gap=uncovered.length?textFor(ar,'المقارنة لسه ناقصة في '+uncovered.map(label).join('، ')+'.','The comparison is incomplete for '+uncovered.map(label).join(', ')+'.'):'';
            reply={answer:[...(layout?.lines??v.accepted.map(c=>c.text)),gap].filter(Boolean).join('\n'),
              contacts:uniq(v.accepted.flatMap(c=>emailsIn(c.text))),refused:false,sources:[...v.accepted.map(c=>({title:comparison&&c.source.programId&&isProgram(entity(c.source.programId))?label(entity(c.source.programId)):c.source.inline_title??c.source.title,url:resolve(c.source.url),inline_title:c.source.inline_title})),
                ...uncovered.filter(isProgram).filter(p=>official(p.overview)).map(p=>({title:label(p),url:resolve(p.overview)}))],
              selection:targets.length===1?targets[0].id:'',disposition:rest?'partially_supported':'supported'};
            if(!targets.length){
              const ids=uniq(v.accepted.map(c=>c.source.trackId??c.source.programId).filter(Boolean));
              if(ids.length<=2)targets=ids.map(entity).filter(Boolean);
            }
          }else if(v.failures.includes('output_truncated')||diag.verificationFailure==='output_truncated')reply=missing(ar,'output_truncated');
          else if(diag.verificationFailure)reply=missing(ar,'temporary_system_failure');
          else if(v.failures.includes('model_insufficient'))reply=missing(ar,'insufficient_evidence');
          else if(v.failures.some(x=>['invalid_answer_schema','invalid_evidence_id'].includes(x)))reply=missing(ar,'invalid_generation');
        }
        const institutionalQuestion=route.catalog||route.programs.length||route.tracks.length||route.status||route.applicant||route.applicationIntent||/\b(?:nti|institute)\b|المعهد/iu.test(route.q);
        if(!reply&&tool==='search_knowledge'&&!evidence.length&&institutionalQuestion)reply=missing(ar,'insufficient_evidence');
        if(comparison&&(!reply||reply.refused)){
          const factual=fallbackComparison();
          if(factual){reply=factual;diag.publishedComparisonFallback=true;}
        }
        if(relatedOnly){
          const lead=textFor(ar,'ما لقيتش في الكتالوج دليل رسمي على كورس مستقل أو منحة للتخصص ده. المصدر ده بيوثّق خدمة مرتبطة بالسؤال:','I couldn’t verify a standalone course or scholarship for that subject in the catalog. The official source documents this related service:');
          reply={answer:[lead,...(reply&&!reply.refused?[reply.answer]:[])].join('\n\n'),selection:'',
            sources:reply&&!reply.refused?reply.sources:evidence.slice(0,2).map(c=>({title:c.title,url:resolve(c.url)})),refused:false,
            disposition:'partially_supported'};
        }
        if(missingTechnical){
          reply={answer:[noTechnical,...(!reply||reply.refused?[]:[
            textFor(ar,'مين يقدر يقدّم؟','Who can apply?')+'\n'+reply.answer])].join('\n\n'),
            selection:target.id,sources:[{title:shortTrack(target),url:resolve(target.url)}],refused:false,
            disposition:reply&&!reply.refused?'field_not_documented_with_eligibility':'field_not_documented'};
        }
        if(!reply){
          const isolatedUnresolvedTerm=tool==='search_knowledge'&&q.trim().split(/\s+/u).length===1&&
            !route.catalog&&!knownPrograms.length&&!namedTracks.length&&!serviceMatches.length&&
            !hits.length&&!evidence.length;
          const unresolvedCatalog=tool==='search_catalog'&&route.catalog&&q.trim().split(/\s+/u).length<=2&&
            !knownPrograms.length&&!namedTracks.length&&!serviceMatches.length&&!hits.length&&!evidence.length;
          const interactionEligible=tool==='search_knowledge'&&!failed&&!hits.length&&!evidence.length&&
            !route.catalog&&!route.browse&&!route.compound&&!route.conceptIntent&&!knownPrograms.length&&!namedTracks.length&&!serviceMatches.length&&
            !explicitFacilityReference&&!isLocationQuestion(q)&&!route.applicationIntent&&!route.status&&!route.applicant&&
            !/\b(?:what|who|how|when|where|why|which|can|could|does|do|is|are|tell me)\b|[؟?]|^(?:ايه|ما|ماذا|كيف|فين|ازاي|ليه|هل|ماهي|ما هو|ما هي)\b/iu.test(q);
          const interaction=interactionEligible?await resolveInteraction(q,lang):null;
          if(interaction){
            reply=interactionResponse(interaction);
            diag.interactionRecovery=interaction.kind;
          }else if(tool==='search_knowledge'&&!failed){
            const fallback=await resolveUnverifiedAnswer(q,lang,evidence);
            if(fallback){
              reply={answer:fallback.answer,sources:[],selection:'',refused:false,
                disposition:fallback.kind==='clarify'?'clarification_required':fallback.kind==='out_of_scope'?'out_of_scope':'model_knowledge'};
              diag.unverifiedAnswerFallback=fallback.kind;
              path='model_fallback';
            }else if(isolatedUnresolvedTerm||unresolvedCatalog){
              reply=clarification(ar);
              diag.outcome='clarification_required';
            }else reply=missing(ar,'invalid_generation');
          }else if(isolatedUnresolvedTerm||unresolvedCatalog){
            reply=clarification(ar);
            diag.outcome='clarification_required';
          }else{
            const reason=failed?'temporary_system_failure':
              tool==='search_catalog'&&kind==='training'?'unsupported_assumption':'insufficient_evidence';
            reply=missing(ar,reason);
          }
        }
        if(tool==='get_eligibility'&&reply?.disposition==='insufficient_evidence'&&targets.length===1){
          const e=targets[0];const verified=official(e.url??e.overview);
          reply={...reply,answer:textFor(ar,'ما لقيتش الشرط ده بشكل واضح في الشروط المنشورة لـ '+label(e)+'. الأفضل تتأكد من صفحة البرنامج قبل التقديم.',
            'I couldn’t verify that specific condition in the published requirements for '+label(e)+'. Check the official program page before applying.'),
            sources:verified?[{title:label(e),url:verified}]:[]};
        }
      }
      if(filtered&&reply.trackList){
        const urls=new Set(reply.trackList.groups.flatMap(g=>g.tracks.map(t=>t.url)));
        const matched=uniq(tracks.filter(t=>urls.has(resolve(t.url))).map(t=>t.program));
        const proof=eligibility(matched,ar,action);
        if(proof&&matched.length){
          const level=textFor(ar,'الشروط دي على مستوى البرنامج. راجع تفاصيل كل مسار لشروطه الخاصة.','These criteria apply to the program. Check each track for additional requirements.');
          const note=[proof.answer,level].join('\n');
          reply={...reply,answer:reply.answer+'\n\n'+note,trackList:{...reply.trackList,note},
            sources:[...reply.sources,...proof.sources]};
        }else reply=missing(ar);
      }
      if(action.current&&['search_catalog','list_program_tracks','list_programs'].includes(tool)&&!reply.refused){
        const verified=registration(targets,ar);
        reply={...reply,answer:reply.answer+'\n\n'+verified.answer,trackList:reply.trackList&&{...reply.trackList,note:[reply.trackList.note,verified.answer].filter(Boolean).join('\n')},sources:reply.choices?.length?reply.sources:[...(reply.sources??[]),...verified.sources]};
      }
      }catch(error){
        diag.providerFailure='action_failed';
        diag.providerError=typeof error?.code==='string'?error.code:'unclassified';
        if(action.tool==='find_location'){
          const directory=locationReply(q,ar,resolve);
          reply=directory??{answer:textFor(ar,
            'مش قادر أحدد العنوان من السؤال الحالي. إنت في أنهي محافظة أو منطقة؟',
            'I could not identify a location from that query. Which governorate or area should I use?'),
            sources:[],refused:false,disposition:'clarification_required'};
          diag.locationFallback='structured_directory_or_area_prompt';
        }else reply=missing(ar,'temporary_system_failure');
      }
      diag.outcome=reply.disposition??(reply.refused?'insufficient_evidence':'supported');
      diag.ms=Math.round(performance.now()-t);
      active.push(...targets);
      result.push(reply);
    }
    return finish(result.length?combineReplies(result):missing(ar),lang,input,turn.greeted);
  }catch(error){
    end='temporary_system_failure';
    trace.failure={
      name:typeof error?.name==='string'?error.name:'Error',
      code:typeof error?.code==='string'?error.code.slice(0,80):undefined,
      message:typeof error?.message==='string'?redact(error.message).slice(0,160):undefined,
      path,
      lastAction:trace.actions.at(-1)?.tool??null
    };
    return json({error:'Ask NTI is temporarily unavailable.',disposition:end,
      request_id:id,diagnostic:{stage:path,lastAction:trace.failure.lastAction,error:trace.failure.code??trace.failure.name,detail:trace.failure.message}},503);
  }finally{
    const completed={...trace,path,outcome:end,totalMs:Math.round(performance.now()-started)};
    const persistence=persistTrace(env,completed).catch(()=>false);
    if(ctx?.waitUntil)ctx.waitUntil(persistence);else await persistence;
    try{const {question:privateQuestion,answer:privateAnswer,sources:privateSources,modelInputs:privateModelInputs,...diagnostic}=completed;log(diagnostic);}catch{}
  }
}
