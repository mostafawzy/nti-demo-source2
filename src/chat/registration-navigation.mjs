import programs from '../catalog.json' with {type:'json'};
import {catalogTurn, namedCourseCandidates, mentionedCoursePrograms} from '../catalog.mjs';
import {compact, containsArabic} from './question-text.mjs';
const NTI='https://www.nti.sci.eg';

const programPages = {
  'dey-hireready':['HireReady','/dey/cat4m.php'],
  'dey-upskilling-evening':['Upskilling','/dey/catev.php'],
  'dey-creativa':['Creativa','/dey/catcr.php'],
  'dey-career-launch':['Career Launch','/dey/CareerLaunch.html'],
  'nti-erp-courses':['ERP','/erp/'],
  'nti-huawei-eta':['NTI–Huawei ETA','/eta/'],
  'nti-summer-training':['Summer Training','/summertraining/register.php']
};
export function programLinks(ids=[],resolve=path=>NTI+path,{registration=false}={}){
  const wanted=ids.length?ids:Object.keys(programPages);
  return wanted.filter(id=>Object.hasOwn(programPages,id)).map(id=>{
    const [title,path]=programPages[id];
    return {title,url:resolve(!registration&&id==='nti-summer-training'?'/summertraining/':path)};
  }).filter(s=>s.url);
}

export function registrationAvailability(question,selection,resolve,{selectedCourse,clarifyCourse}){
  const t=compact(question).replace(/ة/g,'ه');
  const ids=mentionedCoursePrograms(question);
  const candidates=namedCourseCandidates(question);
  let statusText=' '+t+' ';
  for(const {track} of candidates)statusText=statusText.replaceAll(' '+compact(track.title).replace(/ة/g,'ه')+' ',' ');
  const status=/\b(?:open|closed|available now|currently available|accepting applications|still accepting)\b|مفتوح|مقفول|مغلق|(?:متاح|متوفر).*(?:حاليا|دلوقتي|للتقديم)|(?:حاليا|دلوقتي).*(?:متاح|متوفر)/u.test(statusText);
  const context=/\b(?:tracks?|programs?|courses?|scholarships?|registration|applications?|enrolment|enrollment)\b|برامج|برنامج|كورس|مسار|تراك|دور[ها]|منح|التقديم|التسجيل/u.test(t);
  const instructions=/\b(?:how|when|requirements?|fees?|deadline|steps|content|cover|curriculum|duration)\b|ازاي|امتي|خطوات|شروط|موعد|رسوم|محتوي|مده/u.test(t);
  const activeId=typeof selection==='string'&&selection.split('/').length===3?selection:'';
  const active=activeId&&catalogTurn('details',activeId,resolve).track;
  if(!status||!(context||ids.length||candidates.length||active)||instructions)return null;
  const ar=containsArabic(question);
  const explicitList=/\b(?:tracks|programs|courses|scholarships)\b|برامج|كورسات|مسارات|تراكات|دورات|منح/u.test(t);
  let course=candidates.length?selectedCourse(question,selection,resolve):null;
  if(course?.ambiguous)return clarifyCourse(question,course,resolve);
  if(!course&&active&&!ids.length&&!explicitList)course={id:activeId,track:active};
  const trackCount=n=>n+' '+(n>=3&&n<=10?'مسارات':'مسار');
  const note=ar?'لآخر تحديث، راجع صفحة البرنامج الرسمية.':'For the latest status, check the official program page.';
  if(course){
    const {track,id}=course;
    const title=track.title+(track.code?' ('+track.code+')':'');
    const answer=track.closed===true
      ? (ar?'حسب الكتالوج، التقديم لمسار '+title+' مُسجّل إنه مغلق.':'The catalog marks registration for '+title+' as closed.')
      : (ar?'حالة التقديم لمسار '+title+' مش مؤكدة في الكتالوج.':'The catalog does not confirm whether registration for '+title+' is open.');
    return {answer:answer+' '+note,sources:[
      {title:ar?'تفاصيل المسار':'Track details',url:resolve(track.url)},
      ...programLinks([id.split('/')[0]],undefined,{registration:true})
    ].filter(s=>s.url),selection:id};
  }

  const wanted=ids.length?ids:Object.keys(programPages);
  const summaries=wanted.map(id=>{
    const tracks=Object.values(programs[id]?.categories??{}).flatMap(category=>Object.values(category.tracks));
    return {id,name:programPages[id]?.[0]??programs[id]?.title,count:tracks.length,
      closed:tracks.filter(t=>t.closed===true).length};
  });
  const allClosed=summaries.filter(p=>p.count>0&&p.closed===p.count);
  const rest=summaries.filter(p=>!allClosed.includes(p));
  const lines=[];
  if(ids.length===1&&allClosed.length){
    const {name,count}=allClosed[0];
    lines.push(ar?'حسب الكتالوج، التقديم مغلق لكل مسارات '+name+' المدرجة ('+trackCount(count)+').':
      'The catalog marks registration as closed for all '+count+' listed '+name+' tracks.');
  }else{
    lines.push(ar?'الكتالوج ما فيهوش أي مسار متأكد إنه مفتوح للتقديم. دي الحالة المسجّلة:':
      'The catalog does not confirm any open registrations. Here is what it records:');
    for(const p of allClosed)lines.push(ar?'- '+p.name+': التقديم مغلق لكل المسارات ('+p.count+').':
      '- '+p.name+': all '+p.count+' listed tracks are marked closed.');
    for(const p of rest){
      const unknown=p.count-p.closed;
      lines.push(ar?'- '+p.name+': '+(p.closed?trackCount(p.closed)+' مغلق، ':'')+'حالة التقديم مش مؤكدة'+(unknown?' لـ'+trackCount(unknown):'')+'.':
        '- '+p.name+': '+(p.closed?p.closed+' tracks marked closed; ':'')+(unknown?'status unverified for '+unknown+' listed tracks.':'registration status unverified.'));
    }
  }
  lines.push(note);
  return {answer:lines.join('\n'),sources:programLinks(ids,undefined,{registration:true}),selection:''};
}
