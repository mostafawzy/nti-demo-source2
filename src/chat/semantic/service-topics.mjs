import services from './service-topics.json' with {type:'json'};
import {sourceOf} from './entities.mjs';

const norm=s=>String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

// Exact entity lookup, like a catalog code; not an inferred account action.
export function exactServiceReply(question,resolve){
  const text=norm(question);
  const matches=services.filter(s=>[s.name,...s.aliases].some(a=>norm(a)===text));
  if(matches.length!==1)return null;
  const service=matches[0];
  const official=sourceOf(service.name,service.url,resolve);
  if(!official)return null;
  return {answer:/\p{Script=Arabic}/u.test(question)?service.ar:service.en,
    sources:[official],refused:false,selection:'',historyBoundary:true};
}


// Resolve short PCB service queries deterministically. A short "PCB circuits"
// request is treated as a request about NTI's documented PCB facility, while
// explanatory questions remain in the knowledge-answering path.
export function serviceTopicReply(question,resolve){
  const text=norm(question);
  const tokens=text.split(/\s+/u);
  const explicitPCBRequest=/\bpcb circuits?\b|(?:عمل|اعمل|عايز اعمل|محتاج اعمل)\\s+دائره\\s+pcb|(?:تصميم|اصمم)\\s+دائره\\s+pcb/u.test(text);
  const pcb=services.find(service=>service.aliases.some(alias=>{
    const key=norm(alias);
    return key&&(' '+text+' ').includes(' '+key+' ');
  }));
  if(!pcb||!explicitPCBRequest||tokens.length>6)return null;
  const official=sourceOf(pcb.name,pcb.url,resolve);
  if(!official)return null;
  return {answer:/\p{Script=Arabic}/u.test(question)?pcb.ar:pcb.en,
    sources:[official],refused:false,selection:'',disposition:'supported'};
}
