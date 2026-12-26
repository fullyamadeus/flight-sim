"""Ground crew from the CC0 MakeHuman base mesh: overalls, boots, cap; four fixed poses."""
import bpy,sys,json,numpy as np,math,bmesh
sys.argv=['x','none']; exec(open("tools/vehicles.py").read().split("if 'uaz' in which")[0])
M='work/mh/'
V=[];F=[];g=None
for l in open(M+'base.obj'):
    t=l.split()
    if not t: continue
    if t[0]=='v': V.append(list(map(float,t[1:4])))
    elif t[0]=='g': g=t[1]
    elif t[0]=='f' and g=='body': F.append([int(q.split('/')[0])-1 for q in t[1:]])
V=np.array(V)
for f in('caucasian-male-young.target','universal-male-young-averagemuscle-averageweight.target'):
    for l in open(M+f):
        t=l.split()
        if len(t)==4 and t[0]!='#': V[int(t[0])]+=np.array(list(map(float,t[1:])))
S=json.load(open(M+'default.mhskel')); B=S['bones']; J=S['joints']; WT=json.load(open(M+'default_weights.mhw'))['weights']
jp=lambda n:V[J[n]].mean(0)
order=[];
def add(b):
    if b in order: return
    if B[b]['parent']: add(B[b]['parent'])
    order.append(b)
for b in B: add(b)
used=np.unique(np.concatenate([np.array(f) for f in F])); 
W={b:(np.array([i for i,_ in WT.get(b,[])],int),np.array([w for _,w in WT.get(b,[])])) for b in B}
def share(pred):
    s=np.zeros(len(V))
    for b,(i,w) in W.items():
        if pred(b) and len(i): s[i]+=w
    return s
hand=share(lambda b:b.startswith(('wrist','metacarpal','finger')))
foot=share(lambda b:b.startswith(('foot','toe')))
headw=share(lambda b:b in('head','jaw') or b.startswith(('eye','levator','oculi','orbic','oris','riso','special','temporal','tongue')))
neck=share(lambda b:b.startswith('neck'))
print('height',V[used,1].min(),V[used,1].max())
def rot(ax,a):
    a=math.radians(a);c,s=math.cos(a),math.sin(a)
    return np.array({'x':[[1,0,0],[0,c,-s],[0,s,c]],'y':[[c,0,s],[0,1,0],[-s,0,c]],'z':[[c,-s,0],[s,c,0],[0,0,1]]}[ax])
def E(*r):
    m=np.eye(3)
    for a,d in r: m=rot(a,d)@m
    return m
# clothing: vertex normals on the rest mesh
fn=np.zeros_like(V)
for f in F:
    p=V[f]; n=np.cross(p[2]-p[0],p[-1]-p[1]); fn[f]+=n
fn/=np.maximum(np.linalg.norm(fn,axis=1,keepdims=True),1e-9)
skin=np.maximum(np.maximum(hand,headw),np.clip(neck*1.0,0,1))
cloth=np.clip(1-skin*1.6,0,1)*(1-np.clip(foot*2,0,1))
R=V.copy(); R+=fn*(cloth*.30)[:,None]          # 3 cm of loose cloth (mesh unit = dm)
R+=fn*(np.clip(foot*2,0,1)*.12)[:,None]
def pose(P,drop=True):
    G={}
    for b in order:
        h=jp(B[b]['head']); p=B[b]['parent']
        L=np.eye(4); r=P.get(b,np.eye(3)); L[:3,:3]=r; L[:3,3]=h-r@h
        G[b]=(G[p]@L) if p else L
    out=np.zeros_like(R); tw=np.zeros(len(R)); H=np.c_[R,np.ones(len(R))]
    for b,(i,w) in W.items():
        if len(i): out[i]+=(H[i]@G[b].T)[:,:3]*w[:,None]; tw[i]+=w
    ok=tw>1e-6; out[ok]/=tw[ok,None]; out[~ok]=R[~ok]
    return out
# rest pose is an A-pose, facing +z, arms out ~45 deg, .L = +x
Z=lambda d:('z',d); X=lambda d:('x',d); Y=lambda d:('y',d)
def arms(l,r,le=None,re=None):
    d={}
    if l is not None: d['upperarm01.L']=l
    if r is not None: d['upperarm01.R']=r
    if le is not None: d['lowerarm01.L']=le
    if re is not None: d['lowerarm01.R']=re
    return d
fingers={}
for s in 'LR':
    k=-1 if s=='L' else 1
    for n in '2345':
        for j in '123': fingers[f'finger{n}-{j}.{s}']=E(Z(k*28))
down={**arms(E(Z(-36)),E(Z(36)),E(X(-14)),E(X(-14)))}
P={
 'nose':{**fingers,**down,**arms(E(Z(-34),X(-14)),E(Z(34),X(-20)),E(X(-78),Y(-28)),E(X(-72),Y(30))),'neck01':E(X(8)),'upperleg01.L':E(Z(3)),'upperleg01.R':E(Z(-3))},
 'power':{**fingers,**down,**arms(E(Z(-38),X(6)),E(Z(20),X(-68)),E(X(-10)),E(X(-22))),'spine03':E(Y(-8)),'head':E(Y(-14)),'upperleg01.L':E(X(-6),Z(3)),'upperleg01.R':E(X(6),Z(-4))},
 'chocks':{**fingers,**arms(E(Z(-34),X(-46)),E(Z(34),X(-50)),E(X(-28)),E(X(-34))),'spine04':E(X(16)),'spine02':E(X(12)),'neck01':E(X(-14)),
   'upperleg01.L':E(X(-96),Z(4)),'lowerleg01.L':E(X(100)),'upperleg01.R':E(X(-10),Z(-4)),'lowerleg01.R':E(X(96)),'foot.R':E(X(28))},
 'sit':{**fingers,**arms(E(Z(-33),X(-30)),E(Z(33),X(-34)),E(X(-48),Y(-18)),E(X(-46),Y(18))),'spine04':E(X(14)),'spine02':E(X(6)),'neck01':E(X(-8)),
   'upperleg01.L':E(X(-84),Z(7)),'upperleg01.R':E(X(-82),Z(-7)),'lowerleg01.L':E(X(80)),'lowerleg01.R':E(X(74))}}
