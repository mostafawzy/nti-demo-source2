import {entity, programList} from '../semantic/entities.mjs';

const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[أإآ]/gu,'ا').replace(/ة/gu,'ه').replace(/[\u064b-\u065f]/gu,'');
const verifiedPrograms=new Set(programList.flatMap(p=>[p.id,p.corpusId]).filter(Boolean));
const offersCourse=/\b(?:courses?|tracks?|curriculum|training modules?)\b|كورس(?:ات)?|تراكات?|مسار(?:ات)?|دور(?:ات|ه)(?: |$)/u;
const asksProgram=/\b(?:which|what) (?:programs?|scholarships?|initiatives?)\b|\b(?:scholarships?|initiatives?)\b|(?:^| )(?:ال)?منح(?:ه)?(?: |$)|مبادر(?:ات|ه)|برنامج ايه/u;
const asksServices=/\b(?:labs?|laboratories|technical services?|consulting|facilities)\b|(?:^| )(?:ال)?معامل|(?:^| )(?:ال)?خدمات(?: |$)|(?:^| )مختبرات/u;
const listCue=/\b(?:which|what|list|browse|available|offer)\b|ايه|ما هي|فين|موجود|الموجوده|متاح|هات|اعرض/u;

export function requestedEntityKind(question){
 const q=norm(question);
 if(offersCourse.test(q)&&asksProgram.test(q))return 'training';
 if(asksServices.test(q)&&!offersCourse.test(q)&&listCue.test(q))return 'services';
 return null;
}

export function evidenceEntityKind(hit){
 if(!hit)return 'reference';
 if(['facility','service','initiative','scholarship'].includes(hit.entityType))return hit.entityType;
 if(hit.track_id||hit.track_name||hit.track_code||hit.record_type==='track'||hit.entityType==='track')return 'track';
 const id=hit.initiative_id??hit.programId;
 const type=norm(hit.metadata?.program_type??hit.programType);
 if(type==='scholarship')return 'scholarship';
 if(verifiedPrograms.has(id)||isProgramEntity(id)||/^(?:degree|postgraduate|training|initiative|program|professional development)\b/u.test(type))return 'initiative';
 if(/laborator|facility|lab\b|معمل|مختبر/u.test(type))return 'facility';
 if(/consult|service|scientific_department|research_department|استشار|خدم/u.test(type))return 'service';
 // Older source records may omit metadata; infer only from the page identity
 // or its own headings, never from mentions in prose or URLs in a reply.
 const heading=norm([hit.initiative,hit.title,...(Array.isArray(hit.heading_path)?hit.heading_path:[])].filter(Boolean).join(' '));
 if(/\b(?:labs?|laborator(?:y|ies)|facilities|facility)\b|معمل|مختبر/u.test(heading))return 'facility';
 if(/\b(?:consultation|consultancy|fabrication|technical services?|scientific departments?)\b|خدمات فنيه|استشار/u.test(heading))return 'service';
 return 'reference';
}
const isProgramEntity=id=>{const p=entity(id);return !!(p?.name&&!p?.program);};
export const isServiceEvidence=hit=>['service','facility'].includes(evidenceEntityKind(hit));
const classifyAsTraining=/\b(?:a |an |the )?(?:training (?:program(?:me)?|track|course)|scholarship|training initiative)\b|منحه|برنامج تدريبي|مبادره تدريبيه|تراك تدريبي|كورس تدريبي|(?:^| )يوجد برنامج/u;
export function miscastsService(text){
 return classifyAsTraining.test(norm(text??''));
}
