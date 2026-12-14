const interrogative=/[؟?]|\b(?:what|who|where|when|why|which|how|can|could|does|do|is|are|tell me|compare|explain)\b|^(?:ايه|ما|ماذا|كيف|فين|ازاي|ليه|هل|امتي|متى|قارن|اشرح)(?:\s|$)/iu;
const ntiIntent=/\b(?:nti|national telecommunication institute|programme|program|course|courses|training|track|tracks|scholarship|application|registration|branch|campus|location|address|service|laboratory|lab|facility|facilities)\b|برامج|برنامج|كورسات?|تدريب|مسارات?|تراكات?|منح|التقديم|التسجيل|مقر|مقرات|فروع|عنوان|عناوين|خدمات|معامل|معمل|المعهد/iu;
const learningIntent=/\b(?:learn|learning|study|studying|course|courses|training|teach|education)\b|اتعلم|تعلم|اتدرب|تدريب|كورس|كورسات|دراسة|ادرس|تعليم/iu;
const personalStatement=/^(?:(?:انا|أنا|عايز|عاوزه|عايزه|عاوز|محتاج|محتاجه|بحبك|بحب)(?:\s|$)|i want\b)/iu;
const greeting=/^(?:(?:تصبح على خير|تصبحي على خير|تصبحوا على خير|تصبح على نور|تصبخ على خير|ليله سعيده|ليلة سعيدة|مساء الخير|صباح الخير)(?:\s|$)|(?:good morning|good evening|hello|hi)\b)/iu;

export function isInteractionCandidate(question,route={}, {bareTechnical=false}={}){
  const text=String(question??'').trim();
  if(text.length<2||interrogative.test(text)||bareTechnical)return false;
  if(route.catalog||route.browse||route.programs?.length||route.tracks?.length||
    route.status||route.trackStatus||route.applicant||route.applicationIntent||
    route.audience||route.compound||route.conceptIntent)return false;
  if(ntiIntent.test(text)||learningIntent.test(text))return false;
  return personalStatement.test(text)||greeting.test(text);
}
