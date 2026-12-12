import {sourceLink,socialReply} from '../api.mjs';
import {entity,programList,portalList,tracks} from '../semantic/entities.mjs';
import {applicantEligibility} from '../track-eligibility.mjs';
import {catalogProgramIds,catalogScope,catalogSubjectReply} from '../catalog-search.mjs';
import {accountLinks,publicAccountAction,splitGreeting,present} from '../baseline/preview-turn.mjs';
import {retriever} from '../baseline/cloudflare.mjs';
import {callModel,literalTracks,parseState,plannerMessages,keyboardCandidate,isCasualFarewell,redact,selectEntities,validateUnderstanding} from './understanding.mjs';
import {browse,eligibility,isTrack,isProgram,label,listCatalog,lookupLocation,official,registration,shortTrack,trackDuration,trackFacts,publishedAudienceLines,trackCurriculumEvidence,publishedComparison} from './facts.mjs';
import {emailsIn,generationMessages,rankCatalogEvidence,selectEvidence,packEvidence,programOverviewHits,comparisonLayout,relatedServiceHits,broadServiceHits,validateClaims,verificationMessages,verifiedTranslations} from './evidence.mjs';

import {requestedEntityKind,isServiceEvidence} from './entity-kind.mjs';
import {institutionalReply,programDuration} from './institutional.mjs';

export const VERSION='reliability-performance-v1';
export const HOST='rag-performance-refactor.nti-demo-source2.pages.dev';
const MODEL='@cf/google/gemma-4-26b-a4b-it';
const CONTACT='https://www.nti.sci.eg/contact_us.html';
const UNKNOWN={ar:'المصادر المتاحة مش كفاية عشان أأكد الإجابة.',en:'The available NTI sources don’t verify that answer.'};
const SOCIAL={ar:'أهلاً بيك! أقدر أساعدك في برامج المعهد والمسارات وشروط التقديم.',en:'Hello! I can help you explore NTI programs, tracks and how to apply.'};
const OUT={ar:'ده برّه نطاق مساعد المعهد. أقدر أساعدك في برامج NTI وخدماته.',en:'That’s outside my scope. I can help with NTI programs and services.'};
const MAX_ACTIONS=3;
const uniq=s=>[...new Set(s)];
const textFor=(ar,a,e)=>ar?a:e;
const normalization=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f]/gu,'')
  .replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const exactPrograms=q=>catalogProgramIds(q).map(entity).filter(isProgram);
const exactTracks=literalTracks;
const withoutNames=q=>{
  const phrases=exactTracks(q).flatMap(t=>[t.title,t.code]).filter(Boolean).map(normalization).sort((a,b)=>b.length-a.length);
  let text=' '+normalization(catalogScope(q).text)+' ';
  for(const part of phrases)text=text.replaceAll(' '+part+' ',' ');
  return text.trim();
};
const statusGuard=q=>/\b(?:when (?:does|do|will|can)|next intake|deadline|accepting applications|registration status|still open|open for enrollment|open now|currently (?:open|closed))\b|(?:مفتوحه?|مقفوله?|مغلقه?|ميعاد|موعد|هتفتح|هيفتح|هتتفتح)(?:\s|$)|(?:التسجيل|التقديم).*?(?:امتي|متى|دلوقتي|حاليا)|(?:امتي|متى).*?(?:التقديم|التسجيل)/iu.test(withoutNames(q));
const simpleTrackStatus=q=>exactTracks(q).length&&/\b(?:open|closed|available)\b|مفتوح|مغلق|مقفول|متاح/u.test(withoutNames(q));
const applicantGuard=q=>/\b(?:eligib\w*|qualify|previous scholarship|second scholarship|can i apply|who can apply|requirements|conscription|military service)\b|شروط|ينفع اقدم|اقدر اقدم|منحه (?:تانيه|ثانيه)|منحه من قبل|خريج|طلبه|طلاب|(?:^| )(?:جيش|تجنيد|الخدمه العسكريه)(?: |$)/u.test(normalization(q));
const catalogGuard=q=>/\b(?:tracks?|courses?|programs?|catalog)\b|تراك(?:ات)?|مسار(?:ات)?|برامج|كورس(?:ات)?|الدورات/u.test(normalization(q));
const comparisonIntent=q=>/\b(?:compare|vs|versus|difference between)\b|الفرق بين|يفرق بين|اختلاف بين|قارن|(?:^| )مقارنه(?: |$)/u.test(normalization(q));
const compound=q=>/\b(?:and|or|versus|vs)\b|(?:^| )او(?: |$)/u.test(withoutNames(q))||(q.match(/[؟?]/gu)?.length??0)>1;
const durationTerms=/\b(?:duration|how long|how many hours)\b|مده|مدته|مدتها|مدتهم|كام ساعه|قد ايه التدريب/u;
const prereqTerms=/\b(?:prerequisites?|required skills|prior knowledge|prior experience)\b|متطلبات فنيه|مهارات مطلوبه قبل|خلفيه مطلوبه/u;
const requirementTerms=/\b(?:prerequisites?|requirements?|entry criteria)\b|شروط|متطلبات/u;
const curriculumTerms=/\b(?:what (?:does|will) (?:this|the) (?:track|course|module) (?:cover|include)|course content|track content|curriculum|syllabus)\b|محتوي|بيتشرح|بيغطي|بيشرح/u;
const contextTrackRef=q=>/\b(?:this|the) (?:track|course|module)\b|(?:^| )(?:ده|دا|التراك|الكورس|المحتوي)(?: |$)/u.test(normalization(q));
const trackField=q=>curriculumTerms.test(normalization(q))?'curriculum':durationTerms.test(normalization(q))?'duration':prereqTerms.test(normalization(q))?'prerequisites':requirementTerms.test(normalization(q))?'requirements':null;
const shortFollowUp=(q,field)=>q.trim().split(/\s+/u).length<=7&&(field==='duration'||field==='curriculum'&&contextTrackRef(q)||/^(?:و|طب|and|what about)/iu.test(q));
const requirementDimension=q=>/\b(?:military|age|nationality|previous|before|work experience|faculty|degree|documents)\b|جيش|عسكريه|السن|العمر|جنسيه|قبل|ثانيه|تانيه|كليه|مستندات/u.test(normalization(q));
const clarification=(ar,entities=[],tool='clarify',input='')=>({
  answer:entities.length
    ?textFor(ar,'تقصد أنهي اختيار: '+entities.map(e=>label(e.program??e)).join('، ')+'؟','Which do you mean: '+entities.map(e=>label(e.program??e)).join(', ')+'?')
    :textFor(ar,'تقصد أنهي برنامج أو تراك؟ لو لسه بتختار، قولّي المجال اللي مهتم بيه.','Which program or track do you mean? If you’re still exploring, tell me what field interests you.'),
  sources:[],selection:'',refused:false,disposition:'clarification_required',
  ...(tool==='get_registration_status'&&entities.every(isTrack)?{choices:entities.map(e=>({id:e.id,title:label(e.program)+' · '+e.title,kind:'clarification',control:'registration_status',question:input}))}:{})
});
const missing=(ar,disposition='insufficient_evidence')=>({
  answer:disposition==='temporary_system_failure'
    ?textFor(ar,'في مشكلة مؤقتة في الخدمة. جرّب مرة تانية.','The service is temporarily unavailable. Please try again.')
    :disposition==='invalid_generation'
      ?textFor(ar,'ما قدرتش أصيغ إجابة موثوقة من المعلومات المتاحة. جرّب إعادة السؤال.','I could not produce a verified answer. Please try asking again.')
      :UNKNOWN[ar?'ar':'en'],
  sources:[],selection:'',refused:true,disposition});
