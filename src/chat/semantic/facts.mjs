import pages from '../program-sources.json' with {type:'json'};
import requirements from '../generated-track-requirements.json' with {type:'json'};
import programRules from '../generated-program-eligibility.json' with {type:'json'};
import snapshots from '../generated-track-snapshots.json' with {type:'json'};
import registry from './registration-observations.json' with {type:'json'};
import {yearsFromLine,applicantEligibility} from '../track-eligibility.mjs';
import {entity,programList,tracks,portalList,browseChoices,sourceOf,matchesByTitle} from './entities.mjs';

const bundle=(type,facts=[],evidence=[],extra={})=>({type,facts,evidence:evidence.filter(Boolean),...extra});
const title=t=>t.title+(t.code?' ('+t.code+')':'');
const own=(table,id)=>Object.hasOwn(table,id)?table[id]:undefined;
export const explicitApplicantFact=(app,state)=>{
  const quote=app?.quote;
  if(typeof quote!=='string'||![state.question,...state.recent].some(t=>t.includes(quote)))return null;
  // Only accept structured year values the deterministic fact parser can recover from the user's own phrase.
  const parsed=applicantEligibility(quote+' Can I apply?');
  if(app.study_year!=null&&parsed?.type==='studentYear'&&parsed.year===app.study_year)return {studyYear:parsed.year,role:'student'};
  if(app.years_since_graduation!=null&&parsed?.type==='graduateYears'&&parsed.years===app.years_since_graduation)return {yearsSinceGraduation:parsed.years,role:'graduate'};
  if(app.role==='student'&&parsed?.type==='student')return {role:'student'};
  return null;
};
export function registrationFact(e,now=Date.now(),observations=registry.observations){
  const observation=own(observations,e.id);
  const paths=e.program?[e.url,e.program.overview,e.program.registration,e.program.catalog]:
    [e.overview,e.registration,e.catalog];
  const freshness=observation&&paths.some(path=>path&&(path.startsWith('/')?'https://www.nti.sci.eg'+path:path)===observation.source);
  const checked=Date.parse(observation?.observedAt),until=Date.parse(observation?.validThrough);
  if(freshness&&checked<=now&&now<=until&&until-checked<=7*86400000&&['open','closed'].includes(observation.status))
    return {status:'confirmed_'+observation.status,observedAt:observation.observedAt,validThrough:observation.validThrough,source:observation.source};
  if(e.url)return {status:'unknown',catalogSnapshot:e.closed===true?'closed':'unknown'};
  return {status:'unknown',listedTracks:tracks.filter(t=>t.program.id===e.id).length,
    tracksMarkedClosed:tracks.filter(t=>t.program.id===e.id&&t.closed===true).length};
}

export function resolveEligibility(e,app){
  const program=e.program??e;
  const rule=own(programRules,program.id);
  const sections=e.url?own(requirements,e.id)??[]:[];
  const audience=sections.filter(s=>['eligibility','audience'].includes(s.kind));
  const years=[...new Set(audience.flatMap(s=>s.lines.flatMap(yearsFromLine)))].sort((a,b)=>a-b);
  let finding='not_verified';
  // This is a check against individual published criteria, not an admission decision.
  if(app?.studyYear&&years.length)
    finding=years.includes(app.studyYear)?'study_year_listed_for_track':'study_year_not_listed_for_track';
  else if(app?.role==='student'&&rule?.audience==='graduates')
    finding='programme_requires_graduation';
  else if(app?.studyYear&&rule?.audience==='studentYears')
    finding=rule.years?.includes(app.studyYear)?'study_year_in_general_audience_only':'study_year_not_in_general_audience';
  else if(app?.yearsSinceGraduation!=null&&rule?.maxYearsSinceGraduation)
    finding=app.yearsSinceGraduation>rule.maxYearsSinceGraduation?'outside_programme_graduation_window':'within_programme_graduation_window_only';
  return {finding,applicant:app,programRule:rule?{
    audience:rule.audience,studyYears:rule.years,finalYearOnly:rule.finalYearOnly,
    maxYearsSinceGraduation:rule.maxYearsSinceGraduation
  }:null,trackYears:years,trackRequirements:sections};
}

