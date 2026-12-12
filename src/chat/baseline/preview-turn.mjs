import portals from '../semantic/portals.json' with {type:'json'};
import {ambiguousMention,entity,programList} from '../semantic/entities.mjs';
import {validatePlan} from '../semantic/tool-contract.mjs';
import {catalogSubjectReply} from '../catalog-search.mjs';
import {mentionedCoursePrograms,namedCourseCandidates} from '../../catalog.mjs';
import {socialReply} from '../api.mjs';

const LANG=/\p{Script=Arabic}/u;
export function splitGreeting(question){
  const spans=[...question.matchAll(/[^\s،,!?؟؛:]+/gu)];
  for(let i=Math.min(spans.length-1,5);i>=1;i--){
    const last=spans[i-1];
    const end=last.index+last[0].length;
    const head=question.slice(0,end);
    if(!socialReply(head))continue;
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
  return {answer:ar?'استخدم اللينك المناسب لحسابك على موقع المعهد.':'Use the links below to access your NTI website account.',
    sources,selection:'',historyBoundary:true,refused:false};
}
export function subjectList(question,resolve,topic,programId){
  // The model supplies search terms, not track titles, links or catalog membership.
  const scoped=programId&&programList.find(p=>p.id===programId);
  if(programId&&!scoped)return null;
  return catalogSubjectReply(question,resolve,{subject:topic,programId:scoped?.id});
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
    return {answer:ar?'التراك موجود في أكتر من برنامج. تقصد أنهي واحد؟':'That track is listed in more than one program. Which one do you mean?',
      choices:ambiguous.map(t=>({id:t.id,title:t.program.name+' · '+t.title,kind:'clarification',control:'registration_status',question})),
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
