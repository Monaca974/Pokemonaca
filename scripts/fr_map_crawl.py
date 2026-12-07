import re, html, json, subprocess, time, sys, os
out = '/tmp/pkmlist/items.jsonl'
done = set()
if os.path.exists(out):
    for l in open(out): done.add(json.loads(l)['page'])
last = int(sys.argv[1]) if len(sys.argv) > 1 else 581
for p in range(1, last + 1):
    if p in done: continue
    url = 'https://www.pkmcards.fr/cards/liste-cartes-francaises' + ('' if p == 1 else f'/{p}')
    h = ''
    for _ in range(3):
        r = subprocess.run(['curl', '-s', '-m', '40', '-A', 'PokeMonaca/1.0 (collection perso)', url], capture_output=True, text=True)
        h = r.stdout
        if 'data-item=' in h: break
        time.sleep(5)
    items = []
    for it in h.split('data-item="')[1:]:
        it = it.split('<div class="item p-1')[0]
        m = re.search(r'href="/cards/([^"]+)"', it)
        n = re.search(r'title="Page détaillée de ([^"]+)"', it)
        img = re.search(r'data-src="([^"]+)"', it)
        if m: items.append({'slug': m.group(1), 't': html.unescape(n.group(1)) if n else '', 'img': img.group(1) if img else ''})
    with open(out, 'a') as f: f.write(json.dumps({'page': p, 'items': items}, ensure_ascii=False) + '\n')
    time.sleep(1.0)
print('done')
