#!/usr/bin/env python3
"""Construit public/data/search.json : données de recherche (noms anglais, alias de sets, raretés, versions).

Lancement : python3 scripts/build_search.py   (relancer quand de nouveaux sets sortent)
Source : API TCGdex (fr + en). Les surnoms faits main sont dans public/data/nicknames.json.
"""
import json, re, time, unicodedata, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

API = 'https://api.tcgdex.net/v2'
UA = {'User-Agent': 'PokeMonaca/1.0 (collection personnelle)'}
OUT = 'public/data/search.json'


def get(path):
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(API + path, headers=UA), timeout=60) as r:
                return json.loads(r.read())
        except Exception:
            if i == 3:
                raise
            time.sleep(2 * (i + 1))


def norm(s):
    s = unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9★☆δ]+', ' ', s).strip()


# Raretés TCGdex (fr) -> mots que l'on peut taper
RARITY_WORDS = {
    'Illustration rare': 'ir ar illustration alternative alt',
    'Illustration spéciale rare': 'sir sar illustration speciale alternative alt',
    'Hyper rare': 'hyper gold doree dore secrete secret',
    'Méga Hyper Rare': 'hyper gold doree dore secrete secret',
    'Magnifique rare': 'secrete secret',
    'Magnifique': 'magnifique amazing',
    'Ultra Rare': 'ultra full art fa',
    'Dresseur Full Art': 'dresseur full art fa',
    'Shiny rare': 'shiny chromatique',
    'Shiny rare V': 'shiny chromatique',
    'Shiny rare VMAX': 'shiny chromatique',
    'Chromatique ultra rare': 'shiny chromatique',
    'Radieux Rare': 'radieux radiant',
    'Futuristic Rare': 'futuriste futuristic fur',
    'Rare Prime': 'prime',
    'LÉGENDE': 'legende legend',
    'Rare Holo LV.X': 'lvx niveau x',
    'Rare Noir Blanc': 'noir blanc',
    'Collection Classique': 'collection classique',
    'RGB Rare': 'rgb rvb',
    'HIGH-TECH rare': 'high tech',
    'Mega Attack Rare': 'mega attack',
    'Double rare': 'double rare',
    'Couronne': 'couronne',
}

# Codes français des blocs (EB07 = Évolution Céleste, EV3.5 = 151…)
FR_CODE = {'swsh': 'EB', 'sv': 'EV', 'sm': 'SL', 'bw': 'NB', 'me': 'ME'}
# Surnoms de sets faits main (en plus du nom anglais, du sigle officiel et du code français)
SET_ALIASES = {
    '30th': ['30 ans', '30e anniversaire', '30th', '30th celebration', '30c'],
    '30th-c': ['30 ans', '30e anniversaire', 'collection classique 30 ans', '30th classic collection', 'cc'],
    'cel25': ['25 ans', '25e anniversaire', 'celebrations', 'cel25'],
    'cel25c': ['25 ans', 'collection classique 25 ans', 'celebrations classic collection', 'cc'],
    'sv03.5': ['151', 'ev151', 'mew'],
    'sv04.5': ['paldean fates', 'paf'],
    'sv08.5': ['prismatique', 'prismatic', 'pe', 'pre'],
    'swsh7': ['es', 'evs', 'evolving skies'],
    'swsh8': ['fst', 'fusion strike'],
    'swsh12.5': ['zenith', 'crz', 'crown zenith'],
    'sm115': ['hidden fates', 'hif'],
    'swsh4.5': ['shining fates', 'shf'],
    'base1': ['base set', 'set de base', 'base'],
    'base2': ['jungle'],
    'base3': ['fossil', 'fossile'],
    'base4': ['base set 2'],
    'base5': ['team rocket'],
}


def main():
    print('cartes fr / en…')
    fr = get('/fr/cards')
    en = get('/en/cards')
    en_by_id = {c['id']: c['name'] for c in en}
    names = {}
    for c in fr:
        e = en_by_id.get(c['id'])
        if e and norm(e) != norm(c['name']):
            names.setdefault(c['name'], e)

    print('sets…')
    fr_sets = get('/fr/sets')
    en_sets = {s['id']: s['name'] for s in get('/en/sets')}
    series_en = {s['id']: s['name'] for s in get('/en/series')}

    def set_detail(s):
        try:
            return get('/fr/sets/' + urllib.parse.quote(s['id']))
        except Exception:
            return None

    with ThreadPoolExecutor(6) as p:
        details = [d for d in p.map(set_detail, fr_sets) if d]
    sets = {}
    for d in details:
        sid = d['id']
        al = set()
        if en_sets.get(sid) and norm(en_sets[sid]) != norm(d['name']):
            al.add(en_sets[sid])
        ab = (d.get('abbreviation') or {}).get('official')
        if ab:
            al.add(ab)
        serie = (d.get('serie') or {}).get('id', '')
        if serie in series_en:
            al.add(series_en[serie])
        m = re.match(r'^(swsh|sv|sm|bw|me)(\d+)(\.5)?$', sid)
        if m and m.group(1) in FR_CODE:
            n = int(m.group(2))
            code = f"{FR_CODE[m.group(1)]}{n:02d}{m.group(3) or ''}"
            al.update({code, code.replace('0', '', 1) if n < 10 else code})
        if d.get('releaseDate'):
            al.add(d['releaseDate'][:4])
        al.update(SET_ALIASES.get(sid, []))
        sets[sid] = sorted(al)

    print('raretés…')
    rar = {}

    def rarity_ids(r):
        return r, [c['id'] for c in get('/fr/cards?rarity=eq:' + urllib.parse.quote(r))]

    with ThreadPoolExecutor(4) as p:
        for r, ids in p.map(rarity_ids, RARITY_WORDS):
            if ids:
                rar[r] = ' '.join(ids)

    print('versions…')
    rev = ' '.join(c['id'] for c in get('/fr/cards?variants.reverse=true'))
    ed1 = ' '.join(c['id'] for c in get('/fr/cards?variants.firstEdition=true'))

    out = {'v': 1, 'd': time.strftime('%Y-%m-%d'), 'en': names, 'sets': sets, 'rw': RARITY_WORDS, 'rar': rar, 'rev': rev, 'ed1': ed1}
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(OUT, len(json.dumps(out)) // 1024, 'Ko ·', len(names), 'noms anglais ·', len(sets), 'sets')


if __name__ == '__main__':
    main()
