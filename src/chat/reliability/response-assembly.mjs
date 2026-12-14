import {tracks} from '../semantic/entities.mjs';
import {official} from './facts.mjs';

const CONTACT='https://www.nti.sci.eg/contact_us.html';
const unique=values=>[...new Set(values)];
const sourceKey=source=>new URL(source.url,CONTACT).href;
const normalizedUrl=value=>{
  try{const url=new URL(value,CONTACT);url.searchParams.sort();return url.pathname+url.search+url.hash;}
  catch{return '';}
};

export function trackIdsFromList(reply){
  const urls=(reply?.trackList?.groups??[]).flatMap(group=>group.tracks??[])
    .map(track=>normalizedUrl(track.url)).filter(Boolean);
  return unique(tracks.filter(track=>urls.includes(normalizedUrl(track.url))).map(track=>track.id));
}

export function programIdsFromList(reply){
  const ids=new Set(trackIdsFromList(reply));
  return unique(tracks.filter(track=>ids.has(track.id)).map(track=>track.program.id));
}

export function safeSources(rows,origin,routes,resolveSource){
  const seen=new Set(),out=[];
  for(const source of rows??[]){
    let url='';
    if(official(source?.url))url=resolveSource(source.url,routes,origin)??'';
    else{
      try{
        const candidate=new URL(source?.url,origin);
        if(candidate.origin===origin&&official(candidate.pathname+candidate.search+candidate.hash))url=candidate.href;
      }catch{}
    }
    if(!url)continue;
    const row={...source,url},key=sourceKey(row);
    if(seen.has(key))continue;
    seen.add(key);out.push(row);
  }
  return out;
}

// Own the final response boundary: presentation, compatibility state and source
// filtering are assembled once after all operations have completed.
export function assembleResponse({
  reply,lang,question,greeted=false,active=[],resetHistory=false,state,
  audienceFilter,pending,nextTopic,path,trace,origin,routes,resolveSource,presentReply,
  conversationTurns:makeTurns,entity:findEntity
}){
  const disposition=reply.disposition??(reply.refused?'insufficient_evidence':'supported');
  const response=presentReply(reply,lang==='ar',greeted);
  const inlineSourcePaths=new Set([...String(response.answer??'').matchAll(/\\[[^\\]]+\\]\\(([^)\\s]+)\\)/gu)]
    .map(([,url])=>normalizedUrl(url)).filter(Boolean));
  const listedTracks=trackIdsFromList(response);
  const listedPrograms=programIdsFromList(response);
  const choices=unique([
    ...(Array.isArray(response.choices)
      ?response.choices.flatMap(choice=>findEntity(choice.id)?[findEntity(choice.id).id]:[])
      :[]),
    ...listedTracks
  ]).slice(0,40);
  const ids=unique([
    ...active.map(item=>item.id),
    ...(findEntity(response.selection)?[response.selection]:[])
  ]).slice(0,40);
  const programIds=listedPrograms.length
    ?listedPrograms
    :(resetHistory?[]:state?.programIds??[]);
  const turns=makeTurns([
    ...(resetHistory?[]:state?.turns??[]),
    {user:question,assistant:response.answer}
  ]);
  const operationMap={
    list_programs:'directory',list_program_tracks:'directory',find_location:'directory',
    find_official_service:'entity_facts',get_eligibility:'eligibility',
    get_application_steps:'application',get_registration_status:'application',account_links:'application',
    compare_tracks:'compare',search_catalog:'search',search_knowledge:'search',
    explain_concept:'converse',social:'converse'
  };
  const operation=trace.actions.map(action=>operationMap[action.tool]).filter(Boolean).at(-1)??null;
  const activeTracks=ids.filter(id=>findEntity(id)?.program);
  const activePrograms=ids.filter(id=>findEntity(id)&&!findEntity(id).program);
  const filters={
    ...(audienceFilter?.audience?{audience:audienceFilter.audience}:{}),
    ...(typeof audienceFilter?.funded==='boolean'?{funded:audienceFilter.funded}:{})
  };
  const stateOut=response.historyBoundary?null:{
    v:2,active:{programs:activePrograms,tracks:activeTracks},
    result_set:{operation,filters,programs:programIds,query:nextTopic||'',data_version:response.data_version??null,
      count:Number.isInteger(response.completeness?.returned)?response.completeness.returned:
        (listedTracks.length||choices.length)},
    pending_state:{action:pending,missing:[],options:choices},
    profile:{},topic:nextTopic,turns,
    // Minimal v1 aliases: active entity IDs and filters only. v1 input sessions remain accepted.
    ...audienceFilter,ids,pending
  };
  const responseMode=response.response_mode??(
    response.historyBoundary||path==='social'?'conversation':
    disposition==='clarification_required'||path==='clarify'?'clarification':
    trace.actions.some(action=>action.tool==='explain_concept')?'general':
    response.completeness?.complete?'complete':
    path==='track_field'?'summary':
    path==='semantic'?'grounded':'direct'
  );
  return {
    disposition,
    body:{
      ...response,response_mode:responseMode,disposition,state:stateOut,
      sources:safeSources(response.sources??[],origin,routes,resolveSource).filter(source=>!inlineSourcePaths.has(normalizedUrl(source.url)))
    }
  };
}

