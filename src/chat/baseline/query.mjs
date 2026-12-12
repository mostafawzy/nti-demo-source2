// Behavior port of backend/app/retrieval/query_processor.py at the pinned team commit.
import {data} from './query-data.mjs';

const WORD = '[\\p{L}\\p{N}_]';
const SPACE = '[\\p{White_Space}\\u001c-\\u001f]';
const CODE_SPLIT = /([\u0621-\u064a\u066e-\u06d3])([a-z0-9])/gu;
const CODE_SPLIT_REV = /([a-z0-9])([\u0621-\u064a\u066e-\u06d3])/gu;
const marks = /[\u064b-\u065f\u0670]/gu;
const tatweel = /\u0640/gu;
const alef = /[أإآٱ]/gu;
const pySpace = /[\p{White_Space}\u001c-\u001f]+/gu;
const pyTrim = text => text.replace(/^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu, '');
export const casefold = text => Array.from(text, ch => Object.hasOwn(data.CASE_FOLD, ch) ? data.CASE_FOLD[ch] : ch.toLowerCase()).join('');
function pyRe(source, flags = '') {
  return new RegExp(source.replace(/\\b/g, `(?:(?<!${WORD})(?=${WORD})|(?<=${WORD})(?!${WORD}))`)
    .replace(/\\d/g, '[\\p{Nd}]')
    .replace(/\\s/g, (m, offset) => source[offset - 2] === '[' && source[offset - 1] === '^' ? SPACE.slice(1,-1) : SPACE), flags + 'u');
}

const protectedRe = pyRe(data._PROTECTED_TOKEN_RE, 'gi');
const trackRe = pyRe(data._TRACK_CODE_RE, 'gi');
const fullTrackRe = pyRe('^(?:' + data._TRACK_CODE_RE + ')$', 'i');
const urlRe = pyRe(data._URL_RE, 'gi');
const emailRe = pyRe(data._EMAIL_RE, 'g');
const accountHelp = pyRe(data._ACCOUNT_HELP_RE, 'i');
const followUp = pyRe(data._FOLLOWUP_PREFIX_RE, 'i');
const deictic = pyRe(data._DEICTIC_REF_RE, 'i');
const arTokens = pyRe(data._ARABIC_TOKEN_RE, 'g');
const enTokens = pyRe(data._LATIN_TOKEN_RE, 'g');
const egyptian = new Set(data._EGYPTIAN_MARKERS);
const acronym = new Set(data.PRESERVED_ACRONYMS);

const HARD_FIELDS = ['language','initiative_id','record_type','section_type','category_id','track_code','audience','student_year','years_since_graduation'];
const present = x => x != null && x !== '';
export const hardFilters = filters => Object.fromEntries(HARD_FIELDS.filter(k => present(filters?.[k])).map(k => [k, filters[k]]));

function asInteger(value) {
  if (typeof value === 'boolean') return Number(value);
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^[+-]?\d+(?:\.0+)?$/u.test(pyTrim(value)) ? Number(value) : NaN;
  if (!Number.isInteger(n)) throw new TypeError('Expected integer query filter');
  return n;
}
function mergeFilters(automatic = {}, explicit = null) {
  const result = Object.fromEntries(HARD_FIELDS.map(k => [k, automatic[k] ?? null]));
  const soft = {...automatic.soft_preferences};
  if (explicit?.soft_preferences && typeof explicit.soft_preferences === 'object' && !Array.isArray(explicit.soft_preferences)) Object.assign(soft, explicit.soft_preferences);
  for (const k of HARD_FIELDS) {
    if (!present(explicit?.[k])) continue;
    const value = explicit[k];
    if (k === 'student_year' || k === 'years_since_graduation') result[k] = asInteger(value);
    else {
      if (typeof value !== 'string' || (k === 'audience' && !['graduates','students','employees'].includes(value))) throw new TypeError('Invalid query filter: ' + k);
      result[k] = value;
    }
  }
  return {...result, soft_preferences: soft};
}

