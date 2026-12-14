// The widget renders trackList instead of answer. Keep both representations
// complete for the widget, speech, and consumers of the JSON endpoint.
const distinct=values=>[...new Set(values.filter(Boolean))];

function mergeLists(replies){
  const lists=replies.map(r=>r.trackList).filter(Boolean);
  if(!lists.length)return undefined;
  const grouped=new Map();
  for(const list of lists){
    for(const {name,tracks} of list.groups){
      if(!grouped.has(name))grouped.set(name,new Map());
      const bucket=grouped.get(name);
      for(const track of tracks)bucket.set(track.url||track.title,track);
    }
  }
  return {
    intro:distinct(lists.map(x=>x.intro)).join('\n'),
    groups:[...grouped].map(([name,rows])=>({name,tracks:[...rows.values()]})),
    note:distinct(replies.map(r=>r.trackList?r.trackList.note:r.answer)).join('\n\n')
  };
}

export function combineReplies(parts){
  if(parts.length===1)return parts[0];
  const substantive=parts.filter(r=>!r.historyBoundary);
  const replies=substantive.length?substantive:parts;
  if(replies.length===1)return replies[0];
  // A failed parallel action must not prepend a generic refusal to a separate,
  // evidence-backed answer. Keep partial status for observability, but present
  // only the supported content; the unsupported action contributes no facts.
  const supported=replies.filter(r=>!r.refused&&r.disposition!=='insufficient_evidence');
  const presentable=supported.length?supported:replies;
  const trackList=mergeLists(presentable);
  // Preserve an explicitly structured partial-scope note, but never surface
  // an unstructured generic refusal beside a separate supported result.
  const partialNotes=supported.length?replies
    .filter(r=>r.refused&&typeof r.trackList?.note==='string'&&r.trackList.note.trim())
    .map(r=>r.trackList.note):[];
  if(trackList&&partialNotes.length)
    trackList.note=distinct([trackList.note,...partialNotes]).join('\n\n');
  const refused=!supported.length&&replies.every(r=>r.refused);
  const partial=replies.some(r=>r.refused||['partially_supported','clarification_required'].includes(r.disposition));
  const choices=new Map();
  for(const r of presentable)for(const choice of r.choices??[])choices.set(JSON.stringify([choice.id,choice.control]),choice);
  const answer=trackList?[trackList.intro,...trackList.groups.map(g=>[g.name,...g.tracks.map(t=>'- '+t.title)].join('\n')),trackList.note]
    .filter(Boolean).join('\n\n'):distinct(presentable.map(r=>r.answer)).join('\n\n');
  return {answer,trackList,refused,choices:[...choices.values()],sources:presentable.flatMap(r=>r.sources??[]),
    contacts:distinct(presentable.flatMap(r=>r.contacts??[])),historyBoundary:!substantive.length,
    disposition:refused?replies[0].disposition:partial?'partially_supported':'supported'};
}
