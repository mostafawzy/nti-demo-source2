import catalog from '../../catalog.json' with {type:'json'};
import {mentionedCoursePrograms,hasCourseIntent} from '../../catalog.mjs';
import pages from '../program-sources.json' with {type:'json'};
import portals from './portals.json' with {type:'json'};

export const ORIGIN='https://www.nti.sci.eg';
const words=s=>String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const programs=Object.entries(catalog).map(([id,p],i)=>({id,key:'P'+(i+1),name:p.title,...pages[id]}));
export const tracks=programs.flatMap(p=>Object.entries(catalog[p.id].categories)
  .flatMap(([categoryId,c])=>Object.entries(c.tracks).map(([key,t])=>({...t,id:p.id+'/'+categoryId+'/'+key,
    program:p,categoryId,category:c.title}))))
  .map((t,i)=>({...t,key:'T'+(i+1)}));
const groups=programs.flatMap(p=>Object.entries(catalog[p.id].categories)
  .map(([key,c])=>({id:p.id+'/'+key,program:p,title:c.title,kind:'category'})));
const lookup=new Map([...programs,...groups,...tracks].flatMap(x=>x.key?[[x.id,x],[x.key,x]]:[[x.id,x]]));
export const entity=(id)=>typeof id==='string'?lookup.get(id):undefined;
export const programList=programs;
export const portalList=portals;
export const directory=()=>({
  programs:programs.map(p=>[p.key,p.id,p.name]),
  tracks:tracks.map(t=>[t.key,t.program.key,t.title,t.code||null]),
  portals:Object.entries(portals).map(([key,p])=>[key,p.title])
});
export function ambiguousMention(question,selection){
  const text=' '+words(question)+' ';
  const scoped=mentionedCoursePrograms(question);
  if(scoped.length)return [];
  const mentioned=tracks.filter(t=>text.includes(' '+words(t.title)+' '));
  const mostSpecific=Math.max(0,...mentioned.map(t=>words(t.title).length));
  const exact=mentioned.filter(t=>words(t.title).length===mostSpecific);
  if(exact.length<2||new Set(exact.map(t=>words(t.title))).size!==1||
     new Set(exact.map(t=>t.program.id)).size<2)return [];
  const active=entity(selection);
  return exact.some(t=>t.id===active?.id)||exact.filter(t=>t.program.id===(active?.program?.id??active?.id)).length===1
    ? [] : exact;
}
export const selectionId=id=>entity(id)?.id??(id==='browse'?'browse':'');
export function sourceOf(title,path,resolve){
  if(typeof path!=='string')return null;
  try{
    const original=new URL(path,ORIGIN);
    if(original.origin!==ORIGIN||original.username||original.password)return null;
    const value=resolve(original.href);
    if(typeof value!=='string'||!value)return null;
    const rendered=new URL(value,ORIGIN);
    if(rendered.origin!==ORIGIN||rendered.username||rendered.password)return null;
    return {title,url:value};
  }catch{return null;}
}
export function matchesByTitle(query,scope){
  const q=words(query).split(' ').filter(Boolean);
  if(!q.length)return [];
  const trackIntent=/\b(?:courses?|tracks?|programmes?)\b|كورسات|دورات|مسارات|تراكات|تراك/u.test(query);
  const mentioned=mentionedCoursePrograms(query);
  const parentScope=scope??(mentioned.length===1?mentioned[0]:null);
  if(trackIntent&&parentScope)return tracks.filter(t=>t.program.id===parentScope);
  return tracks.filter(t=>(!scope||t.program.id===scope)&&q.every(w=>
    (' '+words([t.title,t.category,t.code].join(' '))+' ').includes(' '+w+' ')));
}
export function browseChoices(id='browse'){
  const e=entity(id);
  if(e?.kind==='category')return tracks.filter(t=>t.program.id===e.program.id&&t.categoryId===e.id.split('/')[1])
    .map(t=>({id:t.id,title:t.title+(t.code?' ('+t.code+')':'')}));
  if(e?.program&&e.url)return [];
  if(e&&catalog[e.id])return groups.filter(g=>g.program.id===e.id).map(g=>({id:g.id,title:g.title}));
  return programs.map(p=>({id:p.id,title:p.name}));
}

// Resolve only literal catalog identities after the model has selected a tool.
export function eligibilityFocus(question,selection,recent){
  const active=entity(selection);
  const scope=active?.program?.id??active?.id;
  const pick=(raw,defaultProgram)=>{
    const declared=mentionedCoursePrograms(raw);
    if(declared.length>1)return {conflict:true};
    const text=' '+words(raw)+' ';
    const named=tracks.filter(t=>t.code&&text.includes(' '+words(t.code)+' '));
    const domains=declared[0]??defaultProgram;
    const titles=tracks.filter(t=>text.includes(' '+words(t.title)+' '));
    const filtered=(named.length?named:titles).filter(t=>!domains||t.program.id===domains);
    if(filtered.length===1)return {entity:filtered[0]};
    if(filtered.length>1||named.length||titles.length)return {conflict:true};
    return declared.length===1?{entity:entity(declared[0])}:{};
  };
  const current=pick(question,scope);
  if(current.conflict||current.entity)return current.entity??null;
  if(active?.url)return active;
  const previous=recent.length?pick(recent.at(-1),scope):{};
  return previous.conflict?null:previous.entity??(active?.kind?active.program:active)??null;
}
