import json, os, re, unicodedata, html, collections, sys
C='/tmp/pm-extras-cache'
def norm(s):
    s=unicodedata.normalize('NFD', s or '').encode('ascii','ignore').decode().lower()
    return re.sub(r'[^a-z0-9]','',s)
def namesim(a,b):
    if a==b: return 1
    if a and b and (a in b or b in a): return 0.8
    return 0
def nnum(s):
    s=(s or '').strip().upper()
    s=re.sub(r'^0+(?=[0-9A-Z])','',s)
    return re.sub(r'(?<![0-9])0+(?=[0-9])','',s)
sets=json.load(open(f'{C}/sets_fr.json'))
tsets={}
for s in sets:
    d=json.load(open(f"{C}/setfr_{s['id']}.json"))
    if (d.get('serie') or {}).get('id') in ('tcgp',): continue
    tsets[s['id']]=d
# index tcgdex: number -> list of (setId, cardId, normname)
bynum=collections.defaultdict(list)
for sid,d in tsets.items():
    for c in d.get('cards',[]):
        bynum[nnum(c['localId'])].append((sid,c['id'],norm(c['name'])))
# pkm items
items=[]
for l in open('/tmp/pkmlist/items.jsonl'):
    for it in json.loads(l)['items']:
        m=re.match(r'^(\S+) - (\S+?)(?:/(\S+))? (.+)$', it['t'])
        if not m: continue
        name=m.group(4); kind='b'
        if name.endswith('(Reverse Holo)'): kind='r'; name=name[:-len('(Reverse Holo)')].strip()
        elif name.endswith('(Célébrations)'): kind='cel'; name=name[:-len('(Célébrations)')].strip()
        items.append({**it,'code':m.group(1),'num':m.group(2),'tot':m.group(3),'name':name,'kind':kind})
# serie labels
lab={}
h=open('/tmp/pk_cl.html').read()
for v,t in re.findall(r'<option value="(\d+)">([^<]+)</option>', h[h.find('card_filter[serie]'):]):
    t=html.unescape(t); code=t.split(' - ')[0].strip()
    lab.setdefault(code.upper(), t.split(' - ')[-1].strip())
groups=collections.defaultdict(list)
for it in items: groups[it['code'].upper()].append(it)
out={}; rev={}; report=[]
cel=[c for c in tsets.get('cel25c',{}).get('cards',[])]
for it in items:
    if it['kind']!='cel': continue
    n=norm(it['name'])
    hits=[c for c in cel if norm(c['name'])==n] or [c for c in cel if namesim(n,norm(c['name']))]
    if len(hits)==1 and hits[0]['id'] not in out: out[hits[0]['id']]=it['slug']
for code,its in groups.items():
    # score each set
    score=collections.Counter()
    its=[it for it in its if it['kind']!='cel']
    for it in its:
        for sid,cid,nm in bynum.get(nnum(it['num']),[]):
            if namesim(norm(it['name']),nm): score[sid]+=1
    lname=norm(lab.get(code,''))
    for sid in list(score):
        if lname and norm(tsets[sid]['name'])==lname: score[sid]+=len(its)*0.5
    ranked=[s for s,_ in score.most_common(4) if score[s]>=max(2,len(its)*0.05) or len(its)<4]
    ok=0
    for it in its:
        nn=nnum(it['num']); n=norm(it['name'])
        cand=[(sid,cid,nm) for sid,cid,nm in bynum.get(nn,[]) if sid in ranked]
        best=None
        for sid,cid,nm in sorted(cand,key=lambda x: ranked.index(x[0])):
            if namesim(n,nm): best=cid; break
        if best is None and cand and len(ranked)==1:
            # même numéro dans le set retenu, nom différent : on accepte si un seul candidat
            if len(cand)==1: best=cand[0][1]
        tgt=rev if it['kind']=='r' else out
        if best and best not in tgt:
            tgt[best]=it['slug']; ok+=1
    report.append((code, len(its), ok, ranked[:3], lab.get(code)))
json.dump({'v':1,'cards':out,'rev':rev}, open('/tmp/fr-map.json','w'), separators=(',',':'))
tot=len(items); print('items',tot,'mapped',len(out),'rev',len(rev))
for r in sorted(report,key=lambda r:r[1]-r[2],reverse=True)[:25]: print(r)
