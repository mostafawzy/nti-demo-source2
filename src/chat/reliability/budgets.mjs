// Safety ceilings are per request stage. A budget is not a target answer length.
export function budgets(question,{targets=[],tool='',parts=1}={}){
  const detailed=/\b(?:detail(?:ed|s)?|comprehensive|explain fully|step by step|in depth)\b|بالتفصيل|تفصيلي|كل التفاصيل|خطوة بخطوة/iu.test(question);
  const curriculum=tool==='track_curriculum';
  const broad=tool==='compare_tracks'||tool==='find_official_service'||targets.length>1;
  const complexity=Number(broad)+Number(detailed)+Number(parts>1||question.length>150);
  return {
    planner:384+128*complexity,
    contextBytes:curriculum?18000:7600+2200*complexity,
    perSourceBytes:curriculum?1800:1500+500*complexity,
    sources:curriculum?24:5+complexity*2,
    cards:curriculum?24:6+complexity*2,
    packedBytes:curriculum?14000:3200+900*complexity+Number(detailed)*1200,
    generation:rows=>Math.min(4096,384+rows.length*(detailed?220:112)+complexity*192),
    verification:pending=>48+pending.length*6
  };
}