const translateDigits = text => text.replace(/[٠-٩]/gu, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
export function normalizeArabicForLexical(text) {
  return translateDigits(text.normalize('NFKC').replace(marks, '').replace(tatweel, '').replace(alef, 'ا').replace(/ى/gu,'ي').replace(/ة/gu,'ه'));
}

export function tokenizeForLexical(text) {
  if (!text || !pyTrim(text)) return [];
  const extra = [...text.matchAll(protectedRe)].map(m => casefold(m[0])).filter(s => /[-./@]/u.test(s));
  const cleaned = casefold(normalizeArabicForLexical(text)).replace(CODE_SPLIT,'$1 $2').replace(CODE_SPLIT_REV,'$1 $2');
  return [...(cleaned.match(/[\p{L}\p{N}_]+/gu) ?? []), ...extra];
}

export function detectLanguage(text) {
  if (!text || !pyTrim(text)) return ['unknown','unknown'];
  const stripped = text.replace(urlRe,' ').replace(emailRe,' ');
  const ar = stripped.match(arTokens) ?? [];
  const en = stripped.match(enTokens) ?? [];
  if (!ar.length) return en.length ? ['en','none'] : ['unknown','unknown'];
  const norm = ar.map(t => t.replace(tatweel,'').replace(marks,'').replace(alef,'ا'));
  const joined = norm.join(' ');
  const dialect = norm.some(t => egyptian.has(t)) || ['قد ايه','اعمل ايه','من غير','قبل كده','على كده'].some(s => joined.includes(s)) ? 'ar-EG' : 'ar-MSA';
  return [en.length ? 'mixed' : 'ar', dialect];
}

export function normalizeQuery(text) {
  if (!text) return '';
  const protectedTokens = [];
  let masked = text.replace(protectedRe, tok => ` __PROT_${protectedTokens.push(tok)-1}__ `)
    .normalize('NFKC').replace(marks,'').replace(tatweel,'').replace(alef,'ا')
    .replace(/([?!؟])\1+/gu,'$1').replace(/\.{3,}/gu,'...');
  const latinWords = masked.match(/[A-Za-z]+/gu) ?? [];
  if (latinWords.length > 1 && latinWords.every(w => w === w.toUpperCase())) {
    masked = masked.replace(pyRe(String.raw`\b[A-Za-z]{2,}\b`, 'g'), w => acronym.has(w.toUpperCase()) ? w : w.toLowerCase());
  }
  for (const [idx, tok] of protectedTokens.entries()) masked = masked.replaceAll(`__PROT_${idx}__`, () => fullTrackRe.test(tok) ? tok.toUpperCase() : tok);
  return pyTrim(masked.replace(pySpace,' '));
}

const comparison = pyRe(String.raw`(?:مقارنه|قارن|الفرق بين|\bcompare\b|\bcomparison\b|\bvs\.?\b|\bversus\b)`);
const audiencePrefix = String.raw`(?:برامج|منح|منحه|مسارات|تراكات|كورسات|تدريب|programs?|tracks?|courses?|scholarships?)\s+(?:ل|لل)?`;
const audiences = [
  ['graduates', pyRe(audiencePrefix + String.raw`(?:خريجين|graduates)\b|\bfor\s+(?:fresh\s+)?graduates\b`)],
  ['students', pyRe(audiencePrefix + String.raw`(?:طلاب|طلبه|students)\b|\bfor\s+(?:university\s+)?students\b`)],
  ['employees', pyRe(audiencePrefix + String.raw`(?:موظفين|employees)\b|\bfor\s+employees\b`)]
];
const softAudiences = [
  ['خريجين','graduates'],['خريج','graduates'],['graduates','graduates'],
  ['طلاب','students'],['طالب','students'],['students','students'],
  ['موظف','employees'],['موظفين','employees'],['employees','employees']
].map(([kw,a]) => [pyRe(`\\b${kw}\\b`),a]);
const yearPatterns = [String.raw`(?:سنه|الفرقه|السنه)\s*(?:رقم\s*)?([1-5])\b`,String.raw`\byear\s*([1-5])\b`,String.raw`\b([1-5])(?:st|nd|rd|th)\s+year\b`].map(s=>pyRe(s));
const ordPattern = pyRe(String.raw`(?:سنه|الفرقه)\s+(اولي|تانيه|ثانيه|تالته|ثالثه|رابعه|خامسه)\b`);
const ordinals = {اولي:1, تانيه:2, ثانيه:2, تالته:3, ثالثه:3, رابعه:4, خامسه:5};
const gradPatterns = [String.raw`(?:متخرج|اتخرجت|تخرجت)\s+(?:من|بقالي|منذ)?\s*(\d{1,2})\s*(?:سنين|سنه|اعوام|عام)`,String.raw`\bgraduated\s+(\d{1,2})\s+years?\s+ago\b`].map(s=>pyRe(s));
function pythonDigits(s) {
  return Number(Array.from(s, c => {
    const i = c.codePointAt(0);
    let first = i;
    while (first > 0 && /\p{Nd}/u.test(String.fromCodePoint(first-1))) first--;
    return (i-first)%10;
  }).join(''));
}
const firstMatch = (patterns, s) => patterns.reduce((hit,re) => hit ?? re.exec(s),null);
const addUnique = (array,item) => {if (!array.includes(item)) array.push(item);};
const cpLength = s => Array.from(s).length;
const pythonString = v => v == null ? '' : v === true ? 'True' : v === false ? 'False' : String(v);

export class QueryProcessor {
  constructor(options = {}) {
    this.expansionLexicon = options.expansion_lexicon ?? data.DEFAULT_EXPANSION_LEXICON;
    this.initiativeAliases = options.initiative_aliases ?? data.INITIATIVE_ALIASES;
    this.knownTrackCodes = new Set(options.known_track_codes ?? data.KNOWN_TRACK_CODES);
    this.enableExpansion = options.enable_expansion ?? true;
    this.enableRewriting = options.enable_rewriting ?? true;
    this.enableAutoFilters = options.enable_auto_filters ?? true;
    this.maxExpansionTerms = options.max_expansion_terms ?? 14;
    this.llmRewriter = options.llm_rewriter ?? null;
  }

  process(query, options = {}) {
    const raw = pythonString(query);
    const explicit = options.explicit_filters;
    if (!pyTrim(raw)) return {
      original_query:raw, normalized_query:'', rewritten_query:null, effective_query:'', dense_query:'', sparse_query:'',
      retrieval_queries:[], language:'unknown', dialect:'unknown', expanded_terms:[], filters:mergeFilters({},explicit),
      is_empty:true, needs_clarification:false, rewrite_applied:false, warnings:['empty_query']
    };
    const [language,dialect] = detectLanguage(raw);
    const normalized = normalizeQuery(raw);
    const rewrite = (options.enable_rewriting ?? this.enableRewriting)
      ? this.maybeRewrite(normalized,options.conversation_context) : [null,false,false,[]];
    const [rewritten,rewriteApplied,clarification,warnings] = rewrite;
    const effective = (rewriteApplied && rewritten) || normalized;
    const filters = (options.enable_auto_filters ?? this.enableAutoFilters)
      ? this.extractMetadataFilters(effective,language) : {soft_preferences:{query_language:language}};
    const expanded = (options.enable_expansion ?? this.enableExpansion) ? this.controlledExpand(effective) : [];
    const sparse = expanded.length ? pyTrim(`${effective} ${expanded.join(' ')}`) : effective;
    const retrieval = [effective];
    if (normalized) addUnique(retrieval,normalized);
    if (sparse) addUnique(retrieval,sparse);
    return {
      original_query:raw, normalized_query:normalized, rewritten_query:rewritten, effective_query:effective, dense_query:effective,
      sparse_query:sparse, retrieval_queries:retrieval, language,dialect,expanded_terms:expanded,filters:mergeFilters(filters,explicit),
      is_empty:false,needs_clarification:clarification,rewrite_applied:rewriteApplied,warnings
    };
  }

  findInitiativeMentions(text) {
    const norm = casefold(normalizeArabicForLexical(text)).replace(CODE_SPLIT,'$1 $2').replace(CODE_SPLIT_REV,'$1 $2');
    const cleaned = norm.replace(/[^a-z0-9\u0621-\u064a\u066e-\u06d3-]+/gu,' ')
      .replace(pyRe(String.raw`(?:^|\s)[وبفك](?=ال)`,'g'),' ')
      .replace(pyRe(String.raw`(?:^|\s)لل(?=[\u0621-\u064a])`,'g'),' ال')
      .replace(pySpace,' ');
    const padded = ' '+pyTrim(cleaned)+' ';
    const found = new Map();
    for (const alias of Object.keys(this.initiativeAliases).sort((a,b)=>cpLength(b)-cpLength(a))) {
      const [id,label]=this.initiativeAliases[alias];
      if (padded.includes(' '+casefold(normalizeArabicForLexical(alias))+' ') && !found.has(id)) found.set(id,label);
    }
    return [...found];
  }

  findTrackCodes(text) {
    return [...new Set([...text.matchAll(trackRe)].map(m=>m[1].toUpperCase()).filter(code=>this.knownTrackCodes.has(code)))];
  }

  maybeRewrite(normalized,context) {
    const warnings = [];
    if (this.findInitiativeMentions(normalized).length || this.findTrackCodes(normalized).length ||
      !(deictic.test(normalized) || (normalized.split(pySpace).length <= 6 && followUp.test(normalized)))) return [null,false,false,warnings];
    if (this.llmRewriter) {
      try {
        const candidate=this.llmRewriter.rewrite(normalized,context);
        if (candidate?.trim()) {
          const cleaned=normalizeQuery(candidate);
          if (cleaned && cleaned!==normalized) return [cleaned,true,false,warnings];
        }
      } catch (error) { warnings.push('rewriter_error:'+error.constructor.name); }
    }
    for (const turn of [...(context ?? [])].reverse()) {
      const content=pythonString(turn.content || '');
      if (!pyTrim(content)) continue;
      const norm=normalizeQuery(content);
      const inits=this.findInitiativeMentions(norm);
      const codes=this.findTrackCodes(norm);
      const label=[codes.at(-1),inits.at(-1)?.[1]].filter(Boolean).join(' ');
      if (label) return [`${normalized} (${label})`,true,false,warnings];
    }
    warnings.push('unresolved_followup_without_context');
    return [null,false,true,warnings];
  }

  controlledExpand(text) {
    const norm = casefold(normalizeArabicForLexical(text)).replace(/([\u0600-\u06ff])([a-z0-9])/gu,'$1 $2').replace(/([a-z0-9])([\u0600-\u06ff])/gu,'$1 $2');
    const existing = new Set(tokenizeForLexical(text));
    const padded = ' '+norm+' ';
    const keys = Object.keys(this.expansionLexicon).sort((a,b)=>cpLength(b)-cpLength(a) || (a<b ? -1 : a>b ? 1 : 0));
    const added = [], seen = new Set();
    for (const key of keys) {
      const nk = casefold(normalizeArabicForLexical(key));
      if (!(nk.includes(' ') ? padded.includes(' '+nk+' ') : existing.has(nk))) continue;
      for (const term of this.expansionLexicon[key]) {
        const low=casefold(term);
        if (!existing.has(low) && !seen.has(low)) {
          added.push(term);seen.add(low);
          if (added.length >= this.maxExpansionTerms) return added;
        }
      }
    }
    return added;
  }

  extractMetadataFilters(text,language=null) {
    const soft = language ? {query_language:language} : {};
    const norm = casefold(normalizeArabicForLexical(text));
    const account = accountHelp.test(norm);
    const inits = this.findInitiativeMentions(text);
    let initiative_id=null;
    if (inits.length===1 && !comparison.test(norm) && !account) initiative_id=inits[0][0];
    else if (inits.length) {
      soft.mentioned_initiatives=inits.map(([id])=>id);
      if (account) soft.account_help_cue=true;
    }
    const codes=this.findTrackCodes(text);
    const track_code=codes.length===1?codes[0]:null;
    if(codes.length>1) soft.mentioned_track_codes=codes;
    const audience=audiences.find(([,rx])=>rx.test(norm))?.[0] ?? null;
    for (const [rx,a] of softAudiences) if (a!==audience && rx.test(norm)) addUnique(soft.mentioned_audience ??= [],a);
    const year = firstMatch(yearPatterns,norm)?.[1];
    const student_year=year ? Number(year) : ordinals[ordPattern.exec(norm)?.[1]] ?? null;
    const grad=firstMatch(gradPatterns,norm)?.[1];
    const years_since_graduation=grad ? pythonDigits(grad) : null;
    for (const [key,value] of Object.entries(data._KNOWN_LOCATIONS)) {
      if (norm.includes(normalizeArabicForLexical(key))) addUnique(soft.locations ??= [],value);
    }
    return mergeFilters({initiative_id,track_code,audience,student_year,years_since_graduation,soft_preferences:soft});
  }
}

export const processQuery = (query, options) => new QueryProcessor().process(query, options);
