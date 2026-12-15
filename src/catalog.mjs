import programs from './catalog.json' with {type: 'json'};

const entries = object => Object.entries(object);
const normalize = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const contains = (text, name) => (' ' + text + ' ').includes(' ' + normalize(name) + ' ');
const courseIntentTerms=['course','courses','track','tracks','programme','programmes','program','programs','كورس','كورسات','دورة','دورات','مسار','مسارات','تراك','تراكات'];
const oneEditAway=(a,b)=>{
  if(Math.abs(a.length-b.length)>1)return false;
  let i=0,j=0,edits=0;
  while(i<a.length&&j<b.length){
    if(a[i]===b[j]){i++;j++;continue;}
    if(++edits>1)return false;
    if(a.length>b.length)i++;
    else if(b.length>a.length)j++;
    else{i++;j++;}
  }
  return edits+(i<a.length||j<b.length?1:0)<=1;
};
const catalogIntentStopwords=new Set(['all','every','listed','available','offered','show','me','the','in','under','at','of','for','and','please','ال','كل','جميع','المتاح','المتاحة','متاح','متاحه','في','من','على','ل','و']);
export function programMentionRemainder(question){
  let text=normalize(question.normalize('NFKC').replace(/[أإآ]/g,'ا'));
  for(const id of mentionedCoursePrograms(question)){
    const names=[programs[id]?.title,...(aliases[id]??[])].filter(Boolean).map(normalize).sort((a,b)=>b.length-a.length);
    for(const name of names)for(const form of [name,'و'+name]){
      text=(' '+text+' ').replaceAll(' '+form+' ',' ').trim();
    }
  }
  return text;
}
export function programCourseSubject(question){
  return programMentionRemainder(question).split(' ').filter(Boolean)
    .filter(token=>!catalogIntentStopwords.has(token)&&!courseIntentTerms.some(term=>
      token===term||Math.min(token.length,term.length)>=4&&oneEditAway(token,term))).join(' ');
}
export function isCourseIntentOnly(question){
  const ignored=new Set(['all','every','listed','available','offered','ال','كل','جميع','المتاح','المتاحة','متاح','متاحه']);
  const tokens=normalize(question).split(' ').filter(Boolean);
  return tokens.length>0&&tokens.every(token=>ignored.has(token)||courseIntentTerms.some(term=>
    token===term||Math.min(token.length,term.length)>=4&&oneEditAway(token,term)));
}
export function hasCourseIntent(question){
  const tokens=normalize(question).split(' ').filter(Boolean);
  return tokens.some(token=>courseIntentTerms.some(term=>token===term||
    Math.min(token.length,term.length)>=4&&oneEditAway(token,term)));
}
const aliases = {
  'dey-hireready': ['hireready', 'hire ready'],
  'dey-upskilling-evening': ['upskilling'],
  'dey-creativa': ['creativa'],
  'nti-summer-training': ['summer training'],
  'dey-career-launch': ['career launch'],
  'nti-huawei-eta': ['huawei', 'eta', 'هواوي', 'هواوى', 'اكاديمية هواوي', 'أكاديمية هواوي'],
  'nti-erp-courses': ['erp']
};

const namedTracks = entries(programs).flatMap(([programId, program]) =>
  entries(program.categories).flatMap(([categoryId, category]) =>
    entries(category.tracks).map(([trackId, track]) => ({
      track, id: [programId, categoryId, trackId].join('/'),
      name: normalize(track.title)
    }))
  )
);

export function namedCourseCandidates(question) {
  const text = normalize(question);
  const matches = namedTracks.filter(({track, name}) =>
    (track.code && contains(text, track.code)) ||
    (name.length >= 5 && contains(text, name)) ||
    (/\s+\([A-Z][A-Z0-9]{1,7}\)$/.test(track.title) &&
      contains(text, track.title.replace(/\s+\([A-Z][A-Z0-9]{1,7}\)$/, ''))) ||
    (name === 'agentic ai developer' && (contains(text, 'agentic ai') || contains(text, 'agentic content')))
  );
  const exactCode = matches.filter(({track}) => track.code && contains(text, track.code));
  return exactCode.length ? exactCode : matches;
}

