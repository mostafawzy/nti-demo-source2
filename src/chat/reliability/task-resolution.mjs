const TASK_TOOLS={
  conversation:new Set(['social','out_of_scope','clarify','explain_concept']),
  discovery:new Set(['search_catalog','list_programs','list_program_tracks']),
  comparison:new Set(['compare_tracks']),
  eligibility:new Set(['get_eligibility']),
  application:new Set(['get_application_steps','get_registration_status','account_links']),
  location:new Set(['find_location','list_locations','read_official_contact_directory']),
  service:new Set(['find_official_service','related_service'])
};

export function resolveEvidenceTask({route={},tool='',targets=[],evidence=[],hits=[]}={}){
  let task='knowledge_qa';
  for(const [name,tools] of Object.entries(TASK_TOOLS))if(tools.has(tool)){task=name;break;}
  if(route.compare||route.bareComparison||tool==='compare_tracks')task='comparison';
  else if(route.catalog||route.browse)task='discovery';
  else if(route.audience||route.applicant)task='eligibility';
  const coveredTargets=targets.filter(target=>evidence.some(row=>
    target.program?row.trackId===target.id:row.programId===target.id||
    row.initiative_id===(target.corpusId??target.id))).map(target=>target.id);
  const missingTargets=targets.filter(target=>!coveredTargets.includes(target.id)).map(target=>target.id);
  return {
    task,tool,queryKind:route.conceptIntent?'concept':route.compound?'compound':'single',
    candidateCount:hits.length,evidenceCount:evidence.length,
    targetCount:targets.length,coveredTargets,missingTargets,
    evidenceCoverage:targets.length?coveredTargets.length/targets.length:(evidence.length?1:0),
    evidenceAvailable:evidence.length>0
  };
}

export function selectResponseStrategy(resolution,{tool='',field=''}={}){
  if(resolution.task==='conversation')return {name:'conversation',tool:'conversation',grounded:false};
  if(resolution.task==='comparison'&&resolution.targetCount>1)
    return {name:'evidence_matrix',tool:'compare_tracks',grounded:true};
  if(resolution.task==='discovery')return {name:'catalog_discovery',tool:'search_catalog',grounded:true};
  if(resolution.task==='eligibility')return {name:'policy_grounded',tool:'get_eligibility',grounded:true};
  if(resolution.task==='location')return {name:'location_grounded',tool:'find_location',grounded:true};
  if(resolution.task==='service')return {name:'service_grounded',tool:'find_official_service',grounded:true};
  if(field==='curriculum')return {name:'curriculum_summary',tool:'track_curriculum',grounded:true};
  return {name:'source_grounded_qa',tool:tool||'search_knowledge',grounded:true};
}
