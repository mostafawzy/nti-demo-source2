import {sourceLink} from '../api.mjs';
import {cloudAnswer,retrieveCloudEvidence} from './cloud-rag.mjs';
import {orchestrate} from '../semantic/orchestrator.mjs';
import {answerNavigation, selectedCourse, clarifyCourse} from '../navigation.mjs';
import {personalApplicationReply} from '../account-navigation.mjs';
import {answerTrack} from '../track-answer.mjs';
import {resolveCatalogIntent} from '../catalog-intent.mjs';
import {applicantEligibility,trackEligibilityReply,programEligibilityReply} from '../track-eligibility.mjs';
import {catalogTurn,mentionedCoursePrograms} from '../../catalog.mjs';
import {trackRequirements} from '../track-requirements.mjs';

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'}
});
const U = new TextEncoder();
const T = new TextDecoder();
const keyCache = new Map();
const PREVIEW_HOST = "team-rag-review.nti-sci-eg.pages.dev";
const PRODUCTION_HOST = "nti-sci-eg.pages.dev";

function b64url(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('bad base64url');
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}
function part(value) { return JSON.parse(T.decode(b64url(value))); }

async function authorized(request, env, fetcher) {
  const issuer = env.TEAM_RAG_ACCESS_ISSUER?.replace(/\/$/, '');
  const aud = env.TEAM_RAG_ACCESS_AUD;
  if (!issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/i.test(issuer) || !aud) return false;
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token || token.length > 12000) return false;
  try {
    const pieces = token.split('.');
    if (pieces.length !== 3) return false;
    const [a,b,c] = pieces;
    const header = part(a), claims = part(b), now = Math.floor(Date.now()/1000);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || claims.iss !== issuer ||
        !Number.isFinite(claims.exp) || claims.exp <= now ||
        (claims.nbf != null && (!Number.isFinite(claims.nbf) || claims.nbf > now+5)) ||
        !(Array.isArray(claims.aud) ? claims.aud.includes(aud) : claims.aud === aud) ||
        typeof claims.email !== 'string' || !claims.email.includes('@')) return false;
    let entry = keyCache.get(issuer);
    let key = entry?.expires > now ? entry.keys.find(x=>x.kid===header.kid) : null;
    if (!key) {
      const response = await fetcher(issuer + '/cdn-cgi/access/certs', {
        redirect:'error', signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) return false;
      const keys = (await response.json()).keys;
      if (!Array.isArray(keys)) return false;
      keyCache.set(issuer, {keys,expires:now+300});
      key=keys.find(x=>x.kid===header.kid);
    }
    if (!key || key.kty!=='RSA' || (key.alg && key.alg!=='RS256')) return false;
    const pk = await crypto.subtle.importKey('jwk',key,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
    return crypto.subtle.verify('RSASSA-PKCS1-v1_5',pk,b64url(c),U.encode(a+'.'+b));
  } catch { return false; }
}

async function readJson(request, maxBytes = 4096) {
  const reader = request.body?.getReader();
  let bytes=0, raw='';
  const decoder = new TextDecoder('utf-8', {fatal:true});
  while (reader) {
    const {done,value}=await reader.read();
    if (done) break;
    bytes+=value.byteLength;
    if (bytes > maxBytes) { await reader.cancel(); return {tooLarge:true}; }
    raw+=decoder.decode(value,{stream:true});
  }
  return {value:JSON.parse(raw+decoder.decode())};
}

function mainHost(env) {
  const candidate = env.NTI_TEAM_RAG_MAIN_HOST;
  return typeof candidate === "string" && /^(?:[a-z0-9-]+\.)+pages\.dev$/.test(candidate) ? candidate : PRODUCTION_HOST;
}

export function isMainTeamRag(request, env) {
  return new URL(request.url).hostname === mainHost(env) &&
    env.NTI_TEAM_RAG_MAIN === 'enabled' && env.TEAM_RAG_MODE === 'cloud-native';
}

export function usesTeamRag(request, env) {
  const hostname = new URL(request.url).hostname;
  if (hostname === mainHost(env)) return isMainTeamRag(request, env);
  const projectPreview=/^(?:[a-f0-9]{8}|fix-live-rag-topic-routing)\.nti-demo-source2\.pages\.dev$/.test(hostname);
  return projectPreview || hostname === (env.TEAM_RAG_HOST || PREVIEW_HOST);
}

