"""Damgarten: OSM export -> ground, static meshes, trees, layout data. Local frame: x east, y up, z south, metres."""
import json,math,random,numpy as np,cv2,struct,sys
from shapely.geometry import Polygon,LineString,Point,MultiPolygon,box,MultiLineString
from shapely.ops import unary_union,polygonize,nearest_points
from shapely import affinity,set_precision
import mapbox_earcut as earcut
cr2=lambda a,b:a[...,0]*b[...,1]-a[...,1]*b[...,0]
random.seed(7); rng=np.random.default_rng(7)
W=json.load(open('work/ways.json')); OUT='work/out/'
byid={w[0]:w for w in W}
# ---------- runway ----------
A=np.array(byid['367257503'][2][0]);Bm=np.array(max(byid['1442463809'][2]))
if A[0]>0: A=np.array(byid['367257503'][2][-1])
ax=(Bm-A)/np.linalg.norm(Bm-A); measured=np.linalg.norm(Bm-A); LEN=2600.; WID=50.
B=A+ax*LEN; nrm=np.array([-ax[1],ax[0]])   # nrm = left of 07 direction (north)
HDG=math.degrees(math.atan2(ax[0],ax[1])); print('measured',measured,'hdg',HDG,A,B)
def rw(s,t): return tuple(A+ax*s+nrm*t)
def rrect(s0,s1,t0,t1): return Polygon([rw(s0,t0),rw(s1,t0),rw(s1,t1),rw(s0,t1)])
runway=rrect(0,LEN,-WID/2,WID/2)
# ---------- pad ----------
PAD=Polygon([(-2180,-330),(-1760,-420),(-1650,-560),(-1450,-690),(-1000,-830),(-560,-930),(150,-1010),(350,-900),(560,-650),(680,-420),(1150,100),(1440,330),(1420,700),(950,800),(200,900),(-600,980),(-1500,980),(-2060,960),(-2210,450)])
# ---------- pavement ----------
TW=14.
aer=[w for w in W if any('aeroway' in k for k in w[1])]
val=lambda t:[t[k] for k in t if 'aeroway' in k][0]
taxi=[LineString(w[2]) for w in aer if val(w[1])=='taxiway']
aprons=[Polygon(w[2]).buffer(0) for w in aer if val(w[1])=='apron']
pave=unary_union([t.buffer(TW/2,join_style=1,quad_segs=6) for t in taxi]+aprons+[l.buffer(TW/2) for l in [LineString([rw(40,0),rw(40,1)])]])
# fillets where taxiways meet
pave=pave.buffer(14,quad_segs=5).buffer(-14,quad_segs=5).union(pave)
pave=pave.difference(runway)
hard0=unary_union([pave,runway])
# ---------- shelters ----------
SH=[]
for w in W:
    if w[1].get('bunker_type')!='hardened_aircraft_shelter': continue
    p=Polygon(w[2]); r=p.minimum_rotated_rectangle; c=np.array(p.centroid.coords[0]); q=np.array(r.exterior.coords)
    e=q[1]-q[0],q[2]-q[1]; L=[np.linalg.norm(k) for k in e]; i=int(L[1]>L[0]); d=e[i]/L[i]; ln,wd=L[i],L[1-i]
    if max(L)/min(L)<1.15:
        # nearly square: use the axis that points at the pavement
        n=np.array(nearest_points(hard0,Point(c))[0].coords[0])-c; 
        i=int(abs(np.dot(e[1]/L[1],n))>abs(np.dot(e[0]/L[0],n))); d=e[i]/L[i]
    if Point(c+d*30).distance(hard0)>Point(c-d*30).distance(hard0): d=-d
    SH.append(dict(id=w[0],c=c,d=d,ln=ln,wd=wd))
SL,SWD=28.,23.
stubs=[]
for s in SH:
    f=s['c']+s['d']*(SL/2-1); P0=Point(f+s['d']*4); near=np.array(nearest_points(hard0,P0)[0].coords[0]); s['front']=f
    n=np.array([-s['d'][1],s['d'][0]])
    stubs.append(Polygon([f+n*9,f-n*9,f+s['d']*20-n*9,f+s['d']*20+n*9]))
    end=near+(near-np.array(P0.coords[0]))/max(P0.distance(Point(near)),1e-6)*6
    if P0.distance(hard0)>1: stubs.append(LineString([f,f+s['d']*18,end] if P0.distance(hard0)>20 else [f,end]).buffer(6.5,join_style=1))
    # inside of the shelter
    stubs.append(Polygon([f+n*7.8,f-n*7.8,s['c']-s['d']*(SL/2-2)-n*7.8,s['c']-s['d']*(SL/2-2)+n*7.8]))
pave=unary_union([pave]+stubs).difference(runway).buffer(3).buffer(-3).difference(runway).simplify(.15)
pave=unary_union([g for g in getattr(pave,'geoms',[pave]) if g.area>50])
# ---------- roads ----------
rwd={'service':4.5,'tertiary':6,'residential':5,'track':3,'unclassified':5}
roads=unary_union([LineString(w[2]).buffer(rwd[w[1]['highway']]/2,join_style=1,quad_segs=2) for w in W if w[1].get('highway') in rwd and not any('aeroway' in k for k in w[1]) and w[1].get('highway')!='track' and len(w[2])>1])
roads=roads.intersection(PAD.buffer(-2)).difference(pave).difference(runway).simplify(.3)
# ---------- buildings ----------
BL=[]
for w in W:
    if 'building' not in w[1] or w[1].get('bunker_type') or len(w[2])<4: continue
    p=Polygon(w[2]).buffer(0)
    if p.is_empty or p.geom_type!='Polygon': continue
    c=p.centroid
    if not PAD.buffer(-15).contains(c) or p.area<25 or p.distance(runway)<60 : continue
    if p.intersects(pave): p=p.difference(pave.buffer(4)); 
    if p.geom_type!='Polygon' or p.area<25: continue
    BL.append(p.simplify(.6))
# ---------- tower (position ESTIMATED: north edge of the north apron, mid field) ----------
napr=byid['91903424'][2]; ap=Polygon(napr); 
tn=nrm; tc=np.array(ap.centroid.coords[0]); k=0
while Point(tc).distance(pave)<14 or not (Point(tc).buffer(12).disjoint(unary_union(BL+[roads]))): tc=tc+tn*2
TOWER=tc; print('tower',tc)
# ---------- start stand ----------
openIds=['94350091','91902949','91902933']
st=[s for s in SH if s['id']=='94350091'][0]
for s in SH: s['open']=s['id'] in openIds
STAND=st['front']+st['d']*24; print('stand',STAND,'shelter',st['c'],st['d'],'dist fwd edge',[round(Point(STAND+st['d']*k).distance(pave),1) for k in range(-20,60,8)])
hdg=lambda d:(math.degrees(math.atan2(d[0],d[1])))%360
# ---------- markings ----------
white=[];yellow=[];red=[]
def R(s0,s1,t0,t1): white.append(rrect(s0,s1,t0,t1))
for e in(0,1):
    f=(lambda s:s) if e==0 else (lambda s:LEN-s)
    def RR(a,b,t0,t1): 
        s=sorted((f(a),f(b))); white.append(rrect(s[0],s[1],t0,t1))
    for k in range(6):
        for sg in(-1,1): RR(8,38,sg*(3+k*3.4),sg*(3+k*3.4+1.7))
    for sg in(-1,1): RR(300,345,sg*7,sg*12)
    # numbers from 3x5 cells
    F={'0':'111101101101111','7':'111001001010010','2':'111001111100111','5':'111100111001111'}
    for j,ch in enumerate('07' if e==0 else '25'):
        for i,b in enumerate(F[ch]):
            if b=='1':
                r,cx=divmod(i,3); left=9-(j*10+cx*2.6) ; s0=66-r*3.2
                RR(s0-3.2,s0,(left-2.6)*(1 if e==0 else -1),left*(1 if e==0 else -1))
