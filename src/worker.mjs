import site, {routes} from './site.mjs';
import widget from './widget.mjs';
import corpusJsonl from './chuncks.jsonl';
import {ask} from './chat/api.mjs';
import {createLexicalRetriever} from './chat/providers/lexical.mjs';
import {askTeamRag, usesTeamRag} from './chat/providers/team-rag.mjs';
import {previewLogin, previewStatus} from './chat/providers/preview-access.mjs';
import {generateWithGemma} from './chat/providers/workers-ai.mjs';

const corpus = corpusJsonl.trimEnd().split('\n').map(line => JSON.parse(line));
const retrieve = createLexicalRetriever(corpus);

export default {
  async fetch(request, env) {
    const {pathname} = new URL(request.url);
    if (pathname === '/private-preview-login') return previewLogin(request, env);
    if (pathname === '/private-preview-seed') return new Response('Not found', {status:404});
    if (pathname === '/preview-status') return previewStatus(request, env);
    if (pathname === '/nti-favicon.png') {
      return env.ASSETS.fetch(request);
    }
    if (pathname === '/api/ask') {
      if (usesTeamRag(request, env)) return askTeamRag(request, env, routes);
      return ask(request, {
        routes,
        retrieve,
        generate: options => generateWithGemma(env.AI, options)
      });
    }
    const response = await site.fetch(request, env);
    if (request.method !== 'GET' || !response.ok || !response.headers.get('content-type')?.includes('text/html')) {
      return response;
    }
    return new HTMLRewriter()
      .on('link[rel="icon"]', {element(element) {
        element.remove();
      }})
      .on('head', {element(element) {
        element.append('<link rel="icon" type="image/png" sizes="32x32" href="/nti-favicon.png">', {html: true});
        element.append('<link rel="stylesheet" href="/ask-nti-chat-hd.css?v=3">', {html: true});
      }})
      .on('script[src^="/demo-accessibility.js"]', {element(element) {
        element.setAttribute('src', '/demo-accessibility.js?v=8');
      }})
      .on('body', {element(element) {
        element.append(widget + '<script src="/ask-nti-widget.js?v=11" defer></script>', {html: true});
      }})
      .transform(response);
  }
};