export async function askTeamRag(request, env, routes, fetcher = fetch) {
  if (!usesTeamRag(request,env)) return json({error:'Not found.'},404);
  if (env.TEAM_RAG_MODE !== 'cloud-native' && (!env.TEAM_RAG_ACCESS_ISSUER || !env.TEAM_RAG_ACCESS_AUD))
    return json({error:'Team RAG preview is not configured.'},503);
  const requestHost=new URL(request.url).hostname;
  const projectPreview=/^(?:[a-f0-9]{8}|fix-live-rag-topic-routing)\.nti-demo-source2\.pages\.dev$/.test(requestHost);
  const openDemo = env.TEAM_RAG_MODE === 'cloud-native' &&
    (requestHost === PREVIEW_HOST || projectPreview || isMainTeamRag(request,env));
  if (!openDemo && !await authorized(request,env,fetcher))
    return json({error:'Private preview. Sign in first.'},403);
  if (request.method!=='POST') return json({error:'Send questions using POST.'},405);
  const url = new URL(request.url);
  const origin=request.headers.get('origin');
  if (origin && origin!==url.origin) return json({error:'Origin not allowed.'},403);
  let body;
  try {
    const parsed=await readJson(request);
    if (parsed.tooLarge) return json({error:'Question is too long.'},413);
    body=parsed.value;
  } catch { return json({error:'Enter a question.'},400); }
  const question=typeof body?.question==='string'?body.question.trim():'';
  const selection=typeof body?.selection==='string'&&body.selection.length<=240?body.selection:'';
  if (question.length>500 || (!question&&!(selection&&env.TEAM_RAG_MODE==='cloud-native'))) return json({error:'Enter a question of up to 500 characters.'},400);
  if (env.TEAM_RAG_MODE === "cloud-native") {
    const resolve=url=>sourceLink(url,routes);
    const browseTracks=body?.browseTracks===true;
    if(env.NTI_ORCHESTRATION==='semantic-v1'){
      if(!env.AI)return json({error:'Chat model is temporarily unavailable.'},503);
      return json(await orchestrate({
        question,selection,recent:body?.recentUserTurns,browse:browseTracks,
        control:!question&&browseTracks?'browse':body?.control,ai:env.AI,resolve,
        retrieve:async (q,p)=>(await retrieveCloudEvidence(q,env,routes,p?.corpusId
          ?{initiative:p.corpusId,clearTrackCode:true}:undefined)).evidence
      }));
    }
    const accountContext=personalApplicationReply(question);
    if(accountContext)return json(accountContext);
    const eligibility=applicantEligibility(question);
    if(eligibility){
      let selected=selectedCourse(question,selection,resolve,browseTracks);
      const clarification=clarifyCourse(question,selected,resolve);
      if(clarification)return json(clarification);
      const programs=mentionedCoursePrograms(question);
      if(!selected&&programs.length===1){
        const overall=programEligibilityReply(question,eligibility,programs[0],null,resolve);
        if(overall)return json(overall);
      }
      if(!selected&&!programs.length){
        const track=catalogTurn('details',selection,resolve).track;
        if(track)selected={id:selection,track};
      }
      return json(trackEligibilityReply(question,eligibility,selected,resolve,browseTracks));
    }
    const nav=answerNavigation(question,selection,resolve,browseTracks);
    if(nav&&!nav.catalogNoMatch)return json(nav);
    if(!question)return json({error:"Enter a question or choose a catalog item."},400);
    const course=selectedCourse(question,selection,resolve,browseTracks);
    const clarification=clarifyCourse(question,course,resolve);
    if(clarification)return json(clarification);
    const entry=trackRequirements(question,course,resolve,browseTracks);
    if(entry)return json(entry);
    if(course&&env.AI){
      return json(await answerTrack(question,course,resolve,env.AI,browseTracks));
    }
    if(!course&&env.AI){
      const topic=await resolveCatalogIntent(question,resolve,env.AI);
      if(topic)return json(topic);
    }
    if(nav)return json(nav);
    if (!env.NTI_INDEX || !env.NTI_CORPUS || !env.AI)
      return json({error:"Cloudflare RAG storage or model binding is missing."},503);
    try {
      return json(await cloudAnswer(question,env,routes));
    } catch {
      return json({error:"Cloudflare RAG is temporarily unavailable."},502);
    }
  }
  let upstream;
  try {
    upstream=new URL(env.TEAM_RAG_BACKEND_URL);
    if (upstream.protocol!=='https:' || upstream.username || upstream.password ||
        upstream.search || upstream.hash || upstream.pathname!=='/chat' ||
        typeof env.TEAM_RAG_BACKEND_TOKEN!=='string' ||
        env.TEAM_RAG_BACKEND_TOKEN.length<32 ||
        !env.TEAM_RAG_SERVICE_ID || !env.TEAM_RAG_SERVICE_SECRET)
      throw new Error('missing or invalid RAG binding');
  } catch { return json({error:'Team RAG preview is not configured.'},503); }
  try {
    const result=await fetcher(upstream.href,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(90000),
      headers:{
        'content-type':'application/json',
        authorization:'Bearer '+env.TEAM_RAG_BACKEND_TOKEN,
        'CF-Access-Client-Id':env.TEAM_RAG_SERVICE_ID,
        'CF-Access-Client-Secret':env.TEAM_RAG_SERVICE_SECRET
      },
      body:JSON.stringify({
        message:question, lang:/[\u0600-\u06ff]/u.test(question)?'ar':'en',
        session_id:crypto.randomUUID()
      })
    });
    if (result.status===504) return json({error:'Team generation timed out.'},504);
    if (!result.ok) return json({error:'Team RAG is temporarily unavailable.'},502);
    const reply=(await readJson(result,131072)).value;
    if (typeof reply?.answer!=='string' || !reply.answer.trim() || typeof reply.refused!=='boolean' ||
        !Array.isArray(reply.citations)) return json({error:'Invalid team RAG response.'},502);
    const sources=[];
    const seen=new Set();
    for (const citation of reply.citations.slice(0,10)) {
      const path=typeof citation?.url==='string' && sourceLink(citation.url,routes);
      if (path && !seen.has(path) && typeof citation?.title==='string') {
        seen.add(path);
        sources.push({title:citation.title,url:path});
      }
    }
    return json({answer:reply.answer,sources,refused:reply.refused});
  } catch (err) {
    return err?.name==='TimeoutError'
      ? json({error:'Team generation timed out.'},504)
      : json({error:'Team RAG is temporarily unavailable.'},502);
  }
}
