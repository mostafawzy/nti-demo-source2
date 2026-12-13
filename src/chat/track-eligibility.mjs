import records from './generated-track-requirements.json' with {type:'json'};
import programs from '../catalog.json' with {type:'json'};
import programRules from './generated-program-eligibility.json' with {type:'json'};
import {catalogTurn} from '../catalog.mjs';

const ordinals={first:1,second:2,third:3,fourth:4,fifth:5,اول:1,اولي:1,تاني:2,تانيه:2,ثاني:2,ثانيه:2,تالت:3,تالته:3,ثالث:3,ثالثه:3,رابع:4,رابعه:4,خامس:5,خامسه:5};
const enOrdinal='(?:first|second|third|fourth|fifth|[1-5](?:st|nd|rd|th)?)';
const arOrdinal='(?:ال)?(?:اولي|اول|تانيه|تاني|ثانيه|ثاني|تالته|تالت|ثالثه|ثالث|رابعه|رابع|خامسه|خامس|[1-5])';
const normalize=s=>String(s).normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f\u0670\u0640]/g,'')
  .replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
  .replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)%16)).replace(/[-‐‑–—]/g,' ').replace(/\s+/g,' ').trim();
const toYear=s=>ordinals[s.replace(/^ال/,'')]??Number(s.replace(/(?:st|nd|rd|th)$/,''));
const arEnd='(?![\\p{L}\\p{N}])';
const arApplicant=new RegExp('(?:^|\\s)(?:(?:في\\s+)?(?:ال)?(?:سنه|فرقه|صف)|(?:انا\\s+)?في|(?:ل)?طلاب|(?:ل)?طالب(?:ه)?)\\s+('+arOrdinal+')'+arEnd,'u');
const enApplicant=new RegExp('\\b(?:year\\s+([1-5])|('+enOrdinal+')\\s+year)\\b','i');
const eligibility=/\b(?:eligible|eligibility|qualify|can (?:i|we|students) (?:apply|enroll|enrol|join|register)|may i (?:apply|enroll|enrol|join)|accepts?|requirements?|who can apply)\b|\b(?:can|could|may)\b[^.!?]{0,80}\b(?:apply|join|enroll|enrol|qualify)\b|شروط|متطلبات|مؤهل|ينفع|اقدر اقدم|اقدر اشترك|ممكن اقدم|يقبل|بتقبل|يتقبل|تناسب|مناسب|لطالب|لطلاب/u;
const listing=/\b(?:tracks?|courses?|programs?|internships?)\b|كورسات|مسارات|تراكات|برامج|تدريبات/u;
const ageIntent=/\b(?:age limit|minimum age|maximum age|how old|years old|age requirement)\b|(?:^|\s)(?:(?:ال)?سن|سني|(?:ال)?عمر|عمري)(?=\s|[؟?]|$)/u;

