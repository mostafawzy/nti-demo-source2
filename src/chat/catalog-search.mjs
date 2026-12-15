import programs from '../catalog.json' with {type:'json'};
import {mentionedCoursePrograms,hasCourseIntent,isCourseIntentOnly} from '../catalog.mjs';

const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f\u0670\u0640]/gu,'')
  .replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}+#]+/gu,' ').trim();
const itemWords=/\b(?:courses?|tracks?|programs?|programmes?|training|scholarships?|workshops?)\b|كورس(?:ات)?|مسارات?|تراك(?:ات)?|برامج|برنامج|دور(?:ات|ه)|منح(?:ه)?|تدريب/u;
const details=/\b(?:compare|versus|vs|difference|best|duration|hours?|eligib\w*|requirements?|prerequisites?|fees?|prices?|schedule|curriculum|content|cover|included|includes|syllabus|topics?|registration|register|sign up|apply|deadline|costs?|paid|free|open|closed|links?|urls?|websites?)\b|الفرق|قارن|افضل|احسن|مده|مدته|مدتها|مدتهم|قد ايه|ساعه|شروط|متطلبات|مواعيد|التقديم|التسجيل|مفتوح|مقفول|محتوي|تكلفه|رسوم|بفلوس|مجاني|موجود في منح|روابط|الروابط|رابط|لينك|\b(?:this|that) (?:track|course)\b|التراك ده|الكورس ده|المسار ده/u;
const programNames={
  'dey-hireready':['HireReady','Hire Ready','هاير ريدي'],
  'dey-upskilling-evening':['Upskilling','اب سكيلنج','ابسكيلنج','رفع المهارات'],
  'dey-creativa':['Creativa','كرياتيفا','كرييتيفا'],
  'nti-huawei-eta':['NTI–Huawei ETA','Huawei','ETA','هواوي'],
  'nti-summer-training':['Summer Training','التدريب الصيفي'],
  'dey-career-launch':['Career Launch','CIT Career Launch'],
  'nti-erp-courses':['NTI ERP Courses']
};
// Vocabulary only: neither catalog memberships nor results are kept here.
// Unlisted terms (e.g. optics, Flutter, or accounting) match catalog words as-is.
const equivalents=[
  ['artificial intelligence', /\b(?:artificial intelligence|ai|machine learning|deep learning|computer vision|nlp|natural language processing|llms?|large language models?)\b|(?:ال)?ذكاء (?:ال)?اصطناعي|ايه اي|تعلم الاله/u,'ai'],
  ['networking', /\b(?:networks?|networking|ccna|ccnp|datacom|wlan|voip|noc|routing|switching|5g|4g|lte|fttx|o ran)\b|(?:ال)?شبكات|نتورك|نت ورك/u,'network'],
  ['cybersecurity', /\b(?:cyber security|cybersecurity|security|grc)\b|الامن السيبراني|امن سيبراني|امن الشبكات|سيكيوريتي|سيكورتي|سيكيورتي/u,'security']
];
const skip=new Set(norm('what which do does list offer offers find show me us see browse get have has any the some a an please in on at of for by from under within and or all more available offered currently now nti dey egypt institute program programs programme programmes tracks track courses course trainings training catalog scholarship scholarships workshops workshop is are i can you tell my عايز عاوز عايزه عايزه عاوزه انا ممكن اريد ايه ما هي هي في عند فين عن بتاع خاص لي ل عندكم عندكو وريني اعرض هات اذكر اسماء اي كل مجال تخصص ال الـ اعرف إيه ايه ايه؟ طيب طب بس فقط اشوف اطلب متاح متاحه اللي المتاح المتاحه المتوفر المتوفره دلوقتي حاليا مع او و ويني نشوف ب ل بال وال لل ليها لها علاقه علاقة مرتبط مرتبطه ذات صله صلة المعهد المعهد القومي للاتصالات').split(' '));
const courseTerms=/^(?:(?:ال)?(?:كورس(?:ات)?|تراك(?:ات)?|مسارات?|دور(?:ات|ه)|برامج|برنامج|تدريب(?:ي(?:ة|ه|ين)?)?|منح(?:ه)?))$/u;
const rawTerms=s=>s.split(' ').filter(w=>w&&!skip.has(w)&&!courseTerms.test(w));
const contains=(text,phrase)=>(' '+text+' ').includes(' '+phrase+' ');
const replacePhrase=(t,phrase)=>(' '+t+' ').replaceAll(' '+phrase+' ',' ').trim();
const tokens=s=>new Set(rawTerms(norm(s)).map(w=>w.length>4&&/^[a-z]+s$/.test(w)&&!/ss$/.test(w)?w.slice(0,-1):w));
const related=(text,c)=>equivalents.some(([,test,key])=>key===c&&test.test(text));
const concepts=text=>new Set(equivalents.filter(([,test])=>test.test(text)).map(([, ,key])=>key));