const verificationBudget=pending=>48+pending.length*6;
const generationBudget=(evidence,comparison)=>Math.min(2048,Math.max(512,256+evidence.length*128+(comparison?256:0)));
const contextualFilters=(targets)=>targets.length===1?(isTrack(targets[0])?{
  initiative_id:targets[0].program.corpusId??targets[0].program.id,...(targets[0].code?{track_code:targets[0].code}:{})
}:{initiative_id:targets[0].corpusId??targets[0].id}):{};
const safeMessage=s=>redact(s).slice(0,500);
const sourceKey=s=>new URL(s.url,CONTACT).href;
const safeSources=rows=>{
  const seen=new Set();
  return rows.filter(s=>{if(!official(s?.url))return false;const key=sourceKey(s);if(seen.has(key))return false;seen.add(key);return true;});
};
const traceRows=hits=>hits.map(({chunk_id,score,dense_score,sparse_score,dense_rank,sparse_rank})=>({chunk_id,score,dense_score,sparse_score,dense_rank,sparse_rank}));

async function readBody(request){
  const reader=request.body?.getReader();const decoder=new TextDecoder();let text='',size=0;
  while(reader){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;
    if(size>6144){await reader.cancel();return {status:413};}
    text+=decoder.decode(next.value,{stream:true});
  }
  try{return {body:JSON.parse(text+decoder.decode())};}catch{return {status:400};}
}

