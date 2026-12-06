import csv, json, sys, datetime
from pathlib import Path
path, source = map(Path, sys.argv[1:])
data = json.loads(path.read_text(encoding='utf-8'))
targets = {p['inspectionId']:p for p in data['places']}
found = {}
raw = source.read_bytes()
try:
    text = raw.decode('utf-8-sig')
except UnicodeDecodeError:
    text = raw.decode('cp1252')
for row in csv.DictReader(text.splitlines(), delimiter=';'):
    key = row['tilsynid'].strip()
    if key not in targets:
        continue
    p = targets[key]
    try:
        if row['tilsynsobjektid'].strip() != p['id'] or datetime.datetime.strptime(row['dato'].strip(), '%d%m%Y').date().isoformat() != p['inspectionDate']:
            continue
        assessed = []
        for i in range(1,5):
            grade = int(row['karakter'+str(i)])
            name = row['tema'+str(i)+'_no'].strip()
            if grade not in range(6) or (grade <= 3 and not name):
                raise ValueError('Invalid theme')
            if grade <= 3:
                assessed.append({'name':name,'grade':grade})
        if not assessed or max(t['grade'] for t in assessed) != p['grade']:
            continue
        themes = sorted((t for t in assessed if t['grade'] > 0),key=lambda t:(-t['grade'],t['name']))
        if key in found and found[key] != themes:
            found[key] = None
        else:
            found[key] = themes
    except (ValueError,KeyError,AttributeError):
        continue
for key,themes in found.items():
    if themes is not None:
        targets[key]['violationThemes'] = themes
path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
from collections import Counter
print('Verified theme coverage:',sum(t is not None for t in found.values()),'of',len(targets))
print('Theme violations aggregate:',dict(Counter(t['name'] for p in targets.values() for t in p.get('violationThemes',[]))))