export function applicantEligibility(question,{profileStatement=false}={}){
  const q=normalize(question);
  const aa=arApplicant.exec(q), ee=enApplicant.exec(q);
  const year=aa?toYear(aa[1]):ee?toYear(ee[1]??ee[2]):null;
  const relatedDetails=/\b(?:duration|content|curriculum|what does .* cover|fees?|cost|opening hours)\b|محتوي|مده|بفلوس|تكلفه|رسوم/u.test(q);
  if(Number.isInteger(year)&&year>=1&&year<=5&&(profileStatement||eligibility.test(q)||(listing.test(q)&&!relatedDetails)))return {type:'studentYear',year};
  const grad=q.match(/\b(?:graduated|been a graduate for)\s+(\d{1,2})\s+years?(?:\s+ago)?\b|(?:خريج|متخرج|اتخرجت|تخرجت)\s+(?:من|بقالي|منذ)?\s*(\d{1,2})\s*(?:سنه|سنين|عام|اعوام)/u);
  if(grad&&(profileStatement||eligibility.test(q)||listing.test(q)))return {type:'graduateYears',years:Number(grad[1]??grad[2])};
  if(/(?:^|\s)(?:انا\s+)?(?:خريج|متخرج|اتخرجت|تخرجت)(?:\s|$)|\b(?:i am|i'm) (?:a )?graduate\b|\bgraduated from\b/iu.test(q)){
    const stop='ممكن|ينفع|اقدر|هل|ايه|what|which|can|may|could|apply|programs?|tracks?';
    const arabicFaculty=q.match(new RegExp('(?:خريج|متخرج|اتخرجت|تخرجت)\\s+(?:من\\s+)?(.+?)(?=\\s+(?:'+stop+')(?:\\s|$)|$)','u'));
    const englishFaculty=q.match(/(?:graduate of|graduated from)\s+(.+?)(?=\s+(?:what|which|can|may|could|apply|programs?|tracks?)\b|$)/iu);
    const faculty=(arabicFaculty?.[1]??englishFaculty?.[1]??'').trim();
    return {type:'graduate',...(faculty?{faculty}:{})};
  }
  if((profileStatement||eligibility.test(q))&&/\b(?:i(?:'m| am) (?:still )?(?:an? )?(?:university )?student|(?:can|may) (?:university )?students)\b|(?:لسه |انا )?(?:طالب|طالبه)(?![\p{L}])|طلبه الجامعه/u.test(q))return {type:'student'};
  if(ageIntent.test(q)&&(eligibility.test(q)||listing.test(q)||/\bage limit\b|شرط|اقل|اكبر|كام|قد ايه|محدد/u.test(q)))return {type:'age'};
  return null;
}

export function yearsFromLine(line){
  const t=normalize(line).replace(/[,،]/g,' ');
  if(/\b(?:not eligible|not accepted|except|excluding|only if)\b|باستثناء|مش مسموح|غير مؤهل/u.test(t))return [];
  const result=new Set();
  const enList=new RegExp('\\b('+enOrdinal+'(?:(?:\\s+and|\\s+or)?\\s+'+enOrdinal+')*)\\s+year\\s+students?\\b','ig');
  for(const m of t.matchAll(enList))for(const w of m[1].match(new RegExp(enOrdinal,'gi'))??[])result.add(toYear(w));
  const enRange=new RegExp('\\b('+enOrdinal+')\\s+(?:through|to)\\s+('+enOrdinal+')\\s+year\\s+students?\\b','ig');
  for(const m of t.matchAll(enRange))for(let y=toYear(m[1]);y<=toYear(m[2]);y++)result.add(y);
  const arRange=new RegExp('(?:طلاب|طلبه)(?:\\s+من)?\\s+(?:ال)?(?:فرقه|سنه)\\s+('+arOrdinal+')\\s+(?:لحد|الي|حتي)\\s+(?:(?:ال)?(?:فرقه|سنه)\\s+)?('+arOrdinal+')'+arEnd,'gu');
  for(const m of t.matchAll(arRange))for(let y=toYear(m[1]);y<=toYear(m[2]);y++)result.add(y);
  const arList=new RegExp('(?:طلاب|طلبه)\\s+(?:ال)?(?:فرق(?:ه)?|سنوات|سنه)\\s+('+arOrdinal+'(?:(?:\\s+و?\\s*)'+arOrdinal+')*)'+arEnd,'gu');
  for(const m of t.matchAll(arList))for(const w of m[1].match(new RegExp(arOrdinal,'gu'))??[])result.add(toYear(w));
  return [...result].filter(x=>Number.isInteger(x)&&x>=1&&x<=5).sort();
}


export function programEligibilityReply(question,applicant,id,course,resolve){
  const rule=Object.hasOwn(programRules,id)?programRules[id]:null;
  if(!rule||applicant.type==='age')return null;
  const ar=/\p{Script=Arabic}/u.test(question);
  const title=programs[id]?.title??id;
  const name=title.includes('–')?title.split('–').at(-1).trim():title;
  const sources=[{title:ar?'شروط '+name+' الرسمية':name+' official requirements',url:resolve(rule.url)}];
  const tracked=course?.id?.startsWith(id+'/')?course.track:null;
  if(tracked)sources.push({title:tracked.title,url:resolve(tracked.url)});
  const student=applicant.type==='student'||applicant.type==='studentYear';
  const time=rule.maxYearsSinceGraduation;
  let answer;
  if(student&&rule.audience==='graduates'){
    answer=ar?'لأ، '+name+' مخصص لخريجي الجامعات المصرية'+(time?' اللي اتخرجوا خلال آخر '+time+' سنوات':'')+' حسب الشروط المنشورة. لو لسه طالب، شرط التخرج مش متحقق.':
      'No. '+name+' is for graduates of Egyptian universities'+(time?' within '+time+' years of graduation':'')+' under the published program requirements. This requirement is not met while you are still a student.';
  }else if(student&&rule.audience==='studentYears'&&rule.years?.length){
    const listed=rule.years.join(ar?'، ':', ');
    const match=applicant.type==='studentYear'?rule.years.includes(applicant.year):null;
    answer=ar?'البرنامج بيستهدف طلبة الفرق '+listed+' حسب الشروط العامة. '+(match===false?'الفرقة '+applicant.year+' مش ضمن الفرق المذكورة للبرنامج.':'أنهي تراك تقصد؟ خلّيني أراجع شرط الفرقة والكلية للتراك نفسه، لأنها ممكن تختلف.'):
      'The program lists study years '+listed+'. '+(match===false?'Year '+applicant.year+' is not among the years listed for this program.':'Which track do you mean? Its requirements can specify narrower years and faculties.');
  }else if(student&&rule.audience==='graduatesOrFinalStudents'){
    const target=rule.finalYearOnly?'طلبة السنة الأخيرة':'طلبة السنوات النهائية';
    answer=ar?name+' بيذكر '+target+' ضمن الفئات المستهدفة. ما نقدرش نأكد إن الفرقة اللي بتسأل عنها ضمنها من رقم الفرقة بس. راجع شروط التراك والكلية.':
      name+' mentions '+(rule.finalYearOnly?'final-year students':'students in the final years')+' in its eligibility rules. A year number alone doesn’t confirm that you meet the track and faculty requirements.';
  }else if(applicant.type==='graduateYears'&&time){
    const outside=applicant.years>time;
    answer=ar?'شرط '+name+' المنشور للخريجين هو التخرج خلال آخر '+time+' سنوات. '+(outside?'مرور '+applicant.years+' سنوات بيتجاوز الشرط ده.':'عدد سنين التخرج اللي ذكرته ضمن الحد المنشور، لكن لسه فيه شروط تانية للتراك.'):
      name+' lists a '+time+'-year limit since graduation. '+(outside?'The '+applicant.years+' years you mentioned exceed that limit.':'The number of years you mentioned is within that limit, but other track requirements still apply.');
  }else if(applicant.type==='graduateYears'&&rule.audience==='studentYears'){
    answer=ar?'الفئات المنشورة للبرنامج ده طلبة في الجامعة قبل التخرج. ما لقيتش مسار للخريجين في شروط البرنامج العامة.':
      'The published audience is currently enrolled university students. The general program requirements do not list graduates as eligible.';
  }else return null;
  return {answer,selection:tracked?course.id:'',sources:sources.filter(s=>s.url)};
}

export function trackEligibilityReply(question,applicant,course,resolve,browseTracks=false){
  const ar=/\p{Script=Arabic}/u.test(question);
  if(!course?.track||!course.id)return {
    answer:ar?'تقصد أنهي تراك وفي أنهي برنامج؟ أقدر أراجع شروط التراك نفسه، لأن الفئة المستهدفة ممكن تختلف بين التراكات.':
      'Which track and program do you mean? I’ll check the track’s own published requirements.',
    sources:[],selection:''
  };
  const {id,track}=course;
  const url=resolve(track.url);
  const sections=Object.hasOwn(records,id)?records[id]:[];
  const conditions=sections.filter(({kind})=>kind==='eligibility'||kind==='audience').flatMap(s=>s.lines);
  const title=track.title+(track.code?' ('+track.code+')':'');
  let answer,evidence=[];
  if(applicant.type==='studentYear'){
    const documented=conditions.map(line=>({line,years:yearsFromLine(line)})).filter(r=>r.years.length);
    const programId=id.split('/')[0];
    if(!documented.length && programRules[programId]?.audience==='graduates'){
      const overall=programEligibilityReply(question,applicant,programId,course,resolve);
      if(overall)return overall;
    }
    const yes=documented.some(r=>r.years.includes(applicant.year));
    evidence=documented.length?documented.map(x=>x.line):conditions.filter(line=>/\b(?:graduates?|undergraduates?|students?)\b|طلاب|طلبه|خريجي|خريجين/u.test(normalize(line))).slice(0,3);
    if(!documented.length)answer=ar
      ? 'شروط '+title+' المنشورة مش بتحدد فرقة دراسية بوضوح. ما أقدرش أأكد أهلية الفرقة '+applicant.year+' من غير شرط واضح للمسار.'
      : 'The published requirements for '+title+' do not clearly specify eligible study years, so I can’t confirm Year '+applicant.year+'.';
    else if(yes)answer=ar
      ? 'الفرقة '+applicant.year+' من الفرق المذكورة في شروط '+title+'. راجع الكليات وباقي المتطلبات؛ ده مش تأكيد قبول أو إن التقديم مفتوح.'
      : 'Year '+applicant.year+' appears in the published requirements for '+title+'. Check the listed faculties and other requirements; this does not confirm admission or open registration.';
    else answer=ar
      ? 'الفرقة '+applicant.year+' مش ضمن الفرق المذكورة في شروط '+title+'.'
      : 'Year '+applicant.year+' is not among the study years listed for '+title+'.';
  }else if(applicant.type!=='age'){
    const overall=programEligibilityReply(question,applicant,id.split('/')[0],course,resolve);
    if(overall)return overall;
    evidence=conditions.filter(line=>/\b(?:graduates?|undergraduates?|students?)\b|طلاب|طلبه|خريج/u.test(normalize(line))).slice(0,6);
    answer=ar?'دي الفئات المذكورة في شروط '+title+'. لو مش موضّحة حالتك، ما أقدرش أأكد الأهلية من الداتا المتاحة.':
      'These are the relevant published conditions for '+title+'. If they don’t cover your situation, I can’t confirm eligibility.';
  }else{
    evidence=conditions.filter(line=>ageIntent.test(normalize(line))||/\b(?:age\s+(?:between|from|of|must)|aged\s+\d|(?:under|over)\s+\d+\s+years old)\b/u.test(normalize(line)));
    answer=evidence.length
      ? (ar?'ده شرط السن المذكور في صفحة '+title+':':'Here is the age condition stated for '+title+':')
      : (ar?'شروط '+title+' المنشورة ما بتذكرش حد سن صريح. عدد سنين التخرج مش شرط عمر.':
        'The published requirements for '+title+' do not state an explicit age limit. Time since graduation is not an age limit.');
  }
  if(evidence.length)answer+='\n\n'+[...new Set(evidence)].map(l=>l.startsWith('- ')?l:'- '+l).join('\n');
  const choices=browseTracks?catalogTurn('',id,resolve).reply?.choices:undefined;
  return {answer,selection:id,sources:url?[{title:ar?'تفاصيل المسار: '+track.title:'Full track details: '+track.title,url}]:[],
    ...(choices?.length?{choices}:{})};
}
