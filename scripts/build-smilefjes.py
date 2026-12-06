import csv, sys, io, collections, datetime, re, os, json, time
from pathlib import Path
cache_file = Path(os.environ.get('SMILEFJES_CACHE', str(Path(sys.argv[1]).parent / 'smilefjes-cache.json')))
try:
    cache = json.loads(cache_file.read_text(encoding='utf-8'))
except (OSError, ValueError):
    cache = {}
if not isinstance(cache, dict):
    cache = {}
addresses = cache.get('addresses', {})
registry = cache.get('registry', {})
now = time.time()
raw = open(sys.argv[1], 'rb').read()
try:
    data = raw.decode('utf-8-sig')
except UnicodeDecodeError:
    data = raw.decode('cp1252')
reader = csv.DictReader(io.StringIO(data), delimiter=';')
required = {'tilsynsobjektid','orgnummer','navn','adrlinje1','postnr','poststed','tilsynid','dato','total_karakter','status'}
if not reader.fieldnames:
    raise ValueError('Empty CSV')
reader.fieldnames = [x.strip().lower() for x in reader.fieldnames]
print('Observed CSV columns:', ', '.join(reader.fieldnames), flush=True)
missing = required - set(reader.fieldnames)
if missing:
    raise ValueError('Missing columns: ' + ', '.join(sorted(missing)))
latest = {}
conflicts = set()
count = invalid = 0
newest = datetime.date.min
for row in reader:
    count += 1
    try:
        key = row['tilsynsobjektid'].strip()
        date = datetime.datetime.strptime(row['dato'].strip(), '%d%m%Y').date()
        grade = int(row['total_karakter'])
        if not key or grade not in range(4) or date > datetime.date.today():
            raise ValueError()
    except (ValueError, TypeError, AttributeError):
        invalid += 1
        continue
    newest = max(newest, date)
    prev = latest.get(key)
    if prev is None or date > prev[0]:
        latest[key] = (date, row, grade)
        conflicts.discard(key)
    elif date == prev[0] and (row['tilsynid'] != prev[1]['tilsynid'] or grade != prev[2]):
        conflicts.add(key)
if not latest:
    raise ValueError('No valid inspection records')
# Indicative only: postal names are not municipal boundaries.
local = [(k, v) for k,v in latest.items() if re.fullmatch(r'KRISTIANSUND(?: N)?|FREI|RENSVIK|BJERKESTRAND|KVALVÅG', (v[1]['poststed'] or '').strip().upper())]
print('CSV bytes:', len(raw))
print('Columns:', ', '.join(reader.fieldnames))
print('Rows:', count, 'invalid:', invalid)
if invalid:
    print('WARNING: Invalid rows require review before publication')
print('Unique inspection objects:', len(latest))
print('Newest inspection:', newest)
print('Same-day conflicts nationwide:', len(conflicts))
print('Indicative local candidates (not verified active or within municipality):', len(local))
print('Local same-day conflicts:', sum(k in conflicts for k,v in local))
print('Local postal names:', dict(collections.Counter(v[1]['poststed'] for k,v in local)))
print('Local candidates with missing address:', sum(not (v[1]['adrlinje1'] or '').strip() for k,v in local))
import urllib.parse, urllib.request, json, time, unicodedata, math
def norm(s):
    return re.sub(r'\s+', '', unicodedata.normalize('NFC', str(s or '')).casefold())