BL=(.030,.050,.105); BL2=(.022,.037,.08); SK=(.45,.26,.17); BT=(.012,.011,.010); HR=(.03,.018,.01)
ymax=V[used,1].max(); ymin=V[used,1].min()
eyeY=jp(B['eye.L']['head'])[1]; hc=(V[used][headw[used]>.6]).mean(0)
capline=eyeY+.45
restc=R
def colour(f):
    c=restc[f].mean(0); h=hand[f].mean(); ft=foot[f].mean(); hd=headw[f].mean(); nk=neck[f].mean()
    if h>.5: return SK
    if ft>.30 or c[1]<ymin+1.5: return BT
    if hd>.45 or nk>.75:
        if c[1]>eyeY+.05 and c[2]<hc[2]-.1 or c[1]>eyeY+.5: return HR
        if c[1]>eyeY-.55 and c[2]<hc[2]-.45: return HR
        return SK
    wy=jp(B['spine05']['head'])[1]+.75
    if abs(c[1]-wy)<.22 and abs(c[0])<2.2: return BT
    if abs(c[0])<.10 and c[2]>.2 and c[1]>wy: return BL2
    return BL
col=[colour(f) for f in F]
clear()
for name,p in P.items():
    A=pose(p); 
    A=A/10.
    me=bpy.data.meshes.new(name); idx={u:i for i,u in enumerate(used)}
    A2=A[used]; lo=A2[:,1].min(); 
    # cap: dome + peak around the head, following the head bone
    hv=np.where((headw>.8)&(restc[:,1]>capline))[0]
    A2=A2.copy(); A2[:,1]-=lo
    me.from_pydata([tuple(q) for q in A2],[],[[idx[i] for i in f] for f in F])
    me.uv_layers.new(name='UVMap'); ca=me.color_attributes.new('Col','FLOAT_COLOR','CORNER')
    for pl,c in zip(me.polygons,col):
        for l in pl.loop_indices: ca.data[l].color=(*c,1)
    o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o)
    # head frame from 3 rest points via rigid fit
    a=restc[hv]/10; b=A[hv]-np.array([0,lo,0]); ca_,cb=a.mean(0),b.mean(0); U,_,Vt=np.linalg.svd((a-ca_).T@(b-cb)); Rr=(U@np.diag([1,1,np.sign(np.linalg.det(U@Vt))])@Vt).T
    hr=restc[(headw>.8)&(restc[:,1]>eyeY+.3)]/10; x0,x1=hr.min(0),hr.max(0); cx=(x0+x1)/2; rx,rz=(x1[0]-x0[0])/2+.012,(x1[2]-x0[2])/2+.012; y0=(eyeY+.42)/10; yt=x1[1]+.022
    vs=[];fs=[];n=14
    for k,(s,y) in enumerate([(1.02,y0),(1.05,y0+.045),(1.0,y0+.05),(.9,yt-.02),(.5,yt)]):
        vs+=[(cx[0]+rx*s*math.sin(2*math.pi*i/n),y,cx[2]+rz*s*math.cos(2*math.pi*i/n)) for i in range(n)]
        if k: fs+=[((k-1)*n+i,(k-1)*n+(i+1)%n,k*n+(i+1)%n,k*n+i) for i in range(n)]
    fs.append(tuple(range(4*n,5*n)))
    q=len(vs); a_=[-60,-30,0,30,60]
    for s,dy in((1.0,.004),(1.42,-.012)): vs+=[(cx[0]+rx*s*math.sin(math.radians(t)),y0+dy,cx[2]+rz*(s if s==1 else 1.55)*math.cos(math.radians(t))) for t in a_]
    fs+=[(q+i,q+i+1,q+5+i+1,q+5+i) for i in range(4)]+[(q+5+i,q+5+i+1,q+i+1,q+i) for i in range(4)]
    vs=(Rr@(np.array(vs)-ca_).T).T+cb
    m2=bpy.data.meshes.new('cap'); m2.from_pydata([tuple(q) for q in vs],[],fs); m2.uv_layers.new(name='UVMap'); c2=m2.color_attributes.new('Col','FLOAT_COLOR','CORNER')
    for d in c2.data: d.color=(*BL2,1)
    o2=bpy.data.objects.new('cap',m2); bpy.context.collection.objects.link(o2)
    extra=[o2]
    ob=join([o]+extra)
    # face -z (game forward)
    ob.data.transform(Matrix(((-1,0,0,0),(0,1,0,0),(0,0,-1,0),(0,0,0,1))))
    lods(ob,'crew_'+name,[5000,1800,500],60)
    bpy.data.objects.remove(ob)
