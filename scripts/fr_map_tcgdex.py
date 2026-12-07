import json, os, subprocess, concurrent.futures as cf
C='/tmp/pm-extras-cache'
def get(url, f):
    p=os.path.join(C,f)
    if os.path.exists(p): return json.load(open(p))
    r=subprocess.run(['curl','-s','-m','60',url],capture_output=True,text=True)
    d=json.loads(r.stdout); json.dump(d,open(p,'w')); return d
sets=get('https://api.tcgdex.net/v2/fr/sets','sets_fr.json')
print(len(sets))
def one(s):
    try: return get(f"https://api.tcgdex.net/v2/fr/sets/{s['id']}", f"setfr_{s['id']}.json")
    except Exception as e: return None
with cf.ThreadPoolExecutor(2) as ex: res=list(ex.map(one, sets))
print(sum(1 for r in res if r), sum(len(r.get('cards',[])) for r in res if r))