s=90
while s<LEN-110: R(s,s+30,-.45,.45); s+=50
for sg in(-1,1): R(0,LEN,sg*(WID/2-1.6),sg*(WID/2-.7))
white=unary_union(white).intersection(runway)
yl=unary_union([t.buffer(.12,cap_style=2,join_style=2) for t in taxi if t.length>60])
d=st['d'];n=np.array([d[1],-d[0]]) # right of the nose
def loc(p,r,f): return p+n*r+d*f
stand=[LineString([loc(STAND,0,-16),loc(STAND,0,30)]).buffer(.15,cap_style=2),LineString([loc(STAND,-3,5.2),loc(STAND,3,5.2)]).buffer(.15,cap_style=2)]
for sg in(-1,1): stand+= [LineString([loc(STAND,sg*8,-11),loc(STAND,sg*8,-8)]).buffer(.12,cap_style=2),LineString([loc(STAND,sg*8,9),loc(STAND,sg*8,12)]).buffer(.12,cap_style=2),LineString([loc(STAND,sg*8,12),loc(STAND,sg*5,12)]).buffer(.12,cap_style=2)]
yellow=unary_union([yl]+stand).intersection(pave).difference(runway)
# ---------- partition: every surface once, all vertices shared, so no z-fighting and no cracks ----------
G=.01
lay=[('paint',white),('yellow',yellow),('runway',runway),('taxi',pave),('road',roads),('grass',PAD)]
lay=[(k,set_precision(g,G)) for k,g in lay]
net=unary_union([g.boundary for _,g in lay])
faces=list(polygonize(net)); tri={}
from shapely.prepared import prep
pl=[(k,prep(g)) for k,g in lay]
th=math.atan2(ax[1],ax[0]); cs,sn=math.cos(th),math.sin(th)
for f in faces:
    p=f.representative_point(); k=next((k for k,g in pl if g.contains(p)),None)
    if not k: continue
    rings=[np.array(f.exterior.coords)[:-1]]+[np.array(i.coords)[:-1] for i in f.interiors]
    v=np.vstack(rings); idx=earcut.triangulate_float64(v,np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1,3)
    t=v[idx]; a=cr2(t[:,1]-t[:,0],t[:,2]-t[:,0]); t[a<0]=t[a<0][:,::-1]; t=t[abs(a)>1e-6]
    tri.setdefault(k,[]).append(t)
print({k:sum(map(len,v)) for k,v in tri.items()})
# ---------- mesh builder ----------
NB=11
BAND=dict(plaster=0,brickwin=1,brick=2,tiles=3,tar=4,corr=5,conc=6,berm=7,glass=8,door=9,flat=10)
def bv(b,v): t=(BAND[b]*186+5)/2048; h=176/2048; return t+(1-v)*h
class M:
    def __init__(s): s.P=[];s.N=[];s.U=[];s.C=[]
    def tri(s,p,uv,c,n=None):
        p=np.array(p,float)
        if n is None:
            m=np.cross(p[1]-p[0],p[2]-p[0]); l=np.linalg.norm(m)
            if l<1e-9: return
            n=[m/l]*3
        s.P+=list(p);s.N+=list(n);s.U+=list(uv);s.C+=[c]*3 if np.ndim(c[0])==0 else list(c)
    def quad(s,a,b,c,d,band='flat',u=(0,1),v=(0,1),col=(1,1,1),n=None,ao=None):
        """a,b bottom left->right seen from outside; c,d top right->left"""
        uv=[(u[0],bv(band,v[0])),(u[1],bv(band,v[0])),(u[1],bv(band,v[1])),(u[0],bv(band,v[1]))]
        lo=tuple(k*ao for k in col) if ao else col; cc=[lo,lo,col,col]; p=[a,b,c,d]; nn=n or [None]*4
        for t in((0,1,2),(0,2,3)): s.tri([p[i] for i in t],[uv[i] for i in t],[cc[i] for i in t],None if n is None else [nn[i] for i in t])
    def box(s,x0,x1,y0,y1,z0,z1,band='flat',col=(1,1,1),us=1.,top=None,bottom=False,ao=None):
        q=s.quad; w=(x1-x0)*us; dd=(z1-z0)*us
        q((x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1),band,(0,w),col=col,ao=ao); q((x1,y0,z0),(x0,y0,z0),(x0,y1,z0),(x1,y1,z0),band,(0,w),col=col,ao=ao)
        q((x1,y0,z1),(x1,y0,z0),(x1,y1,z0),(x1,y1,z1),band,(0,dd),col=col,ao=ao); q((x0,y0,z0),(x0,y0,z1),(x0,y1,z1),(x0,y1,z0),band,(0,dd),col=col,ao=ao)
        tb,tc=top or(band,col); q((x0,y1,z1),(x1,y1,z1),(x1,y1,z0),(x0,y1,z0),tb,(0,w),col=tc)
        if bottom: q((x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1),band,(0,w),col=col)
    def cyl(s,x,z,y0,y1,r,n=10,band='flat',col=(1,1,1),r1=None,cap=True):
        r1=r if r1 is None else r1
        a=[2*math.pi*i/n for i in range(n+1)]
        for i in range(n):
            p=lambda t,rr,y:(x+rr*math.sin(t),y,z+rr*math.cos(t)); m=lambda t:(math.sin(t),0,math.cos(t))
            s.quad(p(a[i],r,y0),p(a[i+1],r,y0),p(a[i+1],r1,y1),p(a[i],r1,y1),band,(i/n*2*math.pi*r/4,(i+1)/n*2*math.pi*r/4),col=col,n=[m(a[i]),m(a[i+1]),m(a[i+1]),m(a[i])])
            if cap: s.tri([p(a[i],r1,y1),p(a[i+1],r1,y1),(x,y1,z)],[(0,bv('flat',.5))]*3,col)
    def arr(s): return [np.array(k,'f4').reshape(-1,w) for k,w in((s.P,3),(s.N,3),(s.U,2),(s.C,3))]
def place(m,x,z,yaw,y=0):
    """yaw: heading in degrees, model nose at -z"""
    a=math.radians(yaw); c,s=math.cos(a),math.sin(a); R=np.array([[c,0,-s],[0,1,0],[s,0,c]])
    P,N,U,C=m; return [(P@R.T+[x,y,z]).astype('f4'),(N@R.T).astype('f4'),U,C]
