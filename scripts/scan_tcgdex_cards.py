import json, subprocess, concurrent.futures as cf, os, glob
def get(u):
    f='/tmp/scan/'+u.replace('/','_')
    if os.path.exists(f):
        try: return json.load(open(f))
        except: pass
    for _ in range(3):
        r=subprocess.run(['curl','-s','-m','40',u],capture_output=True,text=True)
        try: d=json.loads(r.stdout); json.dump(d,open(f,'w')); return d
        except: pass
    return None
ids=[]
for f in glob.glob('/tmp/pm-extras-cache/setfr_*.json'):
    d=json.load(open(f))
    if (d.get('serie') or {}).get('id')=='tcgp': continue
    ids+= [c['id'] for c in d.get('cards',[])]
print(len(ids), flush=True)
with cf.ThreadPoolExecutor(8) as ex: list(ex.map(lambda i: get(f'https://api.tcgdex.net/v2/fr/cards/{i}'), ids))
print('done', flush=True)
