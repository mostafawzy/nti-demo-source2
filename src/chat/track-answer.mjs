import snapshots from './generated-track-snapshots.json' with {type:'json'};
import programs from '../catalog.json' with {type:'json'};
import {catalogTurn} from '../catalog.mjs';
import {generateEvidenceAnswer} from './grounded-answer.mjs';

export async function answerTrack(question,course,resolve,ai,browseTracks=false){
  const {id,track}=course;
  const ar=/\p{Script=Arabic}/u.test(question);
  const url=resolve(track.url);
  const program=programs[id.split('/')[0]].title;
  const sources=url?[{title:(ar?'تفاصيل المسار: ':'Full track details: ')+track.title,url}]:[];
  const choices=browseTracks?catalogTurn('',id,resolve).reply?.choices:undefined;
  const reply=(answer,refused)=>({answer,refused,sources,selection:id,...(choices?.length?{choices}:{})});
  const fallback=()=>reply(ar
    ? 'ملقيتش إجابة مؤكدة للسؤال ده في صفحة المسار داخل '+program+'. راجع تفاصيل المسار من اللينك تحت.'
    : 'I could not verify this from the track page in '+program+'. See that track’s details below.',true);
  const snapshot=Object.hasOwn(snapshots,id)?snapshots[id]:'';
  if(!snapshot||!url)return fallback();
  try {
    const result=await generateEvidenceAnswer(ai,question,[{
      title:program+' · '+track.title,text:snapshot,source:sources[0]
    }]);
    if(!result)return fallback();
    const content=/\b(?:content|curriculum|cover|syllabus|topics)\b|محتو[ىي]|هنتعلم/iu.test(question);
    return reply(result.answer+(content?(ar?'\n\nشوف التفاصيل الكاملة في اللينك تحت.':'\n\nSee the full track details in the link below.'):''),false);
  }catch{return fallback();}
}
