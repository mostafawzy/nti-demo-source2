import {browseRequest, catalogTurn, findNamedTrack} from "../catalog.mjs";
import {buildMessages, generalMessages, routingMessages} from "./prompt.mjs";
import {hasLocalPage} from "../site.mjs";
const official = 'https://www.nti.sci.eg';
export function sourceLink(value, routes, baseOrigin = '') {
  try {
    const url = new URL(value, official);
    if (url.origin !== official) return null;
    url.searchParams.sort();
    const key = url.pathname + url.search;
    const localPath = key + url.hash;
    // Reliability responses use the request origin so preview links stay on
    // the active Pages deployment rather than the canonical NTI website.
    if (baseOrigin) {
      const mapped = Object.hasOwn(routes, key) && routes[key].startsWith('/') && !routes[key].startsWith('//');
      // Keep valid official citations usable when this demo does not mirror
      // the source page locally; never turn an unmapped source into a /null link.
      if (!mapped && !hasLocalPage(url.pathname)) return url.href;
      return new URL(localPath, baseOrigin).href;
    }
    return Object.hasOwn(routes, key) && routes[key].startsWith('/') && !routes[key].startsWith('//')
      ? localPath : url.href;
  } catch {
    return null;
  }
}

function accountReply(question, routes) {
  const signIn = /\b(?:log[ -]?in|sign[ -]?in)\b|تسجيل الدخول|تسجيل دخول|اسجل دخول|ادخل على حسابي/iu.test(question);
  const signUp = /\b(?:sign[ -]?up|create (?:an? |my |a new )?(?:account|profile)|register (?:an? |my )?account)\b|إنشاء حساب|انشاء حساب|اعمل حساب|أعمل حساب|حساب جديد/iu.test(question);
  if (!signIn && !signUp) return null;

  const arabic = /[\p{Script=Arabic}]/u.test(question);
  const pcb = /\bpcb(?:fab)?\b/i.test(question);
  const eta = /\b(?:huawei|eta)\b/i.test(question);
  const signInPath = pcb ? '/pcbfab/signin.php' : eta ? '/eta/signin.php' : '/dey/signin.php';
  const profilePath = pcb ? '/pcbfab/PCBCreateAccount.php' : eta ? '/eta/help.html' : '/dey/help.html';

  const sources = [];
  if (signIn) sources.push({title: arabic ? 'تسجيل الدخول' : 'Sign in', url: sourceLink(signInPath, routes)});
  if (signUp) sources.push({title: arabic ? 'إنشاء حساب' : 'Create a profile', url: sourceLink(profilePath, routes)});
  const answer = signIn && signUp
    ? (arabic ? 'اختار تسجيل الدخول أو إنشاء حساب من الروابط أدناه.' : 'Choose Sign in or Create a profile below.')
    : signIn
      ? (arabic ? 'افتح صفحة تسجيل الدخول من الرابط أدناه.' : 'Open the sign-in page using the link below.')
      : (arabic ? 'افتح رابط إنشاء الحساب أدناه.' : 'Use the link below to create a profile.');
  return {answer, sources};
}

