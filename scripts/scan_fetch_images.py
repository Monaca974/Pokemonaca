#!/usr/bin/env python3
"""Télécharge les images basse définition de toutes les cartes connues de l'app (FR, EN de secours, compléments).

Lancement : python3 scripts/scan_fetch_images.py <dossier>
Sert à calculer les empreintes du scanner (scripts/build_scan_index.py). Source : TCGdex uniquement.
"""
import json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

API = 'https://api.tcgdex.net/v2'
UA = {'User-Agent': 'PokeMonaca/1.0 (collection personnelle)'}
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)


def get(url, raw=False):
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                b = r.read()
                return b if raw else json.loads(b)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(2 * (i + 1))
        except Exception:
            time.sleep(2 * (i + 1))
    return None


series = [s for s in get(f'{API}/fr/series') if s['id'] not in ('tcgp',)]
set_serie = {}
for s in series:
    d = get(f"{API}/fr/series/{s['id']}") or {}
    for st in d.get('sets', []):
        set_serie[st['id']] = s['id']
cards = []
for c in get(f'{API}/fr/cards'):
    sid = c['id'].rsplit('-', 1)[0]
    if sid not in set_serie:
        continue
    cards.append({'id': c['id'], 'urls': [u for u in [c.get('image') and c['image'] + '/low.webp',
                  f"https://assets.tcgdex.net/en/{set_serie[sid]}/{sid}/{c['localId']}/low.webp"] if u]})
ex = json.load(open('public/data/extras.json'))
# images de secours (pokemontcg.io, scrydex) des cartes que TCGdex ne sert pas
def backup(v):
    return v.replace('/small', '/large') if v.startswith('http') else f'https://images.pokemontcg.io/{v}.png'
for c in cards:
    if c['id'] in ex.get('img', {}):
        c['urls'].append(backup(ex['img'][c['id']]))
for p, path in ex.get('fr', {}).items():
    cards.append({'id': p, 'urls': [f'https://assets.tcgdex.net/fr/{path}/low.webp']})
for s in ex.get('sets', {}).values():
    for c in s['cards']:
        if c.get('image'):
            cards.append({'id': c['id'], 'urls': [c['image'] + '/low.webp']})
for lst in ex.get('cards', {}).values():
    for c in lst:
        if c.get('image'):
            cards.append({'id': c['id'], 'urls': [c['image'] + '/low.webp']})
seen = {}
for c in cards:
    seen.setdefault(c['id'], c)
cards = list(seen.values())
json.dump(cards, open(os.path.join(OUT, '..', 'cards.json'), 'w'))
print(len(cards), 'cartes', flush=True)

def dl(c):
    f = os.path.join(OUT, c['id'].replace('/', '_') + '.webp')
    if os.path.exists(f):
        return 'ok'
    for u in c['urls']:
        b = get(u, raw=True)
        if b and len(b) > 500:
            open(f, 'wb').write(b)
            return 'ok'
    return 'miss'

n = {'ok': 0, 'miss': 0}
with ThreadPoolExecutor(12) as ex_:
    for i, r in enumerate(ex_.map(dl, cards)):
        n[r] += 1
        if i % 1000 == 0:
            print(i, n, flush=True)
print('fini', n, flush=True)
