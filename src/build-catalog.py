import json
from pathlib import Path

root = Path(__file__).resolve().parent
records = [json.loads(line) for line in (root.parent.parent / 'upload/chunks.jsonl.txt').read_text().splitlines()]
records = [row for row in records if row['indexable'] and row['text'].strip()]
with (root / 'chuncks.jsonl').open(encoding='utf-8') as file:
    corpus = [json.loads(line) for line in file]
programs = {}
for index, (row, chunk) in enumerate(zip(records, corpus, strict=True)):
    if row['text'] != chunk[1]:
        raise ValueError(f'Corpus and dataset differ at row {index}')
    if not row.get('track_name') or not row.get('category_id'):
        continue
    program = programs.setdefault(row['initiative_id'], {'title': row['initiative'], 'categories': {}})
    category = program['categories'].setdefault(str(row['category_id']), {'title': row['category'], 'tracks': {}})
    key = str(row.get('track_id') or row.get('website_target_id') or row['track_name'])
    track = category['tracks'].setdefault(key, {
        'title': row['track_name'], 'code': row.get('track_code'), 'url': chunk[2], 'chunks': [], 'closed': True
    })
    track['chunks'].append(index)
    track['closed'] &= row.get('registration_status') == 'closed'
(root / 'catalog.json').write_text(json.dumps(programs, ensure_ascii=False, separators=(',', ':')))
