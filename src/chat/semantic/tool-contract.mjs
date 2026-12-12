const ref={type:'string',maxLength:140,description:'Exact ID from server directory or active selection'};
const refs={type:'array',minItems:1,maxItems:8,items:ref};
const short={type:'string',minLength:1,maxLength:180};
const portal={type:'string',enum:['dey','eta','summer','pcb','erp','contact']};
const fact={type:'object',additionalProperties:false,required:['quote'],properties:{
  quote:{type:'string',minLength:2,maxLength:100,description:'Verbatim short phrase from user text, never an inference'},
  study_year:{type:'integer',minimum:1,maximum:5},years_since_graduation:{type:'integer',minimum:0,maximum:60},
  role:{type:'string',enum:['student','graduate']}
}};
const tool=(name,description,properties,required=[])=>({type:'function',function:{name,description,
  parameters:{type:'object',properties,required,additionalProperties:false}}});
export const TOOL_SCHEMAS=[
  tool('knowledge_retrieval','Retrieve official NTI knowledge for substantive questions; call once per explicit program when comparing. Use a grounded short query.',{query:short,program_id:ref},['query']),
  tool('catalog_search','Find catalog tracks by subject; use short English catalog keywords and relevant verified directory IDs. Not for registration or details.',{topic:short,program_id:ref,track_ids:{...refs,maxItems:35}}),
  tool('compare_programs','Compare two or more named NTI programs. Use for broad comparisons and differences. Specify what the user wishes to compare.',{program_ids:{...refs,minItems:2,maxItems:4},aspect:{type:'string',enum:['overview','eligibility','duration','delivery','other']},query:short},['program_ids','aspect','query']),
  tool('track_details','Retrieve exact track popup snapshots by verified track keys. Compare by providing multiple verified keys.',{track_ids:refs},['track_ids']),
  tool('eligibility','Check published eligibility for the specified program or track; include applicant facts only when explicitly stated. For discovery by audience, select student or graduate without inventing a field or year.',{entity_ids:refs,applicant:fact,audience:{type:'string',enum:['student','graduate']}}),
  tool('registration_status','Look up registration evidence for verified program or track IDs. If omitted, list programs. Unknown never means open.',{entity_ids:refs}),
  tool('portal_links','Return official portal links. Use account_status for personal application status/visibility; no authentication or account lookup is possible.',{program_id:ref,portal_id:portal,actions:{type:'array',minItems:1,maxItems:4,
    items:{type:'string',enum:['sign_in','create_account','help','account_status']}}},['actions']),
  tool('catalog_browse','Return catalog choices for a program/category or the catalog root.',{entity_id:ref}),
  tool('clarify','Only when context cannot disambiguate. Include verified alternative candidate IDs, if known, and the intended action to resume.',{options:refs,resume:{type:'string',enum:['registration_status','track_details','eligibility','knowledge_retrieval']}}),
  tool('reuse_context','The CURRENT message is an actual follow-up whose referent is missing from its text. Only select when prior conversation is necessary to interpret it; never for a greeting or standalone question.',{}),
  tool('general_help','Greet or acknowledge a greeting or thanks, or provide explain technical concepts, give a learning roadmap or beginner study tips, or offer basic career guidance relevant to training. No official NTI fact.',{kind:{type:'string',enum:['social','learning']}},['kind']),
  tool('out_of_scope','Use only when unrelated to NTI; no knowledge or action needed.',{})
];
const schemas=new Map(TOOL_SCHEMAS.map(t=>[t.function.name,t.function.parameters]));
export function valid(schema,value){
  switch(schema.type){
    case 'object': return !!value&&typeof value==='object'&&!Array.isArray(value)&&
      Object.keys(value).every(k=>Object.hasOwn(schema.properties,k)&&valid(schema.properties[k],value[k]))&&
      (schema.required??[]).every(k=>Object.hasOwn(value,k));
    case 'array':return Array.isArray(value)&&value.length>=schema.minItems&&value.length<=schema.maxItems&&value.every(v=>valid(schema.items,v));
    case 'integer':return Number.isInteger(value)&&value>=schema.minimum&&value<=schema.maximum;
    case 'string':return typeof value==='string'&&value.trim().length>=(schema.minLength??1)&&value.length<=(schema.maxLength??200)&&
      (!schema.enum||schema.enum.includes(value))&&!/[\u0000-\u001f\u007f]/u.test(value);
    default:return false;
  }
}
export function validatePlan(calls){
  if(!Array.isArray(calls)||!calls.length||calls.length>5)return null;
  const seen=new Set(),result=[];
  for(const call of calls){
    const f=call?.function??call;
    let args=f?.arguments??f?.args??{};
    if(typeof args==='string'){if(args.length>2500)return null;try{args=JSON.parse(args);}catch{return null;}}
    const schema=schemas.get(f?.name);
    if(!schema||!valid(schema,args))return null;
    const sig=JSON.stringify([f.name,args]);
    if(!seen.has(sig)){seen.add(sig);result.push({name:f.name,args});}
  }
  if(result.length>1&&result.some(x=>['clarify','out_of_scope','reuse_context','general_help'].includes(x.name)))return null;
  return result;
}