function scope(question,text){
  const ids=new Set(mentionedCoursePrograms(question));
  const phrases=[], positions=new Map();
  const source=' '+text+' ';
  for(const [id,p] of Object.entries(programs)){
    for(const name of [p.title,...(programNames[id]??[])]){
      const key=norm(name);
      const forms=[key,'و'+key].filter(form=>key&&contains(text,form));
      if(forms.length){
        ids.add(id);phrases.push(...forms);
        for(const f of forms)positions.set(id,Math.min(positions.get(id)??Infinity,source.indexOf(' '+f+' ')));
      }
    }
  }
  for(const name of phrases.sort((a,b)=>b.length-a.length))text=replacePhrase(text,name);
  return {ids:new Set([...ids].sort((a,b)=>(positions.get(a)??Infinity)-(positions.get(b)??Infinity))),text};
}

export const catalogScope=question=>scope(question,norm(question));
// A browse operation has no subject or detail constraint left after scope resolution.
const navigationWords=new Set(norm('every all available listed under names متاح متاحه متاحة المتاح المتاحة متوفر متوفرة لبرنامج المدرجة المدرجه تحت بتاعت بتاعه بتاعة هاتلي nti institute national telecommunication المعهد').split(' '));
export const isCatalogBrowse=value=>{
  const text=norm(String(value??''));
  const audience=/\\b(?:students?|undergraduates?|graduates?|alumni)\\b|الطلبه|الطلاب|الطالبات|الخريجين|خريجات|خريجين/u.test(text);
  return !audience&&itemWords.test(text)&&!details.test(text)&&
    rawTerms(text).every(word=>navigationWords.has(word)||navigationWords.has(word.replace(/^ال/u,'')));
};

export const catalogProgramIds=question=>[...catalogScope(question).ids];

function queryTerms(text){
  let clean=text.replace(/(?:^| )بايثون(?= |$)/gu,' python ');
  // "Generative AI" is a phrasing of the AI field, not a literal track-title
  // requirement. Normalize the modifier before matching published track names.
  clean=clean.replace(/\bgenerative\s+ai\b/gu,' ai ');
  // The broad AI query covers its subfields, but a query for one subfield still matches its own name.
  clean=clean.replace(/\bartificial intelligence\b|(?:ال)?ذكاء (?:ال)?اصطناعي|ايه اي/gu,' ai ')
    .replace(/الامن السيبراني|امن سيبراني|امن الشبكات|سيكيوريتي|سيكورتي|سيكيورتي|\bcyber security\b/gu,' security ')
    .replace(/(?:ال)?شبكات|نتورك|نت ورك|\b(?:networks?|networking)\b/gu,' network ')
    .replace(/\bcybersecurity\b/gu,' security ');
  return tokens(clean);
}

function matches(track,category,wanted){
  const title=norm(track.title), code=norm(track.code??''), cat=norm(category.title);
  const titleTokens=tokens(title+' '+code), categoryTokens=queryTerms(cat);
  const broad=equivalents.map(([, ,key])=>key);
  const titleConcepts=concepts(title);
  // A dedicated "[field] Engineering" category is positive catalog evidence,
  // unlike curriculum mentions or a match inside a mixed category title.
  const dedicated=new Set([...categoryTokens].filter(k=>k!=='engineering'));
  const exactCategory=[categoryTokens,dedicated].some(keys=>wanted.size===keys.size&&[...wanted].every(k=>keys.has(k)));
  // A mixed category label is not evidence that every member belongs to each
  // subject named in it. Category-level matching requires a dedicated category.
  return [...wanted].every(k=>{
    if(titleTokens.has(k)|| (broad.includes(k)&&related(title,k)))return true;
    return exactCategory&&(!broad.includes(k)||titleConcepts.has(k));
  });
}

