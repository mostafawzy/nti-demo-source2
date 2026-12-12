import {mentionedCoursePrograms} from '../catalog.mjs';
import {containsArabic, normalized} from './question-text.mjs';

export function linksReply(question){
  const s=normalized(question), ar=containsArabic(s);
  const login=/\b(?:log[ -]?in|sign[ -]?in)\b|تسجيل الدخول|تسجيل دخول|اسجل دخول|ادخل على حسابي/u.test(s);
  const create=/\b(?:sign[ -]?up|create (?:an? |my |a new )?(?:account|profile)|register (?:an? |my )?account)\b|انشاء حساب|اعمل حساب|حساب جديد/u.test(s);
  if(!login&&!create)return null;
  const explicit=[
    [/\bpcb(?:fab)?\b|معمل اللوحات|الدوائر المطبوعة/u, 'pcb'],
    [/\b(?:huawei|eta)\b|هواوي/u, 'eta'],
    [/\b(?:erp|odoo)\b|اودو/u, 'erp'],
    [/\b(?:dey|hire[ -]?ready|upskilling|creativa|career launch)\b/u, 'dey']
  ].filter(([p])=>p.test(s)).map(([,v])=>v);
  if(explicit.length>1) return {answer:ar?'تقصد حساب أنهي برنامج؟ اختار البوابة المطلوبة.':'Which NTI account do you mean? Choose a portal.',choices:[
    {id:'account-dey',title:ar?'حساب برامج DEY':'DEY program account',question:'How do I sign in or sign up for DEY?'},
    {id:'account-eta',title:ar?'حساب Huawei ETA':'Huawei ETA account',question:'How do I sign in or sign up for Huawei ETA?'},
    {id:'account-pcb',title:ar?'حساب معمل PCB':'PCB Lab account',question:'How do I sign in or sign up for PCB?'}
  ],sources:[],selection:''};
  const portal=explicit[0]||'dey';
  if(portal==='erp')return {
    answer:ar?'افتح صفحة برنامج ERP من الرابط تحت.':'Open the ERP program page below.',
    sources:[{title:ar?'صفحة برنامج ERP':'ERP program page',url:'/erp/'}],selection:''
  };
  const portals={
    dey:{name:'DEY',signin:'/dey/signin.php',create:'/dey/help.html'},
    eta:{name:'Huawei ETA',signin:'/eta/signin.php',create:'/eta/help.html'},
    pcb:{name:'PCB Lab',signin:'/pcbfab/signin.php',create:'/pcbfab/PCBCreateAccount.php'}
  };
  const p=portals[portal], sources=[];
  if(login)sources.push({title:ar?'تسجيل الدخول':'Sign in',url:p.signin});
  if(create)sources.push({title:ar?'إنشاء حساب':'Create an account',url:p.create});
  if(portal==='dey')return {
    answer:login&&create
      ? (ar?'سجّل الدخول أو اعمل حساب من الروابط تحت.':'Use the links below to sign in or create an account.')
      : login
        ? (ar?'سجّل الدخول من الرابط تحت.':'Use the link below to sign in.')
        : (ar?'اعمل حساب من الرابط تحت.':'Use the link below to create an account.'),
    sources,selection:''
  };
  return {
    answer:ar
      ? `لحساب ${p.name}، اختار من الروابط تحت.`
      : `For the ${p.name} account, use the link${sources.length>1?'s':''} below.`,
    sources,selection:''
  };
}

// The preview has no authenticated applicant record. Do not route private
// registration problems as public eligibility decisions.
export function personalApplicationReply(question){
  const q=normalized(question);
  const visibility=/\b(?:my application(?: status)?|my account|didn.t receive (?:an? |the )?(?:email|invite)|i (?:can.t|cannot) see)\b|حسابي|طلبي|مش (?:ظاهر|ظاهره|بيظهر) ل[يى]|ظهر(?:لي| لي|الي)|ما\s*وصلنيش|مفيش.{0,20}وصلتلي|ما وصلني|ما\s*وصلتنيش|موصلنيش/u;
  const contextual=/\b(?:apply|application|register|registration|interview|track|email|sign in)\b|تقديم|تسجيل|انترفيو|مقابل[هة]|القبول|نتيج|ايميل|رساله|تراك|مسار/u;
  if(!visibility.test(q)||!contextual.test(q))return null;
  const ar=containsArabic(question);
  const ids=mentionedCoursePrograms(question);
  const summer=ids.length===1&&ids[0]==='nti-summer-training';
  const eta=ids.length===1&&ids[0]==='nti-huawei-eta';
  const dey=ids.length===1&&ids[0].startsWith('dey-');
  const help=summer?'/summertraining/help.html':eta?'/eta/help.html':dey?'/dey/help.html':'/contact_us.html';
  return {
    answer:ar?'ما أقدرش أشوف حسابك أو حالة طلبك من الشات، فمش هافترض سبب المشكلة. راجع حسابك من الموقع الرسمي، ولو مفيش تحديث تواصل مع المعهد. ما تبعتش بياناتك الشخصية هنا.':
      'I can’t see your account or application status from chat, so I can’t confirm what caused this. Check your account on the official website or contact NTI. Don’t share personal details here.',
    sources:[{title:ar?(summer||eta||dey?'مساعدة الحساب الرسمية':'تواصل مع المعهد'):(summer||eta||dey?'Official account help':'Contact NTI'),
      url:'https://www.nti.sci.eg'+help}],selection:''
  };
}
