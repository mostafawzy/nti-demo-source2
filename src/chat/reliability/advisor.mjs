import {tracks} from '../semantic/entities.mjs';
import {applicantEligibility,yearsFromLine} from '../track-eligibility.mjs';
import {label,policyFact,shortTrack} from './facts.mjs';

export const PROFILE_FIELDS=['status','faculty','specialization','academicYear','graduationYear','interests','skills','goal'];
const local=(ar,a,e)=>ar?a:e;
const words=s=>String(s??'').toLowerCase().normalize('NFKC').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const digits=s=>String(s).replace(/[٠-٩]/gu,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/gu,c=>String(c.charCodeAt(0)-1776));
const stage={
  student:/\bstudent\b|طالب|طالبه|بدرس|سنه|فرقه/u,
  graduate:/\b(?:graduate[ds]?|graduation)\b|خريج|خريجه|اتخرجت|متخرج|متخرجه|تخرجت/u
};
const years=[/\b(?:1st|first)\b|اولي|اول/u,/\b(?:2nd|second)\b|تاني|ثاني/u,/\b(?:3rd|third)\b|تالت|ثالث/u,/\b(?:4th|fourth)\b|رابع/u,/\b(?:5th|fifth)\b|خامس/u];
const toText=s=>String(s??'').trim();

