import {programList,portalList} from '../semantic/entities.mjs';
import {listCatalog,label,shortTrack,official} from './facts.mjs';

const unique=values=>[...new Set(values)];
const textFor=(ar,arabic,english)=>ar?arabic:english;

// Application information is derived from the same published catalog and
// portal records as the track links. Listing a track is not proof that intake
// is currently open.
export function applicationDirectory(ar,resolve){
  const list=listCatalog([],ar,resolve);
  return {...list,
    answer:textFor(ar,
      'اختار البرنامج اللي يناسبك عشان تشوف صفحة التقديم وشروطه.',
      'Choose a program to see its application information and requirements.'),
    sources:programList.map(p=>({title:label(p),url:resolve(p.registration??p.overview??p.catalog)}))
  };
}

export function applicationReply(matches,ar,resolve){
  if(!Array.isArray(matches)||!matches.length)return null;
  if(matches.length>8)return listCatalog(unique(matches.map(t=>t.program)),ar,resolve,{filteredTracks:matches});
  if(matches.length>1){
    return {
      answer:textFor(ar,
        'اختار المسار اللي عايز تقدم عليه عشان تشوف صفحة التقديم الخاصة بالبرنامج.',
        'Choose a track to see its program application page.'),
      choices:matches.map(t=>({id:t.id,title:label(t.program)+' · '+shortTrack(t),kind:'clarification',
        control:'application_steps',question:shortTrack(t)})),
      sources:[],refused:false,disposition:'clarification_required'
    };
  }
  const t=matches[0],p=t.program,portal=portalList[p.portal];
  const sources=[{title:shortTrack(t),url:resolve(t.url)},{title:label(p),url:resolve(p.registration??p.overview??p.catalog)}];
  const guide=official(portal?.help);
  if(guide)sources.push({title:textFor(ar,'دليل التقديم الإلكتروني','Online application guide'),url:resolve(guide)});
  return {
    answer:shortTrack(t)+' · '+label(p)+'\n'+textFor(ar,
      'راجع شروط المسار، وبعدها افتح صفحة البرنامج للتقديم. ولو احتجت شرح خطوات البوابة، افتح دليل التقديم الإلكتروني.',
      'Check the track requirements, then open the program page to apply. Use the online application guide if you need help with the portal steps.'),
    sources,selection:t.id,refused:false
  };
}
