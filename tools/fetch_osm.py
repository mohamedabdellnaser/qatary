"""Download Egypt railway stations and track from OpenStreetMap (Overpass API, ODbL) into ./data (or $RAW_DIR)."""
import sys,time,subprocess,json,os
RAW=os.environ.get('RAW_DIR','data');os.makedirs(RAW,exist_ok=True)
UA='QataryTrainApp (personal hobby app)'
EPS=['https://overpass-api.de/api/interpreter','https://overpass.private.coffee/api/interpreter','https://overpass.kumi.systems/api/interpreter']
def get(name,q):
    out=os.path.join(RAW,name+'.json')
    if os.path.exists(out): return True
    for _ in range(5):
        for ep in EPS:
            try:
                r=subprocess.run(['curl','-s','-m','90','-A',UA,'--data-urlencode','data='+q,ep],capture_output=True,timeout=100).stdout
                if 'elements' in json.loads(r):
                    open(out,'wb').write(r);print(name,ep);return True
            except Exception: pass
        time.sleep(3)
    sys.exit('could not fetch '+name)
A='area["ISO3166-1"="EG"]->.a;'
get('stations','[out:json][timeout:60];'+A+'(node["railway"~"^(station|halt)$"](area.a););out body;')
get('rails','[out:json][timeout:90];'+A+'way["railway"="rail"][!"service"](area.a);out geom qt;')