CON=(.80,.79,.75);DK=(.10,.10,.10);GR=(.75,.8,.62)
def shelter(opened,seg):
    m=M(); hl=SL/2; r=lambda t,w,h:(w*math.cos(t),h*math.sin(t))
    ts=[math.pi*i/seg for i in range(seg+1)]; ow,oh,iw,ih=11.5,8.6,7.6,6.4
    for i in range(seg):
        a,b=ts[i],ts[i+1]; (xa,ya),(xb,yb)=r(a,ow,oh),r(b,ow,oh); na=np.array([math.cos(a)/ow,math.sin(a)/oh,0]);na/=np.linalg.norm(na);nb=np.array([math.cos(b)/ow,math.sin(b)/oh,0]);nb/=np.linalg.norm(nb)
        L=lambda t:abs(1-2*t/math.pi)  # 1 at ground, 0 at crown
        va,vb=1-L(a),1-L(b); m.quad((xa,ya,hl-3),(xa,ya,-hl),(xb,yb,-hl),(xb,yb,hl-3),'berm',(0,.45),(va*.98,vb*.98),GR,[na,na,nb,nb])
        # rear slope
        k=1.0; m.quad((xa*k,ya,hl-3),(xb*k,yb,hl-3),(xb*.72,yb*.0,hl+4),(xa*.72,0,hl+4),'berm',(a,b),(.9,.1),GR) if 0 else m.tri([(xa,ya,hl-3),(xb,yb,hl-3),(0,0,hl+5)],[(a/2,bv('berm',.95)),(b/2,bv('berm',.95)),((a+b)/4,bv('berm',.05))],GR)
        # front ring
        (ia,ja),(ib,jb)=r(a,iw,ih),r(b,iw,ih); z=-hl
        m.quad((ia,ja,z),(xa,ya,z),(xb,yb,z),(ib,jb,z),'conc',(a*2,b*2),(.1,.9),CON) if 0 else None
        uv=[(xa/8,bv('conc',min(ya/9,1))),(xb/8,bv('conc',min(yb/9,1))),(ib/8,bv('conc',min(jb/9,1))),(ia/8,bv('conc',min(ja/9,1)))]; p=[(xa,ya,z),(xb,yb,z),(ib,jb,z),(ia,ja,z)]
        for t in((0,2,1),(0,3,2)): m.tri([p[q] for q in t],[uv[q] for q in t],CON)
        if opened:
            m.quad((ia,ja,-hl),(ia,ja,hl-4),(ib,jb,hl-4),(ib,jb,-hl),'conc',(0,3),(.15,.85),(.33,.33,.31),[-na,-na,-nb,-nb])
            m.tri([(ib,jb,hl-4),(ia,ja,hl-4),(0,0,hl-4)][::-1],[(0,bv('conc',.5))]*3,(.16,.16,.155))
        else:
            zz=-hl+.35; uv=[(x/4,bv('door',min(y/6.6,1))) for x,y in((ia,ja),(ib,jb),(0,0))]; m.tri([(ia,ja,zz),(ib,jb,zz),(0,0,zz)][::-1],uv[::-1],(.72,.75,.68))
    # wing walls
    for sg in(-1,1):
        x0,x1=sorted((sg*11.2,sg*11.8)); m.box(x0,x1,0,3.2,-hl-5,-hl+1,'conc',CON,.12)
        if opened:
            x0,x1=sorted((sg*7.9,sg*14.4)); m.box(x0,x1,0,6.2,-hl-1.0,-hl-.55,'door',(.72,.75,.68),.25)
    m.box(-15,15,6.6,7.0,-hl-.6,-hl-.1,'flat',(.32,.31,.29)) if opened else None
    return m
def tower():
    m=M(); P=(.93,.91,.84)
    m.box(-9,9,0,3.1,-5,5,'plaster',P,1/12,('tar',(1,1,1)),ao=.7); m.box(-9,3,3.1,6.2,-5,5,'plaster',P,1/12,('tar',(1,1,1)))
    m.box(-7.2,-.8,6.2,9.3,-3.2,3.2,'plaster',P,1/12,('tar',(1,1,1)))
    m.box(-8.2,.2,9.3,9.55,-4.2,4.2,'conc',CON,.12,bottom=True)
    # cab: octagon glazing leaning out
    n=8; c=(-4,0)
    for i in range(n):
        a=[2*math.pi*(i+k+.5)/n for k in(0,1)]; p=lambda t,r,y:(c[0]+r*math.sin(t),y,c[1]+r*math.cos(t))
        m.quad(p(a[0],3.1,9.55),p(a[1],3.1,9.55),p(a[1],3.1,10.35),p(a[0],3.1,10.35),'conc',(0,.3),(.2,.35),P)
        m.quad(p(a[0],3.1,10.35),p(a[1],3.1,10.35),p(a[1],3.5,12.5),p(a[0],3.5,12.5),'glass',(0,.6))
        m.quad(p(a[0],3.9,12.5),p(a[1],3.9,12.5),p(a[1],3.9,12.85),p(a[0],3.9,12.85),'flat',col=(.55,.12,.09))
        m.tri([p(a[0],3.9,12.85),p(a[1],3.9,12.85),(c[0],13.2,c[1])],[(0,bv('tar',.5)),(.3,bv('tar',.5)),(.15,bv('tar',.9))],(1,1,1))
        m.tri([p(a[1],3.9,12.5),p(a[0],3.9,12.5),(c[0],12.5,c[1])],[(0,bv('flat',.5))]*3,(.4,.4,.38))
    for x,z,h in((-4,0,5.5),(-5.6,1.4,3.5),(-2.6,-1.2,3)): m.cyl(x,z,12.9,12.9+h,.05,4,col=DK,cap=False)
    # railing
    for x0,x1,z0,z1 in((-8.2,.2,-4.2,-4.15),(-8.2,.2,4.15,4.2),(-8.2,-8.15,-4.2,4.2),(.15,.2,-4.2,4.2)):
        m.box(x0,x1,10.4,10.45,z0,z1,col=(.5,.1,.08)); m.box(x0,x1,9.95,9.99,z0,z1,col=(.5,.1,.08))
    m.box(4,8,3.1,5.2,-2,2,'brick',(1,1,1),.12,('tar',(1,1,1)))
    return m
def mast(): # flood light mast 18 m
    m=M(); m.cyl(0,0,0,18,.28,6,'conc',(.75,.75,.72),.14,False); m.box(-1.6,1.6,17.3,17.5,-.1,.1,col=DK)
    for x in(-1.4,-.5,.5,1.4): m.box(x-.3,x+.3,17.5,18.1,-.35,.1,col=(.25,.26,.27)); m.quad((x+.26,17.55,-.36),(x-.26,17.55,-.36),(x-.26,18.05,-.36),(x+.26,18.05,-.36),col=(.95,.95,.88))
    return m
def tank(): # vertical fuel tank
    m=M(); m.cyl(0,0,0,6,5,16,'corr',(.78,.8,.78),cap=False); n=16
    for i in range(n):
        a,b=2*math.pi*i/n,2*math.pi*(i+1)/n; m.tri([(5*math.sin(a),6,5*math.cos(a)),(5*math.sin(b),6,5*math.cos(b)),(0,6.8,0)],[(0,bv('flat',.5))]*3,(.62,.64,.62))
    m.box(4.9,5.6,0,6.6,-.35,.35,col=(.3,.3,.28)); return m
def windsock():
    m=M(); m.cyl(0,0,0,7,.07,5,col=(.8,.8,.8),cap=False)
    for i,(a,b) in enumerate(((.45,.38),(.38,.31),(.31,.25),(.25,.2))):
        n=6
        for k in range(n):
            t0,t1=2*math.pi*k/n,2*math.pi*(k+1)/n; x0,x1=.1+i*.7,.1+(i+1)*.7; y0,y1=6.8-.06*i*i,6.8-.06*(i+1)**2
            q=[(x0,y0+a*math.sin(t0),a*math.cos(t0)),(x0,y0+a*math.sin(t1),a*math.cos(t1)),(x1,y1+b*math.sin(t1),b*math.cos(t1)),(x1,y1+b*math.sin(t0),b*math.cos(t0))]
            col=(.75,.1,.06) if i%2==0 else (.9,.9,.88); m.quad(*q,col=col); m.quad(*q[::-1],col=tuple(.6*c for c in col))
    return m
