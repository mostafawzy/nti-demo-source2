import rules from '../generated-program-eligibility.json' with {type:'json'};
import {namedCourseCandidates,mentionedCoursePrograms} from '../../catalog.mjs';
import {programList,tracks,ORIGIN} from '../semantic/entities.mjs';
import {compact,normalized} from '../question-text.mjs';
import {trackCitation} from '../navigation.mjs';

const status=/\b(?:open|closed|accepting applications|applications open|enrollment status)\b|مفتوح|مغلق|مقفول|(?:متاح|متوفر).{0,24}(?:دلوقتي|حاليا|للتقديم)/u;
const student=/\b(?:students?|undergraduates?|(?:in|at) (?:the )?university|still in college)\b|(?:ال)?(?:طلبه|طلاب)|طالب|طالبه|لسه (?:في الجامعه|في الكليه|بدرس)|سنه (?:اولي|اول|تانيه|تالته|رابعه|خامسه|[١-٥1-5])/u;
const graduate=/\b(?:graduates?|alumni|graduated)\b|(?:ال)?خريج|متخرج|اتخرجت|تخرجت/u;
const programIntent=/\b(?:programs?|scholarships?|training|internships?|grants?|applications?)\b|منح|برامج|برنامج|التقديم|تدريب/u;
const compare=/\b(?:compare|comparison|versus|vs|difference|differ)\b|الفرق|فرق بين|قارن|مقارنه/u;
const specificDimension=/\b(?:cost|fees?|hours?|duration|curriculum|syllabus|prerequisites?)\b|التكلفه|الرسوم|بفلوس|المحتوي|الساعات|المده|مده/u;
const isApplicationHelp=/\b(?:when|deadline|how to apply|how do i apply|forgot)\b|امتي|موعد|اخر ميعاد|خطوات|ازاي اقدم/u;
const displayName=p=>p.name.includes('–')&&p.name.startsWith('Digital Egypt Youth')?p.name.split('–').at(-1).trim():p.name;
const evidenceSource=(p,resolve)=>({title:displayName(p),url:resolve(rules[p.id]?.url??p.overview??p.catalog)});
const format=(intro,lines,tail='')=>[intro,...lines.map(x=>'- '+x),tail].filter(Boolean).join('\n');
const audienceKind=(rule,kind)=>kind==='student' ? ['studentYears','graduatesOrFinalStudents'].includes(rule?.audience)
  : ['graduates','graduatesOrFinalStudents'].includes(rule?.audience);

function audienceFact(rule,ar,kind){
  if(!rule)return ar?'الفئة المستهدفة مش مؤكدة في بيانات البرنامج.':'The published audience isn’t confirmed in the available data.';
  const n=rule.maxYearsSinceGraduation;
  const graduates=ar?'الخريجين'+(n?' خلال آخر '+n+' سنوات':''):'Graduates'+(n?' within '+n+' years of graduation':'');
  const final=ar?(rule.finalYearOnly?'طلبة السنة الأخيرة':'طلبة السنوات النهائية'):(rule.finalYearOnly?'Final-year students':'Students in their final years');
  if(rule.audience==='graduates')return graduates;
  if(rule.audience==='graduatesOrFinalStudents'){
    if(kind==='student')return final;
    if(kind==='graduate')return graduates;
    return graduates+(ar?' أو ':' or ')+final;
  }
  if(rule.audience==='studentYears'&&rule.years?.length)return ar?'طلبة الفرق '+rule.years.join('، '):'Students in years '+rule.years.join(', ');
  return ar?'راجع شروط البرنامج.':'See the published eligibility';
}

