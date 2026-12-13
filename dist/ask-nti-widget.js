(() => {
  const byId = id => document.getElementById('nti-chat-' + id);
  const panel = document.getElementById('nti-chat-preview');
  const launcher = byId('reopen');
  const form = byId('form');
  const input = form.querySelector('input');
  const send = form.querySelector('[type=submit]');
  const stop = byId('stop');
  const mic = byId('mic');
  const history = byId('history');
  const status = byId('status');
  const scrollArea = panel.querySelector('.chat-body');
  const feedback = document.getElementById('nti-chat-feedback');
  const feedbackRating = document.getElementById('nti-chat-feedback-rating');
  const feedbackKind = document.getElementById('nti-chat-feedback-kind');
  const feedbackComment = document.getElementById('nti-chat-feedback-comment');
  const feedbackSubmit = document.getElementById('nti-chat-feedback-submit');
  const feedbackStatus = document.getElementById('nti-chat-feedback-status');
  let feedbackWasShown = false;
  let feedbackSubmitted = false;
  function syncSend() { send.hidden = Boolean(active) || !input.value.trim(); }
  input.addEventListener('input', syncSend);
  const storageKey = 'ask-nti-session-v2';
  const previousStorageKey = 'ask-nti-session-v1';
  let turns = [];
  let selection = '';
  let conversationState = null;
  let active;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (saved) {
      turns = Array.isArray(saved.turns) ? saved.turns : [];
      conversationState = saved.conversationState ?? null;
      selection = typeof saved.selection === 'string' ? saved.selection : '';
    } else {
      const previous = JSON.parse(sessionStorage.getItem(previousStorageKey));
      // Keep old messages, but discard controls and context that may have been copied to the wrong reply.
      if (Array.isArray(previous?.turns)) {
        turns = previous.turns.map(({question, answer, sources}) => ({question, answer, sources}));
      }
    }
  } catch {}
  byId('sources').remove();

  function save() {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({turns: turns.slice(-25), selection, conversationState}));
    } catch {}
  }

  let closingTimer;
  function toggle(open) {
    clearTimeout(closingTimer);
    panel.classList.toggle('nti-chat-closing', !open);
    launcher.hidden = open;
    launcher.setAttribute('aria-expanded', String(open));
    panel.inert = !open;
    if (open) {
      panel.hidden = false;
      scrollArea.scrollTop = scrollArea.scrollHeight;
      const focusTarget = matchMedia('(pointer: coarse)').matches ? byId('close') : input;
      focusTarget.focus({preventScroll: true});
    } else {
      launcher.focus({preventScroll: true});
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) panel.hidden = true;
      else closingTimer = setTimeout(() => { panel.hidden = true; }, 170);
    }
  }

  function showFeedback() { if (!feedback || feedbackSubmitted) return; feedbackWasShown=true; feedback.hidden=false; scrollArea.scrollTop=scrollArea.scrollHeight; }
  function requestClose() { if (turns.length && !feedbackWasShown && !feedbackSubmitted) { showFeedback(); return; } toggle(false); }
  launcher.onclick = () => toggle(true);
  byId('close').onclick = requestClose;
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); requestClose(); } });
  feedbackSubmit?.addEventListener('click', async () => { if(feedbackSubmit.disabled)return; feedbackSubmit.disabled=true; feedbackStatus.hidden=false; feedbackStatus.textContent='جاري إرسال ملاحظاتك…'; try { const response=await fetch('/api/feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rating:Number(feedbackRating.value),category:feedbackKind.value,comment:feedbackComment.value.slice(0,1000)})}); if(!response.ok)throw Error('feedback'); feedbackSubmitted=true; feedbackStatus.textContent='شكرًا لمشاركتك رأيك. ملاحظاتك هتساعدنا نحسّن الخدمة والموقع.'; feedbackComment.disabled=true; feedbackRating.disabled=true; feedbackKind.disabled=true; feedbackSubmit.hidden=true; } catch { feedbackStatus.textContent='ما قدرناش نبعت ملاحظاتك دلوقتي. حاول مرة تانية.'; feedbackSubmit.disabled=false; } });
  if (new URLSearchParams(location.search).get('ask') === 'open') toggle(true);

  function format(container, text, sources = [], verifiedContacts = []) {
    const used = new Set();
    const emails = new Set((Array.isArray(verifiedContacts) ? verifiedContacts : [])
      .filter(x=>typeof x==='string' && /^[a-z0-9._%+\-]+@nti\.sci\.eg$/i.test(x)).map(x=>x.toLowerCase()));
    function appendText(node, text) {
      const tokens=/[a-z0-9._%+\\-]+@nti\\.sci\\.eg\\b|[A-Za-z][A-Za-z0-9+#._-]*/gi;
      let start=0;
      for(const match of text.matchAll(tokens)){
        const value=match[0];
        if(value.includes('@')&&!emails.has(value.toLowerCase()))continue;
        node.append(document.createTextNode(text.slice(start,match.index)));
        if(value.includes('@')){
          const link=document.createElement('a');
          link.href='mailto:'+value; link.textContent=value; link.dir='ltr';
          node.append(link);
        }else{
          const isolated=document.createElement('bdi');
          isolated.dir='ltr'; isolated.className='nti-chat-ltr';
          isolated.textContent=value;
          node.append(isolated);
        }
        start=match.index+value.length;
      }
      node.append(document.createTextNode(text.slice(start)));
    }
    function appendBidiText(node,text){
      appendText(node,String(text??''));
    }
    const titles = new Map();
    for (const source of sources) {
      const url = sourceUrl(source?.url);
      const title = source?.inline_title;
      if (typeof title !== "string" || !title || !url || !/^#track-[1-9]\d*$/.test(url.hash)) continue;
      const key = title.toLowerCase();
      titles.set(key, titles.has(key) && titles.get(key)?.href !== url.href ? null : url);
    }
    const escape = s => s.replace(/[.*+?^{}()|[\]\\]/g, '\\$&');
    const names = [...titles].filter(([,url])=>url).map(([title])=>title).sort((a,b)=>b.length-a.length);
    const inline = names.length ? new RegExp("(?<![\\p{L}\\p{N}])(?:" + names.map(escape).join("|") + ")(?![\\p{L}\\p{N}])","giu") : null;
    container.replaceChildren();
    let list;
    for (const line of text.split('\n').map(line => line.trim()).filter(Boolean)) {
      const item = /^(?:([-*•])|(\d+)\.)\s+(.+)/.exec(line);
      const tag = item ? (item[2] ? 'OL' : 'UL') : 'P';
      if (item && list?.tagName !== tag) {
        list = document.createElement(tag);
        if (item[2]) list.start = Number(item[2]);
        container.append(list);
      }
      const node = document.createElement(item ? 'li' : 'p');
      node.dir = 'auto';
      const rendered = (item ? item[3] : line.replace(/^#{1,6}\s+/, '')).replace(/\*\*([^*]+)\*\*/g, '$1');
      let offset = 0;
      if (inline) for (const hit of rendered.matchAll(inline)) {
        const url = titles.get(hit[0].toLowerCase());
        if (!url) continue;
        appendText(node, rendered.slice(offset,hit.index));
        const link = document.createElement('a');
        link.href = url.href;
        link.className = 'nti-chat-inline-track';
        link.textContent = hit[0];
        node.append(link);
        used.add(url.href);
        offset = hit.index + hit[0].length;
      }
      appendText(node, rendered.slice(offset));
      if (item) list.append(node);
      else {
        list = null;
        container.append(node);
      }
    }
    return used;
  }


  function sourceUrl(value) {
    if (typeof value !== 'string' || !value) return null;
    try {
      const url = new URL(value, location.origin);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
      return url.origin === location.origin || url.origin === 'https://www.nti.sci.eg' ? url : null;
    } catch { return null; }
  }

  function appendBidiText(node,text) {
    const value=String(text??'');
    const pattern=/[A-Za-z][A-Za-z0-9+#._-]*/g;
    let start=0;
    for(const match of value.matchAll(pattern)){
      node.append(document.createTextNode(value.slice(start,match.index)));
      const isolated=document.createElement('bdi');
      isolated.dir='ltr'; isolated.className='nti-chat-ltr'; isolated.textContent=match[0];
      node.append(isolated);
      start=match.index+match[0].length;
    }
    node.append(document.createTextNode(value.slice(start)));
  }

  function renderTrackList(container, data) {
    if (typeof data?.intro !== 'string' || typeof data?.note !== 'string' ||
        !Array.isArray(data.groups) || !data.groups.length) return false;
    const children = [];
    function paragraph(line) {
      const p = document.createElement('p');
      p.dir = 'auto';
      appendBidiText(p,line);
      children.push(p);
    }
    paragraph(data.intro);
    for (const group of data.groups) {
      if (typeof group?.name !== 'string' || !Array.isArray(group.tracks) || !group.tracks.length) return false;
      const heading = document.createElement('p');
      heading.className = 'nti-chat-track-group-title';
      heading.dir = 'auto';
      heading.textContent = group.name;
      const list = document.createElement('ul');
      list.className = 'nti-chat-track-list';
      list.setAttribute('aria-label', group.name);
      for (const track of group.tracks) {
        const url = sourceUrl(track?.url);
        if (typeof track?.title !== 'string' || (track.url && (!url || !/^#track-[1-9]\d*$/.test(url.hash)))) return false;
        const item = document.createElement('li');
        item.dir = 'auto';
        if (url) {
          const link = document.createElement('a');
          link.href = url.href;
          appendBidiText(link,track.title);
          item.append(link);
        } else appendBidiText(item,track.title);
        list.append(item);
      }
      children.push(heading, list);
    }
    paragraph(data.note);
    container.replaceChildren(...children);
    return true;
  }

  function render() {
    history.replaceChildren();
    for (const [index, turn] of turns.entries()) {
      const question = document.createElement('p');
      question.className = 'nti-chat-user-message';
      question.dir = 'auto';
      question.textContent = turn.question;
      const reply = document.createElement('div');
      reply.className = 'nti-chat-reply';
      const inlineTrackLinks = renderTrackList(reply, turn.trackList);
      const usedLinks = inlineTrackLinks ? new Set() : format(reply, turn.answer || '', turn.sources, turn.contacts);
      if (active && index === turns.length - 1 && !turn.answer) {
        reply.classList.add('nti-chat-typing');
        reply.setAttribute('aria-label', 'NTI Assistant is typing');
        for (let dot = 0; dot < 3; dot++) {
          const indicator = document.createElement('span');
          indicator.setAttribute('aria-hidden', 'true');
          reply.append(indicator);
        }
      }
      const inlineUrls=inlineTrackLinks?new Set(turn.trackList.groups.flatMap(g=>g.tracks.map(t=>sourceUrl(t.url)?.href))):usedLinks;
      if (turn.sources?.length) {
        const links = document.createElement('ul');
        links.className = 'nti-chat-source-links';
        links.setAttribute('aria-label', 'Sources');
        for (const source of turn.sources) {
          const link = document.createElement('a');
          const url = sourceUrl(source?.url);
          if (!url || inlineUrls.has(url.href)) continue;
          link.href = url.href;
          link.textContent = source.title;
          const item = document.createElement('li');
          item.append(link);
          links.append(item);
        }
        if (links.childElementCount) reply.append(links);
      }
      const visibleChoices = (turn.choices ?? []).filter(choice => turn.browseTracks === true || choice?.kind === 'clarification' || choice?.id?.startsWith('account-'));
      if (index === turns.length - 1 && visibleChoices.length) {
        const options = document.createElement('div');
        options.className = 'nti-chat-choices';
        for (const choice of visibleChoices) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = choice.title;
          button.disabled = Boolean(active);
          button.onclick = () => ask(choice.question ?? '', choice.title, choice.id, turn.browseTracks === true || choice.control === 'browse', choice.control || '');
          options.append(button);
        }
        reply.append(options);
      }
      history.append(question, reply);
    }
  }

  function scrollToTurn() {
    scrollArea.scrollTop = scrollArea.scrollHeight;
  }

  async function readStream(response, turn) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let replySelection = '';
    while (true) {
      const {done, value} = await reader.read();
      buffer += done ? decoder.decode() + '\n' : decoder.decode(value, {stream: true});
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        const event = JSON.parse(payload);
        if (event.error) throw new Error('Stream failed');
        if (event.sources) turn.sources = event.sources;
        if (typeof event.selection === 'string') replySelection = event.selection;
        if (Array.isArray(event.choices) && event.choices.every(item => typeof item?.title === 'string' && typeof item?.id === 'string')) turn.choices = event.choices;
        const delta = event.response ?? event.choices?.[0]?.delta?.content;
        if (typeof delta === 'string') turn.answer += delta;
      }
      const nearBottom = scrollArea.scrollHeight - scrollArea.scrollTop - scrollArea.clientHeight < 48;
      render();
      if (nearBottom) scrollToTurn();
      if (done) break;
    }
    if (!turn.answer.trim()) throw new Error('Empty stream');
    return replySelection;
  }

  async function ask(question, label = question, choice, browseTracks = false, control = '') {
    if (active || !label) return;
    const request = new AbortController();
    active = request;
    let replySelection = '';
    const boundary = turns.findLastIndex(t=>t.historyBoundary === true);
    const recentUserTurns=turns.slice(boundary+1).filter(t=>!t.controlInput).slice(-3).map(t=>String(t.question??'')
      .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/gu,'[redacted email]')
      .replace(/[\p{Nd}][\p{Nd}\s()-]{8,25}[\p{Nd}]/gu,'[redacted number]').slice(0,220));
    const turn = {question: label, answer: '', browseTracks, controlInput:Boolean(control || choice)};
    turns.push(turn);
    if (turns.length > 25) turns.shift();
    send.disabled = true;
    syncSend();
    stop.hidden = false;
    status.hidden = false;
    status.classList.add('nti-chat-processing');
    status.textContent = 'Waiting for reply…';
    render();
    scrollToTurn();
    let failureMessage = '';
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      request.abort();
    }, 55000);
    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        signal: request.signal,
        headers: {'Content-Type': 'application/json', Accept: 'text/event-stream'},
        body: JSON.stringify({question, selection: choice ?? selection, browseTracks, ...(conversationState ? {state:conversationState} : {recentUserTurns}), ...(control?{control}:{})})
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        failureMessage = typeof failure?.error === 'string' ? failure.error : '';
        throw new Error('Request failed');
      }
      if (response.headers.get('Content-Type')?.includes('text/event-stream')) {
        status.textContent = 'Streaming reply…';
        replySelection = await readStream(response, turn);
      } else {
        const result = await response.json();
        replySelection = typeof result.selection === 'string' ? result.selection : '';
        if (Object.hasOwn(result,'state')) conversationState = result.state;
        Object.assign(turn, {contacts: result.contacts, answer: result.answer, sources: result.sources, choices: result.choices, trackList: result.trackList, historyBoundary: result.historyBoundary === true, endConversation: result.endConversation === true});
      }
    } catch {
      replySelection = '';
      turn.choices = undefined;
      turn.trackList = undefined;
      turn.answer = timedOut
        ? 'The request took too long. Please try again.'
        : request.signal.aborted
          ? (turn.answer ? turn.answer + '\nReply stopped.' : 'Reply stopped.')
          : failureMessage || 'NTI Assistant could not complete the reply. Please try again.';
    } finally {
      clearTimeout(timeoutId);
      if (active === request) {
        selection = replySelection;
        active = undefined;
        send.disabled = false;
        syncSend();
        stop.hidden = true;
        status.hidden = true;
        save();
        render();
        scrollToTurn();
        if (turn.endConversation) showFeedback();
      }
    }
  }

  stop.onclick = () => active?.abort();
  byId('reset').onclick = () => {
    active?.abort();
    active = undefined;
    turns = [];
    feedbackWasShown=false; feedbackSubmitted=false; if(feedback)feedback.hidden=true; if(feedbackStatus){feedbackStatus.hidden=true;feedbackStatus.textContent='';} if(feedbackComment){feedbackComment.disabled=false;feedbackComment.value='';} if(feedbackRating)feedbackRating.disabled=false; if(feedbackKind)feedbackKind.disabled=false; if(feedbackSubmit){feedbackSubmit.disabled=false;feedbackSubmit.hidden=false;}
    selection = '';
    conversationState = null;
    send.disabled = false;
    stop.hidden = true;
    status.hidden = true;
    input.value = '';
    syncSend();
    save();
    render();
    input.focus();
  };

  panel.querySelectorAll('.chat-suggestions button').forEach(button => {
    const control=button.dataset?.ntiControl??''; const id=button.dataset?.ntiChoice??'';
    button.onclick=()=>ask(button.textContent,button.textContent,id,control==='browse',control);
  });
  form.onsubmit = event => {
    event.preventDefault();
    if (active || !input.value.trim()) return;
    const question = input.value.trim();
    input.value = '';
    ask(question);
  };

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRecognition) {
    const recognition = new SpeechRecognition();
    let listening = false;
    recognition.lang = /^ar\b/.test(navigator.language) ? 'ar-EG' : 'en-US';
    recognition.onstart = () => {
      listening = true;
      mic.setAttribute('aria-pressed', 'true');
      mic.setAttribute('aria-label', 'Stop listening');
    };
    recognition.onend = () => {
      listening = false;
      mic.setAttribute('aria-pressed', 'false');
      mic.setAttribute('aria-label', 'Use microphone');
    };
    recognition.onresult = event => {
      input.value = event.results[0][0].transcript.slice(0, 500);
      syncSend();
      input.focus();
    };
    recognition.onerror = () => {
      if (active) return;
      status.hidden = false;
      status.classList.remove('nti-chat-processing');
      status.textContent = 'Microphone unavailable. You can type your question.';
    };
    mic.onclick = () => {
      try { if (listening) recognition.stop(); else recognition.start(); } catch {}
    };
  } else {
    mic.disabled = true;
    mic.title = 'Voice input is unavailable in this browser';
    mic.setAttribute('aria-label', mic.title);
  }
  syncSend();
  save();
  render();
})();

