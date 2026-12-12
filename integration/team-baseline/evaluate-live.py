"""Opt-in small A/B smoke test. Makes four real chat requests on Cloudflare."""
import json, time, urllib.request, urllib.error
hosts={'baseline':'https://team-rag-baseline.nti-demo-source2.pages.dev','comparison':'https://rag-improvements.nti-demo-source2.pages.dev'}
cases=['I017','تراكات الـ AI']
tryouts=[]
for name,base in hosts.items():
 for question in cases:
  req=urllib.request.Request(base+'/api/ask',data=json.dumps({'question':question},ensure_ascii=False).encode(),headers={'Content-Type':'application/json','Origin':base,'Accept':'application/json'},method='POST')
  tic=time.perf_counter()
  try:
   res=urllib.request.urlopen(req,timeout=65)
  except urllib.error.HTTPError as e:
   res=e
  except (OSError,TimeoutError) as e:
   tryouts.append({'deployment':name,'url':base,'question':question,'transport_error':type(e).__name__})
   continue
  try:
   body=json.loads(res.read(256000))
  except (UnicodeDecodeError,ValueError):
   body={'parse_error':True}
  tryouts.append({'deployment':name,'url':base,'question':question,'http_status':res.status,
    'pipeline_header':res.headers.get('x-nti-pipeline'),'latency_ms':round((time.perf_counter()-tic)*1000,2),'response':body})
print(json.dumps({'note':'Real Cloudflare smoke test, two prompts per deployment; not a statistically valid retrieval or latency benchmark. Internal candidate IDs are not exposed by the public API. No model/backend equivalence implied.','rows':tryouts},indent=2,ensure_ascii=False))
