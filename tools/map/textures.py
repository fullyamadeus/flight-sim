"""Tileable ground textures and the building models of the map."""
import numpy as np,cv2,math,json,struct
from scipy.spatial import cKDTree
O='out/'
def tn(n,cells,seed):
    g=np.random.default_rng(seed).normal(size=(cells,cells)).astype(np.float32); g=np.pad(g,2,mode='wrap'); s=n//cells; k=cv2.resize(g,((cells+4)*s,)*2,interpolation=cv2.INTER_CUBIC)[2*s:2*s+cells*s,2*s:2*s+cells*s]; k=cv2.resize(k,(n,n)); return k/k.std()
def save(n,rgb,q=88): cv2.imwrite(O+n,cv2.cvtColor((np.clip(rgb,0,1)*255).astype(np.uint8),cv2.COLOR_RGB2BGR),[cv2.IMWRITE_JPEG_QUALITY,q])
r=np.random.default_rng(11)
# fields: 1024 px = 8192 m, blocks of 300-900 m, soft boundaries, a few hedges and tracks
N=1024; N=1024
def split(x,y,w,h):
    big=max(w,h)
    if big*8192<r.uniform(420,1150): return [(x,y,w,h)]
    t=r.uniform(.36,.64)
    return split(x,y,w*t,h)+split(x+w*t,y,w*(1-t),h) if w>h*r.uniform(.75,1.3) else split(x,y,w,h*t)+split(x,y+h*t,w,h*(1-t))
B=split(0,0,1,1); k=len(B); yy,xx=np.mgrid[0:N,0:N]; wx=((xx+.5)/N+.011*tn(N,4,1)+.0025*tn(N,16,5))%1; wy=((yy+.5)/N+.011*tn(N,4,2)+.0025*tn(N,16,6))%1
i0=np.zeros((N,N),int); e=np.zeros((N,N),np.float32)
for q,(x,y,w,h) in enumerate(B):
    m=(wx>=x)&(wx<x+w)&(wy>=y)&(wy<y+h); i0[m]=q; e[m]=(np.minimum(np.minimum(wx-x,x+w-wx),np.minimum(wy-y,y+h-wy))*8192)[m]
print('fields',k)
pal=np.array([[.36,.37,.20],[.40,.40,.23],[.47,.44,.27],[.50,.46,.30],[.38,.33,.23],[.41,.36,.25],[.32,.35,.19],[.44,.42,.25],[.35,.37,.21]])
c=pal[r.integers(0,len(pal),k)]*r.uniform(.9,1.1,(k,1)); im=c[i0]; dirn=r.uniform(0,3.14,k)[i0]; st=np.sin((np.cos(dirn)*xx+np.sin(dirn)*yy)*1.9); im=im*(1+.03*st+.035*tn(N,128,3)+.05*tn(N,16,4))[...,None]
hd=(r.random(k)<.22)[i0]; line=np.exp(-(e/7)**2); im=im*(1-(line*np.where(hd,.42,.10))[...,None]); save('fields.jpg',im,90); print('fields mean',im.mean((0,1)))
# forest canopy: 512 px = 256 m
N=512; H=np.zeros((N,N),np.float32); T=np.zeros((N,N),np.float32)
pts=r.uniform(0,N,(2600,2)); 
Y,X=np.mgrid[-13:14,-13:14]
for (x,y) in pts:
    ra=r.uniform(6,12); h=r.uniform(.6,1); b=np.clip(1-(X**2+Y**2)/ra**2,0,1)**.5*h; ii=(int(y)+Y)%N; jj=(int(x)+X)%N; m=b>H[ii,jj]; t=r.uniform(0,1); H[ii,jj]=np.where(m,b,H[ii,jj]); T[ii,jj]=np.where(m,t,T[ii,jj])
