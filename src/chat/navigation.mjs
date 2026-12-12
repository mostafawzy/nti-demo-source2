import programs from '../catalog.json' with {type:'json'};
import {catalogSubjectReply} from './catalog-search.mjs';
import {linksReply} from './account-navigation.mjs';
import {registrationAvailability,programLinks} from './registration-navigation.mjs';
import {normalized,compact,containsArabic,has} from './question-text.mjs';
import {browseRequest, catalogTurn, findNamedTrack, namedCourseCandidates, mentionedCoursePrograms} from '../catalog.mjs';

const NTI='https://www.nti.sci.eg';
const HIRE='dey-hireready';
export function answerNavigation(question,selection,resolve,browseTracks=false){
  const text=question.trim(), t=compact(text), ar=containsArabic(text);
  const account=linksReply(text);
  if(account)return account;
  const registration=registrationAvailability(text,selection,resolve,{selectedCourse,clarifyCourse});
  if(registration)return registration;
  const topic=catalogSubjectReply(text,resolve);
  if(topic)return topic;
  const named=text&&findNamedTrack(text,selection);
  const program=programs[HIRE];
  const list=/(?:\b(?:what|which|offer|list|show|browse|available|catalog)\b|ايه|ما هي|وريني|اعرض|هات|تصفح|متاح)/u.test(t)&&/(?:\btracks?\b|\bcourses?\b|مسارات|تراكات|كورسات)/u.test(t);
  const details=/(?:\b(?:compare|versus|vs|duration|eligib\w*|requirement\w*|open|closed|fee\w*|schedule|curriculum|content)\b|الفرق|قار[ن]|مده|مدة|شروط|مفتوح|التقديم|محتوي|محتوى|تكلفة|رسوم)/u.test(t);
  const hireRequest=!named&&list&&!details&&(has(t,'hire ready')||has(t,'hireready')||has(t,'هاير ريدي'));
  if(hireRequest){
    const categories=Object.entries(program.categories);
    const specific=categories.find(([,x])=>has(t,x.title));
    if(specific){
      if(browseTracks)return catalogTurn('',HIRE+'/'+specific[0],resolve).reply;
      const [key,category]=specific;
      const tracks=Object.values(category.tracks);
      return {answer:category.title+'\n'+tracks.map(t=>'- '+t.title+(t.code?' ('+t.code+')':'')).join('\n'),
        sources:[{title:ar?'مسارات القسم':'Category catalog',url:resolve('/dey/courses4m.php?catID='+key)}],selection:''};
    }
    const count=categories.reduce((n,[,x])=>n+Object.keys(x.tracks).length,0);
    if(!browseTracks){
      const heading=ar ? `كتالوج HireReady فيه ${count} مسار في ${categories.length} أقسام:` : `The HireReady catalog lists ${count} tracks across ${categories.length} categories:`;
      return {answer:heading+'\n'+categories.map(([,c])=>'- '+c.title).join('\n'),sources:[{title:ar?'كتالوج HireReady':'HireReady track catalog',url:resolve('/dey/cat4m.php')}],selection:''};
    }
    return {answer:ar
      ? `كتالوج HireReady في الديمو فيه ${count} مسار في ${categories.length} أقسام. اختار قسم عشان تشوف مساراته.`
      : `The HireReady catalog in this demo lists ${count} tracks across ${categories.length} categories. Choose a category to see its tracks.`,
      choices:categories.map(([id,c])=>({id:HIRE+'/'+id,title:`${c.title} (${Object.keys(c.tracks).length})`})),
      sources:[{title:ar?'كتالوج HireReady الرسمي':'Official HireReady track catalog',url:resolve('/dey/cat4m.php')}],
      selection:HIRE
    };
  }
  if(!text&&browseTracks&&typeof selection==='string'){
    if(selection==='browse')return catalogTurn('',selection,resolve).reply;
    const parts=selection.split('/');
    const [p,c,x]=parts;
    const known=Object.hasOwn(programs,p)&&(!c||Object.hasOwn(programs[p].categories,c))
      &&(!x||(c&&Object.hasOwn(programs[p].categories[c].tracks,x)))&&parts.length<=3;
    return known?catalogTurn('',selection,resolve).reply:null;
  }
  if(named)return null;
  const browse=browseRequest(text,resolve,{subjectChoices:false});
  if(!browse||browseTracks)return browse;
  return {answer:ar?'دي صفحات برامج المعهد. اختار برنامج عشان تشوف مساراته.':'Choose a program below to view its tracks.',
    sources:programLinks([],resolve),selection:''};
}

