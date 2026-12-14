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