def radar(): # small surveillance radar on a mound, ESTIMATED
    m=M(); m.cyl(0,0,0,3,7,12,'berm',GR,4); m.box(-1.6,1.6,3,5.2,-1.2,1.2,'flat',(.16,.2,.11)); m.cyl(0,0,5.2,6.6,.18,6,col=DK,cap=False)
    for i in range(5):
        y=6.4+i*.55; m.box(-3.4,3.4,y,y+.06,-.05-abs(i-2)*.12,.02-abs(i-2)*.12,col=(.25,.28,.2))
    for x in(-3.3,-1.6,0,1.6,3.3): m.box(x-.03,x+.03,6.4,8.7,-.15,-.08,col=(.25,.28,.2))
    return m
def bench(): m=M();W_=(.33,.22,.12); m.box(-.9,.9,.42,.47,-.18,.18,col=W_,bottom=True); [m.box(x-.04,x+.04,0,.42,-.15,.15,col=W_) for x in(-.75,.75)]; m.box(1.05,1.75,0,.38,-.22,.22,col=(.14,.17,.09)); m.box(1.05,1.75,.38,.4,-.22,.22,col=(.18,.21,.12)); return m
def extinguisher():
    m=M(); m.cyl(0,0,.25,1.25,.2,10,col=(.55,.03,.02)); m.cyl(0,0,1.25,1.42,.07,6,col=DK); m.box(-.3,.3,.05,.12,-.05,.25,col=DK)
    for x in(-.32,.28): m.box(x,x+.05,0,.4,-.2,.2,col=(.03,.03,.03))
    m.box(-.22,-.18,.4,1.3,.2,.24,col=DK); m.box(.18,.22,.4,1.3,.2,.24,col=DK); m.box(-.22,.22,1.28,1.32,.2,.24,col=DK); return m
def ladder(): # hooks on the port side of the cockpit
    m=M(); Yl=(.55,.36,.03)
    for x in(-.22,.22): m.quad((x-.025,0,0),(x+.025,0,0),(x+.025,2.7,.55),(x-.025,2.7,.55),col=Yl); m.quad((x+.025,0,-.05),(x-.025,0,-.05),(x-.025,2.7,.5),(x+.025,2.7,.5),col=Yl); m.quad((x+.025,0,0),(x+.025,0,-.05),(x+.025,2.7,.5),(x+.025,2.7,.55),col=Yl); m.quad((x-.025,0,-.05),(x-.025,0,0),(x-.025,2.7,.55),(x-.025,2.7,.5),col=Yl)
    for i in range(8): y=.3+i*.32; z=y*.55/2.7; m.box(-.22,.22,y,y+.03,z-.05,z,col=Yl,bottom=True)
    return m
def chock():
    m=M();Y_=(.6,.4,.03)
    for z,s in((.52,1),(-.52,-1)):
        a=[(-.28,0,z),(.28,0,z),(.28,.2,z-s*.04),(-.28,.2,z-s*.04)]; b=[(-.28,0,z-s*.2),(.28,0,z-s*.2)]
        q=[(a[0],a[1],a[2],a[3]),(b[1],b[0],a[3],a[2])]
        for k in q: m.quad(*(k if s>0 else (k[1],k[0],k[3],k[2])),col=Y_)
        for x in(-.28,.28): t=[(x,0,z),(x,.2,z-s*.04),(x,0,z-s*.2)]; m.tri(t if (x>0)!=(s>0) else t[::-1],[(0,bv('flat',.5))]*3,Y_)
    return m
def drums():
    m=M()
    for x,z in((0,0),(.62,.05),(.3,.55),(1.25,.0)): m.cyl(x,z,0,.88,.29,10,col=(.16,.2,.11) if x!=.62 else (.35,.08,.04))
    return m
def lamp(col):
    m=M(); m.cyl(0,0,0,.22,.12,5,col=(.6,.5,.08),r1=.09,cap=False); m.cyl(0,0,.22,.36,.09,5,col=col,r1=.05); return m
def edgepole(): m=M(); m.cyl(0,0,0,3.5,.06,4,col=(.7,.2,.12),cap=False); m.box(-.7,.7,3.5,3.6,-.05,.05,col=(.7,.2,.12)); [m.box(x-.12,x+.12,3.6,3.8,-.12,.12,col=(.9,.9,.85)) for x in(-.6,0,.6)]; return m
# ---------- building extrusion ----------
def building(p,det):
    m=M(); hi=M(); area=p.area; c=np.array(p.centroid.coords[0]); q=np.array(p.minimum_rotated_rectangle.exterior.coords); e0,e1=q[1]-q[0],q[2]-q[1]
    if np.linalg.norm(e0)<np.linalg.norm(e1): q=q[1:].tolist()+[q[1].tolist()]; q=np.array(q); e0,e1=q[1]-q[0],q[2]-q[1]
    L,Wd=np.linalg.norm(e0),np.linalg.norm(e1); fill=area/(L*Wd); r=random.random(); rect=fill>.86
    hang=area>1500 and c[0]<-1500
    if hang: st,h,band,col=1,9.5,'corr',(.80,.84,.78)
    elif area<90: st,h,band,col=1,3.0,'brick',(1,1,1)
    elif area<220: st,h,band,col=1,3.2,'brickwin',(1,1,1)
    else: st=3 if (Wd<18 and r<.6) else 2; h=st*3.1; band='plaster' if r<.72 else 'brickwin'; col=random.choice([(1,.97,.88),(.93,.92,.86),(.96,.88,.76),(.86,.88,.84)])
    pts=np.array(Polygon(p.exterior).exterior.coords)[:-1]
    if Polygon(pts).exterior.is_ccw is False: pts=pts[::-1]
    if rect: pts=q[:4]; pts=pts if Polygon(pts).exterior.is_ccw else pts[::-1]
    w=lambda pt,y:(pt[0],y,-pt[1])
    for i in range(len(pts)):
        a,b=pts[i],pts[(i+1)%len(pts)]; ln=np.linalg.norm(b-a)
        if ln<.3: continue
        nw=max(1,round(ln/3))/4 if band in('plaster','brickwin') else ln/8
        for s in range(st): m.quad(w(a,h*s/st),w(b,h*s/st),w(b,h*(s+1)/st),w(a,h*(s+1)/st),band,(0,nw),(0,1),col,ao=.72 if s==0 else None)
    flat=not rect or area<90
    if flat:
        P2=Polygon(pts); v=np.array(P2.exterior.coords)[:-1]; ix=earcut.triangulate_float64(v,np.array([len(v)],np.uint32)).reshape(-1,3)
        for t in ix:
            t=v[t]; 
            if cr2(t[1]-t[0],t[2]-t[0])<0:t=t[::-1]
            m.tri([w(k,h) for k in t],[(k[0]/8,bv('tar',.2+.6*((k[1]/8)%1))) for k in t],(1,1,1))
        ridge=h
    else:
        rh=Wd*(.14 if hang else .36); u=e0/L; v_=e1/Wd; q0=q[0]; ov=.5 if not hang else .2
        g=lambda a,b,y:w(q0+u*a+v_*b,y); s=1 if cr2(u,v_)>0 else -1; tb='corr' if hang else 'tiles'; tc=(.62,.62,.6) if hang else random.choice([(1,1,1),(.8,.72,.68),(.7,.7,.7)])
        def Q(a,b,c_,d_,**k): m.quad(*((a,b,c_,d_) if s>0 else (b,a,d_,c_)),**k)
        ey=h-ov*rh/(Wd/2)
        Q(g(-ov,-ov,ey),g(L+ov,-ov,ey),g(L+ov,Wd/2,h+rh),g(-ov,Wd/2,h+rh),band=tb,u=(0,L/8),col=tc); Q(g(L+ov,Wd+ov,ey),g(-ov,Wd+ov,ey),g(-ov,Wd/2,h+rh),g(L+ov,Wd/2,h+rh),band=tb,u=(0,L/8),col=tc)
        gb='corr' if hang else('brick' if band=='brickwin' else 'conc')
        for a,b0,b1 in((L,0,Wd),(0,Wd,0)):
            t=[g(a,b0,h),g(a,b1,h),g(a,Wd/2,h+rh)]; t=t if s>0 else [t[1],t[0],t[2]]; m.tri(t,[(0,bv(gb,.1)),(Wd/8,bv(gb,.1)),(Wd/16,bv(gb,.9))],col)
        ridge=h+rh
        if hang:
            for a,sgn in((-.06,-1),(L+.06,1)):
                x=[g(a,Wd*.12,.05),g(a,Wd*.88,.05),g(a,Wd*.88,7.5),g(a,Wd*.12,7.5)]; x=x if (sgn>0)==(s>0) else [x[1],x[0],x[3],x[2]]; m.quad(*x,band='door',u=(0,Wd*.76/4),col=(.7,.74,.7))
        elif det:
            for k in range(1+int(L>30)):
                pc=q0+u*(L*(.3+.4*k))+v_*(Wd*.42); X,Z=pc[0],-pc[1]; hi.box(X-.45,X+.45,h+rh*.5,h+rh+1.1,Z-.45,Z+.45,'brick',(.9,.85,.8),.12)
    if area>220 and not hang and rect:
        s_=random.choice([.25,.5,.75]); mid=q[0]+e0*s_; out=-e1/Wd; pc=mid+out*.9; X,Z=pc[0],-pc[1]; hi.box(X-1.4,X+1.4,2.5,2.65,Z-1.4,Z+1.4,'conc',CON,.12,bottom=True); hi.box(X-1.3,X+1.3,0,.3,Z-1.3,Z+1.3,'conc',CON,.12)
    return m,hi,ridge