const targets=(refs,filter)=>refs.map(entity).filter(Boolean).filter(filter);
const selectedProgram=x=>x?.program??(x&&!x.kind?x:undefined);

export function createExecutor({resolve,retrieve,retrieveScoped=retrieve,now=Date.now()}){
  return async function execute(call,state){
    const {name,args}=call;
    const evidence=(label,text,path)=>{const source=sourceOf(label,path,resolve);return source?{title:label,text,source}:null;};
    const needs=(refs)=>refs?.some(x=>!entity(x));
    if(needs(args.entity_ids)||needs(args.track_ids)||needs(args.options)||args.track_ids?.some(id=>!entity(id)?.url)||
      args.program_id&&(!entity(args.program_id)||entity(args.program_id).program||entity(args.program_id).kind)||
      args.entity_id&&args.entity_id!=='browse'&&!entity(args.entity_id)){
      return bundle('unknown_entity');
    }
    const byTrack=t=>!!t.url;
    const bySubject=e=>!e.kind;
    const scoped=entity(args.program_id);
    switch(name){
      case 'knowledge_retrieval':{
        const items=await retrieve(args.query,scoped);
        return bundle('knowledge',[],items);
      }
      case 'compare_programs':{
        const subjects=[...new Set(args.program_ids.map(entity))].filter(p=>p&&!p.program&&!p.kind&&p.overview);
        if(subjects.length<2||subjects.length!==new Set(args.program_ids.map(id=>entity(id)?.id)).size)return bundle('unknown_entity');
        // Keep cross-programme recall separate from programme-scoped evidence.
        // A broad chunk must never be relabelled as evidence for every compared programme.
        const [broad,collected]=await Promise.all([
          Promise.resolve().then(()=>retrieve(args.query,null)).catch(()=>[]),
          Promise.all(subjects.map(async p=>{
            const rule=resolveEligibility(p,null).programRule;
            const anchor=rule&&evidence(p.name,JSON.stringify({program:p.name,publishedEligibility:rule}),p.overview);
            let sources=[];
            try{sources=await retrieveScoped(args.query,p);}catch{}
            return {fact:{id:p.id,title:p.name,aspect:args.aspect,rule,source:anchor?.source},
              items:[...(anchor?[anchor]:[]),...(sources??[]).slice(0,4)].map(item=>({...item,comparisonProgram:p.id}))};
          }))
        ]);
        // Interleave programme evidence, then append unscoped chunks without assigning them to a side.
        const balanced=[];
        for(let i=0;i<5;i++)for(const side of collected)if(side.items[i])balanced.push(side.items[i]);
        return bundle('programme_comparison',collected.map(x=>x.fact),[...balanced,...(broad??[]).slice(0,8)]);
      }
      case 'track_details':{
        const selected=targets(args.track_ids,byTrack);
        return bundle('track_details',selected.map(t=>({id:t.id,title:title(t),program:t.program.name})),
          selected.map(t=>own(snapshots,t.id)?evidence(title(t),snapshots[t.id].slice(0,10000),t.url):null),
          {selection:selected.length===1?selected[0].id:undefined,
           choices:selected.length===1&&state.browse?[
             {id:selected[0].id,title:'Entry requirements',question:'What are the entry requirements?',control:'entry'},
             {id:selected[0].id,title:'Course content',question:'What does this track cover?',control:'content'},
             {id:selected[0].program.id+'/'+selected[0].categoryId,title:'Back to tracks'}
           ]:undefined});
      }
      case 'eligibility':{
        const scoped=args.entity_ids?targets(args.entity_ids,bySubject):args.audience?programList:[];
        const selected=args.audience?scoped.filter(e=>{
          const rule=own(programRules,(e.program??e).id)?.audience;
          return args.audience==='student'?['studentYears','graduatesOrFinalStudents'].includes(rule):
            ['graduates','graduatesOrFinalStudents'].includes(rule);
        }):scoped;
        const app=explicitApplicantFact(args.applicant,state);
        const facts=selected.map(e=>({id:e.id,title:e.title??e.name,...resolveEligibility(e,app)}));
        return bundle('eligibility',facts,selected.flatMap((e,i)=>{
          const data=facts[i],p=e.program??e;
          const scopedRule=e.url&&data.trackYears.length&&app?.studyYear?null:data.programRule;
          const record=(level,item)=>item&&({...item,eligibilityFor:e.id,eligibilityLevel:level});
          return [
            e.url&&data.trackRequirements.length?record('track',evidence(title(e),JSON.stringify({trackYears:data.trackYears,
              trackRequirements:data.trackRequirements,applicant:data.applicant,finding:scopedRule?undefined:data.finding}),e.url)):null,
            scopedRule?record('programme',evidence(p.name,JSON.stringify({programRule:scopedRule,applicant:data.applicant,finding:data.finding}),p.overview)):null
          ];
        }),{selection:selected.length===1?selected[0].id:undefined});
      }
      case 'registration_status':{
        const selected=args.entity_ids?targets(args.entity_ids,bySubject):programList;
        const facts=selected.map(e=>({title:e.title??e.name,id:e.id,...registrationFact(e,now)}));
        return bundle('registration',facts,selected.map((e,i)=>
          evidence(e.title??e.name,JSON.stringify(facts[i]),facts[i].source??e.url??e.registration??e.catalog)));
      }
      case 'portal_links':{
        const program=selectedProgram(scoped);
        const key=program?.portal??args.portal_id??Object.keys(portalList).find(id=>portalList[id].default===true);
        const p=own(portalList,key);
        if(!p)return bundle('unknown_portal');
        const facts=args.actions.map(action=>({action,portal:p.title,canReadPersonalStatus:false,
          path:p[action==='account_status'?'help':action]}));
        const labels={sign_in:'Sign in',create_account:'Create an account',help:'Official help',account_status:'Official account help'};
        return bundle('portal_links',facts,facts.map(f=>f.path?evidence(labels[f.action],JSON.stringify({
          action:f.action,portal:f.portal,canReadPersonalStatus:false
        }),f.path):null));
      }
      case 'catalog_search':{
        const matching=matchesByTitle(args.topic??'',scoped?.id);
        const picks=targets(args.track_ids??[],byTrack).filter(t=>!scoped||t.program.id===scoped.id);
        const selected=[...new Set([...matching,...picks])].slice(0,40);
        const grouped=new Map();
        selected.forEach(t=>{
          const s=sourceOf(title(t),t.url,resolve);if(!s)return;
          if(!grouped.has(t.program.name))grouped.set(t.program.name,[]);
          grouped.get(t.program.name).push(s);
        });
        return bundle('catalog_search',selected.map(t=>({id:t.id,title:title(t),program:t.program.name})),
          selected.map(t=>evidence(title(t),JSON.stringify({title:title(t),program:t.program.name,category:t.category}),t.url)),
          {groups:[...grouped].map(([name,tracks])=>({name,tracks}))});
      }
      case 'catalog_browse':{
        const e=entity(args.entity_id);
        if(e?.url)return execute({name:'track_details',args:{track_ids:[e.id]}},state);
        const choices=browseChoices(args.entity_id??'browse');
        // Catalog choices need official provenance before generation can cite them.
        const choiceEvidence=choices.map(choice=>{
          const item=entity(choice.id);
          const parent=item?.program;
          const path=item?.catalog??item?.overview??item?.url??parent?.catalog??parent?.overview;
          return evidence(choice.title,JSON.stringify({id:choice.id,title:choice.title,
            program:parent?.name??item?.name??null}),path);
        });
        if(!choiceEvidence.some(Boolean)&&e?.id&&pages[e.id])
          choiceEvidence.push(evidence(e.name,JSON.stringify(choices.map(c=>c.title)),e.catalog));
        return bundle('browse',choices.map(x=>({id:x.id,title:x.title})),choiceEvidence,
          {choices,selection:e?.id??'browse'});
      }
      case 'clarify':{
        const options=targets(args.options??[],()=>true);
        return bundle('clarify',options.map(e=>({id:e.id,title:e.title??e.name,program:e.program?.name})),[],{
          choices:options.filter(byTrack).map(t=>({id:t.id,title:t.program.name+' · '+title(t),
            kind:'clarification',control:args.resume==='registration_status'?'registration':'resolve',question:state.question}))
        });
      }
      case 'out_of_scope':return bundle('out_of_scope');
      default:return bundle('unsupported');
    }
  };
}
