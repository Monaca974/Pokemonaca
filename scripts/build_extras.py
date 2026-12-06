#!/usr/bin/env python3
"""Génère public/data/extras.json : compléments au catalogue TCGdex FR.

- parents : sous-ensembles affichés dans la page de leur set (ex. Collection Classique dans 30e Anniversaire)
- hide    : sets vides côté TCGdex
- sets    : sets absents de TCGdex FR mais présents dans la collection FR de Pokécardex (données TCGdex EN)
- cards   : cartes manquantes dans un set FR, reprises de TCGdex EN
- img     : images de remplacement (pokemontcg.io) pour les cartes sans scan FR ni EN
- names   : noms FR traduits pour les cartes issues des données EN

Usage : python3 scripts/build_extras.py [dossier_cache]
"""
import csv, io, json, os, re, sys, time, urllib.request, concurrent.futures as cf

CACHE = sys.argv[1] if len(sys.argv) > 1 else '/tmp/pm-extras-cache'
os.makedirs(CACHE, exist_ok=True)
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data', 'extras.json')

def get(url, tries=6, raw=False):
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                b = r.read()
                return b.decode() if raw else json.loads(b)
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except Exception:
            pass
        time.sleep(1.5 * (i + 1))
    raise RuntimeError(url)

def cached(name, url, raw=False):
    p = os.path.join(CACHE, name.replace('/', '_') + ('.txt' if raw else '.json'))
    if os.path.exists(p):
        return open(p).read() if raw else json.load(open(p))
    d = get(url, raw=raw)
    if raw: open(p, 'w').write(d or '')
    else: json.dump(d, open(p, 'w'))
    return d

T = 'https://api.tcgdex.net/v2'
P = 'https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master'

fr_sets = cached('fr_sets', f'{T}/fr/sets')
en_sets = cached('en_sets', f'{T}/en/sets')
fr_ids = {s['id'] for s in fr_sets}
with cf.ThreadPoolExecutor(4) as ex:
    list(ex.map(lambda s: cached(f'fr_set_{s["id"]}', f'{T}/fr/sets/{s["id"]}'), fr_sets))
    list(ex.map(lambda s: cached(f'en_set_{s["id"]}', f'{T}/en/sets/{s["id"]}'), en_sets))
FR = {s['id']: cached(f'fr_set_{s["id"]}', '') for s in fr_sets}
EN = {s['id']: cached(f'en_set_{s["id"]}', '') for s in en_sets}