def cat(L):
    L=[x for x in L if len(x[0])]; return [np.concatenate([l[i] for l in L]) for i in range(4)] if L else None
# ---------- static placement ----------
stat=[];det=[];col=[]
def collider(kind,cx,cz,hx,hz,yaw,y0,y1): col.append(dict(kind=kind,x=round(float(cx),2),z=round(float(cz),2),hx=round(float(hx),2),hz=round(float(hz),2),heading=round(float(yaw)%360,2),y0=round(float(y0),2),y1=round(float(y1),2)))
sm={k:shelter(k,16).arr() for k in(True,False)}
def off(c,yaw,r,f): a=math.radians(yaw); return c[0]+r*math.cos(a)+f*math.sin(a), -c[1]+r*math.sin(a)-f*math.cos(a)   # -> x,z
shel=[]
for s in SH:
    yaw=hdg(s['d']); stat.append(place(sm[s['open']],s['c'][0],-s['c'][1],yaw)); shel.append(dict(osm=s['id'],x=round(s['c'][0],2),z=round(-s['c'][1],2),heading=round(yaw,2),open=s['open']))
    if s['open']:
        for sg in(-1,1): x,z=off(s['c'],yaw,sg*9.6,0); collider('shelter',x,z,1.9,SL/2,yaw,0,6)
        x,z=off(s['c'],yaw,0,-SL/2+2); collider('shelter',x,z,11,2.5,yaw,0,8); collider('shelter',s['c'][0],-s['c'][1],9,SL/2,yaw,6.3,8.6)
    else: collider('shelter',s['c'][0],-s['c'][1],11,SL/2,yaw,0,8)
for p in BL:
    m,hi,rg=building(p,True); stat.append(m.arr()); 
    if hi.P: det.append(hi.arr())
    q=np.array(p.minimum_rotated_rectangle.exterior.coords); e=q[1]-q[0]; c=q[:4].mean(0); collider('building',c[0],-c[1],np.linalg.norm(q[2]-q[1])/2,np.linalg.norm(e)/2,hdg(e),0,rg)
face=hdg(-nrm); 
tyaw=(face)%360; stat.append(place(tower().arr(),TOWER[0],-TOWER[1],tyaw)); collider('tower',TOWER[0],-TOWER[1],9,5,tyaw,0,13)
obst=unary_union([pave,runway,roads]+BL+[Point(s['c']).buffer(20) for s in SH]+[Point(TOWER).buffer(16)])
# fuel store: inside the road loop in the south-east (use of that loop ESTIMATED)
for x,y in((425,-548),(440,-538),(425,-565),(442,-556)):
    if Point(x,y).buffer(6).disjoint(roads): stat.append(place(tank().arr(),x,-y,0)); collider('tank',x,-y,5,5,0,0,6.8)
rp=np.array(rw(1500,-330)); 
stat.append(place(radar().arr(),rp[0],-rp[1],20)); collider('radar',rp[0],-rp[1],5,5,0,0,8.7)
for s_,t in((260,-75),(LEN-260,75)): p=rw(s_,t); stat.append(place(windsock().arr(),p[0],-p[1],HDG-90))
masts=[]
def addmast(p,yaw):
    p=np.array(p); 
    if Point(p).distance(pave)<3: return
    stat.append(place(mast().arr(),p[0],-p[1],yaw)); masts.append([round(p[0],2),18,round(-p[1],2),round(yaw,1)]); collider('mast',p[0],-p[1],.4,.4,0,0,18)
for w_ in('91961766','91903424','91906697'):
    g=Polygon(byid[w_][2]).buffer(6,join_style=2).exterior; 
    for k in np.arange(25,g.length,95):
        p=np.array(g.interpolate(k).coords[0]); 
        if Point(p).distance(unary_union([runway]))<90 : continue
        cc=np.array(nearest_points(Polygon(byid[w_][2]),Point(p))[0].coords[0]); addmast(p+(p-cc)*.3,hdg(cc-p))
# fence along the pad, open at roads; concrete panels
fl=PAD.buffer(-14).exterior.difference(roads.buffer(6)); fseg=0
fm=M()
for g in getattr(fl,'geoms',[fl]):
    for k in np.arange(0,g.length,36):
        a,b=[np.array(g.interpolate(min(t,g.length)).coords[0]) for t in(k,k+36)]
        ln=np.linalg.norm(a-b)
        if ln<4: continue
        A_,B_=(a[0],0,-a[1]),(b[0],0,-b[1]); up=lambda p:(p[0],2.4,p[2]); fm.quad(A_,B_,up(B_),up(A_),'conc',(0,ln/8),(.1,.9),(.85,.85,.82)); fm.quad(B_,A_,up(A_),up(B_),'conc',(0,ln/8),(.1,.9),(.85,.85,.82)); fseg+=1
stat.append(fm.arr())
# ---------- lights ----------
LT=dict(runwayEdge=[],threshold07=[],threshold25=[],taxi=[],approach=[],flood=masts)
r2=lambda p,y=.36:[round(float(p[0]),2),y,round(float(-p[1]),2)]
for s in np.arange(0,LEN+1,LEN/round(LEN/60)):
    for sg in(-1,1):
        p=rw(s,sg*(WID/2+1.5)); LT['runwayEdge'].append(r2(p))
