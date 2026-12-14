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
const cadence=q=>/\b(?:how often|cadence|frequency|every (?:how many|\d+|four) months?)\b|كل قد اي|كل كام شهر|دوريه|دوري|كل (?:4|٤|اربع) شهور/u.test(q);
const concise=q=>q.split(' ').length<=15&&!/\b(?:location|address|duration|prerequisites?|requirements?|where|what (?:will|does))\b|مكان|عنوان|شروط|مده|بتعلم/u.test(q);
export function institutionalReply(question,programs,ar,resolve,{hadTrack=false,allowFunding=true,onlyFunding=false}={}){
  const q=norm(question),ids=programs.map(x=>x.id);
  const mentions=alias=>(' '+q+' ').includes(' '+norm(alias)+' ');
  const financing=records.financing??[];
  const financingIntent=/\b(?:financ(?:e|ing)|loan|credit|purchase|buy|buying|progig|pro\s+gig)\b|تمويل|قرض|شراء|بروجيج|برو\s+جيج|منح\s+شراء/iu.test(q);
  const financingMatches=financing.filter(row=>(row.aliases??[]).some(mentions));
  if(financingIntent&&financingMatches.length){
    const details=/\b(?:documents?|guarantees?|requirements?|papers?)\b|مستندات|ضمانات|الأوراق|الاوراق|الشروط/iu.test(q);
    const money=value=>Number(value).toLocaleString('en-US');
    const paragraphs=financingMatches.map(row=>{
      const basic=ar
        ?row.name+': تمويل لابتوب للعاملين بالعمل الحر من خريجي أو متدربي مبادرات وزارة الاتصالات والجهات التابعة لها. الحد الأقصى '+money(row.maxAmount)+' جنيه، ومعدل الفائدة السنوي المنشور '+row.annualRatePercent+'%، ومدة التمويل '+row.durationMonths+' شهرًا'+(row.durationMonths%12===0?'، أي '+(row.durationMonths/12===2?'سنتين':row.durationMonths/12+' سنوات'):'')+'، مع خصم '+row.adminFeeDiscountPercent+'% من المصروفات الإدارية. التمويل لجهاز '+row.device+' واحد كحد أقصى، ومش منحة مجانية.'
        :row.name+': laptop financing for freelancers who graduated from or trained in MCIT initiatives and affiliated entities. Maximum amount: '+row.currency+' '+money(row.maxAmount)+'; published annual rate: '+row.annualRatePercent+'%; term: '+row.durationMonths+' months; administrative-fee discount: '+row.adminFeeDiscountPercent+'%. Limited to one '+row.device+'; this is financing, not a free scholarship.';
      const rateConflict=(row.annualRateSources??[]).filter(source=>source.ratePercent!==row.annualRatePercent);
      const rateNote=rateConflict.length
        ?(ar?'ملاحظة: الصفحة الرسمية تذكر '+row.annualRatePercent+'%، بينما ملف التمويل المرتبط يذكر '+rateConflict.map(x=>x.ratePercent+'%').join(' و ')+'؛ أكّد النسبة السارية مع المعهد قبل التقديم.'
          :'Note: the official page lists '+row.annualRatePercent+'%, while the linked financing document lists '+rateConflict.map(x=>x.ratePercent+'%').join(' and ')+'; confirm the applicable rate with NTI before applying.')
        :'';
      const extra=details?[
        ar?'الضمانات المنشورة:':'Published guarantees:',
        ...(row.guarantees?.[ar?'ar':'en']??[]).map(x=>'- '+x),
        ar?'مستندات العميل والضامن:':'Customer and guarantor documents:',
        ...Object.entries(row.documents?.[ar?'ar':'en']??{}).flatMap(([group,items])=>[
          (ar?(group==='customer'?'العميل':'الضامن'):(group==='customer'?'Customer':'Guarantor'))+':',
          ...items.map(x=>'- '+x)
        ])
      ].join('\n'):'';
      return [basic,rateNote,extra].filter(Boolean).join('\n\n');
    });
    return {tool:'get_funding',reply:{answer:paragraphs.join('\n\n'),
      sources:financingMatches.map(row=>({title:row.name,url:resolve(row.url)})),
      refused:false,selection:'',disposition:'partially_supported'},
      factIds:financingMatches.map(row=>row.id+':financing')};
  }
  if(!onlyFunding&&cadence(q)&&ids.length===1&&!hadTrack&&concise(q)){
    const row=records.cadence.find(x=>x.id===ids[0]);
    if(row?.cadenceStatus==='not_documented')return {tool:'get_registration_status',reply:{answer:local(ar,
      row.trainingDurationMonths+' شهور هي مدة التدريب المنشورة في '+row.name+'، مش جدول لفتح التقديم. مفيش دورية ثابتة موثّقة.',
      row.trainingDurationMonths+' months is '+row.name+'’s published training duration, not an opening schedule. No fixed cadence was verified.'),sources:[{title:row.name,url:resolve(row.url)}],
      refused:false,disposition:'status_unconfirmed',selection:row.id},factIds:[row.id+':duration']};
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
