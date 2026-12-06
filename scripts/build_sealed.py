#!/usr/bin/env python3
"""Construit public/data/sealed-catalog.json : tous les produits scellés Pokémon de Cardmarket,
rangés par set de l'app, avec un nom en français.

Sources :
- catalogue public Cardmarket (products_nonsingles_6.json, products_singles_6.json)
- TCGdex (pour relier chaque set de l'app à son extension Cardmarket, via l'idProduct de ses cartes)
- public/data/pokedex.json (noms des Pokémon EN -> FR)

Usage : python3 scripts/build_sealed.py [dossier_cache]
"""
import concurrent.futures as cf, json, os, re, sys, time, urllib.request
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(__file__), '..')
CACHE = sys.argv[1] if len(sys.argv) > 1 else '/tmp/pm-extras-cache'
os.makedirs(CACHE, exist_ok=True)
CM = 'https://downloads.s3.cardmarket.com/productCatalog/productList'
T = 'https://api.tcgdex.net/v2'


def get(url, raw=False, tries=5):
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=120) as r:
                b = r.read()
                return b if raw else json.loads(b)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
        except Exception:
            pass
        time.sleep(1.5 * (i + 1))
    raise RuntimeError(url)


def cached(name, url, max_age_h=None):
    p = os.path.join(CACHE, name + '.json')
    if os.path.exists(p) and (max_age_h is None or time.time() - os.path.getmtime(p) < max_age_h * 3600):
        return json.load(open(p))
    d = get(url)
    json.dump(d, open(p, 'w'))
    return d


nonsingles = cached('cm_nonsingles', f'{CM}/products_nonsingles_6.json', 24)['products']
singles = {p['idProduct']: p['idExpansion'] for p in cached('cm_singles', f'{CM}/products_singles_6.json', 24)['products']}
extras = json.load(open(os.path.join(ROOT, 'public/data/extras.json')))
dex = json.load(open(os.path.join(ROOT, 'public/data/pokedex.json')))

fr_sets = cached('fr_sets', f'{T}/fr/sets')
FR, EN = {}, {}
for s in fr_sets:
    FR[s['id']] = cached(f'fr_set_{s["id"]}', f'{T}/fr/sets/{s["id"]}')
    EN[s['id']] = cached(f'en_set_{s["id"]}', f'{T}/en/sets/{s["id"]}')
for sid in extras['sets']:
    EN[sid] = cached(f'en_set_{sid}', f'{T}/en/sets/{sid}')

# ---------- 1. Set de l'app -> extension Cardmarket ----------
def cm_ids(d):
    out = set()
    if not d:
        return out
    p = ((d.get('pricing') or {}).get('cardmarket') or {}).get('idProduct')
    if p:
        out.add(p)
    for v in d.get('variants_detailed') or []:
        t = (v.get('thirdParty') or {}).get('cardmarket')
        if t:
            out.add(t)
    return out


def map_set(t):
    sid, lang, ids = t
    votes = defaultdict(int)
    for cid in ids:
        d = cached(f'card_{lang}_{cid}', f'{T}/{lang}/cards/{cid}')
        for pid in cm_ids(d):
            if pid in singles:
                votes[singles[pid]] += 1
    return sid, max(votes, key=votes.get) if votes else None


