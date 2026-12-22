"""Rattache chaque promo SVP / MEP au set de sa période (d'après les notes de distribution de Bulbapedia).
Les lignes « a|X » puis « b|X » couvrent toute la plage a..b. « - » : promo sans set nommé, rattachée au dernier set sorti."""
import json, sys, urllib.request
SRC = sys.argv[1]
OUT = 'public/data/promos.json'
SETS = {
  'Scarlet & Violet': 'sv01', 'Paldea Evolved': 'sv02', 'Obsidian Flames': 'sv03', '151': 'sv03.5', 'Paradox Rift': 'sv04',
  'Paldean Fates': 'sv04.5', 'Temporal Forces': 'sv05', 'Twilight Masquerade': 'sv06', 'Shrouded Fable': 'sv06.5',
  'Stellar Crown': 'sv07', 'Surging Sparks': 'sv08', 'Prismatic Evolutions': 'sv08.5', 'Journey Together': 'sv09',
  'Destined Rivals': 'sv10', 'White Flare': 'sv10.5w', 'Black Bolt': 'sv10.5b',
  'Mega Evolution': 'me01', 'Phantasmal Flames': 'me02', 'Ascended Heroes': 'me02.5', 'Perfect Order': 'me03',
  'Chaos Rising': 'me04', 'Pitch Black': 'me05', '30th Celebration': '30th', 'Delta Reign': 'me06',
}
ORDER = list(SETS.values())
FIRST = {'svp': 'sv01', 'mep': 'me01'}
def fr_ids(pset):
    with urllib.request.urlopen(f'https://api.tcgdex.net/v2/fr/sets/{pset}') as r:
        return {c['localId'] for c in json.load(r)['cards']}
out = {}
blocks, cur = {}, None
for line in open(SRC):
    line = line.strip()
    if not line: continue
    if '|' not in line: cur = line; blocks[cur] = []; continue
    n, x = line.split('|'); blocks[cur].append((int(n), x))
for pset, rows in blocks.items():
    have = fr_ids(pset)
    # étend les plages : chaque numéro prend l'étiquette du point de départ de sa plage
    lab = {}
    for (a, x), nxt in zip(rows, rows[1:] + [(rows[-1][0] + 1, None)]):
        b = nxt[0] if nxt[1] != x else nxt[0]
        for k in range(a, (nxt[0] if nxt[1] != x else nxt[0] + 1)): lab.setdefault(k, x)
    period = FIRST[pset]
    for k in sorted(lab):
        x = lab[k]
        sid = SETS.get(x)
        if sid and ORDER.index(sid) > ORDER.index(period): period = sid
        target = sid or period
        lid = f'{k:03d}'
        if lid in have: out.setdefault(target, {'p': pset, 'n': []})['n'].append(lid)
json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
for k, v in out.items(): print(k, v['p'], len(v['n']), v['n'][0], v['n'][-1])