export function bareProgramMention(question) {
  const text=normalize(question.normalize('NFKC').replace(/[أإآ]/g, 'ا'));
  const ids=mentionedCoursePrograms(question);
  if(ids.length!==1)return null;
  const id=ids[0],program=programs[id];
  const candidates=[program?.title,...(aliases[id]??[])].filter(Boolean).map(normalize);
  return candidates.includes(text)?id:null;
}

export function mentionedCoursePrograms(question) {
  const text = normalize(question.normalize('NFKC').replace(/[\u064b-\u065f]/g, '').replace(/[أإآ]/g, 'ا'));
  return entries(programs).filter(([id, program]) => contains(text, program.title) ||
    aliases[id]?.some(name => contains(text, name)) ||
    (id === 'nti-summer-training' && /التدريب الصيفي|التدريب الصيفى/u.test(text)) ||
    (id === 'dey-creativa' && /كرياتيفا|كرييتيفا/u.test(text)))
    .map(([id]) => id);
}

export function findNamedTrack(question, selection) {
  const candidates = namedCourseCandidates(question);
  if (!candidates.length) return null;
  if (candidates.some(({track}) => track.title !== candidates[0].track.title)) return null;
  return candidates.find(({id}) => id === selection) ?? candidates[0];
}


export function browseRequest(question, resolve, {subjectChoices=true}={}) {
  const text = normalize(question.normalize('NFKC').replace(/[\u064b-\u065f]/g, '').replace(/[أإآ]/g, 'ا'));
  const arabic = /\p{Script=Arabic}/u.test(text);
  const topic = /\b(?:ai|artificial intelligence)\b|الذكاء الاصطناعي/u.test(text);
  const trackIntent = hasCourseIntent(text)||/منح|برامج/u.test(text);
  const tracks = subjectChoices && topic && trackIntent && !/\b(?:open|closed|registration status|requirements|curriculum|duration)\b|شروط|مواعيد|التقديم|متاح|مفتوح/u.test(text);
  if (tracks) {
    const choices = namedTracks.filter(({track, id}) =>
      /\b(?:ai|artificial intelligence|machine learning|deep learning)\b/i.test(track.title)
        || id.startsWith('nti-summer-training/506/'))
      .map(({track, id}) => ({
        id,
        title: track.title + (track.code ? ' (' + track.code + ')' : '') + ' · ' + programs[id.split('/')[0]].title
      }));
    return {
      answer: arabic
        ? 'دي مسارات الذكاء الاصطناعي الموجودة في كتالوج NTI. اختار مسار عشان تشوف تفاصيله وحالة التقديم.'
        : 'Here are the AI-related tracks listed in the NTI catalog. Choose one to see its details and registration status.',
      choices,
      selection: ''
    };
  }

  const arabicBrowse = /^(?:(?:(?:انا )?(?:عايز|عاوز|عايزة|عاوزه|ممكن|اريد) (?:اشوف|اعرف|اتصفح|عرض)|وريني|اعرض|هات|تصفح|ايه|ما هي|ما|فيه) )?(?:ال)?(?:منح|برامج|مسارات|تراكات|دورات|كورسات)(?: (?:nti|المعهد|والمسارات|والمنح))?(?: (?:ال)?(?:متاح(?:ة|ه)?|مفتوح(?:ة|ه)?)(?: (?:دلوقتي|حاليا|للتقديم))?)?$/u.test(text);
  const browse = arabicBrowse
    || /^(?:(?:i (?:want|would like) to )?(?:see|browse|show me|list) )?(?:the )?(?:nti )?(?:programs|grants|scholarships|tracks|courses)(?: and tracks)?$/u.test(text);
  if (!browse) return null;
  const reply = catalogTurn('', 'browse', resolve).reply;
  if (!arabic) return reply;

  const available = /(?:^| )(?:ال)?(?:متاح(?:ة|ه)?|مفتوح(?:ة|ه)?)(?: |$)/u.test(text);
  const catalogMessage = 'اختار برنامج من كتالوج NTI عشان تشوف المسارات وحالة التقديم.';
  return {
    ...reply,
    answer: available
      ? 'الكتالوج الحالي مفيهوش تأكيد إن فيه منح أو مسارات مفتوحة للتقديم دلوقتي. ' + catalogMessage
      : 'دي برامج NTI الموجودة في الكتالوج. ' + catalogMessage
  };
}

