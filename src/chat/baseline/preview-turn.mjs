import portals from '../semantic/portals.json' with {type:'json'};
import {ambiguousMention,entity,programList} from '../semantic/entities.mjs';
import {validatePlan} from '../semantic/tool-contract.mjs';
import {catalogSubjectReply,programOnlyFollowUp} from '../catalog-search.mjs';
import {mentionedCoursePrograms,namedCourseCandidates} from '../../catalog.mjs';
import {socialReply} from '../api.mjs';

import {compact} from '../question-text.mjs';
import {applicantEligibility,programEligibilityReply,trackEligibilityReply} from '../track-eligibility.mjs';
import {programLinks} from '../registration-navigation.mjs';

const LANG=/\p{Script=Arabic}/u;
export function splitGreeting(question){
  const spans=[...question.matchAll(/[^\s،,!?؟؛:]+/gu)];
  for(let i=Math.min(spans.length-1,5);i>=1;i--){
    const last=spans[i-1];
    const end=last.index+last[0].length;
    const head=question.slice(0,end);
    const social=socialReply(head);
    if(!social||!['greeting','small_talk'].includes(social.kind))continue;
    const rest=question.slice(end).replace(/^[\s،,.!؟?;:]+/u,'');
    if(/[\p{L}\p{N}]/u.test(rest))return {question:rest,greeted:true};
  }
  return {question,greeted:false};
}
export const greet = (answer, ar) => (ar?'أهلاً بيك!\n\n':'Hi!\n\n')+answer;
export function present(reply,ar,greeted){
  if(!greeted)return reply;
  return {...reply,answer:greet(reply.answer,ar),
    ...(reply.trackList?{trackList:{...reply.trackList,intro:greet(reply.trackList.intro,ar)}}:{})};
}