// Detect an explicit request for advice, not the subject or its answer. This
// protects the advisor path when the semantic provider produces an invalid plan.
export const adviceRequested=q=>/\b(?:recommend|suggest|help me (?:choose|pick)|what should i (?:learn|study)|work (?:as|in))\b|رشح|ترشح|تنصح|انصح|[اي]شتغل(?: في| ك)|اختار (?:اي|مسار|تراك)|انهي (?:تراك|مسار) (?:يناسب|مناسب)/u.test(words(q));
export function basicProfile(question,pending){
  const s=words(question);
  if(/\b(?:if|someone|friend|brother|sister)\b|(?:^| )(?:لو|صاحبي|اخويا|اختي)(?: |$)/u.test(s))return {};
  if(!pending&&!/\b(?:i|my|im)\b|(?:^| )(?:انا|اتخرجت|بدرس)(?: |$)/u.test(s))return {};
  const a=applicantEligibility(question,{profileStatement:true});
  if(a?.type==='studentYear')return {status:'student',academicYear:a.year};
  if(a?.type==='student'||stage.student.test(s)&&pending)return {status:'student'};
  if(stage.graduate.test(s)){
    const year=Number(digits(s).match(/\b(?:19|20)\d{2}\b/u)?.[0]);
    return {status:'graduate',...(year>=1950&&year<=new Date().getUTCFullYear()?{graduationYear:year}:{})};
  }
  return {};
}
export function profilePatch(raw,question,{pending=false}={}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
  const source=words(question), out={};
  const firstPerson=/\b(?:i|my|me|im)\b|(?:^| )(?:انا|عندي|بحب|مهتم|عاوز|عايز|عايزه|اتخرجت|بدرس|كليتي|تخصصي|معايا|بعرف)(?: |$)/u;
  const hypothetical=/\b(?:if someone|if a student|my (?:friend|brother|sister)|for a friend)\b|(?:^| )(?:لو حد|لصاحبي|صاحبي|اخويا|اختي|اختها)(?: |$)/u;
  if(hypothetical.test(source)||!pending&&!firstPerson.test(source))return out;
  if(source.includes('email')||source.includes('number'))return out;
  for(const key of PROFILE_FIELDS){
    const row=raw[key];
    if(!row||typeof row!=='object'||typeof row.quote!=='string'||row.quote.length>95||
       !words(row.quote)||!(' '+source+' ').includes(' '+words(row.quote)+' '))continue;
    const q=words(digits(row.quote));
    if(key==='status'){
      if(Object.hasOwn(stage,row.value)&&stage[row.value].test(q))out[key]=row.value;
    }else if(key==='academicYear'){
      const v=row.value;
      if(Number.isInteger(v)&&v>=1&&v<=5&&(/\byear\b|سنه|فرقه/u.test(q))&&
        (new RegExp('(?:^| )'+v+'(?: |$)').test(q)||years[v-1].test(q)))out[key]=v;
    }else if(key==='graduationYear'){
      if(Number.isInteger(row.value)&&row.value>=1950&&row.value<=new Date().getUTCFullYear()&&
         stage.graduate.test(q)&&q.split(' ').includes(String(row.value)))out[key]=row.value;
    }else if(typeof row.value==='string'&&row.value.length<=72&&words(row.value)&&(' '+q+' ').includes(' '+words(digits(row.value))+' '))
      out[key]=row.value.trim();
  }
  if(out.academicYear&&!out.status)out.status='student';
  if(out.graduationYear&&!out.status)out.status='graduate';
  return out;
}
export function readProfile(raw){
  const out={};
  for(const k of PROFILE_FIELDS){
    const v=raw?.[k];
    if(k==='status'){if(['student','graduate'].includes(v))out[k]=v;}
    else if(k==='academicYear'){if([1,2,3,4,5].includes(v))out[k]=v;}
    else if(k==='graduationYear'){if(Number.isInteger(v)&&v>=1950&&v<=new Date().getUTCFullYear())out[k]=v;}
    else if(typeof v==='string'&&v.length<=72&&!/@|https?:|\d{7}/iu.test(v))out[k]=v;
  }
  return out;
}
export function blendProfile(patch,old){
  const profile={...old,...patch};
  if(patch.status==='student')delete profile.graduationYear;
  if(patch.status==='graduate')delete profile.academicYear;
  return profile;
}
export function askAdvisor(profile,ar,{hasGoal=false,unknownFaculty=false}={}){
  const p=profile??{};
  let answer;
  if(!hasGoal&&!p.status)answer=local(ar,'أنت لسه طالب ولا اتخرجت؟ وإيه أكتر مجال أو وظيفة مهتم بيها؟','Are you a student or a graduate, and which field or job interests you most?');
  else if(!hasGoal)answer=local(ar,'إيه المجال أو الوظيفة اللي حابب تبدأ فيها؟ ولو عندك مهارات بدأت تتعلمها، قولّي عليها.','Which field or job would you like to work toward? You can also tell me what you’ve already learned.');
  else if(!p.status)answer=local(ar,'أنت لسه طالب ولا اتخرجت؟ ده هيساعدني أراجع شروط المسارات اللي تناسب هدفك.','Are you a student or a graduate? That helps me check the published requirements for tracks in your field.');
  else if(p.status==='student'&&!p.academicYear)answer=local(ar,'أنت في سنة كام؟ بعض المسارات بتحدد فرق دراسية معينة.','What year are you in? Some tracks list specific study years.');
  else if(p.status==='graduate'&&!p.graduationYear)answer=local(ar,'اتخرجت سنة كام؟ بعض البرامج بتحدد عدد سنين من التخرج.','What year did you graduate? Some programs limit the number of years since graduation.');
  else if(unknownFaculty&&!p.faculty)answer=local(ar,'إيه كليتك وتخصصك؟ بعض المسارات بتحدد تخصصات بعينها.','What was your faculty and specialization? Some tracks specify particular fields of study.');
  else answer=local(ar,'تحب أضيّق الترشيحات حسب المهارات اللي معاك أو الوظيفة اللي مستهدفها؟','Can you tell me which skills you have or which role you’re aiming for?');
  return {answer,sources:[],refused:false,selection:'',disposition:'clarification_required'};
}

