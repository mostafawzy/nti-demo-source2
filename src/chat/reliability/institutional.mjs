import records from './institutional-facts.json' with {type:'json'};
import {tracks} from '../semantic/entities.mjs';
import {label,shortTrack} from './facts.mjs';

const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي')
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const vendorTracks=new Map(records.vendors.map(v=>{
  const pattern=new RegExp(v.trackTitle,'iu');
  return [v.id,tracks.filter(t=>pattern.test(t.title))];
}));
const local=(ar,a,e)=>ar?a:e;
const detail=/\b(?:exam|certificate|certification|retake|materials?|equipment|transport|deposit|refund)\b|امتحان|شهاده|اعاده|مواد|معدات|مواصلات|تامين|استرداد/u;
const hasFee=q=>/\b(?:fees?|tuition|costs?|paid|free|price|funded|how much)\b|بفلوس|رسوم|تكلفه|مجاني|مدفوع|مموله|بكام|كام جنيه/u.test(q);
const financingIntent=q=>/\b(?:financ\w*|loan|grant|scholarship|fund\w*|purchase|buy|support|assistance|installments?)\b|تمويل|قرض|منح|منحه|شراء|دعم|مساعده|تقسيط/u.test(q);
const cadence=q=>/\b(?:how often|cadence|frequency|every (?:how many|\d+|four) months?)\b|كل قد اي|كل كام شهر|دوريه|دوري|كل (?:4|٤|اربع) شهور/u.test(q);
const concise=q=>q.split(' ').length<=15&&!/\b(?:location|address|duration|prerequisites?|requirements?|where|what (?:will|does))\b|مكان|عنوان|شروط|مده|بتعلم/u.test(q);
export function institutionalReply(question,programs,ar,resolve,{hadTrack=false,allowFunding=true,onlyFunding=false}={}){
  const q=norm(question),ids=programs.map(x=>x.id);
  const mentions=alias=>(' '+q+' ').includes(' '+norm(alias)+' ');
  if(!onlyFunding&&cadence(q)&&ids.length===1&&!hadTrack&&concise(q)){
    const row=records.cadence.find(x=>x.id===ids[0]);
    if(row?.cadenceStatus==='not_documented')return {tool:'get_registration_status',reply:{answer:local(ar,
      row.trainingDurationMonths+' شهور هي مدة التدريب المنشورة في '+row.name+'، مش جدول لفتح التقديم. مفيش دورية ثابتة موثّقة.',
      row.trainingDurationMonths+' months is '+row.name+'’s published training duration, not an opening schedule. No fixed cadence was verified.'),sources:[{title:row.name,url:resolve(row.url)}],
      refused:false,disposition:'status_unconfirmed',selection:row.id},factIds:[row.id+':duration']};
  }

  const career=records.careerLaunch;
  const careerRequested=career?.aliases?.some(mentions)??false;
  const scheduleQuestion=/\\b(?:hours?|daily|per day|work days?|attendance|schedule|online|offline|in person)\\b|ساعات|ساعه|يوميا|في اليوم|ايام|أيام|الحضور|نظام العمل|اونلاين|حضوري/u.test(q);
  if(careerRequested&&scheduleQuestion){
    const answer=ar
      ?'نظام CIT Career Launch بيكون 4 أيام في الأسبوع، بمعدل 6.5 ساعة تدريب يوميًا. التدريب صباحي والحضور مطلوب في مقر المعهد.'
      :'CIT Career Launch runs 4 days per week, with 6.5 training hours per day. Sessions are in the morning and attendance is required at NTI premises.';
    return {tool:'get_track_details',reply:{answer,sources:[{title:career.name,url:resolve(career.url)}],refused:false,selection:'',disposition:'supported'},factIds:[career.id+':schedule']};
  }

  const financingRows=records.financing??[];
  const financingRow=financingRows.find(f=>f.aliases?.some(mentions));
  const progigRequested=['progig','pro gig','بروجيج','برو جيج'].some(mentions);
  const minimumAsked=/\\b(?:minimum|min amount|lowest amount)\\b|الحد الادني|اقل مبلغ|أقل مبلغ/u.test(q);
  const maximumAsked=/\\b(?:maximum|max amount|up to)\\b|الحد الاقصي|اقصي مبلغ|أقصى مبلغ/u.test(q);
  const financingAmountQuestion=minimumAsked||maximumAsked;
  if(allowFunding&&(progigRequested||financingRow&&(financingIntent(q)||financingAmountQuestion))&&(!hadTrack||progigRequested)){
    const row=financingRow??financingRows.find(f=>f.id==='progig-laptop-financing');
    if(row){
      const lang=ar?'ar':'en',money=Number(row.maxAmount).toLocaleString('en-US');
      const guarantees=row.guarantees?.[lang]??[];
      const docs=row.documents?.[lang]??{};
      const requestedDetails=/\b(?:details?|documents?|paperwork|guarant(?:ee|or)|requirements?|conditions?)\b|تفاصيل|المستندات|الاوراق|الضمانات|الضامن|الشروط/u.test(q);
      const rateSources=Array.isArray(row.annualRateSources)?row.annualRateSources:[];
      const uniqueRates=[...new Set(rateSources.map(source=>source.ratePercent).filter(Number.isFinite))];
      const rateConflict=uniqueRates.length>1;
      const rateDescription=rateConflict
        ?local(ar,
          'فيه اختلاف بين مصدرين رسميين: صفحة المبادرة بتذكر عائد سنوي '+rateSources[0].ratePercent+'%، بينما ملف محددات التمويل PDF بيذكر '+rateSources[1].ratePercent+'%. الأفضل تتأكد من النسبة مع NTI أو بنك ناصر قبل الاعتماد عليها.',
          'The official sources disagree: the main ProGIG page lists '+rateSources[0].ratePercent+'% annually, while the linked financing PDF lists '+rateSources[1].ratePercent+'%. Confirm the applicable rate with NTI or Nasser Social Bank before relying on it.')
        :local(ar,'بعائد سنوي '+row.annualRatePercent+'%','at '+row.annualRatePercent+'% annually');
      const answer=ar?[
        'ProGIG مبادرة من NTI وبنك ناصر لتمويل شراء لابتوب بعائد، وليست منحة مجانية.',
        minimumAsked
          ?'المصدر الرسمي بيحدد الحد الأقصى للتمويل بـ '+money+' جنيه، لكنه لا يذكر حدًا أدنى؛ لذلك ما أقدرش أؤكد أقل مبلغ متاح.'
          :maximumAsked
            ?'الحد الأقصى للتمويل هو '+money+' جنيه.'
            :'التمويل يصل إلى '+money+' جنيه.',
        ...(minimumAsked?[]:[rateDescription+' ولمدة سنتين، مع خصم '+row.adminFeeDiscountPercent+'% من المصروفات الإدارية.']),
        'المبادرة مخصصة لشراء لابتوب واحد كحد أقصى للمستفيد. المستفيدون: '+row.beneficiaries.ar+'.',
        ...(requestedDetails?['الضمانات المنشورة: '+guarantees.join('؛ ')+'.','مستندات العميل: '+(docs.customer??[]).join('؛ ')+'.','مستندات الضامن: '+(docs.guarantor??[]).join('؛ ')+'.']:[]),
        'راجع المصدر الرسمي للتفاصيل؛ المعلومات دي لا تؤكد إن التقديم مفتوح حاليًا.'
      ].join('\n\n'):[
        'ProGIG is an NTI and Nasser Social Bank initiative offering interest-bearing laptop financing, not a free scholarship.',
        'Financing is up to EGP '+money+', '+rateDescription+' for '+row.durationMonths+' months, with a '+row.adminFeeDiscountPercent+'% administrative-fee discount.',
        'It covers one laptop per beneficiary. Eligible beneficiaries: '+row.beneficiaries.en+'.',
        ...(requestedDetails?['Published guarantees: '+guarantees.join('; ')+'.','Customer documents: '+(docs.customer??[]).join('; ')+'.','Guarantor documents: '+(docs.guarantor??[]).join('; ')+'.']:[]),
        'Check the official source for details; this does not confirm that applications are currently open.'
      ].join('\n\n');
      return {tool:'get_funding',reply:{answer,sources:[{title:row.name,url:resolve(row.url)},...rateSources.filter(source=>source.url&&source.url!==row.url).map(source=>({title:source.title??row.name,url:resolve(source.url)}))],
        refused:false,selection:'',disposition:'supported'},factIds:[row.id+':financing']};
    }
  }
  if(allowFunding&&(hasFee(q)||onlyFunding)&&!hadTrack&&(onlyFunding||concise(q))){
    const named=records.funding.filter(f=>f.aliases?.some(mentions));
    const wanted=[...new Set([...ids,...named.map(x=>x.id)])];
    const generic=/\b(?:courses?|programs?|training|scholarships?|fees?|tuition)\b|كورسات|الكورس|برامج|البرامج|منح|التدريب|التدريبات|الرسوم/u.test(q)
      && !/\b(?:private|corporate|professional)\s+(?:summer\s+)?training\b|تدريب خاص|التدريب الخاص/u.test(q);
    const known=records.funding.filter(f=>wanted.includes(f.id));
    if(!wanted.length&&!generic)return null;
    const join=rows=>rows.map(f=>f.name+': '+f[ar?'ar':'en']).join('\n');
    const rows=wanted.length?known:records.funding;
    const additional=detail.test(q)
      ?local(ar,'المصدر ده مش بيأكد إذا كانت التكلفة تشمل الامتحان أو المصروفات الإضافية اللي بتسأل عنها.','These sources do not verify whether the additional expense you asked about is included.')
      :'';
    const unknown=wanted.length!==known.length;
    const missing=unknown?local(ar,'ما لقيتش رسوم مؤكدة لـ ','I couldn’t verify training fees for ')+programs.filter(p=>!known.some(k=>k.id===p.id)).map(label).join(', ')+'.':'';
    const answer=[!wanted.length?local(ar,'حسب البرنامج: فيه منح تدريب مجانية أو ممولة، وفيه برامج برسوم.','It depends on the program: some training is funded and some programs charge fees.'):'',
      join(rows),missing,additional].filter(Boolean).join('\n\n');
    return {tool:'get_funding',reply:{answer,sources:[...rows.map(r=>({title:r.name,url:resolve(r.url)})),
      ...programs.filter(p=>!known.some(k=>k.id===p.id)).map(p=>({title:label(p),url:resolve(p.overview)}))],
      refused:false,selection:ids.length===1?ids[0]:'',disposition:unknown||detail.test(q)?'partially_supported':'supported'},factIds:rows.map(r=>r.id+':funding')};
  }
  if(onlyFunding)return null;
  const vendors=records.vendors.filter(v=>v.aliases.some(mentions));
  const purchase=/\b(?:courses?|tracks?|training|available|offer|learn|study|recommend)\b|كورس|تراك|دوره|تدريب|اتعلم|متاح|ترشح/u.test(q);
  if(vendors.length&&purchase&&concise(q)&&!hasFee(q)&&!detail.test(q)&&
     !/\b(?:vs|compare|currently|registration|open now|when|which is better)\b|مفتوح|التسجيل|التقديم|افضل|الفرق|دلوقتي|امتي/u.test(q)){
    const scope=ids.filter(id=>{
      const mapping=records.vendors.find(v=>v.ownProgramId===id);
      return !mapping||mapping.programAliases.some(mentions);
    });
    const rows=vendors.map(v=>[v,vendorTracks.get(v.id).filter(t=>!scope.length||scope.includes(t.program.id))]);
    const intro=local(ar,'دي خيارات التدريب المدرجة عند المعهد، حسب الجهة:','Here are NTI’s listed training options by vendor:');
    const note=local(ar,'الإدراج مش تأكيد إن التقديم مفتوح.','Listing does not confirm that applications are open.');
    const groups=rows.filter(([,found])=>found.length).map(([v,found])=>({name:v.name,tracks:found.map(t=>({title:label(t.program)+' · '+shortTrack(t),url:resolve(t.url)}))}));
    const unavailable=rows.filter(([,found])=>!found.length).map(([v])=>v.name);
    const lines=groups.map(g=>g.name+'\n'+g.tracks.map(t=>'- '+t.title).join('\n'));
    const gap=unavailable.length?local(ar,'ما لقيتش مسار مؤكد في النطاق المطلوب لـ ','I couldn’t verify a matching track in the requested scope for ')+unavailable.join(', ')+'.':'';
    return {tool:'search_catalog',reply:{answer:[intro,...lines,gap,note].filter(Boolean).join('\n\n'),
      sources:[...groups.flatMap(g=>g.tracks),...vendors.flatMap(v=>scope.length?[]:[{title:v.name+' academy',url:resolve(v.academy)}])],
      ...(groups.length&&{trackList:{intro,groups,note:[gap,note].filter(Boolean).join(' ')}}),refused:false,selection:'',
      disposition:unavailable.length?'partially_supported':'supported'},factIds:vendors.map(v=>v.id+':vendor')};
  }
  return null;
}

export function programDuration(id,ar,resolve){
  const row=records.cadence.find(r=>r.id===id&&Number.isInteger(r.trainingDurationMonths));
  if(!row)return null;
  return {text:local(ar,'المدة الكاملة المنشورة لبرنامج '+row.name+': '+row.trainingDurationMonths+' شهور.',
    row.name+' lists a full program duration of '+row.trainingDurationMonths+' months.'),
    source:{title:row.name,url:resolve(row.url)}};
}