export function catalogTurn(question, selection, resolve) {
  const [programId, categoryId, trackId] = typeof selection === 'string' ? selection.split('/') : [];
  const selectedProgram = Object.hasOwn(programs, programId) ? programs[programId] : null;
  const selectedCategory = selectedProgram && Object.hasOwn(selectedProgram.categories, categoryId) ? selectedProgram.categories[categoryId] : null;
  const track = selectedCategory && Object.hasOwn(selectedCategory.tracks, trackId) ? selectedCategory.tracks[trackId] : null;
  const text = normalize(question);
  if (/\b(?:open|currently available)\b.*\b(?:tracks?|courses?|registration)\b|\b(?:tracks?|courses?|registration)\b.*\b(?:open|available now)\b/i.test(question)) {
    if (/\b(?:tracks?|courses?)\b/i.test(question)) {
      return {reply: {answer: 'The catalog has no tracks with verified open registration. You can still browse the listed tracks.', choices: [{title: 'Browse programs', id: 'browse'}]}};
    }
    if (track) {
      return {reply: {answer: track.closed ? 'The catalog marks registration for this track as closed.' : 'The catalog does not confirm whether registration is open.', sources: [{title: track.title, url: resolve(track.url)}]}};
    }
  }
  const browse = /\b(?:browse|list|show|available|what|which)\b.*\b(?:tracks?|courses?|programs?|categories)\b|\b(?:tracks?|courses?|programs?|categories)\b.*\b(?:available|offered)\b|(?:المسارات|الكورسات|الدورات) المتاحة/i.test(question);
  if (question && !browse) return {track};
  if (track && !question) {
    return {reply: {
      answer: track.title + (track.code ? ' (' + track.code + ')' : '') + '\n' +
        (track.closed ? 'The catalog marks registration as closed.' : 'Registration status is unverified.') +
        '\nAsk me about the content, requirements, or duration.',
      sources: [{title: 'Open ' + track.title, url: resolve(track.url)}],
      choices: [
        {title: 'Entry requirements', question: 'What are the entry requirements?', id: selection},
        {title: 'Course content', question: 'What does this track cover?', id: selection},
        {title: 'Back to tracks', id: programId + '/' + categoryId}
      ],
      selection
    }};
  }
  const matched = entries(programs).filter(([id, program]) =>
    contains(text, program.title) || aliases[id]?.some(name => contains(text, name)));
  const pool = matched.length ? matched : entries(programs);
  const categories = pool.flatMap(([id, program]) => entries(program.categories)
    .filter(([, category]) => contains(text, category.title)).map(([key, category]) => [id + '/' + key, category, program]));
  if (categories.length > 1) {
    return {reply: {answer: 'Choose the program and category you want to browse.', choices: categories.map(([id, category, program]) => ({title: category.title + ' · ' + program.title, id})), selection: ''}};
  }
  const [categoryKey, category] = categories[0] ?? (selectedCategory && !question ? [selection, selectedCategory] : []);
  if (category) {
    return {reply: {answer: category.title + ' · ' + entries(category.tracks).length + ' tracks. Choose a track.', choices: [
      ...entries(category.tracks).map(([id, item]) => ({title: item.title + (item.code ? ' (' + item.code + ')' : ''), id: categoryKey + '/' + id})),
      {title: 'Back to categories', id: categoryKey.split('/')[0]}
    ], selection: categoryKey}};
  }
  const [key, program] = matched.length === 1 ? matched[0] : !question && selectedProgram ? [programId, selectedProgram] : [];
  return {reply: program
    ? {answer: 'Choose a category in ' + program.title + '.', choices: [
        ...entries(program.categories).map(([id, item]) => ({title: item.title + ' (' + entries(item.tracks).length + ')', id: key + '/' + id})),
        {title: 'All programs', id: 'browse'}
      ], selection: key}
    : {answer: 'Choose a program to see its categories and tracks.', choices: entries(programs).map(([id, item]) => ({title: item.title, id})), selection: ''}};
}
