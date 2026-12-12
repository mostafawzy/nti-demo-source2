// Present verified live status and last known catalog observations separately.
export function renderRegistrationFacts(results,ar){
  const registrations=results.filter(r=>r.type==='registration');
  const facts=registrations.flatMap(r=>r.facts);
  const official=registrations.flatMap(r=>r.evidence.map(x=>x.source));
  if(!facts.length)return {text:'',sources:[]};
  const unknown=ar?'الحالة الحالية غير مؤكدة':'Current status is unverified';
  if(facts.length>1&&facts.every(f=>f.status==='unknown')){
    return {text:ar?'الحالة الحالية غير مؤكدة. مافيش تقديم مفتوح قدرت أؤكده دلوقتي، وده مش معناه إن كل البرامج مغلقة. لو في برنامج معين في بالك، أقدر أجيب لك صفحته الرسمية.':
      'Current status is unverified. I couldn’t confirm any open applications. That doesn’t mean every programme is closed. I can point you to the official page for a programme you’re interested in.',sources:[]};
  }
  const labels=ar?{confirmed_open:'التقديم مفتوح حسب المصدر الرسمي',confirmed_closed:'التقديم مغلق حسب المصدر الرسمي'}:
    {confirmed_open:'Applications are open (officially verified)',confirmed_closed:'Applications are closed (officially verified)'};
  const rows=facts.map(f=>{
    let state=labels[f.status]??unknown;
    if(f.status==='unknown'&&f.catalogSnapshot==='closed')state=ar?
      'آخر حالة في الكتالوج: مغلق. حالة التقديم دلوقتي غير مؤكدة.':
      'Last catalog snapshot: closed. Current status is unverified.';
    if(f.observedAt)state+=(ar?'؛ تاريخ التحقق: ':'. Verified: ')+f.observedAt.slice(0,10);
    return (facts.length>1?'- ':'')+f.title+': '+state;
  });
  return {text:rows.join('\n'),sources:[...new Map(official.map(e=>[e.url,e])).values()]};
}

// Eligibility verdicts are calculated from source evidence, not from prose.
export function renderEligibilityFacts(results,ar){
  const rows=new Map(), sources=new Map();
  const ordAr=['','أولى','تانية','تالتة','رابعة','خامسة'];
  for(const r of results.filter(x=>x.type==='eligibility')){
    for(const f of r.facts){
      const track=r.evidence.find(x=>x.eligibilityFor===f.id&&x.eligibilityLevel==='track');
      const overview=r.evidence.find(x=>x.eligibilityFor===f.id&&x.eligibilityLevel==='programme');
      const listed=f.trackYears;
      let src=null,line='';
      if(track&&listed.length){
        const yrs=ar?listed.map(y=>ordAr[y]).join(' و') : listed.join(', ');
        const yr=ar?ordAr[f.applicant?.studyYear]:f.applicant?.studyYear;
        line=ar?'السنين المذكورة في شروط التراك: '+yrs+'.':'Published study years for this track: '+yrs+'.';
        if(f.finding==='study_year_not_listed_for_track')line+=ar?' سنة '+yr+' مش ضمنها.':' Year '+yr+' is not listed.';
        if(f.finding==='study_year_listed_for_track')line+=ar?' سنتك مذكورة، لكن ده مش تأكيد قبول.':' Your year is listed; that does not confirm admission.';
        src=track.source;
      } else if(overview&&f.programRule?.audience==='graduates'&&(f.finding==='programme_requires_graduation'||!f.applicant&&!f.trackRequirements.length)){
        const n=f.programRule.maxYearsSinceGraduation;
        line=ar?'حسب الشروط المنشورة، البرنامج للخريجين'+(n?' اللي اتخرجوا خلال آخر '+n+' سنين':'')+'.':
          'The published requirements are for graduates'+(n?' within '+n+' years of graduation':'')+'.';
        if(f.finding==='programme_requires_graduation')line+=ar?' لو لسه طالب، شرط التخرج مش متحقق.':
          ' A current student does not meet the graduation requirement.';
        src=overview.source;
      }
      if(line&&src){rows.set(f.id,f.title+': '+line);sources.set(src.url,src);}
    }
  }
  return {text:[...rows.values()].join('\n'),sources:[...sources.values()],ids:[...rows.keys()]};
}


// Render only facts in the published programme rules; never substitute eligibility
// for a specific comparison of duration, delivery, or any other unsupported field.
export function renderComparisonFallback(results,ar){
  if(results.length!==1||results[0].type!=='programme_comparison')return null;
  const facts=results[0].facts;
  if(facts.length<2||facts.some(f=>!f.rule||!f.source||!['overview','eligibility'].includes(f.aspect)))return null;
  function label(rule){
    const yr=rule.maxYearsSinceGraduation;
    const n=yr?(ar?' خلال آخر '+yr+' سنين':' within '+yr+' years of graduation'):'';
    if(rule.audience==='graduates')return (ar?'للخريجين':'Graduates')+n;
    if(rule.audience==='graduatesOrFinalStudents'){
      const students=rule.finalYearOnly?(ar?'طلبة السنة الأخيرة':'final-year students'):(ar?'طلبة السنوات النهائية':'students in the final years');
      return (ar?'للخريجين':'Graduates')+n+(ar?' أو ':' or ')+students;
    }
    if(rule.audience==='studentYears'&&rule.studyYears?.length)return (ar?'طلبة السنوات الدراسية ':'Students in years ')+rule.studyYears.join(ar?'، ':', ');
    return '';
  }
  const lines=facts.map(f=>label(f.rule));
  if(lines.some(s=>!s))return null;
  return {answer:(ar?'الفرق في شروط التقديم المنشورة:':'Published eligibility differences:')+'\n\n'+
      facts.map((f,i)=>'- '+f.title+': '+lines[i]+'.').join('\n'),
    sources:facts.map(f=>f.source),refused:false,selection:''};
}
