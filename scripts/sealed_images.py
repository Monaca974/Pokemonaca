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


# ---------- Compléments : photos TCGplayer (version anglaise), via le catalogue public tcgcsv.com ----------
import glob, subprocess


def tcg_sealed():
    d = os.path.join(CACHE, 'tcgcsv')
    os.makedirs(d, exist_ok=True)
    gp = os.path.join(d, 'groups.json')
    if not os.path.exists(gp) or time.time() - os.path.getmtime(gp) > 7 * 86400:
        subprocess.run(['curl', '-s', '-m', '60', '-o', gp, 'https://tcgcsv.com/tcgplayer/3/groups'], check=True)
    groups = {g['groupId']: g['name'] for g in json.load(open(gp))['results']}
    out = []
    for gid, gname in groups.items():
        p = os.path.join(d, f'{gid}.json')
        if not os.path.exists(p) or time.time() - os.path.getmtime(p) > 7 * 86400:
            subprocess.run(['curl', '-s', '-m', '60', '-o', p, f'https://tcgcsv.com/tcgplayer/3/{gid}/products'])
            time.sleep(0.3)
        try:
            res = json.load(open(p)).get('results', [])
        except Exception:
            continue
        for x in res:
            ext = {e['name'] for e in x.get('extendedData', [])}
            if 'Number' in ext or 'Rarity' in ext or not x.get('imageUrl'):
                continue
            out.append({'name': x['name'], 'group': gname, 'img': x['imageUrl'].replace('_200w', '_400w')})
    return out


PHRASES = [('pokemon center', 'pokemoncenter'), ('ultra premium', 'ultrapremium'), ('super premium', 'superpremium'),
           ('elite trainer box', 'etb'), ('booster box', 'boosterbox'), ('booster display box', 'boosterbox'), ('booster bundle', 'boosterbundle'),
           ('build battle stadium', 'buildbattlestadium'), ('build battle box', 'buildbattle'), ('mini tins', 'minitin'), ('mini tin', 'minitin'),
           ('3 pack blister', 'tripack'), ('2 pack blister', 'duopack'), ('1 pack blister', 'onepack'), ('premium checklane blister', 'premiumchecklane'),
           ('checklane blister', 'checklane'), ('sleeved booster', 'sleeved'), ('booster pack', 'booster'), ('booster box 18 boosters', 'halfbox'), ('booster box case', 'boxcase'), ('tech sticker collection', 'sticker'),
           ('premium figure collection', 'premiumfigure'), ('figure collection', 'figure'), ('premium collection', 'premiumcoll'),
           ('poster collection', 'poster'), ('binder collection', 'binder'), ('surprise box', 'surprise'), ('battle deck', 'battledeck'),
           ('theme deck', 'themedeck'), ('collector chest', 'chest'), ('special collection', 'specialcoll'), ('knock out collection', 'knockout'),
           ('booster bundle display', 'bundledisplay'), ('mini tin display', 'tindisplay')]
TYPE_TOK = {p[1] for p in PHRASES} | {'booster', 'tin', 'collection', 'box', 'deck', 'case', 'display', 'blister'}
DROP = {'pokemon', 'the', 'of', 'and', 'pack', 'version', 'international', 'retail', 'tcg', 'set', 'enhanced', 'cards', 'card'}


def toks(name, set_en=''):
    n = norm(name.replace('&', ' '))
    if set_en:
        n = re.sub(r'(^| )' + re.escape(norm(set_en)) + r'( |$)', ' ', n)
    for a, b in PHRASES:
        n = re.sub(r'(^| )' + a + r'( |$)', f' {b} ', n)
    return {w for w in n.split() if w not in DROP}


def group_key(g):
    g = re.sub(r'^(SVE|MEE|SV|SWSH|SM|XY|ME|BW)\d*\s*[:\-]\s*', '', g)
    return norm(g.replace('SM - ', '').replace('XY - ', ''))


tcg = tcg_sealed()
extras_sets = json.load(open(os.path.join(ROOT, 'public/data/extras.json')))['sets']
by_group = {}
for t in tcg:
    by_group.setdefault(group_key(t['group']), []).append(t)