for t in np.arange(-24,25,6): LT['threshold07'].append(r2(rw(-2,t))); LT['threshold25'].append(r2(rw(LEN+2,t)))
hard=unary_union([pave,runway])
for t in taxi:
    if t.length<60: continue
    for sg in(-1,1):
        o=t.offset_curve(sg*(TW/2+1.2)); 
        for g in getattr(o,'geoms',[o]):
            for k in np.arange(20,g.length,45):
                p=g.interpolate(k)
                if p.distance(hard)>.8: LT['taxi'].append(r2(p.coords[0]))
for e in(-1,1):
    for k in range(1,10):
        s=-60*k if e<0 else LEN+60*k; p=rw(s,0)
        if PAD.buffer(-16).contains(Point(p)): LT['approach'].append(r2(p,3.7))
lm={k:lamp(c).arr() for k,c in dict(w=(.95,.93,.8),g=(.1,.7,.25),b=(.08,.15,.85)).items()}
fix=[place(lm['w'],p[0],p[2],0) for p in LT['runwayEdge']]+[place(lm['g'],p[0],p[2],0) for k in('threshold07','threshold25') for p in LT[k]]
tl=[place(lm['b'],p[0],p[2],0) for p in LT['taxi']]
ap_=[place(edgepole().arr(),p[0],p[2],HDG) for p in LT['approach']]; stat+=ap_
stat+=fix; det_l=tl
# ---------- trees ----------
FOR=[Polygon([(-1250,300),(-560,400),(150,375),(420,450),(620,640),(900,690),(880,1000),(-2100,1000),(-2100,700),(-1500,650)]),
     Polygon([(-980,-760),(-640,-660),(-300,-560),(100,-400),(370,-300),(420,-500),(560,-640),(350,-900),(150,-1010),(-560,-930)]),
     Polygon([(400,-220),(480,60),(760,130),(1100,250),(1150,100),(650,-420),(440,-480)]),
     Polygon([(-1700,-440),(-1640,-560),(-1450,-690),(-1000,-830),(-1010,-720),(-1330,-520),(-1480,-380),(-1600,-330)]),
     Polygon([(-2180,300),(-1980,500),(-1960,960),(-2060,960),(-2210,450)])]
scr=[Polygon(w[2]).buffer(0) for w in W if w[1].get('natural') in('scrub','wood') and len(w[2])>3]
clear=unary_union([hard.buffer(16),rrect(-900,LEN+900,-110,110),roads.buffer(4),yellow.buffer(1),unary_union(BL).buffer(7),Point(TOWER).buffer(35),Polygon([TOWER+nrm*-5+ax*60,TOWER+nrm*-5-ax*60,TOWER-nrm*300-ax*160,TOWER-nrm*300+ax*160]),Point(rp).buffer(40)]+[Polygon([s['c']+np.array([-s['d'][1],s['d'][0]])*13*a+s['d']*b for a,b in((-1,-19),(1,-19),(1,60),(-1,60))]) for s in SH]+[Point(433,-552).buffer(28)])
forest=unary_union(FOR+scr).intersection(PAD.buffer(-18)).difference(clear).buffer(-1).buffer(1); fp=prep(forest)
x0,y0,x1,y1=forest.bounds; T=[]; step=8.5
bd=forest.boundary
for x in np.arange(x0,x1,step):
    for y in np.arange(y0,y1,step):
        q=(x+rng.uniform(-3.4,3.4),y+rng.uniform(-3.4,3.4)); P_=Point(q)
        if fp.contains(P_):
            dd=P_.distance(bd); pine=math.sin(q[0]/170)+math.cos(q[1]/140)+rng.normal(0,.5)
            ty=(0 if rng.random()<.7 else 1) if pine>0 else (2 if rng.random()<.5 else 3)
            T.append((dd+rng.uniform(0,14)+(0 if dd<11 else 12),q[0],-q[1],rng.uniform(.75,1.2),ty))
T.sort(); NT=len(T); T=T[:9000]; print('trees',NT,len(T))
trees=[[round(float(a),1),round(float(b),1),round(float(c),2),int(t)] for _,a,b,c,t in T]
# ---------- dynamic objects ----------
obj=[]
def add(model,p,yaw,group=None,solid=None,**k):
    o=dict(model=model,x=round(float(p[0]),2),z=round(float(-p[1]),2),heading=round(yaw%360,1)); 
    if group:o['group']=group
    o.update(k); obj.append(o)
    if solid: collider(model,p[0],-p[1],solid[0],solid[1],yaw,0,solid[2])
Y=hdg(d); at=lambda r,f:STAND+n*r+d*f
VS=dict(uaz=(1.1,2.2,2.1),ural=(1.4,3.7,3.2),mig=(5.7,8.3,4.4))
add('uaz',at(-19,15),Y+130,solid=VS['uaz']); add('ural_apa',at(-13.5,1.5),Y+8,solid=VS['ural']); add('ural_fuel',at(-25,-4),Y+20,solid=VS['ural']); 
add('crew_nose',at(-7.6,11.5),Y+140); add('crew_power',at(-9.6,5.2),Y+75)
add('crew_sit',at(-10.6,-5.2),Y+80); add('bench',at(-10.45,-5.2)-0*d,Y+80)
add('crew_chocks',at(-3.1,-1.0),Y+100,group='chocksIn'); add('crew_nose',at(-9.0,-1.6),Y+60,group='chocksOut')
add('extinguisher',at(8.6,-7),Y+30); add('drums',at(9.8,-13),Y)
used={st['id']}; pk=0
for s in SH:
    if s['id'] in used: continue
    if s['id'] in('91902918','91902938','91902966','94350093','91902951','91902987'): add('mig',s['front']+s['d']*13,hdg(s['d']),solid=VS['mig'])
nap=[np.array(p) for p in napr]; c0=np.array(ap.centroid.coords[0])
for k in range(4): add('mig',c0+ax*(-150+k*17)+nrm*6,hdg(-nrm),solid=VS['mig'])
add('ural_fuel',c0+ax*(-70)+nrm*8,HDG+180,solid=VS['ural']); add('uaz',np.array(TOWER)-nrm*11+ax*4,HDG,solid=VS['uaz']); add('ural_cargo',np.array(TOWER)-nrm*11+ax*16,HDG,solid=VS['ural'])
s2=[s for s in SH if s['id']=='91902938'][0]; pp=np.array(Polygon(byid['91906915'][2]).centroid.coords[0]); add('ural_cargo',pp,40,solid=VS['ural']); add('ural_cargo',pp+np.array([14,10]),40,solid=VS['ural']); add('ural_apa',pp+np.array([28,20]),40,solid=VS['ural'])
# ---------- macro map ----------
bx=PAD.buffer(45).bounds; MW,MH=2048,1152; sx,sy=MW/(bx[2]-bx[0]),MH/(bx[3]-bx[1])
def px(g,off=0): return [((np.array(r.coords)-[bx[0],bx[1]])*[sx,sy]*[1,1]).round().astype(np.int32) for r in ([g.exterior]+list(g.interiors))]
def mask(g,blur=0):
    m=np.zeros((MH,MW),np.float32)
    for q in getattr(g,'geoms',[g]):
        if q.geom_type!='Polygon' or q.is_empty: continue
        r=px(q); cv2.fillPoly(m,r,1.)
    return cv2.GaussianBlur(m,(0,0),blur) if blur else m
def noise(sc,seed): 
    r=np.random.default_rng(seed).normal(size=(max(2,int(MH/sc)),max(2,int(MW/sc)))).astype(np.float32); r=cv2.resize(r,(MW,MH),interpolation=cv2.INTER_CUBIC); return r/r.std()