targets = []
for sid, d in FR.items():
    if not d or (d.get('serie') or {}).get('id') == 'tcgp' or not d.get('cards'):
        continue
    c = d['cards']
    targets.append((sid, 'fr', [c[0]['id'], c[len(c) // 2]['id'], c[-1]['id']]))
for sid, s in extras['sets'].items():
    c = s['cards']
    targets.append((sid, 'en', [c[0]['id'], c[len(c) // 2]['id']]))
with cf.ThreadPoolExecutor(6) as ex:
    set_exp = dict(ex.map(map_set, targets))

parents = extras.get('parents', {})
exp_to_set = {}
for sid, e in set_exp.items():
    if e is None:
        continue
    sid = parents.get(sid, sid)  # les sous-ensembles rejoignent leur set
    exp_to_set.setdefault(e, sid)

# Noms anglais des sets, pour rattacher par le nom les produits rangés ailleurs chez Cardmarket
en_names = []
for sid in set_exp:
    if sid in parents:
        continue
    nm = (EN.get(sid) or {}).get('name') or (extras['sets'].get(sid) or {}).get('name')
    if nm and len(nm) > 3:
        en_names.append((nm, sid))
en_names.sort(key=lambda x: -len(x[0]))

# Séries (blocs) et dates, pour les coffrets « hors extension »
SERIES_START = [('me', '2025-09-01'), ('sv', '2023-03-01'), ('swsh', '2020-02-01'), ('sm', '2017-02-01'),
                ('xy', '2014-02-01'), ('bw', '2011-04-01'), ('hgss', '2010-02-01'), ('pl', '2009-02-01'),
                ('dp', '2007-05-01'), ('ex', '2003-06-01')]
GENERIC_EXP = {1645, 5335, 6231, 5798, 5415, 1693, 6209}


def serie_of_date(d):
    for sid, start in SERIES_START:
        if d >= start:
            return sid
    return 'ex'


# ---------- 2. Filtres ----------
FOREIGN = re.compile(r'Pokémon Center (?!Elite)\w+ Special|\b(JP|Japanese|Japan|Korean|Chinese|Simplified|Traditional|S-Ch|T-Ch|Indonesian|Thai|ID/TH|CN|KR|Asia)\b|^CS[A-Z0-9.]*C:|Gift Box|Pokémon Card Gym|Start Decks?\b|Mission Reward|Jumbo Booster', re.I)
US_ONLY = re.compile(r'Costco|Sam\'s Club|Target|Walmart|Best Buy|GameStop|US Version|Amazon|Toys ?R ?Us|Kmart|Meijer|Dollar', re.I)
SKIP_CAT = {'Pokémon Coins', 'PCG Set', 'Pokémon Lot', ''}
SKIP_NAME = re.compile(r'\bCoin\b|Empty Tin|Empty\b|Prerelease Pack|Code Card|Sleeves?\b|Deck Box|Playmat|Binder$|Portfolio|Card Sleeves|Pin\b(?! 3-Pack)|Damage Counter', re.I)

# ---------- 3. Traduction ----------
EN2FR = {e: f for _, f, e in dex if e and f}
mon_rx = re.compile(r'(?<![\w])(' + '|'.join(re.escape(e) for e in sorted(EN2FR, key=len, reverse=True)) + r')(?![\w])')
REGION = [(r"\bAlolan (\w[\w']*)", r"\1 d'Alola"), (r"\bGalarian (\w[\w']*)", r'\1 de Galar'), (r"\bHisuian (\w[\w']*)", r'\1 de Hisui'),
          (r"\bPaldean (\w[\w']*)", r'\1 de Paldea'), (r"\bMega (\w[\w']*)", r'Méga-\1'), (r'\bShiny\b', 'chromatique'), (r'\bRadiant (\w+)', r'\1 radieux')]
SUFFIX = [(r'\s+(ex|EX|GX|V|VMAX|VSTAR|V-UNION|BREAK|LV\.X|Prime)\b', r'-\1')]

# (motif anglais, nom français, type de l'app) : du plus précis au plus général
TYPES = [
    (r'10 Elite Trainer Box Case', "Carton de 10 Coffrets Dresseur d'Élite", 'autre'),
    (r'Pokémon Center Elite Trainer Box Plus', "Coffret Dresseur d'Élite Pokémon Center Plus", 'etb'),
    (r'Pokémon Center Elite Trainer Box', "Coffret Dresseur d'Élite Pokémon Center", 'etb'),
    (r'Elite Trainer Box Plus', "Coffret Dresseur d'Élite Plus", 'etb'),
    (r'Elite Trainer Box', "Coffret Dresseur d'Élite", 'etb'),
    (r'Premium Trainer Box', 'Coffret Dresseur Premium', 'etb'),
    (r'Booster Bundle Display', 'Display de Bundles', 'autre'),
    (r'Booster Bundle', 'Bundle 6 boosters', 'bundle'),
    (r'\d+ (?:Amélioré )?Booster Box Case', 'Carton de Displays', 'autre'),
    (r'\d+ Sleeved Booster Case', 'Carton de Boosters sous blister', 'autre'),
    (r'Booster Box \(18 Boosters\)', 'Demi-display 18 boosters', 'demidisplay'),
    (r'Booster Box', 'Display 36 boosters', 'display'),
    (r'Booster Display Box', 'Display 36 boosters', 'display'),
    (r'Sleeved Booster', 'Booster sous blister', 'booster'),
    (r'Booster \((\d+) Cards?\)', r'Booster (\1 cartes)', 'booster'),
    (r'Fun Pack \(3 Cards\)', 'Fun Pack (3 cartes)', 'booster'),
    (r'Booster', 'Booster', 'booster'),
    (r'Build & Battle Stadium Box', "Stade Kit d'Avant-Première", 'kitap'),
    (r'Build & Battle Box Display', "Display de Kits d'Avant-Première", 'autre'),
    (r'Build & Battle Box', "Kit d'Avant-Première", 'kitap'),
    (r'Ultra[- ]Premium Collection', 'Coffret Ultra-Premium', 'upc'),
    (r'Super[- ]Premium Collection', 'Coffret Super-Premium', 'upc'),
    (r'Premium Figure Collection', 'Collection Premium avec figurine', 'coffret'),
    (r'Premium Collection', 'Collection Premium', 'coffret'),
    (r'Figure Collection', 'Collection avec figurine', 'coffret'),
    (r'Poster Collection', 'Coffret Collection Poster', 'coffret'),
    (r'Binder Collection', 'Coffret Collection Classeur', 'coffret'),
    (r'Accessory Pouch Special Collection', "Collection spéciale Pochette d'accessoires", 'coffret'),
    (r'Special Collection', 'Collection spéciale', 'coffret'),
    (r'Knock Out Collection', 'Collection K.O.', 'coffret'),
    (r'Tech Sticker Collection Display', 'Display de Collections Stickers', 'autre'),
    (r'Tech Sticker Collection', 'Collection Stickers', 'blister'),
    (r'Surprise Box', 'Boîte surprise', 'coffret'),
    (r'Collector Chest', 'Coffre de collectionneur', 'coffret'),
    (r'Mini Tin Display', 'Display de Mini Tins', 'autre'),
    (r'Mini Tin Bundle', 'Lot de Mini Tins', 'minitin'),
    (r'Mini Tins?', 'Mini Tin', 'minitin'),
    (r'Stacking Tin', 'Pokébox empilable', 'tin'),
    (r'Tin', 'Pokébox', 'tin'),
    (r'Premium Checklane Blister', 'Blister premium', 'blister'),
    (r'Checklane Blister', 'Blister', 'blister'),
    (r'1-Pack Blister', 'Blister 1 booster', 'blister'),
    (r'2-Pack Blister', 'Duopack', 'blister'),
    (r'3-Pack Blister', 'Tripack', 'tripack'),
    (r'(\d)[- ]Pack Blister', r'Blister \1 boosters', 'tripack'),
    (r'Sampling Pack \(3 Cards\)', 'Booster découverte (3 cartes)', 'booster'),
    (r'1-Pack Blister|Blister', 'Blister', 'blister'),
    (r'League Battle Deck', 'Deck de Combat de Ligue', 'deck'),
    (r'Battle Deck', 'Deck de combat', 'deck'),
    (r'Theme Deck', 'Deck à thème', 'deck'),
    (r'Trainer Kit', 'Kit du dresseur', 'kit'),
    (r'Deck', 'Deck', 'deck'),
    (r'Collection', 'Collection', 'coffret'),
    (r'Box', 'Coffret', 'coffret'),
]
TYPES = [(re.compile(r'(?<![\w])' + p + r'(?![\w])'), fr, t) for p, fr, t in TYPES]
WORDS = [(r'\bDay\b', 'Jour'), (r'\bNight\b', 'Nuit'), (r'\band\b', 'et'), (r'\bwith\b', 'avec'), (r'\bVersion\b', 'version'),
         (r'\bSingle Strike\b', 'Poing Final'), (r'\bAnytime, Anywhere Battle Academy\b', 'Académie de Combat partout'), (r'\bBattle Academy\b', 'Académie de Combat'), (r'\bRapid Strike\b', 'Mille Poings'), (r'\bFirst Partner\b', 'Partenaire de départ')]
CAT_TYPE = {'Pokémon Display': 'display', 'Pokémon Elite Trainer Boxes': 'etb', 'Pokémon Tins': 'tin', 'Pokémon Blisters': 'blister',
            'Pokémon Theme Decks': 'deck', 'Pokémon Booster': 'booster', 'Pokémon Box Set': 'coffret', 'Pokémon Trainer Kits': 'kit'}


def tr_mons(s):
    for a, b in REGION:
        s = re.sub(a, b, s)
    s = mon_rx.sub(lambda m: EN2FR[m.group(1)], s)
    for a, b in SUFFIX:
        s = re.sub(a, b, s)
    for a, b in WORDS:
        s = re.sub(a, b, s)
    return s.strip(' :-')


PREFIXES = re.compile(r'^(Mega Heroes|Mega Evolution Products|Products|Galar Power Mini Tins|Galar Pals Mini Tins)\s*:\s*', re.I)


def translate(name, set_en):
    rest = name.replace('""', '"')
    if set_en and rest.lower().startswith(set_en.lower()):
        rest = rest[len(set_en):].strip(' :')
    rest = PREFIXES.sub('', rest)
    rest = re.sub(r'\bEnhanced\b', 'Amélioré', rest)
    for rx, fr, t in TYPES:
        m = rx.search(rest)
        if m:
            label = m.expand(fr)
            other = (rest[:m.start()] + ' ' + rest[m.end():]).strip(' :-,')
            other = re.sub(r'\s+', ' ', other)
            other = tr_mons(other) if other else ''
            return (label + (' ' + other if other else '')).strip(), t
    return tr_mons(rest) or name, None


# ---------- 4. Construction ----------
catalog = defaultdict(list)
generic = defaultdict(list)
stats = defaultdict(int)
for p in nonsingles:
    nm, cat = p['name'], p.get('categoryName') or ''
    if cat in SKIP_CAT or FOREIGN.search(nm) or US_ONLY.search(nm) or SKIP_NAME.search(nm):
        stats['exclus'] += 1
        continue
    sid = exp_to_set.get(p['idExpansion'])
    if not sid:
        sid = next((s for e, s in en_names if nm.lower().startswith(e.lower())), None)
    set_en = (EN.get(sid) or {}).get('name') or (extras['sets'].get(sid) or {}).get('name') if sid else None
    fr, t = translate(nm, set_en)
    item = {'id': f"cm{p['idProduct']}", 'p': p['idProduct'], 'n': fr, 'en': nm, 't': t or CAT_TYPE.get(cat, 'autre'), 'd': (p.get('dateAdded') or '')[:10]}
    if sid:
        catalog[sid].append(item)
        stats['rattachés à un set'] += 1
    elif p['idExpansion'] in GENERIC_EXP:
        d = item['d'] if item['d'] and item['d'] > '2008' else '2014-01-01'
        generic[serie_of_date(d)].append(item)
        stats['coffrets hors extension'] += 1
    else:
        stats['non rattachés'] += 1

ORDER = {t: i for i, t in enumerate(['display', 'demidisplay', 'etb', 'upc', 'coffret', 'tin', 'minitin', 'bundle', 'kitap', 'tripack', 'blister', 'booster', 'deck', 'kit', 'autre'])}
for d in (catalog, generic):
    for k in d:
        d[k].sort(key=lambda x: (ORDER.get(x['t'], 99), x['n']))

out = {'v': 1, 'created': time.strftime('%Y-%m-%d'), 'sets': catalog, 'generic': generic}
path = os.path.join(ROOT, 'public/data/sealed-catalog.json')
json.dump(out, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
print('écrit', path, os.path.getsize(path) // 1024, 'Ko')
print(dict(stats))
print('sets avec produits :', len(catalog), '| sets de l\'app sans extension Cardmarket :', [s for s, e in set_exp.items() if e is None])
