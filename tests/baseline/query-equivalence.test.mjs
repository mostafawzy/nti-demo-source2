import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {
  QueryProcessor, detectLanguage, hardFilters, normalizeQuery,
  normalizeArabicForLexical, tokenizeForLexical
} from '../../src/chat/baseline/query.mjs';

const utterances = [
  'hello','أهلا','How do I sign in or sign up?','Are any tracks open for registration?',
  'عايز اتعلم cloud computing','cloud computing','عايز تراكات ليها علاقة بالذكاء الاصطناعي',
  'تراكات الـ AI','AI tracks','security','security tracks','devops','تراك devops',
  'machine learning track','Machine Learning Summer Training','Agentic AI Developer','I017',
  'Computer Vision and LLM Engineering','pcb','pcb circuits','عمل دائرة pcb',
  'PCB-Printed Circuit Board Fabrication Facility','التدريب الصيفي','summer training courses',
  'شروط التدريب الصيفي','ازاي اقدم في HireReady؟',
  '  \r\n\t','درجة الحرارة ٥٠٪','https://nti.sci.eg/dey/','email.name+abc@example.com',
  ' هل URL https://nti.sci.eg/dey/) أو u+1@example.org> ؟؟؟ ','WHAT ABOUT DEVOPS???',
  'CHECK AI DATAOPS GCP AND BGE-M3!!!','ﻓﻲ LARAVEL...','C++ Node.js ASP.NET BGE-M3',
  '‏مُحَمَّدٌ وإِيمَانٌ ١٢٣۴۵۶','لHireReady 4أيام وi017 و I017','Compare HireReady vs Creativa',
  'تسجيل الدخول لبرنامج التدريب الصيفي','sign in to HireReady','هل i017 و i020 متاحين؟',
  'unknown D777 and verified d001','برامج للخريجين','تدريب للطلبة','tracks for university students',
  'scholarships for employees','أنا موظف، ينفع أقدم؟','سنـة ٣','طالب سنه رقم ٣','سنة تانية','الفرقة الثالثة',
  'I am in the 3rd year','year4','graduated 12 years ago','اتخرجت من ٥ سنين',
  'متخرج من ۴ سال، متخرج من ۴ سنين','graduated 𝟡 years ago','القاهرة Cairo والجيزة AlexANDRIA',
  'بالتدريب الصيفي والحاسب المحمول والنسخة المسائية','وظيفة تك للدعم','laptop financing and progig',
  'الدبلومة','Postgraduate Diploma','ايه شروط التقديم للتدريب الصيفي؟','طب الشروط','what about it?',
  ' Straße ẞΣς Ꭰꭰ İﬃ² ','\u001fHELLO\u0085NTI\u001c','\uFEFF','_i017_ aI017 :i017: I٠١٧',
  'HTTPS://Site.TLD/A%20B?x=1','http://site.test/path\uFEFFtrail','foo@bar.co I017://x'
];

const fixture = query => ({query});
const cases = [
  ...utterances.map(fixture),
  {query:null},
  {query:42},
  {query:true},
  {query:'',options:{explicit_filters:{track_code:'I017',student_year:'3',soft_preferences:{seed:true}}}},
  {query:'طب الشروط',options:{conversation_context:[{role:'user',content:'Career Launch'},{role:'assistant',content:'التدريب الصيفي'},{role:'user',content:'I017 في HireReady'}]}},
  {query:'هو ده؟ this track',options:{conversation_context:[{role:'user',content:'news'},{role:'user',content:'I020'}]}},
  {query:'ما مدتها',options:{conversation_context:[{role:'user',content:'التدريب الصيفي'}]}},
  {query:'what about its hours?',options:{enable_rewriting:false,conversation_context:[{content:'I017 HireReady'}]}},
  {query:'شروط HireReady القاهرة',options:{explicit_filters:{initiative_id:'nti-summer-training',language:'ar',student_year:'5',soft_preferences:{locations:['Giza'],quality:1}}}},
  {query:'شروط HireReady القاهرة',options:{enable_auto_filters:false,enable_expansion:false,explicit_filters:{track_code:'I017'}}},
  {query:'تقديم شروط التسجيل اسجل',processor:{max_expansion_terms:4}},
  {query:'CAPS hi test',options:{explicit_filters:{track_code:'',filtered_unknown:'skip',soft_preferences:{query_language:'override'}}}},
  {query:'custom custom term',processor:{expansion_lexicon:{custom:['mapped','MAPPED','new'], 'custom term':['phrase']}}},
  {query:'train named TR101 D001',processor:{known_track_codes:['D004'],initiative_aliases:{'train named':['custom','Display']}}},
];

const oracle = spawnSync(process.env.PYTHON ?? 'python3',
  [fileURLToPath(new URL('query-oracle.py',import.meta.url)), ...(process.env.TEAM_REFERENCE ? [process.env.TEAM_REFERENCE] : [])],
  {encoding:'utf8', input:JSON.stringify(cases),maxBuffer:1024*1024});
if (oracle.error || oracle.status !== 0) throw new Error('Python query oracle failed: '+(oracle.error ?? oracle.stderr));
const expected = JSON.parse(oracle.stdout);
for (const [i,c] of cases.entries()) test(`query oracle #${i+1}: ${JSON.stringify(c.query)}`, () => {
  const processed = new QueryProcessor(c.processor).process(c.query,c.options);
  const actual = {processed, hard_filters:hardFilters(processed.filters)};
  if (typeof c.query === 'string') Object.assign(actual,{
    normalized:normalizeQuery(c.query),
    lexical_normalized:normalizeArabicForLexical(c.query),
    tokenized:tokenizeForLexical(c.query),
    language:detectLanguage(c.query)
  });
  assert.deepEqual(actual,expected[i]);
});