export function parsePreviewRoute(reply){
  if(!reply.startsWith('ROUTE ')||reply.length>700)return null;
  let parsed;
  try{parsed=JSON.parse(reply.slice(6));}catch{return null;}
  const plan=validatePlan([parsed]);
  if(!plan)return null;
  const [call]=plan;
  const a=call.args;
  if(call.name==='catalog_search'&&typeof a.topic==='string'&&!a.track_ids&&(!a.program_id||programList.some(p=>p.id===a.program_id)))return call;
  if(call.name==='portal_links'&&!a.program_id&&!a.portal_id&&a.actions.every(x=>x==='sign_in'||x==='create_account'))return call;
  if(call.name==='registration_status'&&!a.entity_ids)return call;
  return null;
}
export function accountLinks(actions,ar,resolve){
  const portal=Object.values(portals).find(p=>p.default===true);
  const labels=ar?{sign_in:'تسجيل الدخول',create_account:'إنشاء حساب'}:{sign_in:'Sign in',create_account:'Create an account'};
  const sources=[...new Set(actions)].flatMap(action=>{
    const url=portal?.[action]&&resolve(portal[action]);
    return url&&labels[action]?[{title:labels[action],url}]:[];
  });
  if(!sources.length)return null;
  const single=sources.length===1;
  const answer=!single?(ar?'سجّل الدخول أو اعمل حساب من الروابط تحت.':'Use the links below to sign in or create an account.')
    :actions[0]==='create_account'?(ar?'اعمل حساب على موقع المعهد من اللينك ده:':'Create your NTI account here:')
    :(ar?'سجّل الدخول على موقع المعهد من اللينك ده:':'Sign in to your NTI account here:');
  return {answer,
    sources,selection:'',historyBoundary:true,refused:false};
}
// Match explicit site actions, not account troubleshooting or program applications.
export function publicAccountAction(question){
  const q=compact(question);
  if(/\b(?:problem|error|password|reset|cannot|why|forgot|issue|update|delete)\b|مش عارف|مش قادر|مش بي|نسيت|مشكله|الباسورد|كلمه المرور/u.test(q))return null;
  const signIn=/\b(?:log ?in|sign ?in)\b|تسجيل (?:ال)?دخول|(?:اسجل|سجل) دخول|ادخل على حسابي/u.test(q);
  const create=/\b(?:sign ?up|(?:create|make|open|register) (?:(?:an?|my|new) )*(?:account|profile)|new account)\b|(?:انشاء|انشي|انشا|اعمل|عمل|افتح|فتح|سجل|اسجل) (?:ال)?حساب|حساب جديد/u.test(q);
  if(!signIn&&!create)return null;
  // Preserve free-text handling for longer and genuinely mixed requests.
  if(q.split(' ').length>14||/\b(?:tracks?|courses?|fees?|eligibility|and what|and can|can i apply|should i apply|pcb|lab)\b|تراك|كورسات|رسوم|شروط|المعمل/u.test(q))return null;
  return [...(signIn?['sign_in']:[]),...(create?['create_account']:[])];
}
export function publishedEligibility(question,resolve){
  const applicant=applicantEligibility(question);
  if(!applicant)return null;
  const ids=mentionedCoursePrograms(question);
  const matches=namedCourseCandidates(question).filter(x=>!ids.length||ids.includes(x.id.split('/')[0]));
  if(matches.length===1)return trackEligibilityReply(question,applicant,matches[0],resolve);
  if(!matches.length&&ids.length===1)return programEligibilityReply(question,applicant,ids[0],null,resolve);
  return null;
}
export function explicitTrackStatus(question){
  if(!namedCourseCandidates(question).length)return false;
  const q=compact(question);
  return !/\b(?:when|how|why|requirements?|compare)\b|امتي|ازاي|ليه|شروط|الفرق/u.test(q)
    && /\b(?:open|closed|accepting applications)\b|مفتوح|مغلق|مقفول|متاح للتقديم/u.test(q);
}
export function scopedSubjectFollowUp(question,recent,resolve){
  const id=programOnlyFollowUp(question);
  if(!id||!Array.isArray(recent))return null;
  const prior=recent.slice(-3).reverse().find(q=>typeof q!=='string'||!programOnlyFollowUp(q));
  if(typeof prior!=='string'||prior.length>220)return null;
  const original=splitGreeting(prior).question;
  if(!catalogSubjectReply(original,resolve,{discovery:true})?.trackList)return null;
  return catalogSubjectReply(original,resolve,{programId:id,discovery:true,overrideScope:true,
    language:LANG.test(question)?'ar':'en'});
}
export function subjectList(question,resolve,topic,programId){
  // The model supplies search terms, not track titles, links or catalog membership.
  const scoped=programId&&programList.find(p=>p.id===programId);
  if(programId&&!scoped)return null;
  return catalogSubjectReply(question,resolve,{subject:topic,programId:scoped?.id,discovery:!topic});
}
export function registrationReply(question,selection,resolve,{allowProgramWide=true,fromControl=false}={}){
  const ar=LANG.test(question);
  const active=entity(selection);
  const candidates=namedCourseCandidates(question);
  const programs=mentionedCoursePrograms(question);
  const scoped=candidates.filter(x=>!programs.length||programs.includes(x.id.split('/')[0]));
  const alternatives=ambiguousMention(question,selection);
  const ambiguous=alternatives.length>1?alternatives:scoped.length>1&&new Set(scoped.map(x=>x.name)).size===1&&!scoped.some(x=>x.id===active?.id)
    ?scoped.map(x=>entity(x.id)).filter(Boolean):[];
  if(!fromControl&&ambiguous.length>1){
    const labels=new Map(ambiguous.map(t=>[t.program.id,programLinks([t.program.id],resolve)[0]?.title]));
    const label=t=>labels.get(t.program.id)??t.program.name;
    const names=[...new Set(ambiguous.map(label))].join(ar?' أو ':' or ');
    return {answer:ar?'تراك '+ambiguous[0].title+' موجود في '+names+'. تقصد أنهي برنامج؟':
      ambiguous[0].title+' is listed under '+names+'. Which program do you mean?',
      choices:ambiguous.map(t=>({id:t.id,title:label(t)+' · '+t.title,kind:'clarification',control:'registration_status',question})),
      sources:[],selection:'',refused:false};
  }
  const only=scoped.length===1?entity(scoped[0].id):scoped.some(x=>x.id===active?.id)?active:null;
  const contextual=!scoped.length&&!programs.length&&active?.categoryId&&
    /(?:\b(?:this|that) (?:track|course)\b|التراك ده|المسار ده|الكورس ده)/iu.test(question);
  const track=fromControl?(active?.categoryId?active:null):only|| (contextual?active:null);
  if(track){
    const name=track.title;
    const answer=track.closed===true
      ?(ar?'الكتالوج مسجّل إن التقديم على '+name+' كان مغلق وقت تسجيل البيانات؛ الحالة الحالية مش مؤكدة عندي.':
        'The saved catalog marks '+name+' closed. I can’t verify its current status.')
      :(ar?'حالة التقديم على '+name+' مش مؤكدة في البيانات المتاحة.':'The available data does not confirm registration status for '+name+'.');
    return {answer,sources:[{title:ar?'صفحة التراك':'Track page',url:resolve(track.url)}].filter(x=>x.url),selection:track.id,refused:false};
  }
  if(!allowProgramWide)return null;
  const choices=programList.filter(p=>!programs.length||programs.includes(p.id));
  const sources=choices.map(p=>({title:p.name,url:resolve(p.registration??p.catalog??p.overview) })).filter(x=>x.url);
  return {answer:ar?'ما عنديش تأكيد إن فيه تقديم مفتوح حاليًا. ده مش معناه إن كل البرامج مغلقة.':
    'I can’t confirm any open applications from the available data. That does not mean all programs are closed.',
    sources,selection:'',refused:false};
}