export function programOnlyFollowUp(question){
  const {ids,text}=scope(question,norm(question));
  return ids.size===1&&rawTerms(text.replace(/^و(?=في\b|في\s)/u,'')).length===0?[...ids][0]:null;
}

export function catalogSubjectReply(question,resolve,{subject,programId,discovery=false,overrideScope=false,language,registrationNote=true}={}){
  const t=norm(question), ar=language?language==='ar':/\p{Script=Arabic}/u.test(t);
  if(details.test(t)||/\b[DEINSW]\d{3}\b/i.test(t))return null;
  const {ids,text}=scope(question,t);
  const categoryExact=Object.values(programs).some(program=>
    Object.values(program.categories??{}).some(category=>norm(category.title)===text)
  );
  const listing=itemWords.test(text)||hasCourseIntent(text);
  const bare=!listing&&!subject&&/^[\p{L}\p{N}+#]+(?: [\p{L}\p{N}+#]+){0,2}$/u.test(text);
  if(!listing&&!subject&&!bare&&!(discovery&&couldBeCatalogIntent(text)))return null;
  if(overrideScope)ids.clear();
  if(programId && !ids.size)ids.add(programId);
  const completeProgramListing=listing&&hasCourseIntent(text)&&isCourseIntentOnly(text)&&ids.size===1;
  const terms=queryTerms(subject?norm(subject):text);
  if(completeProgramListing)terms.clear();
  if(!terms.size&&!completeProgramListing)return null; // normal program browsing keeps its own flow
  const groups=[];
  let recordsScanned=0;
  for(const [id,p] of Object.entries(programs)){
    if(ids.size&&!ids.has(id))continue;
    const hits=new Map();
    for(const cat of Object.values(p.categories)){
      for(const track of Object.values(cat.tracks)){
        recordsScanned++;
        if((completeProgramListing||matches(track,cat,terms)) && !hits.has(track.url)){
          hits.set(track.url,{title:track.title+(track.code?' ('+track.code+')':''),url:resolve(track.url)});
        }
      }
    }
    if(hits.size)groups.push({name:programNames[id]?.[0]??p.title,tracks:[...hits.values()]});
  }
  const returned=groups.reduce((total,group)=>total+group.tracks.length,0);
  // This reports the mechanics of the local scan, not semantic recall: a full
  // scan can still miss a relevant track if the subject matcher is too narrow.
  const catalogScan={complete:true,recordsScanned,returned,scope:ids.size?'selected_programs':'all_programs',semanticCoverage:'unmeasured'};
  if(!groups.length&&(bare||subject)&&!overrideScope)return null;
  if(!groups.length)return {
    answer:ar?'ملقيتش مسارات مطابقة للمجال ده في الكتالوج. جرّب اسم المجال أو اسم التراك زي ما هو مكتوب.':
      'I found no matching tracks in the catalog. Try the field or the track’s published name.',
    selection:'',sources:[],catalogNoMatch:true,catalogScan
  };
  const intro=ar?'دي المسارات المطابقة لسؤالك، حسب البرنامج:':'Matching tracks, grouped by program:';
  const note=registrationNote?(ar?'وجود مسار في القائمة مش معناه إن التقديم مفتوح دلوقتي.':'A track being listed does not mean registration is currently open.') : '';
  return {
    answer:[intro,...groups.map(g=>g.name+'\n'+g.tracks.map(t=>'- '+t.title).join('\n')),note].filter(Boolean).join('\n\n'),
    trackList:{intro,note,groups,categoryExact},
    sources:groups.flatMap(g=>g.tracks.map(t=>({title:g.name+' · '+t.title,url:t.url}))).filter(s=>s.url),
    selection:'',catalogScan
  };
}

export function couldBeCatalogIntent(question){
  const t=norm(question);
  return !details.test(t)
    && (itemWords.test(t)||/\b(?:offer|offered|available|learn|study|start|speciali[sz]e|interested|something|looking|looking for|options)\b|عندكم|عندكو|فيه|اتعلم|اتدرب|ابدا|عايز|عاوز|مهتم|حاجه|اختيارات|فرص|بتقدموا|بتقدم|موجود/u.test(t));
}

