import test from 'node:test';
import assert from 'node:assert/strict';
import {askTeamRag,usesTeamRag} from '../src/chat/providers/team-rag.mjs';
const enc = new TextEncoder();
const {privateKey,publicKey}=await crypto.subtle.generateKey({
  name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'
},true,['sign','verify']);
const jwk={...await crypto.subtle.exportKey('jwk',publicKey),kid:'unit-test',alg:'RS256'};
const env={
  TEAM_RAG_HOST:'rag-private.example.pages.dev',TEAM_RAG_ACCESS_ISSUER:'https://test-team.cloudflareaccess.com',
  TEAM_RAG_ACCESS_AUD:'aud-unit',TEAM_RAG_BACKEND_URL:'https://private-backend.example.org/chat',
  TEAM_RAG_BACKEND_TOKEN:'x'.repeat(32),TEAM_RAG_SERVICE_ID:'test-id',TEAM_RAG_SERVICE_SECRET:'test-secret'
};
const base='https://'+env.TEAM_RAG_HOST;
async function jwt(claims={}) {
  const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const text=b64({alg:'RS256',kid:jwk.kid})+'.'+b64({
    iss:env.TEAM_RAG_ACCESS_ISSUER,aud:[env.TEAM_RAG_ACCESS_AUD],
    exp:Math.floor(Date.now()/1000)+500,email:'tester@example.org',...claims
  });
  return text+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',privateKey,enc.encode(text))).toString('base64url');
}
const ok=await jwt();
function request({host=base,token=ok,origin=base,method='POST',body={question:'مدة HireReady؟'}}={}) {
  return new Request(host+'/api/ask',{method,headers:{
    'content-type':'application/json',...(origin?{origin}:{}),...(token?{'cf-access-jwt-assertion':token}:{})
  },...(method==='POST'?{body:JSON.stringify(body)}:{})});
}
function mockBackend({status=200, body={answer:'المدة في المصدر [1].',refused:false,citations:[
  {title:'HireReady',url:'https://www.nti.sci.eg/dey/HireReady.html'},
  {title:'duplicate',url:'https://www.nti.sci.eg/dey/HireReady.html'},
  {title:'nonofficial',url:'https://other.example.org/untrusted'},
]}}={}) {
  let forwarded=[];
  const f=async (url,options)=>{
    if(url.endsWith('/cdn-cgi/access/certs'))return Response.json({keys:[jwk]});
    forwarded.push({url,options});return Response.json(body,{status});
  };
  return {f,forwarded};
}
test('hostname isolates the unchanged defaults',async()=>{
  const req=request({host:'https://nti-sci-eg.pages.dev'});
  const {f,forwarded}=mockBackend();
  assert.equal(usesTeamRag(req,env),false);
  assert.equal(usesTeamRag(request(),{}),false);
  assert.equal((await askTeamRag(req,env,{},f)).status,404);
  assert.equal(forwarded.length,0);
});
test('missing, tampered, wrong audience, expired JWTs cannot call the backend',async()=>{
  const {f,forwarded}=mockBackend();
  for(const token of ['',ok.slice(0,ok.lastIndexOf('.')+1)+'xx',await jwt({aud:['wrong']}),await jwt({exp:1})]) {
    assert.equal((await askTeamRag(request({token}),env,{},f)).status,403);
  }
  assert.equal(forwarded.length,0);
});
test('valid gated request forwards only the team contract and maps safe sources',async()=>{
  const {f,forwarded}=mockBackend();
  const res=await askTeamRag(request(),env,{"/dey/HireReady.html":"/dey/HireReady.html"},f);
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{answer:'المدة في المصدر [1].',
    sources:[{title:'HireReady',url:'/dey/HireReady.html'}],refused:false});
  assert.equal(forwarded.length,1);
  const req=forwarded[0];
  assert.equal(req.url,env.TEAM_RAG_BACKEND_URL);
  assert.equal(req.options.redirect,'error');
  assert.equal(req.options.headers.authorization,'Bearer '+env.TEAM_RAG_BACKEND_TOKEN);
  assert.equal(req.options.headers['CF-Access-Client-Id'],env.TEAM_RAG_SERVICE_ID);
  assert.equal(req.options.headers['CF-Access-Client-Secret'],env.TEAM_RAG_SERVICE_SECRET);
  assert.equal(req.options.headers['cf-access-jwt-assertion'],undefined);
  assert.deepEqual(Object.keys(JSON.parse(req.options.body)).sort(),['lang','message','session_id']);
  assert.equal(JSON.parse(req.options.body).lang,'ar');
  assert.equal(res.headers.get('cache-control'),'no-store');
});
test('blocks cross-origin, oversize, wrong method and missing secret',async()=>{
  const {f,forwarded}=mockBackend();
  const cases=[
    [request({origin:'https://foreign.example'}),env,403],
    [request({method:'GET'}),env,405],
    [request({body:{question:'x'.repeat(4097)}}),env,413],
    [request({body:{question:'  '}}),env,400],
    [request(),{...env,TEAM_RAG_BACKEND_TOKEN:''},503],
    [request(),{...env,TEAM_RAG_BACKEND_URL:'http://private-backend.example.org/chat'},503],
  ];
  for(const [req,e,code] of cases) assert.equal((await askTeamRag(req,e,{},f)).status,code);
  assert.equal(forwarded.length,0);
});
test('timeouts and upstream failures never fall back to Gemma',async()=>{
  for(const [upstream,expected] of [[502,502],[504,504],[200,502]]) {
    const {f,forwarded}=mockBackend({status:upstream,body:{}});
    assert.equal((await askTeamRag(request(),env,{},f)).status,expected);
    assert.equal(forwarded.length,1);
  }
});

