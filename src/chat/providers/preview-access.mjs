import {isMainTeamRag} from './team-rag.mjs';
const HOST='team-rag-review.nti-sci-eg.pages.dev';
const sameHost=r=>new URL(r.url).hostname===HOST;
const json=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store'}});
export async function previewLogin(request,env){
 if(!sameHost(request)||env.TEAM_RAG_MODE!=='cloud-native')return json({error:'Not found.'},404);
 return new Response(null,{status:303,headers:{location:'/', 'cache-control':'no-store'}});
}
// Only expose an aggregate count; no vectors, data, or access material.
export async function previewStatus(request,env){
 if((!sameHost(request)&&!isMainTeamRag(request,env))||request.method!=='GET'||env.TEAM_RAG_MODE!=='cloud-native'||!env.NTI_INDEX)return json({error:'Not found.'},404);
 try{const x=await env.NTI_INDEX.describe();return json({indexed:x.vectorCount,expected:1123,ready:x.vectorCount===1123});}
 catch{return json({error:'Index status not available.'},503);}
}
