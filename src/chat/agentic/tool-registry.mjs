import {createExecutor} from '../semantic/facts.mjs';
import {locationReply,explicitLocationScope} from '../reliability/facts.mjs';
import {TOOL_SCHEMAS} from '../semantic/tool-contract.mjs';
import {mentionedCoursePrograms,bareProgramMention,hasCourseIntent,programCourseSubject} from '../../catalog.mjs';

const text = {type:'string',minLength:1,maxLength:180};
const originalQuery = {type:'string',minLength:1,maxLength:500};
const id = {type:'string',minLength:1,maxLength:140};
const ids = {type:'array',minItems:1,maxItems:8,items:id};
const custom = [
  ['search_knowledge','Retrieve broad official NTI knowledge for a substantive question.',{query:originalQuery},['query']],
  ['search_website','Find official NTI website pages and source passages relevant to the query.',{query:text},['query']],
  ['search_policies','Retrieve official cross-programme policies; do not scope away shared rules.',{query:text},['query']],
  ['search_procedures','Retrieve official portal and application procedures.',{query:text},['query']],
  ['search_locations','Search the verified NTI premises and Creativa location directory. Choose scope only when the request makes it clear; preserve explicit scope from the original wording.',{query:text,context:{type:'string',maxLength:180},scope:{type:'string',enum:['nti_premises','creativa_hub','all_locations']}},['query']],
  ['search_catalog','Search the canonical programme and track catalog.',{topic:text,program_id:id,track_ids:{...ids,maxItems:35}},[]],
  ['get_program_details','Open a verified programme entry from the canonical catalog.',{entity_id:id},['entity_id']],
  ['get_track_details','Retrieve one or more verified track snapshots.',{track_ids:ids},['track_ids']],
  ['check_eligibility','Check published programme or track eligibility.',{entity_ids:ids,applicant:{type:'object',additionalProperties:false,required:['quote'],properties:{quote:{type:'string',minLength:2,maxLength:100},study_year:{type:'integer',minimum:1,maximum:5},years_since_graduation:{type:'integer',minimum:0,maximum:60},role:{type:'string',enum:['student','graduate']}}},audience:{type:'string',enum:['student','graduate']}},[]],
  ['get_registration_observations','Return catalog registration observations without presenting snapshots as live status.',{entity_ids:ids},[]],
  ['get_portal_links','Return official portal sign-in, account creation, and help links.',{program_id:id,portal_id:{type:'string',enum:['dey','eta','summer','pcb','erp','contact']},actions:{type:'array',minItems:1,maxItems:4,items:{type:'string',enum:['sign_in','create_account','help','account_status']}}},['actions']]
].map(([name,description,properties,required])=>({
  type:'function',function:{name,description,parameters:{type:'object',properties,required,additionalProperties:false}}
}));

const aliases = Object.freeze({
  search_knowledge:'knowledge_retrieval',
  search_website:'knowledge_retrieval',
  search_policies:'knowledge_retrieval',
  search_procedures:'knowledge_retrieval',
  search_catalog:'catalog_search',
  get_program_details:'catalog_browse',
  get_track_details:'track_details',
  check_eligibility:'eligibility',
  get_registration_observations:'registration_status',
  get_portal_links:'portal_links'
});

