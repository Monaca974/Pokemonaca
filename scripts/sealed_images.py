#!/usr/bin/env python3
"""Ajoute des photos aux produits de public/data/sealed-catalog.json.

Source : liste des produits scellés en version française de pkmcards.fr (pages /products/N,
autorisées par son robots.txt), lue lentement (1,5 s entre deux pages). Chaque photo est rattachée
au produit du catalogue de même set, même type et même Pokémon.

Usage : python3 scripts/sealed_images.py [dossier_cache]
"""
import html, json, os, re, sys, time, unicodedata, urllib.request

ROOT = os.path.join(os.path.dirname(__file__), '..')
CACHE = sys.argv[1] if len(sys.argv) > 1 else '/tmp/pm-extras-cache'
CAT = os.path.join(ROOT, 'public/data/sealed-catalog.json')


def fetch(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read().decode('utf-8', 'replace')


def pk_items():
    p = os.path.join(CACHE, 'pkmcards_items.json')
    if os.path.exists(p) and time.time() - os.path.getmtime(p) < 7 * 86400:
        return json.load(open(p))
    items, page, last = [], 1, 1
    while page <= last:
        h = fetch('https://www.pkmcards.fr/products' + (f'/{page}' if page > 1 else ''))
        last = max([last] + [int(x) for x in re.findall(r'data-page="(\d+)"', h)])
        for m in re.finditer(r'<a class="d-block item-main-link[^"]*"\s+href="(/products/[^"]+)"[^>]*>\s*<img[^>]*data-src="([^"]+)"[^>]*alt="([^"]+)"', h):
            items.append({'url': m.group(1), 'img': m.group(2), 'name': html.unescape(m.group(3))})
        page += 1
        time.sleep(1.5)
    json.dump(items, open(p, 'w'), ensure_ascii=False)
    return items


def norm(s):
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower()
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


STOP = set('de du des la le les et a d l coffret collection booster boosters pokebox tin mini tripack boite boites lot dresseur elite pokemon center ex v gx vmax vstar union ultra premium special speciale poster classeur kit stade strategies combats surprise display 36 18 6 version mega galar alola hisui paldea autocollant reajustable stickers figurine illustration'.split())


def mons(s):
    return {w for w in norm(s).split() if w not in STOP and not re.fullmatch(r'[a-z]{2,3}\d.*|\d+', w)}


KW = {'poster', 'classeur', 'surprise', 'figurine', 'autocollant', 'stickers', 'premium', 'speciale', 'pochette', 'accessoires'}
KW_EQ = {'stickers': 'autocollant'}


def kw(s):
    return {KW_EQ.get(w, w) for w in norm(s).split() if w in KW}


def pk_type(item):
    cat, n = item['url'].split('/')[2], norm(item['name'])
    if cat == 'displays':
        return 'demidisplay' if '18' in n.split() else 'display'
    if cat == 'elite-trainer':
        return 'etb'
    if cat == 'boosters':
        return 'booster'
    if cat == 'minitins':
        return 'minitin'
    if cat == 'pokebox':
        return 'tin'
    if cat == 'tripacks':
        return 'blister' if 'autocollant' in n else 'tripack'
    if cat in ('collector-boxes', 'special-packs'):
        if 'lot de 6 boosters' in n or 'bundle' in n:
            return 'bundle'
        if 'ultra premium' in n or 'super premium' in n:
            return 'upc'
        if 'kit strategies' in n or 'stade strategies' in n:
            return 'kitap'
        if 'portfolio' in n:
            return None
        return 'coffret'
    return None


cat = json.load(open(CAT))
fr_sets = json.load(open(os.path.join(CACHE, 'fr_sets.json')))
names = sorted(((norm(s['name']), s['id']) for s in fr_sets if s['id'] in cat['sets']), key=lambda x: -len(x[0]))
ALIAS = {'deferelantes': 'deferlantes', 'destinee paradoxe': 'destinees de paldea'}


def set_of(name):
    n = norm(name)
    for a, b in ALIAS.items():
        n = n.replace(a, b)
    for nm, sid in names:
        if nm and re.search(r'(^| )' + re.escape(nm) + r'( |$)', n):
            return sid
    return None


items = pk_items()
by_set = {}
generic_pool = []
for it in items:
    t = pk_type(it)
    if not t:
        continue
    sid = set_of(it['name'])
    suffix = it['name'].split(' - ', 1)[1] if ' - ' in it['name'] else ''
    rec = {**it, 't': t, 'm': mons(suffix) if suffix else set(), 'k': kw(it['name']), 'pc': 'pokemon center' in norm(it['name'])}
    (by_set.setdefault(sid, []) if sid else generic_pool).append(rec)

COMPAT = {'etb': {'etb'}, 'display': {'display'}, 'demidisplay': {'demidisplay', 'display'}, 'booster': {'booster'}, 'minitin': {'minitin'},
          'tin': {'tin'}, 'tripack': {'tripack'}, 'blister': {'blister'}, 'bundle': {'bundle'}, 'upc': {'upc'}, 'kitap': {'kitap'}, 'coffret': {'coffret', 'upc'}}


def pick(product, pool):
    t = product['t']
    ok = [r for r in pool if r['t'] in COMPAT.get(t, {t})]
    if not ok:
        return None
    pm, pk = mons(product['n']), kw(product['n'])
    if pk:  # coffret poster, classeur, boîte surprise… : le mot-clé doit correspondre
        ok = [r for r in ok if pk & r['k']]
        if not ok:
            return None
    if pm:
        scored = sorted(((len(pm & r['m']), r) for r in ok), key=lambda x: -x[0])
        return scored[0][1] if scored and scored[0][0] > 0 else None
    if pk:
        return ok[0]
    # sans Pokémon précis : une photo du même type suffit pour les produits standards de l'extension
    if t not in ('booster', 'display', 'demidisplay', 'etb', 'bundle', 'kitap'):
        return None
    plain = [r for r in ok if not r['pc'] and not r['k']]
    return (plain or ok)[0]


done = 0
for sid, products in cat['sets'].items():
    pool = by_set.get(sid, [])
    for p in products:
        p.pop('img', None)
        r = pick(p, pool) if pool else None
        if r:
            p['img'] = r['img']
            done += 1
for serie, products in cat['generic'].items():
    for p in products:
        p.pop('img', None)
        r = pick(p, generic_pool)
        if r and len(mons(p['n']) & r['m']) >= 1 and mons(p['n']) <= r['m'] | {'ex', 'v'}:
            p['img'] = r['img']
            done += 1

total = sum(len(v) for v in cat['sets'].values()) + sum(len(v) for v in cat['generic'].values())
json.dump(cat, open(CAT, 'w'), ensure_ascii=False, separators=(',', ':'))
print(f'photos FR rattachées : {done} / {total} produits ({len(items)} produits lus sur pkmcards.fr)')