function applicationDirectory(ar,resolve){
  const list=listCatalog([],ar,resolve);
  return {...list,answer:textFor(ar,'اختار البرنامج اللي يناسبك عشان تشوف صفحة التقديم وشروطه.','Choose a program to see its application information and requirements.'),
    sources:programList.map(p=>({title:label(p),url:official(p.registration??p.overview??p.catalog)}))};
}
function exactFast(question,ar,resolve,state){
  // Genuinely closed-world operations only; do not preempt multi-intent or semantic lookup.
  const q=normalization(question);
  const account=publicAccountAction(question);
  if(account&&(!compound(question)||account.length===2))return {tool:'account_links',reply:accountLinks(account,ar,resolve)};
  if(simpleTrackStatus(question)&&!compound(question)&&!applicantGuard(question)){
    let found=exactTracks(question);
    const programs=exactPrograms(question);
    if(programs.length)found=found.filter(t=>programs.some(p=>p.id===t.program.id));
    if(found.length===1||found.length>1&&new Set(found.map(t=>t.program.id)).size===1)return {tool:'get_registration_status',reply:registration(found,ar),entities:found};
    if(found.length>1&&new Set(found.map(t=>t.title)).size===1)return {tool:'get_registration_status',reply:clarification(ar,found,'get_registration_status',safeMessage(question)),entities:found};
  }
  const programs=exactPrograms(question);
  const named=exactTracks(question).filter(t=>!programs.length||programs.some(p=>t.program.id===p.id));
  const remainder=withoutNames(question);
  if(named.length===1&&!compound(question)&&!applicantGuard(question)&&!statusGuard(question)&&
      (/\b(?:official|link|page|website)\b|لينك|رابط|الصفحه الرسميه|التفاصيل الرسميه/u.test(remainder)||
       /^(?:هل )?(?:ده|دا) (?:تراك|مسار|كورس)(?: عند (?:المعهد|nti))?(?: في)?$/u.test(remainder))&&
      !/\b(?:fees?|duration|cost|hours?|requirement|curriculum|content|start|enrollment)\b|رسوم|سعر|مده|محتوي|مواعيد/u.test(q)){
    const t=named[0];
    return {tool:'get_track_details',entities:[t],reply:{answer:shortTrack(t)+' · '+label(t.program),sources:[{title:shortTrack(t),url:resolve(t.url)}],selection:t.id,refused:false}};
  }
  if(/\b(?:where|address|location|located)\b|فين|اين|عنوان|مقر|يقع|مكان/u.test(q)&&!compound(question)){
    const place=lookupLocation(question,ar,resolve);
    if(place)return {tool:'find_location',reply:place.reply,evidenceId:place.fact.id};
  }
  if(!programs.length&&!named.length&&!compound(question)&&
      /^(?:(?:how (?:do|can) i|i want to) apply(?: (?:at|to|for)(?: the)? (?:nti|institute|training))?|(?:(?:انا )?(?:عايز|عاوزه|عايزه|عاوز|اريد|محتاج)|ازاي) (?:اقدم|التقديم)(?: (?:في|ف|ل|على) (?:ال )?(?:المعهد|nti))?)$/u.test(q))
    return {tool:'get_application_steps',reply:applicationDirectory(ar,resolve)};
  if(catalogGuard(question)&&!compound(question)&&!applicantGuard(question)&&!statusGuard(question)){
    const tokens=q.split(' ');
    const names=normalization(catalogScope(question).text).split(' ');
    const fillers=new Set('all every list show the me offer offers does what which are in of please tracks track courses course programs program training nti list catalog browse listed under available كل عرض اعرض وريني ايه هي ما اسماء برامج برنامج لبرنامج البرامج مسارات المسارات لبرنامج تراكات التراكات كورسات الكورسات دورات الدورات في ال المعهد المتاحه المتاح المدرجه مدرجه تحت بتاع بتاعت بتاعه بتاعة هات هاتلي عايز اعرف اللي'.split(' '));
    if(programs.length<=1&&tokens.length<=14&&names.every(w=>!w||fillers.has(w))){
      const reply=listCatalog(programs,ar,resolve);
      if(!programs.length&&/المتاحه|available/u.test(q)){
        const status=registration([],ar);
        reply.answer=status.answer+'\n\n'+reply.answer;
        reply.sources=status.sources;
      }
      return {tool:programs.length?'list_program_tracks':'list_programs',reply,entities:programs};
    }
    const limited=programs.length<=1&&catalogSubjectReply(question,resolve,{language:ar?'ar':'en',registrationNote:false});
    if(limited?.trackList)return {tool:'search_catalog',reply:limited,entities:programs};
  }
  // A standalone technical subject can use the same catalog lookup as an
  // explicit track-list query. A continuation still goes through the planner.
  if(!state.pending&&q.split(' ').length<=4&&!compound(question)&&!statusGuard(question)&&!applicantGuard(question)){
    const bare=catalogSubjectReply(question,resolve,{language:ar?'ar':'en',registrationNote:false});
    if(bare?.trackList)return {tool:'search_catalog',reply:bare,entities:programs,
      topic:withoutNames(question)||question};
  }
  return null;
}
function fallbackActions(question,state,browseTrack){
  const known=browseTrack?[browseTrack]:[];
  if(statusGuard(question)||simpleTrackStatus(question))return [{tool:'get_registration_status',ids:known.map(t=>t.id),query:question}];
  if(applicantGuard(question)&&!compound(question))return [{tool:'get_eligibility',ids:known.map(t=>t.id),query:question}];
  return [{tool:'search_knowledge',ids:known.map(t=>t.id),query:question,topic:state.topic&&browseTrack?state.topic:''}];
}

