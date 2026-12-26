exec(open('tools/map/mapdata.py').read())
Z=np.load('work_inner.npz'); w,d,fo,ur,gr=[Z[k] for k in('w','d','fo','ur','gr')]
A=json.load(open('data/airfields/damgarten/airfield.json')); ref=A['reference']; AX=(ref['lon']['v']-13.3)*KX; AZ=-(ref['lat']['v']-55)*KZ; print('airfield',AX,AZ)
M=2560; dem=np.load('work_dem.npy')
# bare ground: low percentile of each 120 m cell, minus canopy in closed forest
g=nd.minimum_filter(cv2.GaussianBlur(dem,(0,0),.8),5); H=cv2.resize(g,(M+1,M+1),interpolation=cv2.INTER_AREA)
def nodes(a): # area samples -> values at the (M+1) grid nodes
    k=a.shape[0]//M; b=blockmean(a,k); p=np.pad(b,1,mode='edge'); return (p[:-1,:-1]+p[1:,:-1]+p[:-1,1:]+p[1:,1:])/4
H=nodes(g); F=nodes(cv2.GaussianBlur(cv2.resize(fo,(M*2,M*2),interpolation=cv2.INTER_AREA),(0,0),1.2)); H=H-13*np.clip((F-.45)/.5,0,1); sdf=nodes(cv2.resize(d,(M*2,M*2),interpolation=cv2.INTER_AREA)); H=cv2.GaussianBlur(H.astype('f4'),(0,0),.7)
# keep the cliffs: at the shore the surface itself, not its low points
raw=nodes(dem)-13*np.clip((F-.45)/.5,0,1); cl=np.clip((450-sdf)/300,0,1)*(raw>H+4); H=H+(raw-H)*cl
# the sea and the lagoons: water connected with the open Baltic
lab,n=nd.label(w); sea=lab==lab[int((AZ-60000+150000)/300000*8192),int((AX+40000+150000)/300000*8192)]
big=np.bincount(lab.ravel(),weights=None); print('sea share',sea.mean(),'other big',[(int(i),int(big[i])) for i in np.argsort(-big[1:])[:8]+1])
lowlab=[i for i in np.where(big>3000)[0] if i and np.median(dem[::5,::5][:8192//1][:1]) is not None]
# lagoons cut off by the resolution: big lakes whose surface is at sea level
dm=cv2.resize(dem,(8192,8192),interpolation=cv2.INTER_AREA); med=nd.mean(dm,lab,np.arange(n+1)); 
for i in np.where((big>700)&(np.abs(med)<.9))[0]:
    if i: sea|=lab==i
seaN=nodes(sea.astype('f4')[:, :][:8192-8192%M] if 0 else cv2.resize(sea.astype('f4'),(M*2,M*2),interpolation=cv2.INTER_AREA))
H=np.maximum(H,.6); H=np.where(seaN>.5,0,H); H=np.where((seaN>.02)&(seaN<=.5),np.minimum(H,np.maximum(.6,H)),H)
print('H max',H.max(),'sea nodes',(H==0).mean())
i,j=int((AZ+150000)/300000*M),int((AX+150000)/300000*M); print('around field',H[i-12:i+13:4,j-20:j+21:4].round(1))
np.save('work_H.npy',H.astype('f4')); pack(np.round(H*4).astype(np.int16)[None],'height')
q=lambda a,l:np.round(np.clip(a,0,1)*l)*(255//l)
S=np.clip(np.round(d/2.5)+128,0,255); C=np.stack([S,q(cv2.GaussianBlur(fo,(0,0),.7),15),q(cv2.GaussianBlur(ur,(0,0),.7),15),q(cv2.GaussianBlur(gr,(0,0),1.6),5)]).astype(np.uint8); np.save('work_C.npy',C); pack(C,'cover')
O=np.load('work_outer.npz'); D,cl=O['D'],O['C']; w2,d2,f2,u2,g2=cover(cl,4,600000/4096,False)
S2=np.clip(np.round(d2/20)+128,0,255); pack(np.stack([S2,q(f2,15),q(u2,15),q(g2,5)]).astype(np.uint8),'cover-outer')
D=np.where(cv2.resize((d2<0).astype('f4'),(1024,1024))>.5,0,np.maximum(D-6,1)); b=blockmean(D,2); p=np.pad(b,1,mode='edge'); Ho=(p[:-1,:-1]+p[1:,:-1]+p[:-1,1:]+p[1:,1:])/4; wn=np.pad(blockmean((D==0).astype('f4'),2),1,mode='edge'); wn=(wn[:-1,:-1]+wn[1:,:-1]+wn[:-1,1:]+wn[1:,1:])/4; Ho=np.where(wn>.5,0,Ho); print(Ho.shape); np.save('work_Ho.npy',Ho); pack(np.round(Ho*4).astype(np.int16)[None],'height-outer')
# distance of the pad to the water
from shapely.geometry import Polygon,Point
pad=np.array(A['pad'])+[AX,AZ]; P=Polygon(pad); r,c=np.where(sea[int((AZ-2500+150000)/300000*8192):int((AZ+2500+150000)/300000*8192),int((AX-3500+150000)/300000*8192):int((AX+3500+150000)/300000*8192)])
rr=(r+int((AZ-2500+150000)/300000*8192)+.5)/8192*300000-150000; cc=(c+int((AX-3500+150000)/300000*8192)+.5)/8192*300000-150000
ds=np.array([P.distance(Point(a,b)) for a,b in zip(cc,rr)]); k=np.argsort(ds)[:1]; print('pad to water',ds.min(),(ds<150).sum(),[(cc[t]-AX,rr[t]-AZ) for t in k])
im=np.zeros((1024,1024,3)); s=C[0,::4,::4]; im[...,2]=np.where(s<128,150,60); im[...,1]=np.where(s<128,90,110); im[...,0]=np.where(s<128,60,110); m=s>=128; f=C[1,::4,::4]>120; im[f&m]=(20,70,25); im[(C[2,::4,::4]>90)&m]=(190,60,50); cv2.imwrite('map.png',im[...,::-1])