postal = {str(n) for n in [*range(6500,6530),*range(6546,6550)]}
candidates = [(k,v) for k,v in latest.items() if (v[1]['postnr'] or '').strip() in postal or any(k==lk for lk,_ in local)]
outcomes = collections.Counter()
located = {}
statuses = collections.Counter()
for key,(date,row,grade) in candidates:
    statuses[row.get('status','')] += 1
    if key in conflicts:
        outcomes['conflicting inspection'] += 1
        continue
    address = (row['adrlinje1'] or '').strip()
    postcode = (row['postnr'] or '').strip()
    if not address or not postcode:
        outcomes['incomplete address'] += 1
        continue
    address_key = postcode + ':' + norm(address)
    cached = addresses.get(address_key, {})
    if cached and now - cached.get('at', 0) < (90 if cached.get('point') else 7)*86400:
        if cached.get('point'):
            located[key] = tuple(cached['point'])
            outcomes['exact unique address'] += 1
        else:
            outcomes['cached unresolved address'] += 1
        continue
    query = urllib.parse.urlencode({'sok':address,'kommunenummer':'1505','postnummer':postcode,'treffPerSide':100})
    try:
        with urllib.request.urlopen('https://api.kartverket.no/adresser/v1/sok?'+query, timeout=8) as response:
            data = json.load(response)
        points = set()
        for hit in data.get('adresser',[]):
            if str(hit.get('kommunenummer')) != '1505' or str(hit.get('postnummer')) != postcode or norm(hit.get('adressetekst')) != norm(address):
                continue
            pt = hit.get('representasjonspunkt') or {}
            lat,lon = float(pt['lat']),float(pt['lon'])
            if math.isfinite(lat) and math.isfinite(lon) and 62.9 < lat < 63.3 and 7.5 < lon < 8.1:
                points.add((lat,lon))
        outcomes['exact unique address' if len(points)==1 else 'ambiguous' if points else 'no exact address'] += 1
        if len(points) == 1:
            located[key] = next(iter(points))
        addresses[address_key] = {'at':now, 'point':list(located[key]) if key in located else None}
    except Exception as exc:
        outcomes['API or data error'] += 1
        print('Address query failed:', type(exc).__name__, getattr(exc,'code',''))
    time.sleep(0.25)
print('Expanded candidate count:', len(candidates))
print('Observed inspection statuses:', dict(statuses))
print('Published latest status/grade pairs nationally:', dict(collections.Counter((v[1]['status'],v[2]) for v in latest.values())))
print('Kartverket outcomes:', dict(outcomes))
if outcomes['API or data error']:
    raise RuntimeError('Address validation incomplete due to API or data errors')
import urllib.error
def get_json(url):
    try:
        req = urllib.request.Request(url, headers={'Accept':'application/json'})
        with urllib.request.urlopen(req, timeout=8) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as exc:
        if exc.code in (404,410):
            return exc.code, {}
        raise
register = collections.Counter()
memo = {}
for key,(date,row,grade) in candidates:
    org = (row['orgnummer'] or '').strip()
    if not re.fullmatch(r'\d{9}',org):
        register['missing or invalid org number'] += 1
        continue
    cached = registry.get(org, {})
    if org not in memo and cached and now - cached.get('at', 0) < 7*86400:
        memo[org] = cached['verdict']
    if org not in memo:
        try:
            base = 'https://data.brreg.no/enhetsregisteret/api/'
            status, entity = get_json(base+'underenheter/'+org)
            kind = 'subunit'
            if status == 404:
                status, entity = get_json(base+'enheter/'+org)
                kind = 'main unit'
            if status != 200:
                verdict = 'not found or removed'
            elif entity.get('slettedato') or entity.get('nedleggelsesdato'):
                verdict = 'deleted or closure date recorded'
            elif not entity.get('navn'):
                verdict = 'incomplete registry entry'
            elif kind == 'main unit' and entity.get('konkurs'):
                verdict = 'main unit bankruptcy recorded'
            else:
                verdict = 'registered '+kind+' (not proof of open restaurant)'
            memo[org] = verdict
            registry[org] = {'at':now, 'verdict':verdict}
        except Exception as exc:
            memo[org] = 'registry API error'
            print('Registry query failed:',type(exc).__name__,getattr(exc,'code',''))
        time.sleep(0.25)
    register[memo[org]] += 1
