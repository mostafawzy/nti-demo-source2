import {budgets} from './budgets.mjs';
import {entity,programList} from '../semantic/entities.mjs';
import {discoveryPlan,plannerMessages,selectEntities,validateUnderstanding} from './understanding.mjs';
import {isProgram,isTrack,shortTrack,matchingPrograms} from './facts.mjs';
import {applicantEligibility} from '../track-eligibility.mjs';
import {applicationTopic,comparisonAction,resolveActions} from './routing.mjs';

export async function compilePlan({route,state,browseTrack,field,wantedKind,trace,run,direct,target,previousTracks,missingTechnical,personal}){
    const {q,programs:knownPrograms,named:namedTracks}=route;
    let plan=direct?{topicChange:!previousTracks.some(t=>t.id===target?.id),actions:[
      {tool:field==='curriculum'||field==='prerequisites'&&!missingTechnical?'get_track_details':'get_eligibility',ids:[target.id],
        query:missingTechnical?'Who may apply for '+shortTrack(target)+'? Summarize the published applicant audience only.':q,followUp:!namedTracks.length}]}:null;
    const applicant=applicantEligibility(q);
    if(!plan&&applicant?.type==='graduate'&&applicant.faculty&&!knownPrograms.length&&!namedTracks.length&&!route.status&&!route.compound){
      plan={topicChange:true,actions:[{tool:'get_eligibility',ids:[],query:q,audience:'graduates',followUp:false}]};
      trace.localPlan='graduate_faculty_discovery';
    }
    if(!plan&&route.conceptIntent){
      plan={topicChange:true,actions:[{tool:'search_knowledge',ids:[],query:q,topic:'',followUp:false}]};
      trace.localPlan='concept_knowledge';
    }
    if(!plan&&!run&&!browseTrack&&!route.status&&!route.trackStatus&&!route.compound&&!route.compare&&!knownPrograms.length&&!namedTracks.length){
      const audienceText=String(q??'').normalize('NFKC').toLowerCase()
        .replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
        .replace(/[\u064b-\u065f]/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
      const audience=/graduates?|alumni|degree holders|الخريجين|خريجين|الخريجات|خريجات/.test(audienceText)?'graduates':
        /students?|undergraduates?|الطلبه|الطلاب|الطالبات|طلبه|طلاب|طالبات/.test(audienceText)?'students':null;
      const directoryIntent=/program|programme|course|training|opportunit|scholarship|grant|منح|المنح|منحه|منحة|برامج|برنامج|تدريب|فرص|مسارات/.test(audienceText);
      const personalRequest=/\b(?:can i apply|am i eligible|my eligibility|eligibility for me)\b|انا|هل ينفع|اقدر|ممكن اقدم|شروط التقديم|اهليتي|مؤهل اقدم/u.test(audienceText);
      if(audience&&directoryIntent&&!personalRequest){
        const funded=/scholarship|grant|funded|free|منح|المنح|منحه|منحة|مموله|ممول|مجاني|مجانيه/.test(audienceText);
        plan={topicChange:true,actions:[{tool:'get_eligibility',ids:[],query:q,audience,funded,scope:'all',followUp:false}]};
        trace.localPlan='audience_directory';
      }
    }
    if(!plan&&route.applicationIntent&&!route.applicant&&!route.status&&!route.compound){
      plan={topicChange:true,actions:[{tool:'get_application_steps',ids:[],query:q,topic:applicationTopic(q)}]};
      trace.localPlan='application_intent';
    }
    if(!plan&&!browseTrack&&!state.pending&&route.bareComparison){
      trace.localPlan='program_comparison';
      plan={topicChange:true,actions:[comparisonAction(route)]};
    }
    const structuredIntent=route.programs.length>0||route.tracks.length>0||route.status||
      route.applicant||route.applicationIntent||route.compare||state.pending||state.audience||state.ids.length>0||state.choices.length>0||personal;
    // Explicit course/program discovery is a deterministic catalog operation.
    // Keep semantic planning for audience filters, personal eligibility and mixed intents.
    if(!plan&&route.catalog&&!route.applicant&&!route.applicationIntent&&!route.status&&!route.trackStatus&&
       !route.compound&&!state.pending&&!state.turns.length&&!state.audience&&!state.ids.length&&!state.choices.length&&!applicant&&!personal&&
       !knownPrograms.length&&!namedTracks.length&&!/\\b(?:students?|undergraduates?|graduates?|alumni)\\b|الطلبه|الطلاب|الطالبات|الخريجين|خريجات|خريجين|للطلاب|للطلبه|للخريجين|للخريجات/u.test(q)){
      plan={topicChange:true,actions:[{tool:'search_catalog',ids:[],query:q,topic:q,followUp:false}]};
      trace.localPlan='direct_search_catalog';
    }
    if(!plan&&run)try{
      // Let the planner classify structured workflows and open-ended requests.
      // Retrieval tools still enforce official-source evidence before answering.
      const budget=budgets(q,{targets:knownPrograms,parts:route.compound?2:1});
      const raw=await run('understanding',plannerMessages(q,state,route),budget.planner);
      plan=discoveryPlan(raw,q)??validateUnderstanding(raw,q,state,route);
      if(!plan)trace.understandingFailure=raw?'invalid_plan':trace.format.at(-1)?.status??'empty';
    }catch(error){trace.understandingFailure=error.truncated?'output_truncated':'provider_error';}
    if(!plan&&!structuredIntent){
      const tool=route.catalog?'search_catalog':'search_knowledge';
      plan={topicChange:true,actions:[{tool,ids:[],query:q,topic:route.catalog?q:'',followUp:false}]};
      trace.localPlan='direct_'+tool;
    }
    const actions=resolveActions(route,plan,{browseTrack,state,field,wantedKind,direct});
    const steps=actions.map(original=>{
      const action={...original};
      const independent=actions.length>1&&['search_catalog','search_knowledge','get_track_details','find_official_service','find_location'].includes(action.tool);
      let targets=selectEntities(action,q,state,route);
      if(action.tool==='search_knowledge'&&route.conceptIntent)targets=[];
      if(independent)targets=action.ids.map(entity).filter(Boolean);
      if(action.scope!=='all'&&browseTrack&&!route.tracks.length&&!knownPrograms.length&&!['social','out_of_scope'].includes(action.tool))
        targets=[browseTrack];
      const offered=action.scope!=='all'&&action.followUp&&state.pending&&state.choices.length?state.choices.map(entity).filter(Boolean):[];
      if(offered.length){
        const explicit=targets.filter(isProgram);
        const scoped=state.pending==='get_registration_status'?offered.filter(x=>explicit.some(p=>x.program?.id===p.id)):[];
        if(scoped.length===1){targets=scoped;action.tool=state.pending;}
      }
      if(plan?.topicChange===false&&action.followUp&&targets.length){
        const specific=targets.filter(isTrack);
        if(specific.length)targets=specific;
      }
      const programs=[...new Set(targets.map(e=>e.program??e))].filter(isProgram);
      const filtered=action.tool==='search_catalog'&&!!(action.audience||action.funded);
      const audienceEligibility=action.tool==='get_eligibility'&&!!(action.audience||action.funded);
      const facultyDiscovery=action.tool==='get_eligibility'&&applicant?.type==='graduate'&&!!applicant.faculty&&!knownPrograms.length&&!namedTracks.length;
      // Faculty suitability is a track-level question. Search all programme scopes
      // for explicit track evidence instead of excluding programmes via broad rules.
      const scope=facultyDiscovery?programList:filtered||audienceEligibility?matchingPrograms(programs,action):programs;
      return {action,independent,offered,targets,scope,filtered};
    });
    return {plan,steps};
}