function fail(code,message){
  return Object.assign(new Error(message),{code});
}
function validValue(schema,value){
  if(schema.type==='object'){
    if(!value||typeof value!=='object'||Array.isArray(value))return false;
    if(schema.additionalProperties===false&&Object.keys(value).some(k=>!Object.hasOwn(schema.properties??{},k)))return false;
    return (schema.required??[]).every(k=>Object.hasOwn(value,k))&&
      Object.entries(value).every(([k,v])=>schema.properties?.[k]&&validValue(schema.properties[k],v));
  }
  if(schema.type==='array')return Array.isArray(value)&&value.length>=(schema.minItems??0)&&
    value.length<=(schema.maxItems??Infinity)&&value.every(v=>validValue(schema.items,v));
  if(schema.type==='integer')return Number.isInteger(value)&&value>=(schema.minimum??-Infinity)&&value<=(schema.maximum??Infinity);
  if(schema.type==='string')return typeof value==='string'&&value.trim().length>=(schema.minLength??0)&&
    value.length<=(schema.maxLength??Infinity)&&(!schema.enum||schema.enum.includes(value))&&
    !/[\u0000-\u001f\u007f]/u.test(value);
  return false;
}
const schemas = new Map([
  ...TOOL_SCHEMAS.map(x=>[x.function.name,x.function.parameters]),
  ...custom.map(x=>[x.function.name,x.function.parameters])
]);
const publicTools = Object.freeze([
  ...TOOL_SCHEMAS.filter(x=>!['knowledge_retrieval','catalog_search','track_details','eligibility',
    'registration_status','portal_links','catalog_browse','general_help','reuse_context'].includes(x.function.name)),
  ...custom
]);
const allowedNames = new Set(publicTools.map(x=>x.function.name));

const socialOnly = /^(?:hi|hello|hey|good morning|good afternoon|good evening|thanks|thank you|صباح الخير|مساء الخير|اهلا|أهلا|ازيك|إزيك|شكرا|شكرًا|مع السلامة|باي)[!.؟\s]*$/iu;
const tokens = value => String(value??'').normalize('NFKC').toLowerCase()
  .replace(/[ً-ٰٟ]/gu,'').replace(/[أإآ]/gu,'ا').replace(/ة/gu,'ه')
  .match(/[\p{L}\p{N}]{2,}/gu)??[];
const relevance = (query,item) => {
  const wanted=[...new Set(tokens(query))];
  if(!wanted.length)return 0;
  const haystack=new Set(tokens([item?.title,item?.text,item?.content,item?.snippet].filter(Boolean).join(' ')));
  return wanted.filter(token=>haystack.has(token)).length/wanted.length;
};
const resultEvidence = result => [
  ...(Array.isArray(result?.evidence)?result.evidence:[]),
  ...(Array.isArray(result?.items)?result.items:[]),
  ...(Array.isArray(result?.retrieved)?result.retrieved:[])
];
const queryFamily = query => {
  if(/\b(?:compare|versus|vs|difference between)\b|الفرق بين|قارن|مقارنه/u.test(query))return 'comparison';
  if(/\b(?:address|location|office|branch|headquarters|where is)\b|عنوان|عناوين|مقر|مقرات|موقع|مواقع|فروع/u.test(query))return 'location';
  if(/\b(?:eligible|eligibility|requirements|qualify|who can apply)\b|شروط|مؤهل|ينفع اقدم|اقدر اقدم/u.test(query))return 'eligibility';
  if(/\b(?:registration|apply|application|sign.?up)\b|التسجيل|التقديم|اسجل|اقدم/u.test(query))return 'application';
  if(/\b(?:programs|programmes|tracks|catalog|courses)\b|البرامج|المسارات|التراكات|الكورسات/u.test(query))return 'discovery';
  return 'knowledge';
};
const toolFamily = name => ({
  search_locations:'location',find_location:'location',list_locations:'location',
  compare_programs:'comparison',compare_tracks:'comparison',
  check_eligibility:'eligibility',eligibility:'eligibility',
  get_registration_observations:'application',registration_status:'application',
  search_catalog:'discovery',catalog_search:'discovery',get_program_details:'discovery',catalog_browse:'discovery'
}[name]??'knowledge');
function reconcileWithOriginalQuery(result,toolName,query,chunks){
  const toolEvidence=resultEvidence(result);
  const bestIndependent=Math.max(0,...chunks.map(item=>relevance(query,item)));
  const bestTool=Math.max(0,...toolEvidence.map(item=>relevance(query,item)));
  const expected=queryFamily(query),selected=toolFamily(toolName);
  const taskMismatch=expected!=='knowledge'&&expected!==selected;
  const expectedScope=toolName==='search_locations'?explicitLocationScope(query):null;
  const actualScope=toolName==='search_locations'?result?.scope??null:null;
  const scopeMismatch=!!expectedScope&&!!actualScope&&expectedScope!==actualScope;
  const likelyMisroute=taskMismatch||scopeMismatch||bestIndependent>=0.3&&
    (['out_of_scope','clarify'].includes(toolName)||bestIndependent>bestTool+0.15);
  return {
    ...result,
    independent_retrieval:{
      query,
      evidence:chunks,
      evidence_count:chunks.length,
      best_query_coverage:Number(bestIndependent.toFixed(3)),
      tool_evidence_count:toolEvidence.length,
      tool_evidence_coverage:Number(bestTool.toFixed(3)),
      comparison:{
        expected_task:expected,
        selected_tool_family:selected,
        task_mismatch:taskMismatch,
        expected_scope:expectedScope,actual_scope:actualScope,scope_mismatch:scopeMismatch,
        status:!chunks.length?'insufficient_independent_evidence':likelyMisroute?'possible_tool_misroute':
          bestIndependent>bestTool+0.15?'independent_chunks_more_relevant':'no_clear_retrieval_conflict',
        requires_model_review:true
      }
    }
  };
}