en_name = {}
for sid in cat['sets']:
    p = os.path.join(CACHE, f'en_set_{sid}.json')
    if os.path.exists(p):
        d = json.load(open(p)) or {}
        en_name[sid] = d.get('name', '')


def best(p, pool, set_en, strict):
    a = toks(p.get('en') or '', set_en)
    if not a:
        return None
    at = a & TYPE_TOK
    top, score = None, 0
    for t in pool:
        b = toks(t['name'], set_en)
        if (b & TYPE_TOK) != at:  # même type de produit exactement
            continue
        if {'case', 'display'} & b - a:
            continue
        s = len(a & b) / len(a | b)
        if s > score:
            top, score = t, s
    return top if score >= (0.75 if strict else 0.6) else None


def gtoks(s):
    return {w for w in norm(s.replace('&', ' and ')).split() if w not in {'and', 'ex', 'the', 'pokemon'}}


def pool_for(set_en):
    if not set_en:
        return []
    if norm(set_en) in by_group:
        return by_group[norm(set_en)]
    a = gtoks(set_en)
    best_k, best_s = None, 0
    for k in by_group:
        b = gtoks(k)
        sc = len(a & b) / len(a | b) if a | b else 0
        if sc > best_s:
            best_k, best_s = k, sc
    return by_group[best_k] if best_s >= 0.8 else []


# Produits standards : une photo du même type dans le même set convient (même illustration d'extension)
FALLBACK = {'etb': ['etb'], 'boosterbox': ['boosterbox'], 'booster': ['booster'], 'boosterbundle': ['boosterbundle'],
            'buildbattle': ['buildbattle'], 'sleeved': ['sleeved', 'booster']}


def fallback(p, pool, set_en):
    a = toks(p.get('en') or '', set_en)
    at = a & TYPE_TOK
    if len(at) != 1 and not ({'pokemoncenter', 'etb'} == at):
        return None
    kind = 'etb' if 'etb' in at else next(iter(at))
    for want in FALLBACK.get(kind, []):
        for t in pool:
            b = toks(t['name'], set_en)
            bt = b & TYPE_TOK
            if want in bt and len(bt) == 1 + ('pokemoncenter' in bt) and (('pokemoncenter' in at) == ('pokemoncenter' in bt) or kind != 'etb'):
                return t
    return None


# Correspondances que les noms ne permettent pas de deviner (nom Cardmarket -> nom TCGplayer)
MANUAL = {
    '30th Celebration: Espeon ex Ultra-Premium Collection': '30th Celebration Ultra-Premium Collection [Day]',
    '30th Celebration: Umbreon ex Ultra-Premium Collection': '30th Celebration Ultra-Premium Collection [Night]',
}
tcg_by_name = {t['name']: t for t in tcg}

added = 0
for products in list(cat['sets'].values()) + list(cat['generic'].values()):
    for p in products:
        t = tcg_by_name.get(MANUAL.get(p.get('en'), ''))
        if t and not p.get('img'):
            p['img'] = t['img']; p['imgEn'] = 1; added += 1
for sid, products in cat['sets'].items():
    set_en = en_name.get(sid, '') or (extras_sets.get(sid) or {}).get('name', '')
    pool = pool_for(set_en)
    for p in products:
        if p.get('img'):
            continue
        t = (best(p, pool, set_en, strict=False) if pool else None) or best(p, tcg, '', strict=True) or (fallback(p, pool, set_en) if pool else None)
        if t:
            p['img'] = t['img']; p['imgEn'] = 1; added += 1
misc = by_group.get(group_key('Miscellaneous Cards & Products'), []) + tcg
for serie, products in cat['generic'].items():
    for p in products:
        if p.get('img'):
            continue
        t = best(p, misc, '', strict=True)
        if t:
            p['img'] = t['img']; p['imgEn'] = 1; added += 1

json.dump(cat, open(CAT, 'w'), ensure_ascii=False, separators=(',', ':'))
withimg = sum(1 for v in list(cat['sets'].values()) + list(cat['generic'].values()) for p in v if p.get('img'))
print(f'photos TCGplayer ajoutées : {added} ; total avec photo : {withimg} / {total}')
