exec(open('tools/map/mapdata.py').read())
from shapely.geometry import shape,Polygon,Point,box,LineString,mapping
from shapely.ops import unary_union,transform
from shapely import voronoi_polygons,MultiPoint,segmentize
import shapely
A=json.load(open('data/airfields/damgarten/airfield.json')); ref=A['reference']; AX=(ref['lon']['v']-13.3)*KX; AZ=-(ref['lat']['v']-55)*KZ
w2=lambda x,y,z=None:((x-13.3)*KX,-(y-55)*KZ); MAPB=box(-150000,-150000,150000,150000); BIG=box(-230000,-230000,230000,230000)
# ---- shore beside the pad, grass round it ----
C=np.load('work_C.npy'); P=Polygon(np.array(A['pad'])+[AX,AZ]); px=300000/4096; r0,r1,c0,c1=[int((v+150000)/px) for v in(AZ-3000,AZ+3000,AX-4000,AX+4000)]
for r in range(r0,r1):
    for c in range(c0,c1):
        d=P.distance(Point((c+.5)*px-150000,(r+.5)*px-150000))
        if d<700:
            C[0,r,c]=max(C[0,r,c],min(255,int(128+(230-d)/2.5))) if d<330 else C[0,r,c]
            k=max(0,min(1,(700-d)/450)); C[3,r,c]=max(C[3,r,c],int(255*k)); 
            if d<60: C[1,r,c]=0; C[2,r,c]=0
pack(C,'cover'); np.save('work_C2.npy',C)
# ---- airspace ----
a0=json.load(open(RAW+'ne_10m_admin_0_countries.json'))['features']; a1=json.load(open(RAW+'ne_admin1.json'))['features']
def geo(fs): return unary_union([transform(w2,shape(f['geometry'])).buffer(0) for f in fs]).intersection(BIG)
cn=lambda n:[f for f in a0 if f['properties'].get('ADM0_A3')==n]
de=[f for f in a1 if f['properties'].get('adm0_a3')=='DEU']; east={'Mecklenburg-Vorpommern','Brandenburg','Sachsen-Anhalt','Sachsen','Thüringen','Berlin'}
print({f['properties']['name'] for f in de}&east)
L={'GDR':geo([f for f in de if f['properties']['name'] in east]),'FRG':geo([f for f in de if f['properties']['name'] not in east]),'DNK':geo(cn('DNK')),'SWE':geo(cn('SWE')),'POL':geo(cn('POL'))}
NM=1852; W={'GDR':12*NM,'POL':12*NM,'SWE':12*NM,'DNK':3*NM,'FRG':3*NM}
buf={k:g.buffer(W[k]) for k,g in L.items()}
land=unary_union(list(L.values())); 
# overlaps go to the nearest coast (median line)
pts=[];own=[]
for k,g in L.items():
    for q in getattr(g.simplify(300),'geoms',[g.simplify(300)]):
        for p in segmentize(q.exterior,2500).coords[:-1]: pts.append(p); own.append(k)
from scipy.spatial import cKDTree
T=cKDTree(np.array(pts)); own=np.array(own)
vor=voronoi_polygons(MultiPoint(pts),extend_to=BIG); near={k:[] for k in L}
from shapely.strtree import STRtree
tr=STRtree([Point(p) for p in pts])
for v in vor.geoms:
    i=[j for j in tr.query(v) if v.covers(Point(pts[j]))]
    if i: near[own[i[0]]].append(v)
zones={}
others=lambda k:unary_union([L[j] for j in L if j!=k])
for k in L:
    z=unary_union([L[k],buf[k].intersection(unary_union(near[k]).buffer(1)).difference(others(k))]).intersection(box(-300000,-300000,300000,300000)).buffer(400).buffer(-400).simplify(250)
    zones[k]=z
import itertools
for a,b in itertools.combinations(L,2):
    i=zones[a].intersection(zones[b]).area/1e6
    if i>5: print('overlap',a,b,i)