export async function reliabilityAsk(request,env,routes,{getRetriever=retriever,log=record=>console.info(JSON.stringify(record)),model=callModel}={}){
  const url=new URL(request.url), started=performance.now(), id=crypto.randomUUID();
  const trace={id,pipeline:VERSION,model:MODEL,actions:[],format:[],calls:{understanding:0,generation:0,verification:0},stages:{},usage:[]};
  const json=(body,status=200)=>Response.json({message_id:id,...body},{status,headers:{
    'cache-control':'no-store','x-nti-pipeline':VERSION,'x-request-id':id,
    'x-nti-model-calls':Object.values(trace.calls).join(','),
    'x-nti-compose-bytes':String(trace.composeBytes??0),
    ...(trace.format.find(x=>x.stage==='generation')?.status?{'x-nti-generation-shape':trace.format.find(x=>x.stage==='generation').status}:{}),
    ...(trace.format.find(x=>x.stage==='generation')?.finish?{'x-nti-generation-finish':trace.format.find(x=>x.stage==='generation').finish}:{}),
    ...(trace.actions.find(x=>x.validation)?.validation.failures?.length?{'x-nti-validation':trace.actions.find(x=>x.validation).validation.failures.slice(0,4).join(',')}:{}),
    'server-timing':[['worker',performance.now()-started],['plan',trace.stages.understanding_ms],['rag',trace.stages.retrieval_ms],
      ['compose',trace.stages.generation_ms],['verify',trace.stages.verification_ms],['checks',trace.stages.local_validation_ms]].filter(([,v])=>Number.isFinite(v)).map(([k,v])=>k+';dur='+Math.round(v)).join(', ')}});
  let path='invalid',end='validation_error',state,active=[],nextTopic='',pending=null;
  const resolve=value=>sourceLink(value,routes);
  const run=async(kind,messages,maxTokens)=>{
    trace.calls[kind]++;
    const t=performance.now();
    try{const res=await model(env.AI,MODEL,messages,maxTokens);if(res.format)trace.format.push({stage:kind,...res.format});if(res.usage)trace.usage.push({stage:kind,...res.usage});return res.payload;}
    finally{trace.stages[kind+'_ms']=(trace.stages[kind+'_ms']??0)+Math.round(performance.now()-t);}
  };
  const finish=(reply,lang,question,greeted=false)=>{
    end=reply.disposition??(reply.refused?'insufficient_evidence':'supported');
    const r=present(reply,lang==='ar',greeted);
    const choices=Array.isArray(r.choices)?r.choices.flatMap(x=>entity(x.id)?[entity(x.id).id]:[]).slice(0,8):[];
    const ids=uniq([...active.map(x=>x.id),...(entity(r.selection)?[r.selection]:[])]).slice(0,5);
    const stateOut=r.historyBoundary?null:{ids,choices,pending,topic:nextTopic,
      turns:[...(state?.turns??[]),{user:redact(question).slice(0,170),assistant:redact(r.answer).slice(0,135)}].slice(-3)};
    return json({...r,disposition:end,state:stateOut,sources:safeSources(r.sources??[])});
  };
  try{
    if(url.hostname!==HOST)return json({error:'Not found.'},404);
    if(request.method!=='POST')return json({error:'Send questions using POST.'},405);
    const origin=request.headers.get('origin');
    if(origin&&origin!==url.origin)return json({error:'Origin not allowed.'},403);
    const {status,body}=await readBody(request);
    if(status)return json({error:status===413?'Question is too long.':'Enter a question.'},status);
    if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Enter a question.'},400);
    const raw=body?.question??body?.message??'';
    if(typeof raw!=='string'||raw.length>500)return json({error:'Enter a question of up to 500 characters.'},400);
    const input=raw.trim();
    state=parseState(body.state,body.recentUserTurns);
    const prev=state.turns?.at(-1);
    const bareTechnical=/^[A-Za-z][A-Za-z0-9+#.-]{1,20}$/u.test(input)&&
      (/^[A-Z][A-Z\d+#.-]{1,16}$/u.test(input)||exactTracks(input).length||
        catalogSubjectReply(input,()=>'',{registrationNote:false})?.trackList);
    const inherited=bareTechnical&&/\p{Script=Arabic}/u.test(prev?.assistant||prev?.user||'');
    const lang=['ar','en'].includes(body.lang)?body.lang:/\p{Script=Arabic}/u.test(input)||inherited?'ar':'en',ar=lang==='ar';
    trace.language=lang;
    if(inherited&&!['ar','en'].includes(body.lang))trace.languageInherited=true;
    const selected=entity(body.selection), browseTrack=body.browseTracks===true&&isTrack(selected)?selected:null;
    if(body.control==='browse'||body.browseTracks===true&&!input&&selected){
      path='browse';active=selected?[selected.program??selected,...(isTrack(selected)?[selected]:[])]:[];
      return finish(browse(selected,ar,resolve),lang,input);
    }
    if(body.control==='account_links'){path='account';return finish(accountLinks(['sign_in','create_account'],ar,resolve),lang,input);}
    if(body.control==='registration_status'&&isTrack(selected)){
      path='registration_control';active=[selected];return finish(registration([selected],ar),lang,input);
    }
    if(!input)return json({error:'Enter a question.'},400);
    if(socialReply(input)){path='greeting';return finish({answer:SOCIAL[lang],historyBoundary:true,sources:[],refused:false,disposition:'social'},lang,input);}
    if(isCasualFarewell(input)){
      path='social_farewell';
      return finish({answer:textFor(ar,'خد راحتك، ولو احتجت حاجة عن المعهد أنا معاك.','Take care! I’m here if you need help with NTI later.'),
        historyBoundary:true,sources:[],refused:false,disposition:'social'},lang,input);
    }
    const turn=splitGreeting(input);
    let q=safeMessage(turn.question);
    const decoded=keyboardCandidate(q);
    if(decoded&&!catalogSubjectReply(q,resolve,{registrationNote:false})?.trackList&&!exactTracks(q).length&&!exactPrograms(q).length){
      const aliasOnly=exactPrograms(decoded).length===1&&!catalogScope(decoded).text.trim();
      const knownSubject=catalogSubjectReply(decoded,resolve,{language:lang,registrationNote:false})?.trackList;
      if(aliasOnly||knownSubject||exactTracks(decoded).length){
        trace.keyboardRecovered=true;
        q=decoded;
      }
    }
    const shortUnclearCandidate=q.split(/\s+/u).length<=2&&!exactPrograms(q).length&&!exactTracks(q).length&&
      !catalogSubjectReply(q,resolve,{registrationNote:false})?.trackList;
    if(browseTrack&&body.control==='track_requirements'){
      path='requirements_control';active=[browseTrack];return finish(eligibility([browseTrack],ar),lang,input);
    }
    const pendingProgram=state.pending==='get_registration_status'&&q.split(/\s+/u).length<=7
      ?exactPrograms(q):[];
    if(pendingProgram.length===1&&!exactTracks(q).length&&!applicantGuard(q)){
      const found=state.choices.map(entity).filter(t=>t?.program?.id===pendingProgram[0].id);
      if(found.length===1){
        path='registration_follow_up';active=found;
        return finish(registration(found,ar),lang,input,turn.greeted);
      }
    }
    const knownPrograms=exactPrograms(q);
    const wantedKind=requestedEntityKind(q);
    const namedTracks=exactTracks(q).filter(t=>!knownPrograms.length||knownPrograms.some(p=>p.id===t.program.id));
    const previousTracks=state.ids.map(entity).filter(isTrack);
    const field=trackField(withoutNames(q));
    const target=field&&!namedTracks.length&&!knownPrograms.length&&previousTracks.length===1&&
      shortFollowUp(q,field)?previousTracks[0]:namedTracks.length===1?namedTracks[0]:
      field&&browseTrack&&!namedTracks.length&&!knownPrograms.length&&shortFollowUp(q,field)?browseTrack:null;
    if(field&&target&&!compound(q)&&!statusGuard(q)){
      const duration=field==='duration'&&trackDuration(target,ar,resolve);
      if(duration){
        const overall=programDuration(target.program.id,ar,resolve);
        if(overall){duration.answer+='\n'+overall.text;duration.sources.push(overall.source);}
        path='track_field';active=[target];
        trace.actions.push({tool:'get_track_details',field,contextUsed:!namedTracks.length,entityIds:[target.id]});
        return finish(duration,lang,input,turn.greeted);
      }
    }
    const canReadRequirement=['requirements','prerequisites'].includes(field)&&target&&!compound(q)&&!statusGuard(q)&&!requirementDimension(q);
    const requestedTrackEvidence=canReadRequirement?trackFacts(target,field):[];
    const missingTechnical=!!(canReadRequirement&&field==='prerequisites'&&!requestedTrackEvidence.length);
    const besideTechnical=missingTechnical?trackFacts(target,'eligibility'):[];
    const directTrackEvidence=field==='curriculum'&&target&&!compound(q)&&!statusGuard(q)?trackCurriculumEvidence(target):[...requestedTrackEvidence,...besideTechnical];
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

    const institution=!browseTrack&&institutionalReply(q,knownPrograms,ar,resolve,{hadTrack:exactTracks(q).length>0,allowFunding:!statusGuard(q)&&!applicantGuard(q)});
    if(institution){
      path=institution.tool;active=knownPrograms;
      trace.actions.push({tool:path,entityIds:active.map(e=>e.id),factIds:institution.factIds,outcome:institution.reply.disposition});
      return finish(institution.reply,lang,input,turn.greeted);
    }
    const exact=!directTrackEvidence.length&&!wantedKind&&!browseTrack&&exactFast(q,ar,resolve,state);
    if(exact){
      path=exact.tool;active=exact.entities??[];nextTopic=exact.topic??'';pending=exact.reply.disposition==='clarification_required'?exact.tool:null;
      trace.actions.push({tool:exact.tool,entityIds:active.map(e=>e.id),evidenceId:exact.evidenceId,outcome:exact.reply.disposition??'supported'});
      return finish(exact.reply,lang,input,turn.greeted);
    }
    let plan=directTrackEvidence.length?{topicChange:!previousTracks.some(t=>t.id===target?.id),actions:[
      {tool:field==='curriculum'?'get_track_details':field==='prerequisites'&&!missingTechnical?'get_track_details':'get_eligibility',ids:[target.id],
        query:missingTechnical?'Who may apply for '+shortTrack(target)+'? Summarize the published applicant audience only.':q,followUp:!namedTracks.length}]}:null;
    if(!plan&&env.AI?.run)try{plan=validateUnderstanding(await run('understanding',plannerMessages(q,state),340),q,state);}
    catch{trace.understandingFailure='provider_error';}
    trace.context={pending:state.pending,topicChange:plan?.topicChange??null};
    trace.understanding=plan?'validated':trace.understandingFailure??'invalid_or_missing';
    path=directTrackEvidence.length?'track_field':plan?'semantic':'fallback';
    let actions=plan?.actions??fallbackActions(q,state,browseTrack);
    if(wantedKind&&actions.length===1&&!directTrackEvidence.length&&!statusGuard(q)&&!applicantGuard(q)&&
      ['search_catalog','search_knowledge','find_official_service','list_programs','clarify'].includes(actions[0].tool)){
      actions=[{...actions[0],tool:wantedKind==='training'?'search_catalog':'find_official_service'}];
    }
    // A comparison is a catalog operation over its explicitly named entities.
    // Keep both scopes even if a semantic plan omits one of them.
    if(knownPrograms.length>1&&knownPrograms.length<=MAX_ACTIONS&&comparisonIntent(q)&&!statusGuard(q)
       &&actions.every(a=>['compare_tracks','search_knowledge','search_catalog','get_eligibility','get_track_details'].includes(a.tool))){
      actions=[{...actions[0],tool:'compare_tracks',ids:knownPrograms.map(p=>p.id),
        query:plan&&actions.length===1&&actions[0].query!==q?actions[0].query:'program objectives training audience eligibility duration delivery format'}];
    }
    // Sensitive questions cannot be rerouted around scoped tools by a malformed or poorly classified plan.
    if(!compound(q)&&!actions.some(a=>a.tool==='get_registration_status')&&(statusGuard(q)||simpleTrackStatus(q))){
      actions=[{tool:'get_registration_status',query:q,ids:[],followUp:actions.some(a=>a.followUp)}];
    }
    if(field!=='prerequisites'&&!compound(q)&&applicantGuard(q)&&!actions.some(a=>a.tool==='get_eligibility')&&actions.every(a=>a.tool==='search_knowledge')){
      actions=[{tool:'get_eligibility',query:q,ids:[],followUp:actions.some(a=>a.followUp)}];
    }
    const result=[];
    let r, denseCalls=0;
    const embeddings=new Map();
    const allowedDense=3;
    for(const action of actions.slice(0,MAX_ACTIONS)){
      const t=performance.now();
      const independent=actions.length>1&&['search_catalog','search_knowledge','get_track_details','find_official_service','find_location'].includes(action.tool);
      let targets=selectEntities(action,q,state);
      if(independent)targets=action.ids.map(entity).filter(Boolean);
      if(browseTrack&&!exactTracks(q).length&&!exactPrograms(q).length&&!['social','out_of_scope'].includes(action.tool))
        targets=[browseTrack];
      const offered=action.followUp&&state.pending&&state.choices.length?state.choices.map(entity).filter(Boolean):[];
      if(offered.length){
        const explicit=targets.filter(isProgram);
        const scoped=state.pending==='get_registration_status'?offered.filter(x=>explicit.some(p=>x.program?.id===p.id)):[];
        if(scoped.length===1){targets=scoped;action.tool=state.pending;}
      }
      if(plan?.topicChange===false&&action.followUp&&targets.length){
        const specific=targets.filter(isTrack);
        if(specific.length)targets=specific;
      }
      const diag={tool:action.tool,entityIds:targets.map(e=>e.id),contextUsed:action.followUp===true,
        rewritten:action.query!==q,rewrittenLength:action.query.length,topicLength:action.topic?.length??0};
      trace.actions.push(diag);
      nextTopic=action.topic||(action.followUp?state.topic:nextTopic);
      let reply=null;
      try{
      const tool=action.tool;
      if(tool==='social'||tool==='out_of_scope'){
        reply={answer:action.conversation||(tool==='social'?SOCIAL[lang]:OUT[lang]),sources:[],historyBoundary:true,refused:false,disposition:tool};
      }else if(tool==='clarify')reply=targets.length?clarification(ar,targets):{...clarification(ar),
        answer:textFor(ar,'ممكن توضّح قصدك؟ ممكن تكتب اسم البرنامج أو التراك لو بتسأل عن حاجة في المعهد.','Could you clarify? If it’s about NTI, a program or track name may help.')};
      else if(tool==='get_funding'){
        const scoped=uniq(targets.map(e=>e.program??e)).filter(isProgram);
        const fact=institutionalReply(action.query,scoped,ar,resolve,{hadTrack:targets.some(isTrack),onlyFunding:true});
        if(fact){reply=fact.reply;diag.factIds=fact.factIds;}
        else reply={answer:textFor(ar,'ما لقيتش تكلفة مؤكدة للنطاق اللي بتسأل عنه. راجع صفحة المسار أو البرنامج.','I couldn’t verify the cost for this track or program. Check its official page.'),
          sources:targets.flatMap(e=>official(e.url??e.overview)?[{title:label(e),url:resolve(e.url??e.overview)}]:[]),refused:false,disposition:'partially_supported'};
      }
      else if(tool==='account_links'){
        const a=action.account;
        reply=accountLinks(a==='sign_in'||a==='create_account'?[a]:['sign_in','create_account'],ar,resolve);
      }else if(tool==='list_programs')reply=listCatalog([],ar,resolve);
      else if(tool==='find_location'){
        const p=lookupLocation(action.followUp?action.query:q,ar,resolve);
        if(p){reply=p.reply;diag.evidenceId=p.fact.id;}
      }
      else if(tool==='get_track_details'&&!directTrackEvidence.length&&targets.length===1&&isTrack(targets[0])&&!/\b(?:duration|cover|syllabus|curriculum|cost|length|prerequisites?|hours?|requirements)\b|مدته|مده|محتوي|شروط|رسوم|بفلوس|كام ساعه/u.test(normalization(q))&&!action.followUp){
        const tr=targets[0];reply={answer:shortTrack(tr)+' · '+label(tr.program),sources:[{title:shortTrack(tr),url:resolve(tr.url)}],selection:tr.id,refused:false};
      }
      else if(tool==='list_program_tracks'){
        const scope=uniq(targets.map(e=>e.program??e)).filter(isProgram);
        reply=scope.length?listCatalog(scope,ar,resolve):clarification(ar);
      }else if(tool==='get_registration_status'){
        const ambiguous=targets.length>1&&targets.every(isTrack)&&new Set(targets.map(e=>e.title)).size===1;
        if(ambiguous&&!offered.length){pending=tool;reply=clarification(ar,targets,tool,q);}
        else{
          reply=registration(targets,ar);
          if(/\b(?:when|deadline|next intake|dates?)\b|امتي|متى|ميعاد|موعد|هيفتح|هتفتح/u.test(normalization(q))){
            reply={...reply,answer:textFor(ar,'ما لقيتش موعد مؤكد لفتح التقديم'+(targets.length?' لـ '+targets.map(label).join('، '):'')+'. تابع إعلان المعهد على الصفحة الرسمية.',
              'I couldn’t verify the next application date'+(targets.length?' for '+targets.map(label).join(', '):'')+'. Check the official page for announcements.')};
          }
        }
      }else if(tool==='get_eligibility'&&!directTrackEvidence.length){
        const applicant=applicantEligibility(q)??(action.followUp?state.applicant:null);
        reply=eligibility(targets,ar,{applicant,audience:action.audience});
        const preciseApplicant=applicant||action.audience;
        const questionIsAboutNonAudienceConstraint=requirementDimension(q);
        if(questionIsAboutNonAudienceConstraint&&!preciseApplicant){
          reply=targets.length?null:clarification(ar);
        }else if(!reply)reply=clarification(ar);
      }else if(tool==='get_application_steps'){
        const scope=uniq(targets.map(e=>e.program??e)).filter(isProgram);
        if(scope.length===1){
          const p=scope[0], portal=portalList[p.portal];
          const sources=[{title:label(p),url:official(p.registration??p.overview??p.catalog)}];
          const guide=official(portal?.help);
          if(guide)sources.push({title:textFor(ar,'مساعدة التقديم','Application help'),url:guide});
          reply={answer:textFor(ar,'ابدأ من صفحة '+label(p)+' الرسمية وشوف شروط المسار وطريقة التقديم. حالة فتح الطلبات غير مؤكدة.',
            'Start on the official '+label(p)+' page for requirements and how to apply. Current availability is unconfirmed.'),sources,refused:false,selection:p.id};
        }else if(scope.length>1)reply=clarification(ar,scope);
        else{
          reply=applicationDirectory(ar,resolve);
        }
      }
      if(tool==='search_catalog'){
        const scope=uniq(targets.map(e=>e.program??e)).filter(isProgram);
        const topic=action.topic||action.query;
        const listed=catalogSubjectReply(topic,resolve,{subject:topic,programId:scope.length===1?scope[0].id:undefined,
          overrideScope:true,language:lang,registrationNote:false});
        if(listed?.trackList&&scope.length<=1)reply=listed;
      }
      if(!reply){
        if(!env.AI?.run||(!directTrackEvidence.length&&(!env.NTI_INDEX?.query||!env.NTI_CORPUS?.get))){
          diag.outcome='missing_bindings';result.push({reply:missing(ar,'temporary_system_failure')});continue;
        }
        if(!directTrackEvidence.length)r??=await getRetriever(env);
        const comparison=tool==='compare_tracks';
        const retrievalQuery=action.query||q;
        const topic=action.topic||retrievalQuery;
        const scopes=comparison&&targets.length>1?targets.map(e=>[e]):[targets];
        let hits=[],evidence=[...directTrackEvidence],failed=false;
        diag.retrieval=[];
        const retrievalStart=performance.now();
        const foundScopes=directTrackEvidence.length?[]:await Promise.all(scopes.map(async scope=>{
          const opts={top_k:tool==='search_catalog'?14:comparison?8:tool==='find_official_service'?9:6,parallel:true,auto_filters:false,filters:contextualFilters(scope),trace:true,embeddingMemo:embeddings};
          const dense=denseCalls<allowedDense;
          if(dense)denseCalls++;
          const rr=await r.retrieve(retrievalQuery,{...opts,...(!dense?{mode:'sparse'}:{})});
          const capture=(x,variant)=>diag.retrieval.push({variant,filters:opts.filters,mode:x.mode,errors:x.errors,stages:x.timings_ms,
            candidates:x.candidates,selected:traceRows(x.hits??[])});
          capture(rr,'primary');
          const conceptScope=hits=>comparison&&scope.length===1&&isProgram(scope[0])?hits.filter(h=>!h.track_code&&!h.track_name):hits;
          const overview=comparison&&scope.length===1&&isProgram(scope[0])?programOverviewHits(r.payloads,scope[0]):[];
          let candidates=[...new Map([...overview,...conceptScope(rr.hits??[])].map(h=>[h.chunk_id,h])).values()];
          let scopedEvidence=selectEvidence(candidates,scope,undefined,{diversity:tool==='find_official_service'});
          if((!scopedEvidence.length||tool==='search_catalog'&&!rankCatalogEvidence(candidates,topic,scope).length)&&retrievalQuery!==q){
            const retry=await r.retrieve(q,{...opts,mode:'sparse'});
            capture(retry,'original_sparse_retry');
            candidates=[...candidates,...conceptScope(retry.hits??[])];
            scopedEvidence=selectEvidence(candidates,scope,undefined,{diversity:tool==='find_official_service'});
          }
          return {candidates,scopedEvidence:scopedEvidence.slice(0,comparison?5:tool==='find_official_service'?5:6),failed:rr.result_status==='degraded_empty'};
        }));
        trace.stages.retrieval_ms=(trace.stages.retrieval_ms??0)+Math.round(performance.now()-retrievalStart);
        for(const foundScope of foundScopes){
          failed||=foundScope.failed;hits.push(...foundScope.candidates);evidence.push(...foundScope.scopedEvidence);
        }
        if(tool==='find_official_service'&&wantedKind==='services'){
          const broad=broadServiceHits(r.payloads??[]);
          const typed=[...new Map([...hits.filter(isServiceEvidence),...broad].map(h=>[h.chunk_id,h])).values()];
          if(typed.length)evidence=selectEvidence(typed,targets,undefined,{diversity:true});
        }
        let relatedOnly=false;
        if(tool==='search_catalog'){
          const scope=uniq(targets.map(e=>e.program??e)).filter(isProgram);
          const found=rankCatalogEvidence(hits,topic,scope);
          // A general service mentioning a course term never becomes a track.
          // A specifically related official service can still be useful.
          if(!reply&&wantedKind==='training'&&!found.length){
            const related=relatedServiceHits([...hits,...(r.payloads??[])],q,action.topic||action.query);
            if(related.length){evidence=selectEvidence(related,[]);relatedOnly=evidence.length>0;}
          }
          reply=wantedKind==='training'&&!found.length?null:listCatalog(scope,ar,resolve,{filteredTracks:found.map(x=>x.track)});
          if(reply)diag.catalogMatches=found.map(x=>({id:x.track.id,chunk:x.hit.chunk_id}));
        }
        if(!reply&&(tool!=='search_catalog'||relatedOnly)&&evidence.length&&trace.calls.generation<2){
          const answerTool=relatedOnly?'related_service':field==='curriculum'&&directTrackEvidence.length?'track_curriculum':tool;
          if(tool==='get_eligibility')evidence=evidence.filter(e=>targets.length===1&&
            (isTrack(targets[0])?e.trackId===targets[0].id:e.programId===targets[0].id)&&
            /faq|requirement|eligib|terms|prerequis|audience/iu.test(e.factType));
          const packStarted=performance.now();
          const originalEvidence=evidence;
          evidence=packEvidence(originalEvidence,{query:retrievalQuery,tool:answerTool,targets:relatedOnly?[]:targets});
          // Old objects with exact quotes are accepted only against served
          // evidence cards, never against unselected corpus content.
          const localTime=()=>{trace.stages.local_validation_ms=(trace.stages.local_validation_ms??0)+Math.round(performance.now()-packStarted);};
          diag.evidence=evidence.map(e=>({chunk:e.chunkId,program:e.programId,track:e.trackId,fact:e.factType}));
          diag.confidenceSignals={evidenceCount:evidence.length,
            targetCount:targets.length,coveredTargetCount:targets.filter(e=>evidence.some(x=>isTrack(e)?x.trackId===e.id:x.programId===e.id)).length,
            agreeingCandidates:hits.filter(h=>Number.isFinite(h.dense_rank)&&Number.isFinite(h.sparse_rank)).length,
            maxDenseSimilarity:hits.reduce((v,h)=>typeof h.dense_score==='number'?(v==null?h.dense_score:Math.max(v,h.dense_score)):v,null),
            freshness:'no_live_registration_source',reranker:'not_enabled'};
          const composedQuestion=missingTechnical?action.query:action.followUp?retrievalQuery:q;
          const prompt=generationMessages(composedQuestion,evidence,lang,answerTool,{followUp:action.followUp});
          trace.composeBytes=(trace.composeBytes??0)+new TextEncoder().encode(JSON.stringify(prompt)).length;
          localTime();
          const gen=evidence.length?await run('generation',prompt,generationBudget(evidence,comparison)):null;
          const checkStarted=performance.now();
          const v=validateClaims(gen,evidence,{tool:answerTool,lang});
          trace.stages.local_validation_ms=(trace.stages.local_validation_ms??0)+Math.round(performance.now()-checkStarted);
          let verified=[],pendingCount=v.pending?.length??0;
          if(v.pending?.length&&trace.calls.verification===0){
            try{verified=verifiedTranslations(await run('verification',verificationMessages(composedQuestion,v.pending),verificationBudget(v.pending)),v.pending);}
            catch{diag.verificationFailure='provider_error';}
          }
          v.accepted.push(...verified);
          const covered=()=>uniq(v.accepted.flatMap(c=>[c.source.trackId,c.source.programId]).filter(Boolean));
          const missingTargets=comparison?targets.filter(e=>!covered().includes(e.id)&&evidence.some(c=>c.trackId===e.id||c.programId===e.id)):[];
          const unusableComposition=v.accepted.length===0&&
            v.failures.some(e=>['invalid_answer_schema','invalid_evidence_id'].includes(e));
          const groundedFallbackReady=comparison&&unusableComposition&&
            publishedComparison(targets,p=>programOverviewHits(r?.payloads,p),ar,resolve);
          if(missingTargets.length&&!groundedFallbackReady&&trace.calls.generation<2&&performance.now()-started<9000){
            const repairIds=new Set(missingTargets.map(e=>e.id));
            const repairEvidence=evidence.filter(c=>repairIds.has(c.trackId??c.programId)).slice(0,6);
            const repairQuestion=composedQuestion+'\nOnly fill the still-missing comparison rows, using cards for: '+missingTargets.map(label).join(', ')+'. State the program name and a relevant purpose or audience fact. Do not make up a parallel detail.';
            const repairPrompt=generationMessages(repairQuestion,repairEvidence,lang,tool);
            trace.composeBytes+=new TextEncoder().encode(JSON.stringify(repairPrompt)).length;
            try{
              const repair=validateClaims(await run('generation',repairPrompt,generationBudget(repairEvidence,true)),repairEvidence,{tool,lang});
              v.accepted.push(...repair.accepted);
              pendingCount+=repair.pending?.length??0;
              if(repair.pending?.length&&trace.calls.verification<2){
                const extra=verifiedTranslations(await run('verification',verificationMessages(repairQuestion,repair.pending),verificationBudget(repair.pending)),repair.pending);
                v.accepted.push(...extra);verified.push(...extra);
              }
              diag.coverageRepair={requested:[...repairIds],covered:covered().filter(id=>repairIds.has(id)),validation:repair.failures};
            }catch{diag.coverageRepair={requested:[...repairIds],outcome:'provider_error'};}
          }
          const coverage=covered();
          diag.validation={accepted:v.accepted.length,verifiedParaphrases:verified.length,unverifiedParaphrases:pendingCount-verified.length,failures:v.failures,coveredEntities:coverage};
          if(v.accepted.length){
            const uncovered=comparison?targets.filter(e=>!coverage.includes(e.id)):[];
            const layout=comparison&&targets.length>1?comparisonLayout(v.accepted,targets,ar):null;
            const rest=v.partial||uncovered.length>0||pendingCount>verified.length||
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
          }else if(v.failures.some(x=>['invalid_answer_schema','invalid_evidence_id'].includes(x)))reply=missing(ar,'invalid_generation');
        }
        if(comparison&&(!reply||reply.refused)){
          const factual=publishedComparison(targets,p=>programOverviewHits(r?.payloads,p),ar,resolve);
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
        if(!reply)reply=missing(ar,failed?'temporary_system_failure':'insufficient_evidence');
        if(shortUnclearCandidate&&reply.refused&&['search_knowledge','search_catalog'].includes(tool)
           &&reply.disposition!=='temporary_system_failure'&&!statusGuard(q)&&!action.followUp&&!targets.length){
          reply={...clarification(ar),answer:textFor(ar,'ممكن توضّح قصدك؟','Could you clarify what you mean?')};
        }
        if(tool==='get_eligibility'&&reply.refused&&targets.length===1){
          const e=targets[0];const verified=official(e.url??e.overview);
          reply={...reply,answer:textFor(ar,'ما لقيتش الشرط ده بشكل واضح في الشروط المنشورة لـ '+label(e)+'. الأفضل تتأكد من صفحة البرنامج قبل التقديم.',
            'I couldn’t verify that specific condition in the published requirements for '+label(e)+'. Check the official program page before applying.'),
            sources:verified?[{title:label(e),url:verified}]:[]};
        }
      }
      if(action.current&&['search_catalog','list_program_tracks','list_programs'].includes(tool)&&!reply.refused){
        const verified=registration(targets,ar);
        reply={...reply,answer:reply.answer+'\n\n'+verified.answer,trackList:reply.trackList&&{...reply.trackList,note:verified.answer},sources:[...(reply.sources??[]),...verified.sources]};
      }
      }catch{diag.providerFailure='action_failed';reply=missing(ar,'temporary_system_failure');}
      diag.outcome=reply.disposition??(reply.refused?'insufficient_evidence':'supported');
      diag.ms=Math.round(performance.now()-t);
      active.push(...targets);
      result.push({reply});
    }
    const first=result[0]?.reply??missing(ar);
    if(result.length===1)return finish(first,lang,input,turn.greeted);
    const replies=result.map(x=>x.reply).filter(x=>!x.historyBoundary||!result.some(y=>!y.reply.historyBoundary));
    if(!replies.length)return finish(first,lang,input,turn.greeted);
    const partially=replies.some(x=>x.refused)&&replies.some(x=>!x.refused);
    return finish({answer:uniq(replies.map(x=>x.answer)).join('\n\n'),sources:replies.flatMap(r=>r.sources??[]),
      contacts:uniq(replies.flatMap(x=>x.contacts??[])),choices:replies.flatMap(x=>x.choices??[]),refused:replies.every(x=>x.refused),
      trackList:replies.find(x=>x.trackList)?.trackList,
      disposition:partially?'partially_supported':replies.every(x=>x.refused)?replies[0].disposition:undefined},lang,input,turn.greeted);
  }catch{
    end='temporary_system_failure';
    return json({error:'Ask NTI is temporarily unavailable.',disposition:end},503);
  }finally{
    try{log({...trace,path,outcome:end,totalMs:Math.round(performance.now()-started)});}catch{}
  }
}