export function programEvidenceReply(question,ar,resolve){
  const q=compact(question).replace(/ة/g,'ه');
  const ids=mentionedCoursePrograms(question);
  const scope=programList.filter(p=>!ids.length||ids.includes(p.id));
  const trackSpecific=namedCourseCandidates(question).length>0;
  const s=student.test(q), g=graduate.test(q);
  const statusRequested=status.test(q)&&!isApplicationHelp.test(q);
  if(compare.test(q)&&ids.length>=2&&!trackSpecific&&!specificDimension.test(q)&&!statusRequested){
    const lines=scope.map(p=>{
      const rule=rules[p.id], focus=p.focus?.[ar?'ar':'en'];
      return displayName(p)+': '+[focus,audienceFact(rule,ar)].filter(Boolean).join(ar?'؛ ':'. ');
    });
    return {answer:format(ar?'الفرق بين البرامج حسب الشروط المنشورة:':'Here’s how the published program requirements differ:',lines,
      ar?'راجع شروط التراك قبل التقديم.':'Check the individual track requirements before applying.'),
      sources:scope.map(p=>evidenceSource(p,resolve)).filter(x=>x.url),selection:'',refused:false};
  }
  // Let named-course eligibility and registration run in their own narrower handlers.
  if(trackSpecific||compare.test(q)||specificDimension.test(q)||!programIntent.test(q))return null;
  if(ids.length===1&&!statusRequested)return null;
  if((s||g)&&!isApplicationHelp.test(q)){
    const kinds=[...(s?['student']:[]),...(g?['graduate']:[])];
    const used=new Set();
    const sections=kinds.map(kind=>{
      const subset=scope.filter(p=>audienceKind(rules[p.id],kind));
      subset.forEach(p=>used.add(p.id));
      const title=ar?(kind==='student'?'للطلبة حسب الشروط المنشورة:':'للخريجين حسب الشروط المنشورة:')
        :(kind==='student'?'For students under the published rules:':'For graduates under the published rules:');
      const lines=subset.map(p=>displayName(p)+': '+audienceFact(rules[p.id],ar,kind));
      return format(title,lines.length?lines:[ar?'مالقيتش برنامج في النطاق ده موثّق للفئة دي.':'No program in scope has verified eligibility for this group.']);
    });
    if(statusRequested)sections.unshift(ar?'ما عنديش تأكيد إن فيه تقديم مفتوح حاليًا للفئة دي. دي برامج ممكن تناسب الفئة، مش فرص مؤكدة إنها مفتوحة.':
      'I can’t confirm open applications for this group right now. These are potentially relevant programs, not confirmed openings.');
    sections.push(ar?'الشروط العامة مش تأكيد للأهلية أو القبول؛ السنة والكلية وشروط التراك ممكن تفرق.':
      'General criteria do not confirm eligibility or admission; study year, faculty, and the track’s own requirements may matter.');
    const sources=scope.filter(p=>used.has(p.id)).map(p=>statusRequested
      ?{title:displayName(p),url:new URL(p.registration??p.overview??p.catalog,ORIGIN).href}
      :evidenceSource(p,resolve)).filter(x=>x.url);
    return {answer:sections.join('\n\n'),sources,selection:'',refused:false};
  }
  if(statusRequested){
    const sources=scope.map(p=>({title:displayName(p),url:new URL(p.registration??p.overview??p.catalog,ORIGIN).href}));
    return {answer:ar?'ما عنديش تأكيد إن فيه منح مفتوحة للتقديم دلوقتي. ده مش معناه إن كل البرامج مغلقة. دي صفحات المعهد الرسمية لمراجعة آخر حالة.':
      'I can’t verify any open applications right now. That does not mean every program is closed. Check the official program pages for the latest status.',
      sources,selection:'',refused:false};
  }
  return null;
}

