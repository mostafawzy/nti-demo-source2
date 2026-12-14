import buildRevision from './chat/generated-build-revision.json' with {type:'json'};
import site, {routes} from './site.mjs';
import widget from './widget.mjs';
import {baselineStatus} from './chat/baseline/cloudflare.mjs';

import {reliabilityAsk, VERSION, HOST} from './chat/reliability/worker.mjs';
import {agenticAsk} from './chat/agentic/worker.mjs';
import {confidenceLab} from './chat/baseline/confidence-lab.mjs';
import {submitFeedback,listAdminRecords,clearAdminRecords} from './chat/reliability/trace-store.mjs';

export default {
  async fetch(request, env, ctx) {
    const {pathname,hostname} = new URL(request.url);
    const mainHost=String(env.NTI_TEAM_RAG_MAIN_HOST||HOST).trim().toLowerCase();
    const allowedHosts=new Set(String(env.NTI_ALLOWED_HOSTS||[mainHost,'www.nti.sci.eg'].join(','))
      .split(',').map(host=>host.trim().toLowerCase()).filter(Boolean));
    const isProjectPagesPreview=/^[a-f0-9]{8}\.nti-demo-source2\.pages\.dev$/.test(hostname);
    if (pathname === '/api/ask' && !allowedHosts.has(hostname) && !isProjectPagesPreview) return new Response('Not found', {status:404});
    if (pathname === '/api/feedback') return submitFeedback(request,env);
    if (pathname === '/api/admin/traces') return request.method==='DELETE' ? clearAdminRecords(request,env,'traces') : listAdminRecords(request,env,'traces');
    if (pathname === '/api/admin/feedback') return listAdminRecords(request,env,'feedback');
    if (pathname === '/confidence-lab') return confidenceLab(request, env);
    if (pathname === '/private-preview-login') return new Response('Not found', {status:404});
    if (pathname === '/private-preview-seed') return new Response('Not found', {status:404});
    if (pathname === '/preview-status') {
      const response = await baselineStatus(request, env, {hostname:mainHost});
      return Response.json({...await response.json(), activePipeline:VERSION,deployedCommit:buildRevision.commit}, {status:response.status,headers:response.headers});
    }
    if (pathname === '/nti-favicon.png') {
      return env.ASSETS.fetch(request);
    }
    if (pathname === '/api/ask' && ['1','true','enabled'].includes(String(env.NTI_AGENTIC_PREVIEW??'').toLowerCase())) return agenticAsk(request, env, routes, {ctx});
    if (pathname === '/api/ask') return reliabilityAsk(request, env, routes, {ctx});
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
        element.append(widget + '<script src="/ask-nti-widget.js?v=14" defer></script>', {html: true});
      }})
      .transform(response);
  }
};


