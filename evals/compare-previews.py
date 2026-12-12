"""Read-only paired preview smoke test. Does not score semantic correctness."""
import argparse
import concurrent.futures
import json
import math
import statistics
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

parser=argparse.ArgumentParser()
parser.add_argument('--before',required=True,help='Exact reviewed baseline /api/ask URL')
parser.add_argument('--after',required=True,help='Approved opt-in preview /api/ask URL')
parser.add_argument('--out',required=True,type=Path)
parser.add_argument('--cases',type=Path,default=Path(__file__).with_name('semantic-cases.jsonl'))
args=parser.parse_args()
cases=[json.loads(x) for x in args.cases.read_text(encoding='utf-8').splitlines() if x.strip()]

def run(url,case):
    request=urllib.request.Request(url,data=json.dumps({
        'question':case['question'],'selection':case.get('selection',''),
        'browseTracks':False,'recentUserTurns':case.get('recentUserTurns',[])
    }).encode(),headers={'content-type':'application/json','accept':'application/json'},method='POST')
    start=time.monotonic()
    status=None
    try:
        with urllib.request.urlopen(request,timeout=45) as response:
            status=response.status
            result=json.load(response)
    except urllib.error.HTTPError as err:
        status=err.code
        result={}
    except (ValueError,OSError) as err:
        result={'error_type':type(err).__name__}
    entries=result.get('sources') or []
    targets=case.get('expectedSources') or ([case['expectedSource']] if case.get('expectedSource') else [])
    urls=[x['url'] for x in entries if isinstance(x,dict) and isinstance(x.get('url'),str)]
    return {'case':case['id'],'http':status,'total_ms':round(1000*(time.monotonic()-start)),
            'answer':result.get('answer'),'refused':result.get('refused'),
            'sources':entries,'expected_source_paths':targets,
            'source_path_match':all(any(u.endswith(t) for u in urls) for t in targets) if targets else None,
            'tool_trace':None,'retrieval_trace':None,'token_usage':None}

def summary(rows):
    times=sorted(r['total_ms'] for r in rows if r['http']==200)
    identified=[r for r in rows if r['source_path_match'] is not None]
    return {'http_200':len(times),'median_ms':statistics.median(times) if times else None,
            'p95_ms':times[math.ceil(len(times)*.95)-1] if times else None,
            'expected_url_hits':sum(r['source_path_match'] for r in identified),'expected_url_cases':len(identified)}
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    before=list(pool.map(lambda c:run(args.before,c),cases))
    after=list(pool.map(lambda c:run(args.after,c),cases))
args.out.write_text(json.dumps({'before':before,'after':after,'summary':{'before':summary(before),'after':summary(after)},
    'note':'URL path match is not citation entitlement or answer correctness; tool/retrieval traces and provider tokens are not exposed by the public endpoint.'},
    ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
