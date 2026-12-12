const stops = new Set('the a an to of in is are for do i how what can and or on me my with about في من على إلى ايه ازاي هي هو'.split(' '));

function words(text) {
  return (text.toLowerCase().normalize('NFKC').replace(/[\u064b-\u065f]/g, '').replace(/[أإآ]/g, 'ا')
    .match(/[\p{L}\p{N}]+/gu) || []).filter(word => word.length > 1 && !stops.has(word));
}

function createIndex(corpus) {
  const postings = new Map();
  const lengths = [];
  for (const [i, [title, body]] of corpus.entries()) {
    const terms = words(title + ' ' + title + ' ' + body);
    lengths.push(terms.length);
    for (const term of terms) {
      if (!postings.has(term)) postings.set(term, new Map());
      const matches = postings.get(term);
      matches.set(i, (matches.get(i) || 0) + 1);
    }
  }
  const average = lengths.reduce((total, length) => total + length, 0) / lengths.length;
  return question => {
    const scores = new Map();
    for (const term of new Set(words(question))) {
      const matches = postings.get(term);
      if (!matches) continue;
      const weight = Math.log1p((corpus.length - matches.size + 0.5) / (matches.size + 0.5));
      for (const [id, count] of matches) {
        const score = weight * count * 2.2 / (count + 1.2 * (0.25 + 0.75 * lengths[id] / average));
        scores.set(id, (scores.get(id) || 0) + score);
      }
    }
    return [...scores].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => corpus[id]);
  };
}


export function createLexicalRetriever(corpus) {
  let searchCorpus;

  return ({question, track, curriculum}) => {
    if (!track) return (searchCorpus ??= createIndex(corpus))(question);

    const trackChunks = track.chunks.map(index => corpus[index]);
    const query = curriculum ? 'scope objectives topics curriculum modules technical content' : question;
    const matches = createIndex(trackChunks)(query);
    return matches.length ? matches : trackChunks.slice(0, 5);
  };
}