print('Registry outcomes:',dict(register))
if register['registry API error']:
    raise RuntimeError('Unverified registry; retaining last complete data')
# Match official restaurant hrefs to the CSV object ID, never by name.
from html.parser import HTMLParser
class OfficialLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = collections.defaultdict(set)
    def handle_starttag(self, tag, attrs):
        if tag != 'a':
            return
        href = dict(attrs).get('href') or ''
        url = urllib.parse.urljoin('https://smilefjes.mattilsynet.no/kommune/kristiansund/', href)
        parts = urllib.parse.urlsplit(url)
        if parts.scheme != 'https' or parts.netloc != 'smilefjes.mattilsynet.no' or parts.query or parts.fragment:
            return
        match = re.fullmatch(r'/spisested/[A-Za-z0-9_%.-]+/[A-Za-z0-9_%.-]+[.]([A-Za-z0-9]+)/?', parts.path)
        if match:
            self.links[match.group(1) + '_Tilsynsobjekt'].add(url)
official_links = OfficialLinks()
try:
    req = urllib.request.Request('https://smilefjes.mattilsynet.no/kommune/kristiansund/',headers={'User-Agent':'KristiansundLive data-quality probe'})
    with urllib.request.urlopen(req,timeout=15) as response:
        html = response.read(2000000).decode('utf-8',errors='replace')
    official_links.feed(html)
    match = re.search(r'(\d+)\s+spisesteder',html,re.I)
    print('Official municipality page count:', match.group(1) if match else 'not parsed')
except Exception as exc:
    print('Official municipality page error:',type(exc).__name__,getattr(exc,'code',''))
from pathlib import Path
from email.utils import parsedate_to_datetime
import hashlib
root = Path(sys.argv[1]).parent
headers = (root / 'tilsyn.headers').read_text(encoding='iso-8859-1')
dates = [line.split(':',1)[1].strip() for line in headers.splitlines() if line.lower().startswith('last-modified:')]
modified = parsedate_to_datetime(dates[-1].strip()).isoformat() if dates else None
records = []
for key,(date,row,grade) in candidates:
    org = (row['orgnummer'] or '').strip()
    if key not in located or not memo.get(org,'').startswith('registered subunit'):
        continue
    lat,lon = located[key]
    records.append(dict(id=key, inspectionId=row['tilsynid'], name=row['navn'], address=row['adrlinje1'], postalCode=row['postnr'], postalPlace=row['poststed'], municipality='1505', lat=lat, lon=lon, inspectionDate=date.isoformat(), grade=grade))
for record in records:
    urls = official_links.links.get(record['id'], set())
    if len(urls) == 1:
        record['restaurantUrl'] = next(iter(urls))
print('Official restaurant links matched:', sum('restaurantUrl' in r for r in records), 'of', len(records))
records.sort(key=lambda r:(r['name'].casefold(),r['id']))
if not records or invalid or not modified:
    raise ValueError('No safe preview or invalid source rows')
payload = dict(schemaVersion=1, preview=os.environ.get('SMILEFJES_PREVIEW','1')!='0', source='Mattilsynet', sourceUrl='https://smilefjes.mattilsynet.no/', license='CC BY 4.0', sourceLastModified=modified, fetchedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), sourceSha256=hashlib.sha256(raw).hexdigest(), newestInspection=newest.isoformat(), municipality='1505', candidateCount=len(candidates), mappedCount=len(records), omittedCount=len(candidates)-len(records), places=records)
preview = root / 'smilefjes-preview'
preview.mkdir(exist_ok=True)
(preview / 'smilefjes.json').write_text(json.dumps(payload,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('Preview records:',len(records),'omitted:',payload['omittedCount'])
print('Preview grade counts:',dict(collections.Counter(r['grade'] for r in records)))
cache_file.parent.mkdir(parents=True, exist_ok=True)
cache_file.write_text(json.dumps({'addresses':addresses,'registry':registry},ensure_ascii=False),encoding='utf-8')