mac=np.ones((MH,MW,3),np.float32)*.5; hm=mask(hard); gm=1-hm
n1=noise(90,1)*.5+noise(30,2)*.35+noise(9,3)*.25; n2=noise(140,4)
mac*=(1+gm*.11*n1)[...,None]; mac*=(1+gm[...,None]*.10*n2[...,None]*np.array([1,.3,-.5],np.float32))
mac*=(1+hm*.05*(noise(12,5)+noise(3,6)*.6))[...,None]
edge=np.clip(mask(hard.buffer(7),1.6)-hm,0,1)*np.clip(.6+.5*noise(10,8),0,1); mac*=1+edge[...,None]*np.array([.30,.12,.0],np.float32)
fo=mask(forest,2)*gm; mac*=1-fo[...,None]*np.array([.42,.45,.5],np.float32)
sh=mask(unary_union(BL+[Polygon([s['c']+np.array([-s['d'][1],s['d'][0]])*11.5*a+s['d']*14*b for a,b in((-1,-1),(1,-1),(1,1),(-1,1))]) for s in SH]),2.2); mac*=1-.35*sh[...,None]
S,TT=np.meshgrid((np.arange(MW)+.5)/sx+bx[0],(np.arange(MH)+.5)/sy+bx[1]); s_=(S-A[0])*ax[0]+(TT-A[1])*ax[1]; t_=(S-A[0])*nrm[0]+(TT-A[1])*nrm[1]
rm=mask(runway); tz=np.exp(-((s_-420)/230)**2)+np.exp(-((s_-(LEN-420))/230)**2)
rub=rm*(np.exp(-((abs(t_)-2.6)/2.6)**2))*(tz*.5+.10)*np.clip(.9+.25*noise(6,9),0,1.3); mac*=(1-rub)[...,None]
st_=mask(unary_union([t.buffer(3) for t in taxi]),1.2)*(1-rm)*hm; mac*=(1-.13*st_)[...,None]
for o in obj:
    if o['model']=='mig': cv2.circle(mac,(int((o['x']-bx[0])*sx),int((-o['z']-bx[1])*sy)),3,(.40,.39,.38),-1)
img=(np.clip(mac,0,1)*255).astype(np.uint8)[::-1,:,::-1]; cv2.imwrite(OUT+'airfield-macro.jpg',cv2.GaussianBlur(img,(0,0),.6),[cv2.IMWRITE_JPEG_QUALITY,86])
# ---------- ground meshes ----------
G_={}
def gmesh(ts,mode,c):
    v=np.concatenate(ts).reshape(-1,2); P=np.c_[v[:,0],np.zeros(len(v)),-v[:,1]].astype('f4'); u=(v-A)@np.array([ax,nrm]).T; sc=dict(conc=1/12,grass=1/9,road=1/8)[mode]
    return [P,np.tile(np.array([[0,1,0]],'f4'),(len(v),1)),(u*sc).astype('f4'),np.tile(np.array([c],'f4'),(len(v),1))]
con=[gmesh(tri['runway'],'conc',(.93,.93,.92)),gmesh(tri['taxi'],'conc',(1,1,.98))]
G_['ground_concrete']=cat(con); G_['ground_grass']=gmesh(tri['grass'],'grass',(1,1,1)); G_['ground_road']=gmesh(tri['road'],'road',(1,1,1))
G_['ground_paint']=cat([gmesh(tri['paint'],'conc',(.80,.80,.77)),gmesh(tri['yellow'],'conc',(.62,.47,.10))])
# skirt
sk=M(); pr=np.array(PAD.exterior.coords); 
if not PAD.exterior.is_ccw: pr=pr[::-1]
ou=[]
po=PAD.buffer(40,join_style=2); 
for i in range(len(pr)-1):
    e=[]
    for j in(i,i+1):
        a,b,c=pr[(j-1)%(len(pr)-1)],pr[j%(len(pr)-1)],pr[(j+1)%(len(pr)-1)]; n1_=np.array([(b-a)[1],-(b-a)[0]]);n1_/=np.linalg.norm(n1_);n2_=np.array([(c-b)[1],-(c-b)[0]]);n2_/=np.linalg.norm(n2_);q=n1_+n2_;q/=np.linalg.norm(q); e.append(b+q*40)
    a,b=pr[i],pr[i+1]; ou.append([a,e[0],e[1],b])
sP=[];
for a,ea,eb,b in ou:
    t=[(a[0],0,-a[1]),(ea[0],-3,-ea[1]),(eb[0],-3,-eb[1]),(b[0],0,-b[1])]; sP+=[t[0],t[1],t[2],t[0],t[2],t[3]]
sP=np.array(sP,'f4'); g=G_['ground_grass']; G_['ground_grass']=[np.concatenate([g[0],sP]),np.concatenate([g[1],np.tile(np.array([[0,1,0]],'f4'),(len(sP),1))]),np.concatenate([g[2],(sP[:,[0,2]]/9).astype('f4')]),np.concatenate([g[3],np.ones((len(sP),3),'f4')])]
# ---------- static chunks ----------
def chunk(L,name,cells):
    P,N,U,C=cat(L); c=P.reshape(-1,3,3).mean(1); i=np.zeros(len(c),int)
    for e in cells: i+=c[:,0]>e
    for k in range(len(cells)+1):
        s=np.repeat(i==k,3)
        if s.any(): G_[f'{name}_{k}']=[P[s],N[s],U[s],C[s]]
chunk(stat,'static',[-1450,-650,150]); chunk(det+det_l,'detail',[-650])
for k,f in dict(bench=bench,extinguisher=extinguisher,ladder=ladder,chock=chock,drums=drums).items(): G_[f'{k}_l0']=f().arr()
import glob,os
for f in sorted(glob.glob(OUT+'*.npz')):
    k=os.path.basename(f)[:-4]
    if k.startswith(('uralraw',)): continue
    D=np.load(f); U=D['UV'].copy(); C=np.power(np.clip(D['C'],0,1),1.0)
    if not k.startswith('uaz'): U[:]=(.5,bv('flat',.5))
    else: U[:,1]=1-U[:,1]
    G_[k]=[D['P'],D['N'],U,C]