/**
 * Create one registry per request. The semantic executor and all adapters share
 * only this request's state; no conversation/user data is stored at module scope.
 *
 * retrieve(query, program) must preserve the original query as a broad retrieval
 * path. Any rewritten or entity-scoped search belongs inside that adapter as an
 * additional path, never as a replacement.
 */
export function createAgentToolRegistry({resolve,retrieve,now=Date.now,state={},originalQuery}={}){
  if(typeof resolve!=='function')throw new TypeError('Tool registry requires a source resolver.');
  if(typeof retrieve!=='function')throw new TypeError('Tool registry requires a knowledge retrieval adapter.');
  const requestState=state&&typeof state==='object'?state:{};
  const original=String(originalQuery??requestState.question??'').trim();
  const retrievalCache=new Map();
  const pathCache=new Map();
  const retrievePath=(query,program)=>{
    const key=JSON.stringify([query,program?.id??null]);
    if(pathCache.has(key))return pathCache.get(key);
    const pending=Promise.resolve().then(()=>retrieve(query,program)).catch(error=>{
      pathCache.delete(key);
      throw error;
    });
    pathCache.set(key,pending);
    return pending;
  };
  const retrieveWithRecallFloor=async(query,program)=>{
    const key=JSON.stringify([query,program?.id??null]);
    if(retrievalCache.has(key))return retrievalCache.get(key);
    const paths=[];
    if(original)paths.push({query:original,program:null});
    if(!original&&program)paths.push({query,program:null});
    if(query!==original||program)paths.push({query,program:program??null});
    if(!paths.length)paths.push({query,program:program??null});
    const unique=[...new Map(paths.map(path=>[JSON.stringify([path.query,path.program?.id??null]),path])).values()];
    const pending=Promise.allSettled(unique.map(path=>retrievePath(path.query,path.program)));
    const result=pending.then(results=>{
      const fulfilled=results.filter(x=>x.status==='fulfilled').map(x=>Array.isArray(x.value)?x.value:[]);
      if(!fulfilled.length||results.every(x=>x.status==='rejected'))throw results.find(x=>x.status==='rejected')?.reason??new Error('Retrieval failed');
      const merged=fulfilled.flat();
      return [...new Map(merged.map((item,index)=>[
        item?.chunk_id??item?.id??JSON.stringify([item?.source?.url,item?.title,item?.text,index]),item
      ])).values()];
    }).catch(error=>{retrievalCache.delete(key);throw error;});
    retrievalCache.set(key,result);
    return result;
  };
  const executeSemantic=createExecutor({resolve,retrieve:retrieveWithRecallFloor,retrieveScoped:retrievePath,now});

  function validate(name,args){
    const schema=schemas.get(name);
    if(!schema||!allowedNames.has(name))throw fail('UNKNOWN_TOOL','Tool is not allow-listed.');
    if(!validValue(schema,args))throw fail('INVALID_TOOL_ARGUMENTS','Tool arguments do not match the registered schema.');
    return true;
  }

  async function execute(name,args,options={}){
    validate(name,args);
    if(name==='search_locations'){
      const locationQuery=original||args.query;
      const ar=/[\p{Script=Arabic}]/u.test(locationQuery);
      const [result,retrieved]=await Promise.all([
        Promise.resolve(locationReply(locationQuery,ar,resolve,args.context??'',args.scope??null)),
        retrieveWithRecallFloor(args.query,null)
      ]);
      const directoryEvidence=(result?.sources??[]).map(source=>({
        title:source.title,text:result.answer,source:{url:source.url},evidenceType:'structured_location_directory',locationScope:result?.scope??null
      }));
      const locationResult = {
        type:'locations',
        answer:result?.answer??null,
        evidence:[...directoryEvidence,...retrieved],
        retrieved,scope:result?.scope??explicitLocationScope(locationQuery)??null,
        sources:result?.sources??[],
        disposition:result?.disposition??'not_found',
        completeness:result?.completeness??null,
        data_version:result?.data_version??null
      };
      // Structured location tools are not exempt from checking whether the
      // selected tool matches the user's actual task (e.g. a comparison
      // accidentally routed to locations).
      if(original&&!socialOnly.test(original)){
        try{
          const independent=await retrievePath(original,null);
          return reconcileWithOriginalQuery(locationResult,name,original,independent);
        }catch{
          return reconcileWithOriginalQuery(locationResult,name,original,[]);
        }
      }
      return locationResult;
    }
    const bareProgram=name==='search_catalog'?bareProgramMention(original):null;
    const semanticName=bareProgram?'catalog_browse':aliases[name]??name;
    let semanticArgs=bareProgram?{entity_id:bareProgram}:args;
    if(bareProgram){
      semanticArgs={entity_id:bareProgram};
    }else if(name==='search_knowledge'||name==='search_website'||name==='search_policies'||name==='search_procedures'){
      semanticArgs={query:args.query};
    }else if(name==='search_catalog'){
      const mentioned=mentionedCoursePrograms(original);
      const programId=args.program_id??(mentioned.length===1?mentioned[0]:undefined);
      const asksForTracks=/\b(?:courses?|tracks?|programmes?)\b|كورسات|دورات|مسارات|تراكات|تراك/u.test(original);
      semanticArgs={topic:programId&&asksForTracks?(programCourseSubject(original)||'courses'):args.topic,...(programId?{program_id:programId}:{}),...(args.track_ids?{track_ids:args.track_ids}:{})};
    }else if(name==='get_program_details'){
      semanticArgs={entity_id:args.entity_id};
    }else if(name==='get_track_details'){
      semanticArgs={track_ids:args.track_ids};
    }else if(name==='check_eligibility'){
      semanticArgs={...(args.entity_ids?{entity_ids:args.entity_ids}:{}),...(args.applicant?{applicant:args.applicant}:{}),...(args.audience?{audience:args.audience}:{})};
    }else if(name==='get_registration_observations'){
      semanticArgs={...(args.entity_ids?{entity_ids:args.entity_ids}:{})};
    }else if(name==='get_portal_links'){
      semanticArgs={...(args.program_id?{program_id:args.program_id}:{}),...(args.portal_id?{portal_id:args.portal_id}:{}),actions:args.actions};
    }
    const result=await executeSemantic({name:semanticName,args:semanticArgs},options.state??requestState);
    // Always run an independent, unfiltered chunk search against the user's
    // original message. Tool selection is a proposal, not a retrieval boundary.
    if(original&&!socialOnly.test(original)){
      try{
        const independent=await retrievePath(original,null);
        return reconcileWithOriginalQuery(result,name,original,independent);
      }catch(error){
        return {...result,independent_retrieval:{query:original,evidence:[],evidence_count:0,
          comparison:{status:'independent_retrieval_failed',requires_model_review:true},
          error_code:typeof error?.code==='string'?error.code:'retrieval_failed'}};
      }
    }
    return result;
  }

  return Object.freeze({
    tools:publicTools,
    has:name=>allowedNames.has(name),
    validate,
    execute
  });
}