export async function ask(request, {retrieve, generate, routes}) {
  if (request.method !== 'POST') return json({error: 'Send questions using POST.'}, 405);
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) {
    return json({error: 'Origin not allowed.'}, 403);
  }
  let question, selection;
  try {
    const reader = request.body?.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let payload = '';
    while (reader) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        return json({error: 'Question is too long.'}, 413);
      }
      payload += decoder.decode(value, {stream: true});
    }
    ({question, selection} = JSON.parse(payload + decoder.decode()) ?? {});
  } catch {
    return json({error: 'Enter a question.'}, 400);
  }
  if (typeof question !== 'string' || (!question.trim() && typeof selection !== 'string') || question.length > 500) {
    return json({error: 'Enter a question of up to 500 characters.'}, 400);
  }
  const social = socialReply(question);
  if (social) return json(social);

  const named = findNamedTrack(question, selection);
  const resolve = url => sourceLink(url, routes);
  const browse = !named && browseRequest(question, resolve);
  if (browse) return json(browse);

  const selectedTrack = catalogTurn('details', selection, resolve).track;
  const trackCode = named?.track.code;
  const explicitNTI = /\b(?:nti|national telecommunication institute|hireready|hire ready)\b|المعهد القومي للاتصالات/iu.test(question)
    || (trackCode && question.toLowerCase().includes(trackCode.toLowerCase()));
  if (question.trim() && !explicitNTI && await isGeneral(question, selectedTrack, generate)) {
    const arabic = /[\p{Script=Arabic}]/u.test(question);
    const catalogs = [
      {title: arabic ? 'تصفح مسارات HireReady' : 'Browse HireReady tracks', url: sourceLink('/dey/HireReady.html', routes)},
      {title: arabic ? 'تصفح برامج رفع المهارات' : 'Browse Upskilling programs', url: sourceLink('/dey/catev.php', routes)}
    ];
    return generateReply(request, generate, generalMessages(question), catalogs, undefined, 110);
  }

  const account = accountReply(question, routes);
  if (account) return json(account);
  if (named) selection = named.id;
  const catalog = catalogTurn(question, selection, resolve);
  const selected = question && /\bthis track\b|\bthis course\b/i.test(question)
    ? selectedTrack : null;
  if (catalog.reply && ((!named && !selected) || /\b(?:open|registration status)\b/i.test(question))) return json(catalog.reply);
  const track = named?.track ?? selected ?? catalog.track;
  const content = /\b(?:content|curriculum|syllabus|topics|cover|modules?|learn)\b|محتوى|هنتعلم/u.test(question.toLowerCase());
  let chunks;
  try {
    chunks = await retrieve({question, track, curriculum: content});
  } catch {
    return json({error: 'Retrieval is temporarily unavailable.'}, 503);
  }
  if (!chunks.length) return json({
    answer: /[\p{Script=Arabic}]/u.test(question)
      ? 'ملقيتش تفاصيل كفاية عن السؤال ده في بيانات NTI. ممكن تختار برنامج من الكتالوج.'
      : 'I couldn’t find enough information about that in the NTI material. You can browse the catalog below.',
    choices: [{title: /[\p{Script=Arabic}]/u.test(question) ? 'تصفح البرامج' : 'Browse programs', id: 'browse', question: /[\p{Script=Arabic}]/u.test(question) ? 'تصفح البرامج' : undefined}],
    sources: []
  });
  const sources = track ? [{title: "View full track details · " + track.title, url: sourceLink(track.url, routes)}] : [...new Map(chunks.map(([title, , url]) => [sourceLink(url, routes), title]))]
    .filter(([url]) => url).map(([url, title]) => ({url, title}));
  return generateReply(request, generate, buildMessages(question, chunks), sources, named?.id, track && content ? 230 : 420);
}