test('dedicated alias stays closed before any backend or access setup',async()=>{
  const req=request({host:'https://team-rag-review.nti-sci-eg.pages.dev'});
  const {f,forwarded}=mockBackend();
  assert.equal(usesTeamRag(req,{}),true);
  assert.equal((await askTeamRag(req,{}, {},f)).status,503);
  assert.equal(usesTeamRag(request({host:'https://nti-sci-eg.pages.dev'}),{TEAM_RAG_HOST:'nti-sci-eg.pages.dev'}),false);
  assert.equal(forwarded.length,0);
});

test('the dedicated native demo does not require the old access code',async()=>{
  const {f,forwarded}=mockBackend();
  const native=request({host:'https://team-rag-review.nti-sci-eg.pages.dev',origin:'https://team-rag-review.nti-sci-eg.pages.dev',token:''});
  const res=await askTeamRag(native,{TEAM_RAG_MODE:'cloud-native'}, {},f);
  assert.equal(res.status,503);
  assert.match((await res.json()).error,/storage or model binding/);
  assert.equal(forwarded.length,0);
});

test('main demo opts in with a production-only flag while other hosts stay isolated',async()=>{
  const host='https://nti-sci-eg.pages.dev';
  const preview='https://team-rag-review.nti-sci-eg.pages.dev';
  const conf={TEAM_RAG_MODE:'cloud-native',NTI_ORCHESTRATION:'semantic-v1',
    AI:{run(){throw new Error('Exact source lookup does not require the model');}}};
  const askOn=(domain,q='PCB')=>new Request(domain+'/api/ask',{method:'POST',headers:{'content-type':'application/json',origin:domain},body:JSON.stringify({question:q})});
  assert.equal(usesTeamRag(askOn(host),conf),false);
  const enabled={...conf,NTI_TEAM_RAG_MAIN:'enabled'};
  const deploymentHost='https://rag-performance-refactor.nti-demo-source2.pages.dev';
  const deploymentConfig={...enabled,NTI_TEAM_RAG_MAIN_HOST:'rag-performance-refactor.nti-demo-source2.pages.dev'};
  assert.equal(usesTeamRag(askOn(deploymentHost),deploymentConfig),true);
  assert.equal(usesTeamRag(askOn(host),enabled),true);
  assert.equal(usesTeamRag(askOn('https://another.nti-sci-eg.pages.dev'),enabled),false);
  const main=await askTeamRag(askOn(host),enabled,{});
  const alias=await askTeamRag(askOn(preview),conf,{});
  assert.equal(main.status,200);
  assert.equal(alias.status,200);
  const actual=await main.json();
  assert.equal(actual.refused,false);
  assert.ok(actual.sources.some(e=>e.url.endsWith('/pcbfab/')));
  assert.deepEqual(actual,await alias.json());
});
