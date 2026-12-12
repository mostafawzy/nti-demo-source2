import site, {routes} from './site.mjs';
import widget from './widget.mjs';
import {baselineAsk, baselineStatus} from './chat/baseline/cloudflare.mjs';

import {confidenceLab} from './chat/baseline/confidence-lab.mjs';

export default {
  async fetch(request, env) {
    const {pathname} = new URL(request.url);
    if (pathname === '/confidence-lab') return confidenceLab(request, env);
    if (pathname === '/private-preview-login') return new Response('Not found', {status:404});
    if (pathname === '/private-preview-seed') return new Response('Not found', {status:404});
    if (pathname === '/preview-status') return baselineStatus(request, env);
    if (pathname === '/nti-favicon.png') {
      return env.ASSETS.fetch(request);
    }
    if (pathname === '/api/ask') return baselineAsk(request, env, routes);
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
        element.append('<link rel="stylesheet" href="/ask-nti-chat-hd.css?v=4">', {html: true});
      }})
      .on('script[src^="/demo-accessibility.js"]', {element(element) {
        element.setAttribute('src', '/demo-accessibility.js?v=8');
      }})
      .on('body', {element(element) {
        element.append(widget + '<script src="/ask-nti-widget.js?v=12" defer></script>', {html: true});
      }})
      .transform(response);
  }
};