nm={'GDR':('East Germany','ГДР',True),'POL':('Poland','Польша',True),'SWE':('Sweden','Швеция',False),'DNK':('Denmark','Дания',False),'FRG':('West Germany','ФРГ',False)}
rings=lambda g:[[[round(x),round(y)] for x,y in list(q.exterior.coords)[:-1]] for q in getattr(g,'geoms',[g]) if q.area>2e5]
EST='ESTIMATED: distance from the Natural Earth coast, median line where two overlap'
src={'GDR':'US State Department, Limits in the Seas 36: 12 nm from 1985-01-01','SWE':'Swedish announcement to Denmark, June 1979: 12 nm','DNK':'Limits in the Seas 19: 3 nm','FRG':'Oude Elferink: 3 nm','POL':'ESTIMATED'}
json.dump(dict(note='Land plus territorial sea, world x and z in metres. '+EST+'. Modern state borders stand in for the inner German border.',zones=[dict(id=k,name=dict(en=nm[k][0],ru=nm[k][1]),friendly=nm[k][2],territorialSea_nm=dict(v=W[k]//NM,src=src[k]),areas=rings(zones[k])) for k in L]),open(OUT+'airspace.json','w'),ensure_ascii=False,separators=(',',':'))
gd,sw=zones['GDR'],zones['SWE']; m=[gd.distance(sw)/1000]; print('GDR-Sweden gap km',m,os.path.getsize(OUT+'airspace.json'))
# ---- places ----
H=np.load('work_H.npy'); hz=lambda x,z:float(H[min(2560,max(0,int(round((z+150000)/117.1875)))),min(2560,max(0,int(round((x+150000)/117.1875))))])
pl=[]
for f in json.load(open(RAW+'ne_10m_populated_places.json'))['features']:
    p=f['properties']; x,z=w2(p['LONGITUDE'],p['LATITUDE'])
    if abs(x)<149000 and abs(z)<149000: pl.append([p['NAME'],x,z,int(p['POP_MAX'])])
extra=dict(Barth=(54.3667,12.7247),Sassnitz=(54.5164,13.6411),Bergen=(54.4186,13.4331),Wolgast=(54.0547,13.7706),Greifswald=(54.0958,13.3815),Ribnitz=(54.2422,12.4567),Wismar=(53.8925,11.4647),Trelleborg=(55.3763,13.1574),Ystad=(55.4297,13.8204),Simrishamn=(55.5564,14.3504),Ronne=(55.1009,14.7066),Nexo=(55.0607,15.1306),Stege=(54.9870,12.2846),Stralsund=(54.3158,13.0906),Gustrow=(53.7939,12.1764),Demmin=(53.905,13.0317),Anklam=(53.8563,13.6896),Grimmen=(54.1103,13.0419),Peenemunde=(54.1361,13.7675),Swinoujscie=(53.9106,14.2472))
for k,(la,lo) in extra.items():
    x,z=w2(lo,la)
    if min([1e9]+[math.hypot(x-p[1],z-p[2]) for p in pl])>4000: pl.append([k,x,z,0])
ur=C[2].astype('f4')
out=[]
for n,x,z,pop in pl: # snap to the densest built-up spot within 1.5 km
    r,c=int((z+150000)/px),int((x+150000)/px); s=20; w=cv2.GaussianBlur(ur[max(0,r-s-9):r+s+9,max(0,c-s-9):c+s+9],(0,0),4); i=np.unravel_index(w.argmax(),w.shape); z=(max(0,r-s-9)+i[0]+.5)*px-150000; x=(max(0,c-s-9)+i[1]+.5)*px-150000; out.append(dict(name=n,x=round(x),z=round(z),population=pop))
json.dump(out,open(OUT+'places.json','w'),ensure_ascii=False,separators=(',',':')); print(len(out),[p['name'] for p in out])
# ---- main roads ----
rd=[]; tot=0
for f in json.load(open(RAW+'ne_10m_roads.json'))['features']:
    if f['geometry'] is None or f['properties'].get('type') in('Ferry Route','Ferry, seasonal'): continue
    g=transform(w2,shape(f['geometry'])).intersection(MAPB.buffer(-300))
    for q in getattr(g,'geoms',[g]):
        if q.geom_type!='LineString' or q.length<500: continue
        run=[]
        for k in np.arange(0,q.length,90):
            p=q.interpolate(k); r,c=int((p.y+150000)/px),int((p.x+150000)/px); ok=C[0,r,c]>136 and P.distance(p)>60
            if ok: run.append((p.x,p.y))
            if (not ok or k+90>=q.length) and run:
                if len(run)>8: l=LineString(run).simplify(12); rd.append([[round(a),round(b)] for a,b in l.coords]); tot+=l.length
                run=[]
json.dump(rd,open(OUT+'roads.json','w'),separators=(',',':')); print('roads',len(rd),round(tot/1000),'km',sum(map(len,rd)),os.path.getsize(OUT+'roads.json'))
im=cv2.imread('map.png'); t=lambda p:(int((p[0]+150000)/300000*1024),int((p[1]+150000)/300000*1024))
for l in rd: cv2.polylines(im,[np.array([t(p) for p in l],np.int32)],False,(200,255,255),1)
for k,co in zip(L,((0,0,255),(255,0,255),(0,255,255),(255,255,255),(0,140,255))):
    for r in rings(zones[k]): cv2.polylines(im,[np.array([t(p) for p in r],np.int32)],True,co,2)
for p in out: cv2.putText(im,p['name'],t((p['x'],p['z'])),0,.35,(255,255,255),1,cv2.LINE_AA)
cv2.imwrite('map2.png',im)