const careerIntent=/\b(?:career|recommend\w*|work as|become|train as|job as|prepare me for)\b|[اي]شتغل|ابقي|وظيفه|مسار مهني|ترشح|تنصح/u;
const rolePatterns=[
  /(?:\b(?:work as|become|train as|job as|prepare me for)\s+(?:an?\s+)?|(?:[اي]شتغل|ابقي|وظيفه)\s+(?:ك\s*)?)([\p{Script=Latin}][\p{Script=Latin}0-9+#-]*(?:\s+[\p{Script=Latin}0-9+#-]+){0,4})/iu,
  /(?:\b(?:for a career in|for a job in)\s+)([\p{Script=Latin}][\p{Script=Latin}0-9+#-]*(?:\s+[\p{Script=Latin}0-9+#-]+){0,4})/iu
];
const roleWords=s=>compact(s).replace(/\b(?:engineers|developers|analysts|architects|administrators|specialists|scientists)\b/g,w=>w.slice(0,-1));
function requestedRole(question){
  if(!careerIntent.test(normalized(question).replace(/ة/g,'ه')))return null;
  for(const pattern of rolePatterns){
    const m=pattern.exec(normalized(question).replace(/ة/g,'ه'));
    if(!m)continue;
    const role=m[1].replace(/\s+(?:what|which|and|roles?|jobs?|tracks?|courses?|in|at)\b.*$/iu,'').trim();
    if(roleWords(role).split(' ').length>=2)return {key:roleWords(role)};
  }
  return null;
}
const roleHeaders=/(?:job|career|employment|trainee|occupational)\s+(?:profile|roles?|opportunities|outcomes|positions)|roles? you can apply for|المسميات الوظيفيه|الفرص الوظيفيه|الملف الوظيفي/u;
function roleEvidence(hit,role){
  const lines=String(hit.text??'').split('\n');
  let inside=roleHeaders.test(compact(String(hit.title??'')+' '+String(hit.section_type??'')).replace(/ة/g,'ه'));
  let best=null;
  for(const raw of lines){
    if(/^\s*#{1,6}\s/.test(raw)){inside=roleHeaders.test(compact(raw).replace(/ة/g,'ه'));continue;}
    if(!inside)continue;
    const line=raw.trim().replace(/^(?:[-*+•]|\d+\.)[\s•]*/u,'').replaceAll('**','');
    if(!line||line.length>250||/registration|التسجيل|التقديم/i.test(line))continue;
    const [head,...detail]=line.split(/[:：–]/u);
    const title=head.trim().replace(/[.،؛]+$/u,'');
    if(title.split(/\s+/).length>12)continue;
    const key=roleWords(title);
    if(!(' '+key+' ').includes(' '+role+' '))continue;
    const weight=(key===role?2:1)+(detail.join(' ').trim().split(/\s+/u).length>=5?3:0);
    if(!best||weight>best.weight)best={title,weight};
  }
  return best;
}
const trackIndex=new Map(tracks.map(t=>[t.url,t]));
const titleRoleOverlap=(title,role)=>{
  const titleTokens=new Set(roleWords(title)
    .replace(/\bengineering\b/g,'engineer').replace(/\bdevelopment\b/g,'developer')
    .replace(/\banalysis\b/g,'analyst').replace(/\badministration\b/g,'administrator').split(' '));
  const words=role.split(' ');
  return 4*words.filter(w=>titleTokens.has(w)).length/words.length;
};
export function careerEvidenceReply(question,ar,resolve,hits,{roleOverride}={}){
  const key=typeof roleOverride==='string'?roleWords(roleOverride):'';
  const role=key&&key.split(' ').length>=2&&key.split(' ').length<=7?{key}:requestedRole(question);
  if(!role)return null;
  const wanted=mentionedCoursePrograms(question);
  const chosen=new Map();
  for(const hit of hits??[]){
    const proof=roleEvidence(hit,role.key);
    if(!proof)continue;
    const canonical=trackCitation({...hit,track_title:hit.track_name});
    const track=canonical&&trackIndex.get(canonical.url);
    if(!track||wanted.length&&!wanted.includes(track.program.id))continue;
    const url=resolve(track.url);
    if(!url)continue;
    const base={track,proof,url,rank:proof.weight+titleRoleOverlap(track.title,role.key)};
    if(!chosen.has(track.id)||proof.weight>chosen.get(track.id).proof.weight)chosen.set(track.id,base);
  }
  const entries=[...chosen.values()].sort((a,b)=>b.rank-a.rank||a.track.title.localeCompare(b.track.title,'en')).slice(0,4);
  if(!entries.length)return null;
  const groups=[];
  for(const {track,proof,url} of entries){
    const name=displayName(track.program);
    let row=groups.find(x=>x.name===name);
    if(!row)groups.push(row={name,tracks:[]});
    row.tracks.push({title:track.title+(track.code?' ('+track.code+')':'')+' · '+proof.title,url});
  }
  const intro=ar?'دي مسارات المعهد اللي صفحاتها بتذكر الوظيفة اللي بتدور عليها أو تخصص قريب منها:':
    'These NTI tracks explicitly list your role or a close specialization:';
  const note=ar?'دي ترشيحات حسب المسمى الوظيفي المنشور، مش تأكيد إن التقديم مفتوح.':
    'These are matches to the published job profiles, not confirmation that applications are open.';
  return {answer:[intro,...groups.map(x=>format(x.name,x.tracks.map(t=>t.title))),note].join('\n\n'),
    trackList:{intro,groups,note},sources:entries.map(e=>({title:e.track.title,url:e.url})),selection:'',refused:false};
}

