import records from './generated-track-requirements.json' with {type:'json'};
import {catalogTurn} from '../catalog.mjs';

const LABELS = {
  en: {eligibility:'Who may apply', prerequisites:'Prerequisites', audience:'Target audience'},
  ar: {eligibility:'مين يقدر يقدم', prerequisites:'المتطلبات المسبقة', audience:'الفئة المستهدفة'}
};
export function trackRequirements(question, course, resolve, browseTracks=false) {
  if (!course?.track || !course.id || !/\b(?:requirements?|eligibil\w*|prerequisites?|who (?:may|can) apply)\b|شروط|متطلبات|مين (?:يقدر|ينفع) يقدم/iu.test(question)) return null;
  const track = course.track;
  const url = resolve(track.url);
  if (!url) return null;
  const ar=/\p{Script=Arabic}/u.test(question);
  const labels=LABELS[ar?'ar':'en'];
  const title=track.title+(track.code?' ('+track.code+')':'');
  const sections=Object.hasOwn(records,course.id)?records[course.id]:[];
  const sourceLabel=ar?'تفاصيل المسار: '+track.title:'Full track details: '+track.title;
  const lines=sections.flatMap(({kind,lines})=>[labels[kind]+':',...lines,'']);
  const answer=sections.length
    ? [ar?'الشروط والفئات المنشورة لمسار '+title+':':'Published entry information for '+title+':','',...lines].join('\n').trim()
    : ar?'صفحة '+title+' مش بتذكر شروط دخول خاصة بالمسار. راجع التفاصيل من الرابط تحت.'
        :'The page for '+title+' does not list track-specific entry requirements. See the track details below.';
  const choices=browseTracks?catalogTurn('',course.id,resolve).reply?.choices:undefined;
  return {answer, sources:[{title:sourceLabel,url}], selection:course.id,...(choices?.length?{choices}:{})};
}
