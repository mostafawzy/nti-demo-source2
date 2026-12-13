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