# ---------- GLB (linear vertex colours) ----------
def write(path,G_):
    bufs=b'';views=[];acc=[];meshes=[];nodes=[]
    def addv(a,target,ct,ty,norm=False,mm=False):
        nonlocal bufs
        while len(bufs)%4: bufs+=b'\0'
        b=a.tobytes(); views.append(dict(buffer=0,byteOffset=len(bufs),byteLength=len(b),target=target)); bufs+=b
        d_=dict(bufferView=len(views)-1,componentType=ct,count=len(a),type=ty)
        if norm:d_['normalized']=True
        if mm:d_['min']=[float(x) for x in a.min(0)];d_['max']=[float(x) for x in a.max(0)]
        acc.append(d_); return len(acc)-1
    rep={}
    for k,(P,N,U,C) in G_.items():
        n8=np.c_[np.clip(N*127,-127,127).round().astype(np.int8),np.zeros(len(N),np.int8)]; c8=np.c_[(np.clip(C,0,1)*65535).round().astype(np.uint16),np.full(len(C),65535,np.uint16)]
        rec=np.concatenate([np.ascontiguousarray(P.astype('f4')).view(np.uint8).reshape(len(P),-1),n8.view(np.uint8),np.ascontiguousarray(U.astype('f4')).view(np.uint8).reshape(len(P),-1),np.ascontiguousarray(c8).view(np.uint8).reshape(len(P),-1)],1)
        _,fi,inv=np.unique(np.ascontiguousarray(rec).view([('',np.void,rec.shape[1])]).ravel(),return_index=True,return_inverse=True)
        ix=inv.astype(np.uint32 if len(fi)>65535 else np.uint16).ravel()
        at=dict(POSITION=addv(P[fi].astype('f4'),34962,5126,'VEC3',mm=True),NORMAL=addv(n8[fi],34962,5120,'VEC4',True),TEXCOORD_0=addv(U[fi].astype('f4'),34962,5126,'VEC2'),COLOR_0=addv(c8[fi],34962,5123,'VEC4',True))
        i=addv(ix,34963,5125 if ix.dtype==np.uint32 else 5123,'SCALAR'); meshes.append(dict(name=k,primitives=[dict(attributes=at,indices=i)])); nodes.append(dict(name=k,mesh=len(meshes)-1)); rep[k]=len(P)//3
    for a in acc:
        if a['componentType']==5120: a['type']='VEC3'; views[a['bufferView']]['byteStride']=4
    j=dict(asset=dict(version='2.0',generator='tools/airfield'),extensionsUsed=['KHR_mesh_quantization'],extensionsRequired=['KHR_mesh_quantization'],scene=0,scenes=[dict(nodes=list(range(len(nodes))))],nodes=nodes,meshes=meshes,accessors=acc,bufferViews=views,buffers=[dict(byteLength=len(bufs))])
    js=json.dumps(j,separators=(',',':')).encode(); js+=b' '*(-len(js)%4); bufs+=b'\0'*(-len(bufs)%4)
    open(path,'wb').write(struct.pack('<4sII',b'glTF',2,28+len(js)+len(bufs))+struct.pack('<I4s',len(js),b'JSON')+js+struct.pack('<I4s',len(bufs),b'BIN\0')+bufs); return rep
rep=write(OUT+'airfield.glb',G_); print({k:v for k,v in rep.items() if not k.endswith(('l0','l1','l2','l3'))},os.path.getsize(OUT+'airfield.glb')/1e6)
la0,lo0=54+15/60+51/3600,12+26/60+46/3600
OS,ES='OpenStreetMap (ODbL)','ESTIMATED'
def rnd(g): return [[round(float(x),2),round(float(-y),2)] for x,y in np.array(g.exterior.coords)[:-1]]
polys=lambda g:[dict(outer=rnd(q),holes=[[[round(x,2),round(-y,2)] for x,y in list(i.coords)[:-1]] for i in q.interiors]) for q in getattr(g,'geoms',[g]) if q.area>1]
nearW=rw(40,0)
data=dict(
 name='Damgarten',frame='x east, y up, z south; metres; origin at the aerodrome reference point; pad surface at y = 0',
 reference=dict(lat=dict(v=round(la0,6),src='mil-airfields.de'),lon=dict(v=round(lo0,6),src='mil-airfields.de'),elevation_m=dict(v=7.0,src='mil-airfields.de, 23 ft')),
 runway=dict(name='07/25',heading_deg=dict(v=round(HDG,2),src=OS+', true'),length_m=dict(v=LEN,src='mil-airfields.de; Forgotten Airfields'),mappedLength_m=dict(v=round(float(measured),1),src=OS),width_m=dict(v=WID,src='mil-airfields.de'),threshold07=[round(A[0],2),round(-A[1],2)],threshold25=[round(float(B[0]),2),round(float(-B[1]),2)]),
 taxiwayWidth_m=dict(v=TW,src=ES),
 beacons=dict(outer25=dict(name='MA',freq_kHz=dict(v=325,src='mil-airfields.de'),pos=r2(rw(LEN+3940-0,0),0),src=ES+': the source measured 3,940 m from the end of the shorter runway'),inner25=dict(name='M',freq_kHz=dict(v=668,src='mil-airfields.de'),pos=r2(rw(LEN+950,0),0),src='mil-airfields.de'),inner07=dict(name='NW',freq_kHz=dict(v=325,src='mil-airfields.de'),pos=r2(rw(-950,0),0),src=ES)),
 starts=dict(stand=dict(x=round(STAND[0],2),z=round(-STAND[1],2),heading=round(Y,2),src=ES),runway07=dict(x=round(rw(60,0)[0],2),z=round(-rw(60,0)[1],2),heading=round(HDG,2)),runway25=dict(x=round(rw(LEN-60,0)[0],2),z=round(-rw(LEN-60,0)[1],2),heading=round(HDG+180,2))),
 pad=rnd(PAD),surfaces=dict(runway=polys(runway),taxi=polys(pave),road=[]),shelters=shel,tower=dict(x=round(float(TOWER[0]),2),z=round(float(-TOWER[1]),2),heading=round(tyaw,2),src=ES),
 lights=LT,objects=obj,colliders=col,macro=dict(x0=round(bx[0],2),z0=round(-bx[3],2),w=round(bx[2]-bx[0],2),h=round(bx[3]-bx[1],2)))
tl_=LineString(byid['91936455'][2]); far=LineString([STAND,STAND+d*200]); X_=np.array(far.intersection(tl_).coords[0] if far.intersection(tl_).geom_type=='Point' else far.intersection(tl_).geoms[0].coords[0])
w1=[np.array(p) for p in byid['91936455'][2]]; w1=w1 if w1[0][0]<w1[-1][0] else w1[::-1]; w2=[np.array(p) for p in byid['91936460'][2]]; w2=w2 if w2[0][0]>w2[-1][0] else w2[::-1]
rt=[STAND,X_]+[p for p in w1[::-1] if p[0]<X_[0]-5]+w2[1:]; ln_=LineString(rt); rl=LineString([rw(-200,0),rw(400,0)]); hit=ln_.intersection(rl); stop=ln_.project(hit); 
rt=[p for p in rt if ln_.project(Point(p))<stop-1]+[np.array(hit.coords[0]),np.array(rw(120,0))]
data['taxiRoute07']=[[round(float(p[0]),2),round(float(-p[1]),2)] for p in rt]; print('route',LineString(rt).length,data['taxiRoute07'])
json.dump(data,open(OUT+'airfield.json','w'),separators=(',',':'),default=float); json.dump(trees,open(OUT+'trees.json','w'),separators=(',',':'))
print('bld',len(BL),'col',len(col),'obj',len(obj),{k:len(v) for k,v in LT.items()},'fence',fseg)
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
f,a_=plt.subplots(1,2,figsize=(20,8)); 
for k,a in enumerate(a_):
    for t,c in(('grass','#9b8'),('road','#666'),('taxi','#bbb'),('runway','#aaa'),('paint','w'),('yellow','gold')):
        for tt in tri[t]: 
            for q in tt: a.fill(q[:,0],q[:,1],c,lw=0)
    for c in col:
        aa=math.radians(c['heading']); pts=[(c['x']+u*c['hx']*math.cos(aa)+v*c['hz']*math.sin(aa),-c['z']-u*c['hx']*math.sin(aa)+v*c['hz']*math.cos(aa)) for u,v in((1,1),(1,-1),(-1,-1),(-1,1))]; a.fill(*zip(*pts),'r',alpha=.5)
    for o in obj: a.plot(o['x'],-o['z'],'b.',ms=3)
    a.scatter([t[0] for t in trees[:1600]],[-t[1] for t in trees[:1600]],s=1,c='g'); a.plot(*STAND,'m*'); a.set_aspect('equal')
a_[1].set_xlim(STAND[0]-110,STAND[0]+110);a_[1].set_ylim(STAND[1]-90,STAND[1]+90); f.tight_layout(); f.savefig('work/top.png',dpi=65)
