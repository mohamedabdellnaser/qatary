import json,math,collections,re,os
RAW=os.environ.get('RAW_DIR','data')  # run tools/fetch_osm.py first
S=json.load(open(os.path.join(RAW,'stations.json')))['elements'];W=json.load(open(os.path.join(RAW,'rails.json')))['elements']
def mx(lat,lon): return ((lon-31)*math.cos(math.radians(27))*111320,(lat-27)*110540)
def hav(a,b): return math.hypot(*[x-y for x,y in zip(mx(*a),mx(*b))])
cnt=collections.Counter()
for w in W:
    for n in w['nodes']: cnt[n]+=1
coord={}
for w in W:
    for n,g in zip(w['nodes'],w['geometry']): coord[n]=(g['lat'],g['lon'])
edges=[]  # (a,b,[ids])
for w in W:
    ns=w['nodes'];cur=[ns[0]]
    for n in ns[1:]:
        cur.append(n)
        if cnt[n]>=2 or n==ns[-1]:
            if len(cur)>=2 and cur[0]!=cur[-1] or len(cur)>3: edges.append(cur)
            cur=[n]
# components
par={}
def f(x):
    while par.setdefault(x,x)!=x: par[x]=par[par[x]];x=par[x]
    return x
for e in edges: par[f(e[0])]=f(e[-1])
def elen(e): return sum(hav(coord[a],coord[b]) for a,b in zip(e,e[1:]))
comp=collections.Counter()
for e in edges: comp[f(e[0])]+=elen(e)
keep={c for c,l in comp.items() if l>=15000}
print('components kept',[(round(l/1000)) for c,l in comp.most_common() if c in keep],'dropped km',round(sum(l for c,l in comp.items() if c not in keep)/1000))
edges=[e for e in edges if f(e[0]) in keep]
def dp(pts,tol):
    if len(pts)<3: return pts
    a,b=mx(*pts[0]),mx(*pts[-1]);best=0;bi=0
    for i in range(1,len(pts)-1):
        p=mx(*pts[i]);dx,dy=b[0]-a[0],b[1]-a[1];l2=dx*dx+dy*dy
        t=max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l2)) if l2 else 0
        d=math.hypot(a[0]+t*dx-p[0],a[1]+t*dy-p[1])
        if d>best:best,bi=d,i
    if best<=tol: return [pts[0],pts[-1]]
    return dp(pts[:bi+1],tol)[:-1]+dp(pts[bi:],tol)
nid={};nodes=[]
def N(n):
    if n not in nid: nid[n]=len(nodes);nodes.append([round(coord[n][0],5),round(coord[n][1],5)])
    return nid[n]
E=[]
for e in edges:
    pts=dp([coord[n] for n in e],2.5)
    ptsr=[[round(a,5),round(b,5)] for a,b in pts]
    E.append({'a':N(e[0]),'b':N(e[-1]),'p':ptsr[1:-1],'l':round(sum(hav(a,b) for a,b in zip(pts,pts[1:])))})
# stations
def arabic(s): return bool(re.search('[\u0600-\u06ff]',s or ''))
def snap(lat,lon):
    p=mx(lat,lon);best=(1e18,None,0)
    for i,e in enumerate(E):
        pts=[nodes[e['a']]]+e['p']+[nodes[e['b']]];off=0
        for a,b in zip(pts,pts[1:]):
            A,B=mx(*a),mx(*b);dx,dy=B[0]-A[0],B[1]-A[1];l2=dx*dx+dy*dy
            t=max(0,min(1,((p[0]-A[0])*dx+(p[1]-A[1])*dy)/l2)) if l2 else 0
            d=math.hypot(A[0]+t*dx-p[0],A[1]+t*dy-p[1]);sl=math.sqrt(l2)
            if d<best[0]: best=(d,i,off+t*sl)
            off+=sl
    return best
# speed: grid prefilter
minlat=min(n[0] for n in nodes)
# optional: names from the earlier hand-curated station list (not in this repo). Set OLD_DATA_JS to a data.js file to use it.
OLD={}
if os.environ.get('OLD_DATA_JS') and os.path.exists(os.environ['OLD_DATA_JS']):
    td=open(os.environ['OLD_DATA_JS'],encoding='utf-8').read();OLDL=json.loads(td[td.index('{'):td.rindex('}')+1])['stations']
    OLD={int(o['src'].split(':')[1]):o for o in OLDL if o['src'].startswith('osm:') and o['src'][4:].isdigit()}
st=[];skipped=collections.Counter()
for s in S:
    t=s['tags']
    if t.get('station') in ('subway','monorail','light_rail'): skipped['metro/lrt']+=1;continue
    ar=t.get('name:ar1') or t.get('name:ar') or (t['name'] if arabic(t.get('name')) else None)
    if ar: ar=re.sub(r'^(محطة\s+)?(سكة\s+حديد\s+|سكك\s+حديد\s+|قطار\s+)?','',ar.strip()).strip() or ar
    if s['id'] in OLD: ar=OLD[s['id']]['ar']; en=OLD[s['id']]['en']
    else: en=None
    en=en or t.get('name:en') or (t.get('name') if t.get('name') and not arabic(t.get('name')) else None)
    MAN={1125997846:('الإسكندرية (محطة مصر)','Alexandria Misr'),10632775799:('بورسعيد','Port Said'),3605745439:('سيدي جابر','Sidi Gaber')}
    if s['id'] in MAN: ar,en=MAN[s['id']]
    if ar and (re.fullmatch(r'[\d\W_]*',ar) or len(ar)<2): ar=None
    if (ar or '') in ('محطه القطار','محطة القطار') : ar=None
    if (en or '').strip().lower() in ('station',) : en=None
    if not ar and not en: skipped['noname']+=1;continue
    st.append((s,ar,en))
print('candidate',len(st),dict(skipped))
out=[];far=0
for s,ar,en in st:
    d,i,off=snap(s['lat'],s['lon'])
    if d>600: far+=1;continue
    out.append({'ar':ar,'en':en,'lat':round(s['lat'],5),'lon':round(s['lon'],5),'e':i,'o':round(off),'d':round(d),'id':s['id']})
have={s['id'] for s in out}
for o in OLDL:
    k=int(o['src'].split(':')[1]) if o['src'].startswith('osm:') and o['src'][4:].isdigit() else None
    if k in have: continue
    d,i,off=snap(o['lat'],o['lon'])
    if d<2500: out.append({'ar':o['ar'],'en':o['en'],'lat':o['lat'],'lon':o['lon'],'e':i,'o':round(off),'d':round(d),'id':k or 0,'approx':bool(o.get('approx'))}); print('added from v0.5',o['ar'],round(d))
print('snapped',len(out),'too far from rail',far)
# dedupe: same ar name within 1.5km keep nearest to line
res=[]
for s in sorted(out,key=lambda x:x['d']):
    key=s['ar'] or s['en']
    if any((r['ar'] or r['en'])==key and hav((r['lat'],r['lon']),(s['lat'],s['lon']))<2500 for r in res): continue
    res.append(s)
print('after dedupe',len(res),'ar-named',sum(1 for r in res if r['ar']),'en-only',sum(1 for r in res if not r['ar']))
json.dump({'nodes':nodes,'edges':E,'stations':res},open('net.json','w'),ensure_ascii=False,separators=(',',':'))
open('net.js','w').write('var NET='+open('net.json').read()+';')
import os;print('size',os.path.getsize('net.js'),'edges',len(E),'nodes',len(nodes),'km',round(sum(e['l'] for e in E)/1000))