export function eligibilityMatch(track,p,year=new Date().getUTCFullYear()){
  const program=policyFact(track.program), t=policyFact(track), rule=program.rule;
  const declared=[...new Set(t.lines.flatMap(yearsFromLine))];
  const relevant=p?.status==='student'||p?.status==='graduate';
  if(!relevant)return {status:'unknown',url:t.url};
  let programMatch=null, trackMatch=null;
  if(p.status==='student'){
    if(rule?.audience==='graduates')programMatch=false;
    if(rule?.audience==='studentYears'&&p.academicYear)programMatch=rule.years.includes(p.academicYear);
    if(declared.length&&p.academicYear)trackMatch=declared.includes(p.academicYear);
  } else {
    // A bare graduation year does not establish exact anniversary, citizenship or faculty.
    if(rule?.audience==='studentYears')programMatch=false;
    if(/graduat/u.test(rule?.audience??'')&&p.graduationYear&&rule.maxYearsSinceGraduation){
      const elapsed=year-p.graduationYear;
      programMatch=elapsed===rule.maxYearsSinceGraduation?null:elapsed<rule.maxYearsSinceGraduation;
    }
    if(rule?.audience==='graduates'&&!rule.maxYearsSinceGraduation)programMatch=true;
  }
  if(programMatch===false&&trackMatch===true)return {status:'unknown',url:t.url};
  if(trackMatch===false)return {status:'ineligible',basis:'track_year',url:t.url};
  if(programMatch===false)return {status:'ineligible',basis:'program_audience',url:program.url};
  // A known audience match is not confirmed full eligibility: many pages list
  // additional faculty, language, prerequisite or application requirements.
  if(trackMatch===true||programMatch===true)return {status:'unknown',basis:'audience_matches',url:trackMatch?t.url:program.url};
  return {status:'unknown',url:t.url};
}

export function recommendation(reply,profile,ar,resolve){
  if(!reply?.trackList?.groups)return null;
  const byPath=new Map(tracks.map(t=>[resolve(t.url),t]));
  const assessed=reply.trackList.groups.flatMap(g=>g.tracks.flatMap(r=>{
    const track=byPath.get(r.url);
    return track?[{track,row:r,fact:eligibilityMatch(track,profile)}]:[];
  }));
  if(!assessed.length)return null;
  const order=x=>x.fact.status==='ineligible'?2:x.fact.basis==='audience_matches'?0:1;
  const shortlist=assessed.sort((a,b)=>order(a)-order(b)).slice(0,5);
  const viable=shortlist.filter(x=>x.fact.status!=='ineligible');
  const entries=viable.length?viable:shortlist;
  const groups=[];
  for(const {track,row,fact} of entries){
    const name=label(track.program);
    let group=groups.find(g=>g.name===name);
    if(!group){group={name,tracks:[]};groups.push(group);}
    const status=fact.status==='ineligible'
      ?local(ar,'شرط منشور مش متحقق','Published criterion not met')
      :fact.basis==='audience_matches'
        ?local(ar,'الفئة المنشورة مناسبة؛ باقي الشروط غير مؤكدة','Published audience matches; remaining criteria unconfirmed')
        :local(ar,'الأهلية غير مؤكدة','Eligibility unconfirmed');
    group.tracks.push({...row,title:toText(row.title)||shortTrack(track),advisorStatus:status});
  }
  const intro=viable.length?local(ar,'دي أقرب المسارات لمجالك في كتالوج المعهد:', 'These are the closest published track matches:'):
    local(ar,'المسارات دي مرتبطة بمجالك، لكن فيه شرط منشور مش متحقق:', 'These tracks match your field, but a published criterion isn’t met:');
  const note=local(ar,'الترشيح مش تأكيد قبول أو فتح التقديم.','A recommendation is not confirmation of admission or open registration.');
  return {reply:{...reply,answer:[intro,...groups.map(g=>g.name+'\n'+g.tracks.map(t=>'- '+t.title+' — '+t.advisorStatus).join('\n')),note].join('\n\n'),
    trackList:{intro,groups:groups.map(g=>({...g,tracks:g.tracks.map(t=>({...t,title:t.title+' · '+t.advisorStatus}))})),note},
    sources:entries.flatMap(({track,fact,row})=>[{title:shortTrack(track),url:row.url},...(fact.url&&fact.url!==track.url?[{title:label(track.program),url:resolve(fact.url)}]:[])]),
    selection:entries.length===1?entries[0].track.id:'',disposition:viable.length?'supported':'partially_supported'},
    entities:entries.map(x=>x.track)};
}