const comparison = q => /\b(?:compare|versus|vs|comparison)\b|مقارنة|قارن|الفرق بين/iu.test(q);
export function selectedCourse(question,selection,resolve,browseTracks=false){
  const candidates=namedCourseCandidates(question);
  const chosenProgram=mentionedCoursePrograms(question);
  if(comparison(question)&&(chosenProgram.length>1||new Set(candidates.map(x=>x.name)).size>1))return null;
  const scoped=chosenProgram.length ? candidates.filter(({id})=>chosenProgram.includes(id.split('/')[0])) : candidates;
  if(candidates.length){
    const exact=scoped.find(({id})=>id===selection);
    if(exact)return exact;
    if(scoped.length===1)return scoped[0];
    return {ambiguous:true,candidates:scoped,programIds:chosenProgram};
  }
  const context = /\b(?:this|that) (?:course|track)\b|^what are the entry requirements\??$|^entry requirements$|المسار ده|التراك ده|الكورس ده/u.test(normalized(question));
  const shortFollowUp=/^(?:course content|duration|how long is it|how many hours|is registration open|محتوى|مده|مدته اد ايه|كام ساعه|التقديم مفتوح)[؟?!. ]*$/iu.test(normalized(question));
  if(context||shortFollowUp){
    const track=catalogTurn('details',selection,resolve).track;
    if(track&&(!chosenProgram.length||chosenProgram.includes(selection.split('/')[0])))return {id:selection,track};
  }
  return null;
}

export function clarifyCourse(question,course,resolve){
  if(!course?.ambiguous)return null;
  const ar=containsArabic(question);
  return {
    answer:course.candidates.length
      ? (ar?'الاسم ده موجود في أكتر من مكان. تقصد أنهي برنامج أو مسار؟':'That name matches more than one track. Which program or track do you mean?')
      : (ar?'مقدرتش أطابق اسم المسار مع البرنامج اللي طلبته. اكتب اسم المسار زي ما هو في الكتالوج.':'I could not match that track name to the requested program. Check the exact title in the catalog.'),
    sources:course.candidates.map(({id,track})=>({title:programs[id.split('/')[0]].title+' · '+track.title,url:resolve(track.url)})),
    selection:''
  };
}

// Resolve track citations only when the source identifies one exact popup.
export function trackCitation(doc){
  if(!doc?.url)return null;
  let actual;
  try{actual=new URL(doc.url,NTI);}catch{return null;}
  if(actual.origin!==NTI)return null;
  actual.searchParams.sort();
  const code=String(doc.track_code??'').toUpperCase();
  const title=compact(String(doc.track_title||doc.title||''));
  const matches=Object.values(programs).flatMap(p=>Object.values(p.categories))
    .flatMap(c=>Object.values(c.tracks)).filter(t=>{
      if(code&&t.code!==code)return false;
      const track=new URL(t.url,NTI);
      track.searchParams.sort();
      const id=/^#track-([1-9]\d*)$/.exec(track.hash)?.[1];
      if(!id||track.origin!==NTI)return false;
      const category=actual.pathname===track.pathname&&actual.search===track.search;
      if (actual.hash) return category&&actual.hash===track.hash;
      const programPath=track.pathname.split('/')[1];
      const module=actual.pathname==='/'+programPath+'/pages/modules/'+id+'.html' ||
        actual.pathname==='/'+programPath+'/modules/'+id+'.html';
      if(module)return true;
      return category&&(Boolean(code)||title===compact(t.title));
    });
  return matches.length===1?matches[0]:null;
}
