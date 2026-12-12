// Verbatim tables and regular expressions from the pinned Python query processor.
// Case-fold delta: Python Unicode casefold versus per-codepoint lowercasing.
export const data = {
  "_ARABIC_TOKEN_RE": "[\\u0621-\\u064A\\u066E-\\u06D3\\u06FA-\\u06FF]+",
  "_LATIN_TOKEN_RE": "[A-Za-z][A-Za-z0-9._+-]*",
  "_URL_RE": "https?://[^\\s<>\\]\\)]+",
  "_EMAIL_RE": "\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b",
  "_TRACK_CODE_RE": "\\b([DEINSW]\\d{3})\\b",
  "_PROTECTED_TOKEN_RE": "https?://[^\\s<>\\]\\)]+|\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b|\\b[DEINSW]\\d{3}\\b|\\b[A-Za-z]+[-./][A-Za-z0-9.-]+\\b",
  "KNOWN_TRACK_CODES": [
    "D001",
    "D004",
    "E005",
    "E009",
    "I005",
    "I009",
    "I010",
    "I011",
    "I016",
    "I017",
    "I019",
    "I020",
    "I021",
    "I024",
    "N002",
    "N004",
    "N006",
    "S006",
    "S009",
    "S012",
    "S013",
    "S014",
    "S015",
    "W003",
    "W004",
    "W005"
  ],
  "PRESERVED_ACRONYMS": [
    "AI",
    "AIOPS",
    "API",
    "AWS",
    "BGE-M3",
    "CCIE",
    "CCNA",
    "CV",
    "DATAOPS",
    "DEVOPS",
    "DEVSECOPS",
    "DEY",
    "ERP",
    "ETA",
    "GCP",
    "GPA",
    "GRC",
    "ICT",
    "ID",
    "IOT",
    "ISDT",
    "IT",
    "LLM",
    "MCIT",
    "ML",
    "NLP",
    "NOC",
    "NTI",
    "PCB",
    "PDF",
    "PYTHON",
    "RAG",
    "SAP",
    "SOA",
    "SOC",
    "SQL",
    "UI",
    "UX",
    "VOIP"
  ],
  "_EGYPTIAN_MARKERS": [
    "أأجل",
    "أبدل",
    "أجيب",
    "أروح",
    "أسلم",
    "أسيب",
    "أصلح",
    "أعتذر",
    "أغير",
    "أقدر",
    "أكتر",
    "ألاقي",
    "أولى",
    "إحنا",
    "إزاي",
    "إمتى",
    "إنترفيو",
    "إيه",
    "اأجل",
    "ابدل",
    "اتقبلت",
    "اتنين",
    "اجيب",
    "احنا",
    "اروح",
    "ازاي",
    "اسلم",
    "اسيب",
    "اصلح",
    "اعتذر",
    "اغير",
    "اقدر",
    "اكتر",
    "الاقي",
    "اللي",
    "امتى",
    "انترفيو",
    "اولى",
    "ايه",
    "باسورد",
    "بتاخد",
    "بتاع",
    "بتاعة",
    "بتديني",
    "بتشمل",
    "بتوع",
    "برضو",
    "بس",
    "بيا",
    "بيبلغوني",
    "بيشرح",
    "بيعلنوا",
    "بيقول",
    "تالتة",
    "تانية",
    "تراك",
    "تراكات",
    "تلات",
    "دلوقتي",
    "ده",
    "دول",
    "دي",
    "رابعة",
    "طب",
    "طيب",
    "عايز",
    "عايزة",
    "عشان",
    "علشان",
    "عندي",
    "غلط",
    "فين",
    "كام",
    "كده",
    "لابتوب",
    "لازم",
    "ليه",
    "مافيش",
    "محتاج",
    "مش",
    "معايا",
    "مفيش",
    "مواعيد",
    "ميعاد",
    "مين",
    "هاخد",
    "هتعلم",
    "هتفتح",
    "هعرف",
    "ينفع"
  ],
  "INITIATIVE_ALIASES": {
    "hireready": [
      "dey-hireready",
      "HireReady"
    ],
    "hire ready": [
      "dey-hireready",
      "HireReady"
    ],
    "هاير ريدي": [
      "dey-hireready",
      "HireReady"
    ],
    "career launch": [
      "dey-career-launch",
      "Career Launch"
    ],
    "كارير لانش": [
      "dey-career-launch",
      "Career Launch"
    ],
    "evening upskilling": [
      "dey-upskilling-evening",
      "Evening Upskilling"
    ],
    "upskilling programs": [
      "dey-upskilling-evening",
      "Evening Upskilling"
    ],
    "التدريب المسائي": [
      "dey-upskilling-evening",
      "Evening Upskilling"
    ],
    "البرنامج المسائي": [
      "dey-upskilling-evening",
      "Evening Upskilling"
    ],
    "النسخة المسائية": [
      "dey-upskilling-evening",
      "Evening Upskilling"
    ],
    "creativa": [
      "dey-creativa",
      "Creativa"
    ],
    "كريتيفا": [
      "dey-creativa",
      "Creativa"
    ],
    "huawei eta": [
      "nti-huawei-eta",
      "Huawei ETA"
    ],
    "هواوي": [
      "nti-huawei-eta",
      "Huawei ETA"
    ],
    "egyptian talents academy": [
      "nti-huawei-eta",
      "Huawei ETA"
    ],
    "summer training": [
      "nti-summer-training",
      "Summer Training"
    ],
    "التدريب الصيفي": [
      "nti-summer-training",
      "Summer Training"
    ],
    "progig": [
      "nti-progig",
      "ProGIG"
    ],
    "الحاسب المحمول": [
      "nti-progig",
      "ProGIG"
    ],
    "الحاسب الالي المحمول": [
      "nti-progig",
      "ProGIG"
    ],
    "wazeefa-tech": [
      "wazeefa-tech",
      "Wazeefa-Tech"
    ],
    "wazeefa tech": [
      "wazeefa-tech",
      "Wazeefa-Tech"
    ],
    "وظيفة تك": [
      "wazeefa-tech",
      "Wazeefa-Tech"
    ],
    "postgraduate diploma": [
      "nti-postgraduate-diploma",
      "Postgraduate Diploma"
    ],
    "الدبلومة": [
      "nti-postgraduate-diploma",
      "Postgraduate Diploma"
    ],
    "ccie mobile lab": [
      "nti-ccie-mobile-lab",
      "CCIE Mobile Lab"
    ],
    "mobile lab": [
      "nti-ccie-mobile-lab",
      "CCIE Mobile Lab"
    ],
    "nti erp courses": [
      "nti-erp-courses",
      "NTI ERP Courses"
    ]
  },
  "DEFAULT_EXPANSION_LEXICON": {
    "التقديم": [
      "apply",
      "application",
      "registration",
      "eligible"
    ],
    "تقديم": [
      "apply",
      "application",
      "registration"
    ],
    "اقدم": [
      "apply",
      "eligible",
      "registration"
    ],
    "ينفع اقدم": [
      "eligible",
      "apply"
    ],
    "مؤهل": [
      "eligible",
      "eligibility",
      "qualification"
    ],
    "التسجيل": [
      "registration",
      "register",
      "enrollment"
    ],
    "تسجيل": [
      "registration",
      "register",
      "enrollment"
    ],
    "اسجل": [
      "register",
      "enrollment"
    ],
    "سجل": [
      "register",
      "enrollment"
    ],
    "شروط": [
      "eligibility",
      "requirements",
      "conditions",
      "prerequisites"
    ],
    "الشروط": [
      "eligibility",
      "requirements",
      "conditions"
    ],
    "متطلبات": [
      "requirements",
      "prerequisites"
    ],
    "الخريجين": [
      "graduates",
      "alumni"
    ],
    "للخريجين": [
      "graduates",
      "alumni"
    ],
    "خريجين": [
      "graduates"
    ],
    "خريج": [
      "graduate",
      "graduates"
    ],
    "التخرج": [
      "graduation",
      "certificate"
    ],
    "طالب": [
      "student",
      "students"
    ],
    "طلاب": [
      "students"
    ],
    "للطلاب": [
      "students"
    ],
    "طلبة": [
      "students"
    ],
    "للطلبة": [
      "students"
    ],
    "موظف": [
      "employed",
      "employees",
      "working"
    ],
    "للموظفين": [
      "employees",
      "employed"
    ],
    "بشتغل": [
      "employed",
      "working",
      "employees"
    ],
    "شغال": [
      "employed",
      "working"
    ],
    "منحة": [
      "scholarship",
      "initiative"
    ],
    "المنحة": [
      "scholarship",
      "initiative"
    ],
    "التخصص": [
      "track",
      "specialization"
    ],
    "تخصص": [
      "track",
      "specialization"
    ],
    "تراك": [
      "track",
      "course"
    ],
    "مسار": [
      "track",
      "path"
    ],
    "المسار": [
      "track",
      "path"
    ],
    "مدة": [
      "duration",
      "months",
      "hours",
      "days"
    ],
    "مدتها": [
      "duration",
      "months",
      "hours"
    ],
    "مدته": [
      "duration",
      "months",
      "hours"
    ],
    "ساعة": [
      "hours"
    ],
    "ساعات": [
      "hours"
    ],
    "يوم": [
      "days"
    ],
    "شهر": [
      "months"
    ],
    "شهور": [
      "months"
    ],
    "حضور": [
      "attendance",
      "premises",
      "onsite"
    ],
    "احضر": [
      "attendance",
      "premises",
      "onsite"
    ],
    "حضوري": [
      "attendance",
      "onsite",
      "premises"
    ],
    "اونلاين": [
      "online",
      "remote",
      "attendance"
    ],
    "المقر": [
      "premises",
      "locations",
      "campus"
    ],
    "عملي": [
      "practical",
      "hands-on"
    ],
    "تطبيق": [
      "practical",
      "hands-on"
    ],
    "نظري": [
      "theoretical"
    ],
    "مكافاة": [
      "allowance",
      "monthly"
    ],
    "شهادة": [
      "certificate",
      "certificates"
    ],
    "شهادات": [
      "certificates",
      "certificate"
    ],
    "تقدير": [
      "GPA",
      "grade"
    ],
    "مقابلة": [
      "interview",
      "acceptance"
    ],
    "انترفيو": [
      "interview",
      "acceptance"
    ],
    "نتيجة": [
      "results",
      "announced"
    ],
    "اتقبلت": [
      "accepted",
      "acceptance"
    ],
    "مقبول": [
      "accepted",
      "acceptance"
    ],
    "قبول": [
      "acceptance",
      "admission"
    ],
    "انسحب": [
      "withdraw",
      "withdrawal"
    ],
    "انسحاب": [
      "withdraw",
      "withdrawal"
    ],
    "اعتذر": [
      "withdraw",
      "deferral"
    ],
    "تاجيل": [
      "defer",
      "deferral"
    ],
    "ااجل": [
      "defer",
      "deferral"
    ],
    "اعدل": [
      "correction",
      "modify",
      "email"
    ],
    "اصلح": [
      "correction",
      "modify",
      "email"
    ],
    "غلط": [
      "incorrect",
      "wrong",
      "email"
    ],
    "بيانات": [
      "data",
      "information"
    ],
    "رغباتي": [
      "preferences"
    ],
    "اولوياتي": [
      "preferences"
    ],
    "ترتيب": [
      "order",
      "sequence",
      "preferences"
    ],
    "كمبيوتر": [
      "computer",
      "laptop"
    ],
    "لابتوب": [
      "laptop",
      "computer"
    ],
    "جهاز": [
      "computer",
      "laptop"
    ],
    "غير مصري": [
      "Egyptians",
      "nationality"
    ],
    "مصري": [
      "Egyptians",
      "nationality"
    ],
    "جنسيات": [
      "nationality",
      "Egyptians"
    ],
    "محتوى": [
      "content",
      "curriculum"
    ],
    "التواصل": [
      "contact",
      "email",
      "locations"
    ],
    "معاد": [
      "date",
      "schedule",
      "time"
    ],
    "ميعاد": [
      "date",
      "deadline",
      "time"
    ],
    "اخر ميعاد": [
      "deadline",
      "closing"
    ],
    "باسورد": [
      "password",
      "account"
    ],
    "حساب": [
      "account",
      "profile"
    ],
    "وحدة": [
      "unit",
      "training"
    ],
    "وحدات": [
      "units",
      "training"
    ],
    "امتحان": [
      "test",
      "exam",
      "admission"
    ],
    "تاهيل": [
      "career",
      "development",
      "soft"
    ],
    "التقنية": [
      "technical"
    ],
    "تقني": [
      "technical"
    ],
    "المعهد القومي للاتصالات": [
      "NTI",
      "National",
      "Telecommunication",
      "Institute"
    ],
    "المعهد": [
      "institute",
      "NTI"
    ],
    "مفتوح": [
      "open",
      "closed",
      "registration"
    ],
    "الدبلومة": [
      "postgraduate",
      "diploma"
    ],
    "موقع": [
      "website",
      "url",
      "page"
    ],
    "صفحة": [
      "page",
      "url"
    ],
    "لينك": [
      "url",
      "link"
    ],
    "الصيفي": [
      "summer",
      "training",
      "internship"
    ],
    "المسائي": [
      "evening",
      "upskilling"
    ],
    "المسائية": [
      "evening",
      "upskilling"
    ],
    "laptop financing": [
      "تمويل",
      "حاسب",
      "محمول"
    ],
    "wazeefa": [
      "وظيفة",
      "تك"
    ],
    "progig": [
      "تمويل",
      "حاسب",
      "محمول"
    ]
  },
  "_KNOWN_LOCATIONS": {
    "القاهرة": "Cairo",
    "cairo": "Cairo",
    "الجيزة": "Giza",
    "giza": "Giza",
    "الاسكندرية": "Alexandria",
    "alexandria": "Alexandria",
    "القرية الذكية": "Smart Village",
    "smart village": "Smart Village",
    "مدينة نصر": "Nasr City",
    "nasr city": "Nasr City",
    "العاصمة الادارية": "New Capital",
    "new capital": "New Capital"
  },
  "_FOLLOWUP_PREFIX_RE": "^(?:طب|طيب|وبالنسبة|امال|أمال|و\\s*(?:كم|كام|ايه|امتى|فين|مين|هل|الشروط|المواعيد|التفاصيل|الساعات)|what about|how about|and)\\b",
  "_DEICTIC_REF_RE": "(?:البرنامج ده|المنحة دي|التراك ده|المبادرة دي|المسار ده|الدورة دي|\\b(?:بتاعه|بتاعته|بتاعها|بتاعتها|شروطه|شروطها|مدته|مدتها|تفاصيله|تفاصيلها|مواعيده|مواعيدها)\\b|\\bthis program\\b|\\bthis track\\b|\\bthis scholarship\\b|\\bthis initiative\\b|\\bit\\b)",
  "_ACCOUNT_HELP_RE": "(?:انشاء حساب|حساب مستخدم|صفحه التاكيد|رفع المستندات|تسجيل الدخول|خطوات التسجيل|\\buser profile\\b|\\bcreate account\\b|\\bconfirmation page\\b|\\bdocument upload\\b|\\bsign in\\b|\\badd course\\b)",
  "CASE_FOLD": {
    "µ": "μ",
    "ß": "ss",
    "ŉ": "ʼn",
    "ſ": "s",
    "ǰ": "ǰ",
    "ͅ": "ι",
    "ΐ": "ΐ",
    "ΰ": "ΰ",
    "ς": "σ",
    "ϐ": "β",
    "ϑ": "θ",
    "ϕ": "φ",
    "ϖ": "π",
    "ϰ": "κ",
    "ϱ": "ρ",
    "ϵ": "ε",
    "և": "եւ",
    "Ꭰ": "Ꭰ",
    "Ꭱ": "Ꭱ",
    "Ꭲ": "Ꭲ",
    "Ꭳ": "Ꭳ",
    "Ꭴ": "Ꭴ",
    "Ꭵ": "Ꭵ",
    "Ꭶ": "Ꭶ",
    "Ꭷ": "Ꭷ",
    "Ꭸ": "Ꭸ",
    "Ꭹ": "Ꭹ",
    "Ꭺ": "Ꭺ",
    "Ꭻ": "Ꭻ",
    "Ꭼ": "Ꭼ",
    "Ꭽ": "Ꭽ",
    "Ꭾ": "Ꭾ",
    "Ꭿ": "Ꭿ",
    "Ꮀ": "Ꮀ",
    "Ꮁ": "Ꮁ",
    "Ꮂ": "Ꮂ",
    "Ꮃ": "Ꮃ",
    "Ꮄ": "Ꮄ",
    "Ꮅ": "Ꮅ",
    "Ꮆ": "Ꮆ",
    "Ꮇ": "Ꮇ",
    "Ꮈ": "Ꮈ",
    "Ꮉ": "Ꮉ",
    "Ꮊ": "Ꮊ",
    "Ꮋ": "Ꮋ",
    "Ꮌ": "Ꮌ",
    "Ꮍ": "Ꮍ",
    "Ꮎ": "Ꮎ",
    "Ꮏ": "Ꮏ",
    "Ꮐ": "Ꮐ",
    "Ꮑ": "Ꮑ",
    "Ꮒ": "Ꮒ",
    "Ꮓ": "Ꮓ",
    "Ꮔ": "Ꮔ",
    "Ꮕ": "Ꮕ",
    "Ꮖ": "Ꮖ",
    "Ꮗ": "Ꮗ",
    "Ꮘ": "Ꮘ",
    "Ꮙ": "Ꮙ",
    "Ꮚ": "Ꮚ",
    "Ꮛ": "Ꮛ",
    "Ꮜ": "Ꮜ",
    "Ꮝ": "Ꮝ",
    "Ꮞ": "Ꮞ",
    "Ꮟ": "Ꮟ",
    "Ꮠ": "Ꮠ",
    "Ꮡ": "Ꮡ",
    "Ꮢ": "Ꮢ",
    "Ꮣ": "Ꮣ",
    "Ꮤ": "Ꮤ",
    "Ꮥ": "Ꮥ",
    "Ꮦ": "Ꮦ",
    "Ꮧ": "Ꮧ",
    "Ꮨ": "Ꮨ",
    "Ꮩ": "Ꮩ",
    "Ꮪ": "Ꮪ",
    "Ꮫ": "Ꮫ",
    "Ꮬ": "Ꮬ",
    "Ꮭ": "Ꮭ",
    "Ꮮ": "Ꮮ",
    "Ꮯ": "Ꮯ",
    "Ꮰ": "Ꮰ",
    "Ꮱ": "Ꮱ",
    "Ꮲ": "Ꮲ",
    "Ꮳ": "Ꮳ",
    "Ꮴ": "Ꮴ",
    "Ꮵ": "Ꮵ",
    "Ꮶ": "Ꮶ",
    "Ꮷ": "Ꮷ",
    "Ꮸ": "Ꮸ",
    "Ꮹ": "Ꮹ",
    "Ꮺ": "Ꮺ",
    "Ꮻ": "Ꮻ",
    "Ꮼ": "Ꮼ",
    "Ꮽ": "Ꮽ",
    "Ꮾ": "Ꮾ",
    "Ꮿ": "Ꮿ",
    "Ᏸ": "Ᏸ",
    "Ᏹ": "Ᏹ",
    "Ᏺ": "Ᏺ",
    "Ᏻ": "Ᏻ",
    "Ᏼ": "Ᏼ",
    "Ᏽ": "Ᏽ",
    "ᏸ": "Ᏸ",
    "ᏹ": "Ᏹ",
    "ᏺ": "Ᏺ",
    "ᏻ": "Ᏻ",
    "ᏼ": "Ᏼ",
    "ᏽ": "Ᏽ",
    "ᲀ": "в",
    "ᲁ": "д",
    "ᲂ": "о",
    "ᲃ": "с",
    "ᲄ": "т",
    "ᲅ": "т",
    "ᲆ": "ъ",
    "ᲇ": "ѣ",
    "ᲈ": "ꙋ",
    "ẖ": "ẖ",
    "ẗ": "ẗ",
    "ẘ": "ẘ",
    "ẙ": "ẙ",
    "ẚ": "aʾ",
    "ẛ": "ṡ",
    "ẞ": "ss",
    "ὐ": "ὐ",
    "ὒ": "ὒ",
    "ὔ": "ὔ",
    "ὖ": "ὖ",
    "ᾀ": "ἀι",
    "ᾁ": "ἁι",
    "ᾂ": "ἂι",
    "ᾃ": "ἃι",
    "ᾄ": "ἄι",
    "ᾅ": "ἅι",
    "ᾆ": "ἆι",
    "ᾇ": "ἇι",
    "ᾈ": "ἀι",
    "ᾉ": "ἁι",
    "ᾊ": "ἂι",
    "ᾋ": "ἃι",
    "ᾌ": "ἄι",
    "ᾍ": "ἅι",
    "ᾎ": "ἆι",
    "ᾏ": "ἇι",
    "ᾐ": "ἠι",
    "ᾑ": "ἡι",
    "ᾒ": "ἢι",
    "ᾓ": "ἣι",
    "ᾔ": "ἤι",
    "ᾕ": "ἥι",
    "ᾖ": "ἦι",
    "ᾗ": "ἧι",
    "ᾘ": "ἠι",
    "ᾙ": "ἡι",
    "ᾚ": "ἢι",
    "ᾛ": "ἣι",
    "ᾜ": "ἤι",
    "ᾝ": "ἥι",
    "ᾞ": "ἦι",
    "ᾟ": "ἧι",
    "ᾠ": "ὠι",
    "ᾡ": "ὡι",
    "ᾢ": "ὢι",
    "ᾣ": "ὣι",
    "ᾤ": "ὤι",
    "ᾥ": "ὥι",
    "ᾦ": "ὦι",
    "ᾧ": "ὧι",
    "ᾨ": "ὠι",
    "ᾩ": "ὡι",
    "ᾪ": "ὢι",
    "ᾫ": "ὣι",
    "ᾬ": "ὤι",
    "ᾭ": "ὥι",
    "ᾮ": "ὦι",
    "ᾯ": "ὧι",
    "ᾲ": "ὰι",
    "ᾳ": "αι",
    "ᾴ": "άι",
    "ᾶ": "ᾶ",
    "ᾷ": "ᾶι",
    "ᾼ": "αι",
    "ι": "ι",
    "ῂ": "ὴι",
    "ῃ": "ηι",
    "ῄ": "ήι",
    "ῆ": "ῆ",
    "ῇ": "ῆι",
    "ῌ": "ηι",
    "ῒ": "ῒ",
    "ΐ": "ΐ",
    "ῖ": "ῖ",
    "ῗ": "ῗ",
    "ῢ": "ῢ",
    "ΰ": "ΰ",
    "ῤ": "ῤ",
    "ῦ": "ῦ",
    "ῧ": "ῧ",
    "ῲ": "ὼι",
    "ῳ": "ωι",
    "ῴ": "ώι",
    "ῶ": "ῶ",
    "ῷ": "ῶι",
    "ῼ": "ωι",
    "ꭰ": "Ꭰ",
    "ꭱ": "Ꭱ",
    "ꭲ": "Ꭲ",
    "ꭳ": "Ꭳ",
    "ꭴ": "Ꭴ",
    "ꭵ": "Ꭵ",
    "ꭶ": "Ꭶ",
    "ꭷ": "Ꭷ",
    "ꭸ": "Ꭸ",
    "ꭹ": "Ꭹ",
    "ꭺ": "Ꭺ",
    "ꭻ": "Ꭻ",
    "ꭼ": "Ꭼ",
    "ꭽ": "Ꭽ",
    "ꭾ": "Ꭾ",
    "ꭿ": "Ꭿ",
    "ꮀ": "Ꮀ",
    "ꮁ": "Ꮁ",
    "ꮂ": "Ꮂ",
    "ꮃ": "Ꮃ",
    "ꮄ": "Ꮄ",
    "ꮅ": "Ꮅ",
    "ꮆ": "Ꮆ",
    "ꮇ": "Ꮇ",
    "ꮈ": "Ꮈ",
    "ꮉ": "Ꮉ",
    "ꮊ": "Ꮊ",
    "ꮋ": "Ꮋ",
    "ꮌ": "Ꮌ",
    "ꮍ": "Ꮍ",
    "ꮎ": "Ꮎ",
    "ꮏ": "Ꮏ",
    "ꮐ": "Ꮐ",
    "ꮑ": "Ꮑ",
    "ꮒ": "Ꮒ",
    "ꮓ": "Ꮓ",
    "ꮔ": "Ꮔ",
    "ꮕ": "Ꮕ",
    "ꮖ": "Ꮖ",
    "ꮗ": "Ꮗ",
    "ꮘ": "Ꮘ",
    "ꮙ": "Ꮙ",
    "ꮚ": "Ꮚ",
    "ꮛ": "Ꮛ",
    "ꮜ": "Ꮜ",
    "ꮝ": "Ꮝ",
    "ꮞ": "Ꮞ",
    "ꮟ": "Ꮟ",
    "ꮠ": "Ꮠ",
    "ꮡ": "Ꮡ",
    "ꮢ": "Ꮢ",
    "ꮣ": "Ꮣ",
    "ꮤ": "Ꮤ",
    "ꮥ": "Ꮥ",
    "ꮦ": "Ꮦ",
    "ꮧ": "Ꮧ",
    "ꮨ": "Ꮨ",
    "ꮩ": "Ꮩ",
    "ꮪ": "Ꮪ",
    "ꮫ": "Ꮫ",
    "ꮬ": "Ꮬ",
    "ꮭ": "Ꮭ",
    "ꮮ": "Ꮮ",
    "ꮯ": "Ꮯ",
    "ꮰ": "Ꮰ",
    "ꮱ": "Ꮱ",
    "ꮲ": "Ꮲ",
    "ꮳ": "Ꮳ",
    "ꮴ": "Ꮴ",
    "ꮵ": "Ꮵ",
    "ꮶ": "Ꮶ",
    "ꮷ": "Ꮷ",
    "ꮸ": "Ꮸ",
    "ꮹ": "Ꮹ",
    "ꮺ": "Ꮺ",
    "ꮻ": "Ꮻ",
    "ꮼ": "Ꮼ",
    "ꮽ": "Ꮽ",
    "ꮾ": "Ꮾ",
    "ꮿ": "Ꮿ",
    "ﬀ": "ff",
    "ﬁ": "fi",
    "ﬂ": "fl",
    "ﬃ": "ffi",
    "ﬄ": "ffl",
    "ﬅ": "st",
    "ﬆ": "st",
    "ﬓ": "մն",
    "ﬔ": "մե",
    "ﬕ": "մի",
    "ﬖ": "վն",
    "ﬗ": "մխ"
  }
};