gx=np.roll(H,-2,1)-np.roll(H,2,1); gy=np.roll(H,-2,0)-np.roll(H,2,0); L=np.clip(.62+.55*H-.45*(gx*-.6+gy*.7)*1.0-.35,.12,1.3); L*=1+.10*tn(N,128,7)
im=(np.array([.13,.18,.09])*(1-T[...,None])+np.array([.21,.24,.11])*T[...,None])*L[...,None]*1.35; save('forest.jpg',im); print('forest mean',im.mean((0,1)))
# town: 512 px = 256 m, streets, roofs, gardens
im=np.ones((N,N,3),np.float32)*np.array([.33,.35,.22]); im*=(1+.12*tn(N,64,9)+.1*tn(N,16,8))[...,None]
for a in range(0,N,128): im[a:a+13]=(.36,.355,.35); im[:,a+20:a+31]=(.37,.365,.36)
for by in range(4):
    for bx in range(4):
        for side in(0,1):
            x=bx*128+36
            while x<bx*128+128+14:
                w,h=r.integers(16,28),r.integers(16,24); y=by*128+(20 if side==0 else 128-8-h); col=np.array([[.42,.24,.18],[.46,.27,.20],[.34,.31,.29],[.38,.22,.17]])[r.integers(0,4)]*r.uniform(.85,1.15)
                ys,xs=np.arange(y,y+h)%N,np.arange(x,x+w)%N; im[np.ix_(ys+0,(xs+3)%N)]*=.7; im[np.ix_(ys[:h//2],xs)]=col*1.12; im[np.ix_(ys[h//2:],xs)]=col*.78; x+=w+r.integers(8,20)
        for _ in range(9): cx,cy=int(bx*128+r.uniform(34,128)),int(by*128+r.uniform(48,86)); cv2.circle(im,(cx%N,cy%N),int(r.uniform(4,8)),(.17,.21,.11),-1)
save('town.jpg',im); print('town mean',im.mean((0,1)))
# noise: RG = wave slope, B = smooth noise, 256 px
N=256; h=.6*tn(N,16,20)+.8*tn(N,32,21)+.55*tn(N,64,22)+.35*tn(N,128,23); gx=(np.roll(h,-1,1)-np.roll(h,1,1)); gy=(np.roll(h,-1,0)-np.roll(h,1,0)); s=3.2*gx.std(); n=np.dstack([.5+.5*np.clip(gx/s,-1,1),.5+.5*np.clip(gy/s,-1,1),np.clip(.5+.17*(tn(N,8,24)+.5*tn(N,32,25)),0,1)]); cv2.imwrite(O+'noise.png',(n[...,::-1]*255).astype(np.uint8))
# models: use the builder of the airfield scripts for one shared trim sheet
src=open('tools/airfield/airfield.py').read(); a=src.index('NB=11'); b=src.index('def place(m'); ns={'np':np,'math':math}; exec(src[a:b],ns); M=ns['M']; bv=ns['bv']; BAND=ns['BAND']
def gable(L,W,h,rh,wall,roof,wc,rc,storeys=1,ch=True):
    m=M(); 
    for s in range(storeys): 
        y0,y1=h*s/storeys,h*(s+1)/storeys; x,z=L/2,W/2; n=lambda l:max(1,round(l/3))/4
        for A,B,l in(((-x,z),(x,z),L),((x,z),(x,-z),W),((x,-z),(-x,-z),L),((-x,-z),(-x,z),W)): m.quad((A[0],y0,A[1]),(B[0],y0,B[1]),(B[0],y1,B[1]),(A[0],y1,A[1]),wall,(0,n(l)),col=wc,ao=.7 if s==0 else None)
    o=.5; x,z=L/2+o,W/2+o; e=h-o*rh/(W/2); m.quad((-x,e,z),(x,e,z),(x,h+rh,0),(-x,h+rh,0),roof,(0,L/8),col=rc); m.quad((x,e,-z),(-x,e,-z),(-x,h+rh,0),(x,h+rh,0),roof,(0,L/8),col=rc)
    g='brick' if wall=='brickwin' else 'conc'; x=L/2; z=W/2
    m.tri([(x,h,z),(x,h,-z),(x,h+rh,0)],[(0,bv(g,.1)),(W/8,bv(g,.1)),(W/16,bv(g,.9))],wc); m.tri([(-x,h,-z),(-x,h,z),(-x,h+rh,0)],[(0,bv(g,.1)),(W/8,bv(g,.1)),(W/16,bv(g,.9))],wc)
    if ch: m.box(L*.15,L*.15+.8,h+rh*.5,h+rh+.9,-.9,-.1,'brick',(.9,.85,.8),.12)
    return m
def block(L,W,st):
    m=M(); x,z=L/2,W/2
    for A,B,l in(((-x,z),(x,z),L),((x,z),(x,-z),W),((x,-z),(-x,-z),L),((-x,-z),(-x,z),W)):
        for s in range(st): m.quad((A[0],s*2.9,A[1]),(B[0],s*2.9,B[1]),(B[0],s*2.9+2.9,B[1]),(A[0],s*2.9+2.9,A[1]),'plaster',(0,round(l/3)/4),col=(.92,.91,.86),ao=.75 if s==0 else None)
    h=st*2.9; m.quad((-x,h,z),(x,h,z),(x,h,-z),(-x,h,-z),'tar',(0,L/8),col=(1,1,1)); return m
def church():
    m=gable(38,15,15,11,'brick','tiles',(1,.95,.9),(.9,.85,.8),1,False); m.box(-28,-19,0,34,-4.5,4.5,'brick',(1,.95,.9),.12,ao=.8); c=(-23.5,34,0); p=[(-28,34,4.5),(-19,34,4.5),(-19,34,-4.5),(-28,34,-4.5)]
    for i in range(4): m.tri([p[i],p[(i+1)%4],(c[0],62,0)],[(0,bv('tar',.2)),(1,bv('tar',.2)),(.5,bv('tar',.9))],(.55,.72,.62))
    return m
G=dict(house=gable(11,8.5,3.1,3.8,'plaster','tiles',(1,.97,.9),(1,1,1)),brick=gable(14,9,5.8,4.2,'brickwin','tiles',(1,1,1),(.85,.78,.74),2),barn=gable(42,13,4.2,3.6,'brick','corr',(.95,.93,.9),(.62,.6,.58),1,False),block=block(48,12,5),church=church())
s2=open('tools/airfield/airfield.py').read(); a=s2.index('def write(path'); b=s2.index('rep=write('); ns.update(json=json,struct=struct); exec(s2[a:b],ns); print(ns['write'](O+'buildings.glb',{k:v.arr() for k,v in G.items()}))
pg=np.zeros((1024,2048,3),np.uint8); pg[:,:1024]=cv2.imread(O+'fields.jpg'); pg[:512,1024:1536]=cv2.imread(O+'forest.jpg'); pg[:512,1536:]=cv2.imread(O+'town.jpg'); pg[512:768,1024:1280]=cv2.imread(O+'noise.png'); cv2.imwrite('tex.png',cv2.resize(pg,(1400,700)))