# ---------- Traduction des noms d'espèces EN -> FR (PokeAPI) ----------
rows = list(csv.DictReader(io.StringIO(cached('species', 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon_species_names.csv', raw=True))))
en_n, fr_n = {}, {}
for r in rows:
    if r['local_language_id'] == '9': en_n[r['pokemon_species_id']] = r['name']
    if r['local_language_id'] == '5': fr_n[r['pokemon_species_id']] = r['name']
pairs = sorted(((en_n[k], fr_n[k]) for k in en_n if k in fr_n and en_n[k] != fr_n[k]), key=lambda x: -len(x[0]))
rx = re.compile(r'(?<![\w])(' + '|'.join(re.escape(e) for e, _ in pairs) + r')(?![\w])')
tr_map = dict(pairs)
def to_fr(name):
    out = rx.sub(lambda m: tr_map[m.group(1)], name)
    return out.replace(' Energy', ' Énergie')

# ---------- Sous-ensembles rattachés à leur set ----------
parents = {
    '30th-c': '30th', 'cel25cc': 'cel25', 'swsh9tg': 'swsh9', 'swsh10tg': 'swsh10', 'swsh11tg': 'swsh11',
    'swsh12tg': 'swsh12', 'swsh12.5gg': 'swsh12.5', 'swsh4.5sv': 'swsh4.5', 'sma': 'sm115', 'exu': 'ex10',
}
hide = [sid for sid in fr_ids if not (FR[sid] or {}).get('cards')]

# ---------- Sets absents de TCGdex FR (listés dans la collection FR de Pokécardex) ----------
EXTRA_SETS = {  # id EN -> (bloc dans l'app, set FR après lequel l'insérer)
    'base4': ('base', 'base3'), 'gym1': ('base', 'base5'), 'gym2': ('base', 'gym1'), 'lc': ('base', 'gym2'),
    'si1': ('neo', 'neo4'), 'ecard3': ('ecard', 'ecard2'), 'bog': ('ecard', 'ecard3'),
    'ex5.5': ('ex', 'ex5'), 'ex7': ('ex', 'ex6'), 'pl4': ('pl', 'pl3'), 'ru1': ('pl', 'pl4'),
    'bw11': ('bw', 'bw10'), 'pop5': ('pop', 'pop4'), 'pop6': ('pop', 'pop5'), 'pop8': ('pop', 'pop7'),
    'fut2020': ('swsh', 'swsh3'), 'mfb': ('tk', None), '2018sm': ('mc', '2018sm-fr'), '2019sm': ('mc', '2019sm-fr'),
}
FR_NAME_SETS = {'pl4': 'Platine : Arceus', 'bw11': 'Legendary Treasures'}  # cartes françaises : noms traduits
sets_out = {}
for sid, (serie, after) in EXTRA_SETS.items():
    d = EN.get(sid)
    if not d or not d.get('cards'): continue
    fr_names = sid in FR_NAME_SETS
    sets_out[sid] = {
        'id': sid, 'name': FR_NAME_SETS.get(sid, d['name']), 'lang': 'fr' if fr_names else 'en', 'serie': serie, 'after': after,
        'logo': d.get('logo'), 'symbol': d.get('symbol'), 'releaseDate': d.get('releaseDate'),
        'cardCount': {'total': d['cardCount']['total'], 'official': d['cardCount'].get('official')},
        'cards': [{'id': c['id'], 'localId': c['localId'], 'name': to_fr(c['name']) if fr_names else c['name'], **({'image': c['image']} if 'image' in c else {})} for c in d['cards']],
    }

# ---------- Cartes absentes d'un set FR mais présentes en EN ----------
FILL_SETS = ['basep', 'np', 'dpp', 'tk-sm-r', 'sm10', 'swshp', 'svp', 'mep']
cards_out = {}
for sid in FILL_SETS:
    f, e = FR.get(sid), EN.get(sid)
    if not f or not e: continue
    have = {c['localId'] for c in f.get('cards') or []}
    add = [{'id': c['id'], 'localId': c['localId'], 'name': to_fr(c['name']), 'en': 1, **({'image': c['image']} if 'image' in c else {})}
           for c in e.get('cards') or [] if c['localId'] not in have]
    if add: cards_out[sid] = add

# ---------- Images de remplacement (pokemontcg.io) ----------
ptcg_sets = cached('ptcg_sets', f'{P}/sets/en.json')
norm = lambda s: re.sub(r'[^a-z0-9]', '', s.lower().replace('&', 'and'))
by_name = {norm(s['name']): s['id'] for s in ptcg_sets}
MANUAL = {'exu': 'ex10', 'svp': 'svp', 'sve': 'sve', '30th-c': 'me55c', '30th': 'me55', '2018sm-fr': 'mcd18', '2019sm-fr': 'mcd19', 'bog': 'bp'}
def ptcg_for(sid):
    if sid in MANUAL: return MANUAL[sid]
    e = EN.get(sid)
    return by_name.get(norm(e['name'])) if e else None

key = lambda n: re.sub(r'^0+(?=\w)', '', str(n).upper())
img = {}
stats = []
def need_img(sid, cards):
    e_imgs = {c['localId'] for c in (EN.get(sid) or {}).get('cards') or [] if 'image' in c}
    return [c for c in cards if 'image' not in c and c['localId'] not in e_imgs]

todo = {}
for sid, d in FR.items():
    if not d or (d.get('serie') or {}).get('id') == 'tcgp': continue
    miss = need_img(sid, d.get('cards') or [])
    if miss: todo[sid] = miss
for sid, s in sets_out.items():
    miss = [c for c in s['cards'] if 'image' not in c]
    if miss: todo[sid] = miss
for sid, cl in cards_out.items():
    miss = [c for c in cl if 'image' not in c]
    if miss: todo.setdefault(sid, []).extend(miss)

nn = lambda n: re.sub(r'[^a-z0-9]', '', re.sub(r'^basic ', '', str(n).lower()).replace('δ', 'delta'))
for sid, miss in todo.items():
    pid = ptcg_for(sid)
    en_names = {c['localId']: c['name'] for c in (EN.get(sid) or {}).get('cards') or []}
    for c in (sets_out.get(sid) or {}).get('cards', []) + cards_out.get(sid, []):
        en_names.setdefault(c['localId'], (EN.get(sid) or {}).get('name') and c['name'])
    if not pid:
        stats.append((sid, 0, len(miss), None)); continue
    pc = cached(f'ptcg_cards_{pid}', f'{P}/cards/en/{pid}.json') or []
    used, ok = set(), 0
    by_num, by_nm = {}, {}
    for i, c in enumerate(pc):
        by_num.setdefault(key(c['number']), []).append(i)
        by_nm.setdefault(nn(c["name"]), []).append(i)
    for c in miss:
        lid, name = c['localId'], en_names.get(c['localId'])
        if not name: continue  # sans nom anglais, impossible de vérifier : on ne devine pas
        hit = None
        for k in (key(lid), key(re.sub(r'^[A-Z]+', '', lid.upper()))):
            hit = next((i for i in by_num.get(k, []) if i not in used and nn(pc[i]['name']) == nn(name)), None)
            if hit is not None: break
        if hit is None:  # même nom, numéro différent (collections classiques)
            hit = next((i for i in by_nm.get(nn(name), []) if i not in used), None)
        if hit is not None:
            used.add(hit)
            u = pc[hit]['images']['small']
            img[c['id']] = u.replace('https://images.pokemontcg.io/', '').removesuffix('.png') if 'pokemontcg.io' in u else u
            ok += 1
    stats.append((sid, ok, len(miss), pid))

# ---------- Scans français non listés par TCGdex ----------
# Le dossier FR de TCGdex contient parfois des scans absents des listes. Vérifié à l'œil :
# seuls ces sets ont de vrais scans FR (ailleurs ce sont des images anglaises).
FR_SCAN_SETS = {'svp', 'sm10', 'bw11'}
fr_paths = {}
cands = []
for sid in FR_SCAN_SETS:
    serie = (FR.get(sid) or {}).get('serie', {}).get('id') or (EN.get(sid) or {}).get('serie', {}).get('id')
    cl = [c for c in (FR.get(sid) or {}).get('cards') or [] if 'image' not in c] + cards_out.get(sid, []) + (sets_out.get(sid) or {}).get('cards', [])
    cands += [(c['id'], f'{serie}/{sid}/{c["localId"]}') for c in cl]
def head(t):
    try:
        with urllib.request.urlopen(urllib.request.Request(f'https://assets.tcgdex.net/fr/{t[1]}/low.webp', method='HEAD'), timeout=20) as r:
            return t if r.status == 200 else None
    except Exception:
        return None
with cf.ThreadPoolExecutor(8) as ex:
    for r in ex.map(head, cands):
        if r: fr_paths[r[0]] = r[1]
for s_ in sets_out.values():
    for c in s_['cards']:
        if c['id'] in fr_paths: c['image'] = 'https://assets.tcgdex.net/fr/' + fr_paths.pop(c['id'])
for lst in cards_out.values():
    for c in lst:
        if c['id'] in fr_paths: c['image'] = 'https://assets.tcgdex.net/fr/' + fr_paths.pop(c['id'])
for k in list(img):
    if k in fr_paths: del img[k]
print('scans FR retrouvés :', len(fr_paths), '+ cartes complémentaires mises à jour')

out = {'v': 1, 'fr': fr_paths, 'parents': parents, 'hide': sorted(hide), 'sets': sets_out, 'cards': cards_out, 'img': img}
json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
print('écrit', OUT, os.path.getsize(OUT) // 1024, 'Ko')
print('sets ajoutés :', len(sets_out), sum(len(s['cards']) for s in sets_out.values()), 'cartes')
print('cartes ajoutées :', {k: len(v) for k, v in cards_out.items()})
print('images trouvées / manquantes par set :')
for sid, ok, n, pid in sorted(stats):
    print(f'  {sid:14} {ok:4}/{n:<4} {pid or "-"}')
