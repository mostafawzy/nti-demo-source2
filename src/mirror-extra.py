import html
import json
import re
from collections import defaultdict
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

dist = Path('dist')
site = Path('src/site.mjs')
lines = site.read_text().splitlines()
routes = json.loads(lines[0].removeprefix('export const routes = ').removesuffix(';'))
file_line = next(i for i,line in enumerate(lines) if line.startswith('const files = '))
files = json.loads(lines[file_line].removeprefix('const files = ').removesuffix(';'))
manifest = json.loads((dist/'nti-routes.json').read_text())
records = [json.loads(line) for line in Path('../upload/chunks.jsonl.txt').read_text().splitlines()]
catalog = defaultdict(list)
official = 'https://www.nti.sci.eg'
for row in records:
    link = row.get('recommendation_url') or ''
    if link.startswith((official+'/erp/courses.php?', official+'/summertraining/modulesSumm.php?')):
        catalog[link.removeprefix(official)].append(row)

def register(route, file, content):
    (dist/file.lstrip('/')).write_text(content)
    routes[route] = manifest[route] = file
    files[file] = True

template = (dist/'dey/courses4m-1c087d1251e8.html').read_text()
template = re.sub(r'<script[^>]+src="/dey/js/popupCourse4m.js[^"]*"[^>]*></script>', '', template)
template = re.sub(r'<div class="container emeTracks">.*?(?=<!-- start footer -->)', '__COURSE_LIST__\n', template, flags=re.S)
# The catalog opens Bootstrap dialogs instead of the original HireReady popover.
template = re.sub(r'<!-- start PopUp -->.*?<!-- end PopUp -->', '', template, flags=re.S)
catalog_links = []
deep_links = set()
for route, group in sorted(catalog.items()):
    path = urlsplit(route)
    cat_id = parse_qs(path.query)['catID'][0]
    folder = '/erp/' if path.path.startswith('/erp/') else '/summertraining/'
    category = next((row.get('category') for row in group if row.get('category')), 'Courses')
    tracks = defaultdict(list)
    for row in group:
        target = str(row.get('website_target_id'))
        if row.get('indexable') and target.isdecimal() and row.get('track_name'):
            tracks[target].append(row)
    cards, dialogs = [], []
    for target, chunks in tracks.items():
        deep_links.add((route,target))
        chunks.sort(key=lambda row: row.get('chunk_index') or 0)
        name = html.escape(chunks[0]['track_name'])
        code = html.escape(str(chunks[0].get('track_code') or ''))
        status = str(chunks[0].get('registration_status') or '').lower()
        closed = '<span class="closed">(Registration closed for this course)</span>' if status == 'closed' else ''
        cards.append(f'<a href="#track-{target}" data-target="{target}" data-bs-toggle="modal" data-bs-target="#course-{target}"><div><img src="/dey/images/linkchain3.png" alt="">{name}</div>{closed}</a>')
        detail = ''.join(f'<p class="nti-track-text">{html.escape(text)}</p>' for text in dict.fromkeys(row['text'] for row in chunks))
        dialogs.append(f'<div class="modal fade" id="course-{target}" tabindex="-1" aria-labelledby="title-{target}"><div class="modal-dialog modal-xl modal-dialog-scrollable"><div class="modal-content"><div class="modal-header"><h2 class="modal-title fs-5" id="title-{target}">{name} {code}</h2><button class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div><div class="modal-body">{detail}</div></div></div></div>')
    body = f'<main class="container emeTracks"><h1>{html.escape(category)}</h1><div class="courseLinks">{"".join(cards)}</div><a class="btn btn-primary my-4" href="{folder}">Back</a>{"".join(dialogs)}</main>'
    page = template.replace('__COURSE_LIST__',body).replace('Capacity Building - DEY - HireReady', 'ERP Courses' if folder == '/erp/' else 'Summer Training')
    register(route, f'{folder}catalog-{cat_id}.html', page)
    if folder == '/summertraining/':
        catalog_links.append(f'<li><a href="{route}">{html.escape(category)}</a></li>')

home = dist/'summertraining/index.html'
s = home.read_text()
if 'id="summer-course-catalog"' not in s:
    home.write_text(s.replace('<!-- end training -->', '<section id="summer-course-catalog" class="container mb-5"><h2>Training categories</h2><ul>' + ''.join(catalog_links) + '</ul></section>\n<!-- end training -->'))

erp = dist/'erp/index.html'
erp.write_text(erp.read_text().replace(official+'/erp/courses.php?catID=701','/erp/courses.php?catID=701'))
corpus = Path('src/chuncks.jsonl')
with corpus.open(encoding='utf-8') as file:
    data = [json.loads(line) for line in file]
indexed = [r for r in records if r['indexable'] and r['text'].strip()]
for item,row in zip(data,indexed,strict=True):
    route = item[2].split('#',1)[0].removeprefix(official)
    target = str(row.get('website_target_id'))
    if (route,target) in deep_links:
        item[2] = official+route+'#track-'+target
with corpus.open('w', encoding='utf-8', newline='\n') as file:
    for chunk in data:
        file.write(json.dumps(chunk, ensure_ascii=False, separators=(',', ':')) + '\n')
lines[0] = 'export const routes = '+json.dumps(routes,ensure_ascii=False,separators=(',',':'))+';'
lines[file_line] = 'const files = '+json.dumps(files,ensure_ascii=False,separators=(',',':'))+';'
site.write_text('\n'.join(lines)+'\n')
(dist/'nti-routes.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
print(f'{len(catalog)} catalog pages and {len(deep_links)} track popups')
