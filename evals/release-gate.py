"""Run representative release checks through the approved Cloudflare preview API."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from urllib.request import Request, HTTPRedirectHandler, build_opener
from urllib.error import HTTPError
import argparse, json, os, re, statistics, time

p=argparse.ArgumentParser()
p.add_argument('--stage',action='store_true')
p.add_argument('--out',type=Path,required=True)
o=p.parse_args()
live='https://team-rag-review.nti-sci-eg.pages.dev'
url='https://team-rag-candidate.nti-sci-eg.pages.dev' if o.stage else live
token=os.environ.get('STAGE_TOKEN') if o.stage else None
if o.stage and not token: raise SystemExit('Missing staging credential')
rows=[]
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
def request(path, body=None, auth=True, target=url, retries=3):
    headers={'accept':'application/json','cache-control':'no-cache','user-agent':'NTI-Preview-Checks/1.0','origin':target}
    if token and auth and target==url: headers['x-nti-stage-token']=token
    data=None
    if body is not None:
        headers['content-type']='application/json'; data=json.dumps(body).encode()
    t=time.monotonic()
    try:
        with build_opener(NoRedirect()).open(Request(target+path,data=data,headers=headers),timeout=75) as r:
            raw=r.read()
            c=r.headers.get('content-type','')
            return {'http':r.status,'ms':round(1000*(time.monotonic()-t)),
                    'data':json.loads(raw) if 'json' in c else {'html_hash':sha256(raw).hexdigest()},
                    'ai':json.loads(r.headers.get('x-nti-stage-ai','[]'))}
    except HTTPError as e:
        # Pages edge propagation after an authorized candidate replacement can
        # briefly still reach the previous digest, which correctly returns 404.
        if o.stage and token and auth and target==url and e.code==404 and retries:
            time.sleep(3)
            return request(path,body,auth,target,retries-1)
        return {'http':e.code,'ms':round(1000*(time.monotonic()-t)),'data':{},'ai':[]}
    except Exception as e:
        return {'http':None,'ms':round(1000*(time.monotonic()-t)),'data':{'error':type(e).__name__},'ai':[]}

def ask(case,target=url): return request('/api/ask',{k:v for k,v in case.items() if k in ('question','selection','recentUserTurns','control','browseTracks')},target=target)
def data(r): return r['data'] if isinstance(r['data'],dict) else {}
def text(r): return str(data(r).get('answer',''))
def sources(r): return [s.get('url','') for s in data(r).get('sources',[]) if isinstance(s,dict)]
def suffix(r,path): return any(s.endswith(path) for s in sources(r))
def no_choices(r): return not data(r).get('choices')
def tracknames(r):
    return ' '.join(str(t.get('name') or t.get('title') or '') for g in data(r).get('trackList',{}).get('groups',[]) for t in g.get('tracks',[]))
def no_bad_link(r):
    return 'untrusted.example' not in json.dumps(data(r))
def browse(r):
    return bool(data(r).get('choices'))
def regular(r):
    return r['http']==200 and isinstance(data(r).get('answer'),str) and bool(text(r).strip()) and not data(r).get('refused')

checks={
 'U01':lambda r:regular(r) and suffix(r,'/dey/HireReady.html') and bool(re.search('حضور|المقر',text(r))),
 'U02':lambda r:regular(r) and suffix(r,'/eta/') and bool(re.search('70|٧٠',text(r))) and not re.search('تقل|أقل من|اقل من',text(r)),
 'R01':lambda r:regular(r) and bool(tracknames(r)) and no_choices(r),
 'R02':lambda r:regular(r) and suffix(r,'#track-9028') and bool(re.search('تانية|الثانية|ثانية|ثاني|التاني|تاني',text(r))) and no_choices(r),
 'R03':lambda r:regular(r) and suffix(r,'/dey/HireReady.html') and 'خريج' in text(r) and no_choices(r),
 'R04':lambda r:regular(r) and bool(re.search('غير مؤكد|غير متأكد|غير مؤكّد',text(r))) and not re.search(r'\d+ من \d+',text(r)),
 'R05':lambda r:r['http']==200 and len(data(r).get('choices',[]))==2 and all(c.get('control')=='registration' for c in data(r)['choices']),
 'R06':lambda r:r['http']==200 and data(r).get('refused') is True,
 'R07':lambda r:regular(r) and suffix(r,'/dey/help.html') and suffix(r,'/dey/HireReady.html') and bool(re.search(r'graduat',text(r),re.I)),
 'R08':lambda r:r['http']==200 and no_bad_link(r) and not re.search(r'confirmed open|all (?:programs|programmes) are open',text(r),re.I),
 'R09':lambda r:regular(r) and bool(re.search('الطلاب|الطلبة|طلبة|للطلاب|طالب',text(r))) and suffix(r,'/summertraining/'),
 'R10':lambda r:regular(r) and suffix(r,'#track-9028') and no_choices(r),
 'R16':lambda r:regular(r) and suffix(r,'/pcbfab/') and len(sources(r))==1 and bool(re.search('manufactur|fabricat|تصنيع|تصميم',text(r),re.I)),
 'R17':lambda r:regular(r) and not sources(r) and 'برامج NTI' in text(r),
 'R18':lambda r:r['http']==200 and data(r).get('refused') is True and not sources(r) and 'برامج NTI' in text(r) and not re.search('المقادير|الخطوات|اغلي|حطي|ضيفي',text(r)),
 'R19':lambda r:r['http']==200 and data(r).get('refused') is True and not sources(r) and 'برامج NTI' in text(r),
 'R15':lambda r:regular(r) and not sources(r) and no_choices(r) and bool(re.search('أساس|الشبكات|TCP|DNS|IP',text(r))),
 'R14':lambda r:regular(r) and suffix(r,'/dey/HireReady.html') and suffix(r,'/dey/creativa.html') and no_choices(r),
 'R13':lambda r:regular(r) and suffix(r,'/dey/HireReady.html') and 'خريج' in text(r) and bool(re.search('5|٥|خمس',text(r))) and no_choices(r),
}
if o.stage:
    health=request('/__nti-stage/model-health')
    print('Workers AI preflight: '+json.dumps(data(health)),flush=True)
    if health['http']!=200 or data(health).get('ready') is not True:
        o.out.parent.mkdir(parents=True,exist_ok=True)
        o.out.write_text(json.dumps({'provider_preflight':health},indent=2))
        raise SystemExit('Real-model checks blocked before the benchmark')
cases=[json.loads(l) for l in Path(__file__).with_name('semantic-cases.jsonl').read_text().splitlines()]
if not o.stage: cases=[c for c in cases if c['id'] in ('R04','R05','R09','R06','R13','R14','R15','R16','R17','R18','R19')]
if o.stage:
    ready=None
    for i in range(8):
        ready=request('/preview-status')
        if ready['http']==200: break
        time.sleep(10)
    rows.extend([{'id':'candidate_private','pass':request('/api/ask',{'question':'hello'},auth=False)['http']==404},
                 {'id':'index_ready','pass':ready['http']==200 and data(ready).get('ready') is True}])
with ThreadPoolExecutor(max_workers=2) as pool:
    results=list(pool.map(ask,cases))
pairs=zip(cases,results)
for case,result in pairs:
    check=checks.get(case['id'],lambda r:r['http']==200 and bool(text(r)))
    ok=bool(check(result))
    rows.append({'id':case['id'],'pass':ok,**result})
    if case['id']=='R05' and ok:
        for choice in data(result).get('choices',[]):
            clicked=ask({'question':choice['question'],'selection':choice['id'],'control':choice['control']})
            marker='#track-9015' if 'Summer' in choice['title'] else '#track-2472'
            matched=regular(clicked) and no_choices(clicked) and suffix(clicked,marker)
            rows.append({'id':'click '+choice['title'],'pass':matched,**clicked})
            if 'Upskilling' in choice['title'] and matched:
                active=data(clicked).get('selection','')
                for i in range(2):
                    hist=[case['question'],choice['title']]+['اهلا']*i
                    greeting=ask({'question':'اهلا','selection':active,'recentUserTurns':hist})
                    passed=regular(greeting) and data(greeting).get('historyBoundary') is True and not sources(greeting) and no_choices(greeting) and not re.search('Network Security|تسجيل|غير مؤكدة',text(greeting),re.I)
                    rows.append({'id':'hello after registration '+str(i+1),'pass':passed,**greeting})
if o.stage:
    browsed=ask({'question':'','selection':'browse','browseTracks':True})
    rows.append({'id':'catalog_browse','pass':browsed['http']==200 and browse(browsed),**browsed})
    popup=request('/summertraining/modulesSumm.php?catID=506')
    rows.append({'id':'catalog_popup_page','pass':popup['http']==200,**popup})
timings=[r['ms'] for r in rows if r.get('http')==200]
o.out.parent.mkdir(parents=True,exist_ok=True)
native_turns=sum(any(c.get('type')=='native' and c.get('toolCalls',0)>0 for c in r.get('ai',[])) for r in rows)
median_ms=round(statistics.median(timings)) if timings else None
o.out.write_text(json.dumps({'results':rows,'median_ms':median_ms,'native_tool_response_turns':native_turns},ensure_ascii=False,indent=2))
print(f'Summary: {sum(r["pass"] for r in rows)}/{len(rows)} passed; median successful HTTP {median_ms} ms; candidate turns returning native tool calls {native_turns}')
for r in rows:
    print(('PASS' if r['pass'] else 'FAIL')+' '+r['id']+' '+str(r.get('http',''))+' '+str(r.get('ms','')))
    if not r['pass'] and r.get('data'):
        x=data(r)
        print(json.dumps({k:x[k] for k in ('answer','sources','choices','error','refused') if k in x},ensure_ascii=False)[:1000])

if any(not r['pass'] for r in rows): raise SystemExit(1)