export function socialReply(question) {
  const text = question.toLowerCase().normalize('NFKC').replace(/[\u0640\u064b-\u065f\u0670]/gu, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[^\p{L}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const arabic = /[\p{Script=Arabic}]/u.test(text);
  const howAreYou = /^(?:(?:hi|hello|hey|اهلا|مرحبا|السلام عليكم|هاي) )?(?:how are (?:you|u)|how are you doing|how s it going|ازيك|عامل ايه|عامله ايه|اخبارك ايه|كيف حالك)$/u.test(text);
  const greeting = /^(?:hi|hello|hey|good morning|good evening|hey there|السلام عليكم|اهلا|مرحبا|هاي|صباح الخير|مساء الخير)$/u.test(text);
  const goodnight = /^(?:تصبح على خير|تصبحي على خير|تصبحوا على خير|تصبح على نور|ليله سعيده|ليلة سعيدة|good night|nighty night)$/u.test(text);\n  const farewell = /^(?:باي(?: يا (?:عم|معلم|باشا))?|سلام(?: يا (?:عم|معلم|باشا))?|مع السلامه|مع السلامة|في امان الله|اشوفك لاحقا|الى اللقاء|الي اللقاء|bye(?: ya (?:man|mate))?|goodbye|good bye|see you|see you later|take care)$/u.test(text);
  const compact=text.replace(/\s+/gu,'');
  const identity = /^(?:اسمك|اسمكايه|انتمين|مينانت|whoareyou|whatsyourname|whatisyourname)$/u.test(compact);
  const thanks = /^(?:thanks|thank you|شكرا|متشكر|تسلم)$/u.test(text);
  const help = /^(?:can you help me|could you help me|can u help me|help me|i need help|ممكن تساعدني|ممكن تساعدنى|تقدر تساعدني|محتاج مساعده|عايز مساعده|عاوزه مساعده)$/u.test(text);
  const acknowledgement = /^(?:اها|اه|اه تمام|تمام|ماشي)$/u.test(text);
  if (!greeting && !howAreYou && !thanks && !acknowledgement && !farewell && !goodnight && !identity && !help) return null;

  const answer = help
    ? (arabic ? 'أكيد! أقدر أساعدك في برامج NTI والمسارات وشروط التقديم والعناوين والخدمات. تحب تعرف إيه؟' : 'Of course. I can help with NTI programmes, tracks, entry requirements, locations, and services. What would you like to know?')
    : identity
    ? (arabic ? 'أنا NTI Assistant، مساعد المعهد للمعلومات والبرامج والمسارات وشروط التقديم.' : 'I’m NTI Assistant, here to help with NTI information, programmes, tracks, and application requirements.')
    : acknowledgement
      ? (arabic ? 'تمام، أنا معاك. تحب تعرف إيه عن NTI؟' : 'Got it. What would you like to know about NTI?')
      : (farewell || goodnight)
      ? (goodnight ? (arabic ? 'تصبح على خير، وأحلام سعيدة!' : 'Good night, and sleep well!') : (arabic ? 'مع السلامة! بالتوفيق، ولو احتجت مساعدة في برامج المعهد أنا موجود.' : 'Goodbye! Best of luck, and I’m here if you need help with NTI programs.'))
      : howAreYou
        ? (arabic ? 'أنا تمام، شكراً لسؤالك! أنا هنا أساعدك في برامج NTI والمسارات والتقديم. تحب تعرف إيه؟' : 'I’m doing well, thanks for asking! I’m here to help with NTI programs, tracks, and applications. What would you like to know?')
        : thanks
          ? (arabic ? 'العفو! لو عندك سؤال تاني، اتفضل.' : 'You’re welcome! Feel free to ask another question.')
          : (arabic ? 'أهلاً! أنا هنا أساعدك في برامج NTI والمسارات وشروط التقديم. تحب تعرف إيه؟' : 'Hi! I’m here to help with NTI programs, tracks, and entry requirements. What would you like to know?');
  return {answer, kind:help?'help':(farewell||goodnight)?'farewell':greeting?'greeting':howAreYou?'small_talk':identity?'identity':acknowledgement?'acknowledgement':'thanks', endConversation:farewell||goodnight, choices: [{title: 'Browse programs', id: 'browse'}]};
}

async function isGeneral(question, selectedTrack, generate) {
  try {
    const result = await generate({
      messages: routingMessages(question, selectedTrack?.title),
      maxTokens: 12,
      streaming: false
    });
    const label = result.response ?? result.choices?.[0]?.message?.content;
    return typeof label === 'string' && /^general[.!]?$/i.test(label.trim());
  } catch {
    return false;
  }
}

async function generateReply(request, generate, messages, sources, selection, maxTokens) {
  const streaming = request.headers.get('Accept') === 'text/event-stream';
  try {
    const result = await generate({
      messages,
      maxTokens,
      streaming
    });
    if (streaming && result instanceof ReadableStream) return streamReply(result, sources, selection);
    const answer = result.response ?? result.choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) throw new Error('No answer');
    return json({answer: answer.replace(/https?:\/\/[^\s<>]+/gi, '').trim(), sources, selection});
  } catch {
    return json({error: 'Answer generation is temporarily unavailable.', sources}, 503);
  }
}

function streamReply(stream, sources, selection) {
  const reader = stream.getReader();
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('data: ' + JSON.stringify({sources, selection}) + '\n\n'));
    },
    async pull(controller) {
      const {value, done} = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) { return reader.cancel(reason); }
  });
  return new Response(body, {headers: {
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store'
  }});
}

function json(data, status = 200) {
  return Response.json(data, {status, headers: {'Cache-Control': 'no-store'}});
}
