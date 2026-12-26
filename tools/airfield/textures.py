"""Procedural textures: trim sheet, concrete, grass, asphalt, trees; UAZ map reduced and tinted."""
import numpy as np,cv2,math
O='work/out/'; rs=np.random.default_rng(3)
def tn(h,w,ch,cw,seed):
    """tileable noise"""
    g=np.random.default_rng(seed).normal(size=(ch,cw)).astype(np.float32); g=np.pad(g,2,mode='wrap'); k=cv2.resize(g,((cw+4)*w//cw,(ch+4)*h//ch),interpolation=cv2.INTER_CUBIC); y,x=2*h//ch,2*w//cw; k=k[y:y+h,x:x+w]; return k/k.std()
def fbm(h,w,cells,seed): return sum(tn(h,w,max(1,round(c*h/w)) if w>=h else c,c,seed+i)*a for i,(c,a) in enumerate(cells))
def save(n,rgb,q=88): cv2.imwrite(O+n,cv2.cvtColor((np.clip(rgb,0,1)*255).astype(np.uint8),cv2.COLOR_RGB2BGR),[cv2.IMWRITE_JPEG_QUALITY,q])
col=lambda f,c:np.clip(f,0,2)[...,None]*np.array(c,np.float32)
def crack(img,n,seed,L=60,dark=.55,wrap=True):
    r=np.random.default_rng(seed); h,w=img.shape[:2]; m=np.zeros((h,w),np.uint8)
    for _ in range(n):
        p=np.array([r.uniform(0,w),r.uniform(0,h)]); a=r.uniform(0,6.28)
        for _ in range(int(r.uniform(.4,1)*L)):
            a+=r.normal(0,.35); q=p+[4*math.cos(a),4*math.sin(a)]
            for ox in(-w,0,w):
                for oy in(-h,0,h): cv2.line(m,(int(p[0]+ox),int(p[1]+oy)),(int(q[0]+ox),int(q[1]+oy)),255,1,cv2.LINE_AA)
            p=q
    return img*(1-(m/255.*(1-dark))[...,None])
# concrete, 12 x 12 m, slabs 6 x 4 m
N=1024; f=.60+.035*fbm(N,N,[(4,1),(16,.8),(64,.6),(256,.6)],10)
for i in range(3):
    for j in range(2): f[i*N//3:(i+1)*N//3,j*N//2:(j+1)*N//2]*=1+rs.uniform(-.055,.055)
st=np.clip(tn(N,N,7,7,30)-.9,0,1); f*=1-.13*st
c=col(f,(1,.985,.945)); c=crack(c,9,5)
J=np.zeros((N,N),np.float32)
for i in range(3): y=i*N//3; J[max(0,y-1):y+3]=1
for j in range(2): x=j*N//2; J[:,max(0,x-1):x+3]=1
J=np.maximum(J,.35*cv2.GaussianBlur(J,(0,0),5)*2); c*=(1-.62*np.clip(J*(1+.2*tn(N,N,60,60,4)),0,1))[...,None]
gr=np.clip(tn(N,N,14,14,6)-.7,0,1)*np.clip(cv2.GaussianBlur(J,(0,0),2)*1.8,0,1); c=c*(1-gr[...,None])+gr[...,None]*np.array([.30,.33,.17])
save('concrete.jpg',c)
g=fbm(512,512,[(5,.12),(20,.4),(80,.9),(170,1.1)],50); b=np.clip(.5+.13*g,0,1)[...,None]; c=np.array([.235,.285,.135])*(1-b)+np.array([.47,.47,.27])*b; save('grass.jpg',c)
f=.36+.022*fbm(512,512,[(4,1),(30,.8),(170,1.2)],70); save('asphalt.jpg',crack(col(f,(1,.99,.96)),7,8))
# trim sheet
H,Wd,B=2048,1024,186; T=np.ones((H,Wd,3),np.float32)*.8
def band(k,im): y=k*B; T[y:y+B]=im[:B]
dirt=lambda s,a=.09:1+a*fbm(192,1024,[(6,1),(24,.7),(120,.5)],s)[:B]
v=np.linspace(0,1,B)[:,None]
def windows(im,n,x0,x1,y0,y1,frame,seed):
    r=np.random.default_rng(seed); w=Wd//n
    for i in range(n):
        a,b,c_,d=int(i*w+w*x0),int(i*w+w*x1),int(B*y0),int(B*y1); im[c_-4:d+4,a-4:b+4]*=.72; im[c_:d,a:b]=frame
        g=np.linspace(.20,.07,d-c_-8)[:,None,None]*np.array([.85,1,1.1])*r.uniform(.7,1.4); im[c_+4:d-4,a+4:b-4]=g
        if r.random()<.45: im[c_+4:d-4,a+4:b-4]=im[c_+4:d-4,a+4:b-4]*.45+.28
        m=(a+b)//2; im[c_:d,m-3:m+3]=frame; q=c_+int((d-c_)*.3); im[q-2:q+3,a:b]=frame
        im[d:d+6,a-8:b+8]=.62; im[d+6:,a:b]*=np.linspace(.86,1,B-d-6)[:,None,None]
    return im
p=col(.74*dirt(100,.05)*(1-.10*v**3),(1,.98,.92)); p[-5:]*=.8; band(0,windows(p,4,.29,.71,.22,.70,(.82,.81,.76),1))
def bricks(s,c0):
    im=col(np.ones((B,Wd),np.float32),c0); r=np.random.default_rng(s); bh,bw=6,20
    for i in range(B//bh):
        o=(i%2)*bw//2
        for j in range(-1,Wd//bw+1): x=j*bw+o; im[i*bh:i*bh+bh,max(0,x):max(0,x+bw)]*=r.uniform(.78,1.18)
        im[i*bh]=(.44,.40,.36)
        for j in range(Wd//bw+1): im[i*bh:i*bh+bh,min(Wd-1,j*bw+o)]=(.42,.38,.34)
    return im*dirt(s)[...,None]
band(1,windows(bricks(2,(.52,.27,.19)),4,.29,.71,.22,.70,(.78,.77,.72),7)); band(2,bricks(3,(.52,.27,.19)))
im=col(np.ones((B,Wd),np.float32),(.44,.235,.175)); r=np.random.default_rng(4)
for i in range(15):
    y=int(i*B/15); y2=int((i+1)*B/15); sh=np.linspace(1.12,.62,y2-y)[:,None]
    for j in range(64): im[y:y2,j*16:j*16+16]*=(sh*r.uniform(.8,1.15)*(1-.25*np.abs(np.linspace(-1,1,16))**4))[...,None]
band(3,im*dirt(9,.12)[...,None]); band(4,col(.33*dirt(11,.12),(1,1,.97)))
x=np.arange(Wd); band(5,col(np.tile(.60+.13*np.sin(x*2*np.pi/16),(B,1))*dirt(12,.07)*(1-.16*v**2),(.96,1,.93)))
im=col(.63*dirt(13,.08),(1,.98,.93)); sk=np.clip(tn(192,1024,1,40,14)[:B],0,2)*(1-v)**.6; im*=(1-.16*sk)[...,None]; im[:,::256]*=.6; im[:,1::256]*=.75; im[B//2]*=.75; band(6,im)
g=fbm(192,1024,[(8,.7),(40,.8),(160,1)],15)[:B]; b=np.clip(.45+.15*g,0,1)[...,None]; band(7,np.array([.20,.255,.11])*(1-b)+np.array([.43,.42,.22])*b)
im=np.tile(np.linspace(.36,.12,B)[:,None,None]*np.array([.8,1,1.08]),(1,Wd,1)).astype(np.float32); im[:, (x%256)<10]=.30; im[:6]=.3; im[-6:]=.3; band(8,im)
im=col(np.full((B,Wd),.40,np.float32)*dirt(16,.12),(.86,1,.82)); im[:,(x%128)<8]*=.6; im[:,((x%128)>=8)&((x%128)<14)]*=1.2; im[::46]*=.7; ru=np.clip(tn(192,1024,6,34,17)[:B]-1,0,1)[...,None]; band(9,im*(1-ru*.6)+ru*.6*np.array([.33,.19,.11]))
T[10*B:]=1.0
save('trim.jpg',T,90)
# trees: pine, spruce, birch, oak billboards
S=512; A=np.zeros((S,4*S//1,4),np.float32); ss=lambda k,seed:np.random.default_rng(seed)
def tree(k):
    r=ss(k,40+k); im=np.zeros((S,S,4),np.float32); cx=S/2
    def dab(x,y,rad,c,a=1.):
        l=(1.10-.5*(y/S))*(1+.35*((cx-x)/S))
        q=[int(v_*16) for v_ in(x,y)]; cv2.circle(im,q,int(rad*16),(*[max(0,t*l) for t in c],1.),-1,cv2.LINE_AA,4)
    tr=(.30,.22,.16) if k!=2 else (.72,.71,.67); tw=7 if k!=2 else 5
    cv2.fillPoly(im,[np.array([[cx-tw,S-1],[cx+tw,S-1],[cx+2,70],[cx-2,70]],np.int32)],(*tr,1.))
    if k==2:
        for _ in range(26): y=r.uniform(120,S-10); cv2.line(im,(int(cx-5),int(y)),(int(cx+r.uniform(-2,5)),int(y)),(.13,.12,.11,1.),2)
    if k==0: # pine: bare trunk, open crown
        for _ in range(26):
            y=r.uniform(40,290); w_=95*math.sin(min(1,(y-20)/170)*1.45)*r.uniform(.5,1)+14; sg=r.choice([-1,1]); xx=cx+sg*w_*.75; cv2.line(im,(int(cx),int(y+22)),(int(xx),int(y)),(.27,.18,.12,1.),2,cv2.LINE_AA)
            for _ in range(75): s=r.normal(0,1,2); dab(xx+s[0]*24,y+s[1]*10,r.uniform(2,4.6),np.array([.10,.165,.075])*r.uniform(.6,1.7))
    elif k==1: # spruce
        for y in np.arange(16,S-34,3.2):
            w_=(y-8)/S*158*(.78+.22*math.sin(y/9.)); 
            for _ in range(int(6+w_/3.4)): xx=r.uniform(-1,1)*w_; dab(cx+xx,y+abs(xx)*.20+r.normal(0,3),r.uniform(2,4.6),np.array([.075,.13,.065])*r.uniform(.55,1.6))
    else:
        cl=[(r.normal(0,.40),r.uniform(-1,1)) for _ in range(44)]; W_,H_,yc=(105,170,205) if k==2 else (165,165,200)
        for _ in range(9): a=r.uniform(-1,1); cv2.line(im,(int(cx),int(330-abs(a)*40)),(int(cx+a*W_*.8),int(yc+r.uniform(-70,40))),(*[t*.6 for t in tr],1.),3,cv2.LINE_AA)
        for x_,y_ in sorted(cl,key=lambda t:-t[1]):
            X=cx+x_*W_*1.2*math.sqrt(max(.1,1-y_*y_*.8)); Y=yc+y_*H_*.86; base=np.array([.17,.235,.085] if k==2 else [.125,.19,.07])*r.uniform(.8,1.25)
            for _ in range(105): s=r.normal(0,1,2); dab(X+s[0]*(17 if k==2 else 25),Y+s[1]*(19 if k==2 else 20),r.uniform(2,4.6),base*r.uniform(.6,1.55)*(1-.12*s[1]))
    return im
for k in range(4): A[:,k*S:(k+1)*S]=tree(k)
a=A[...,3:]; rgb=A[...,:3].copy(); m=(a[...,0]>.5).astype(np.uint8)
d,lab=cv2.distanceTransformWithLabels(1-m,cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL); ys,xs=np.where(m>0); lut=np.zeros((lab.max()+1,3),np.float32); lut[lab[ys,xs]]=rgb[ys,xs]; rgb=lut[lab]   # bleed colour under the transparent edge
out=np.dstack([rgb[...,::-1],np.clip(a[...,0],0,1)]); out=cv2.resize(out,(1024,256),interpolation=cv2.INTER_AREA); cv2.imwrite(O+'trees.png',(np.clip(out,0,1)*255).astype(np.uint8))
u=cv2.imread(O+'uaz_img0.png'); cv2.imwrite('work/uazsrc.png',cv2.resize(u,(700,700))); 
u=cv2.resize(u,(512,512),interpolation=cv2.INTER_AREA); cv2.imwrite(O+'uaz.jpg',u,[cv2.IMWRITE_JPEG_QUALITY,90])
t=cv2.resize(cv2.imread(O+'trim.jpg'),(512,1024)); q=cv2.imread(O+'trees.png',-1); q3=q[...,:3]*(q[...,3:]/255.)+200*(1-q[...,3:]/255.); u=cv2.resize(cv2.imread('work/uazsrc.png'),(512,512)); cc=np.hstack([cv2.resize(cv2.imread(O+n),(340,340)) for n in('concrete.jpg','grass.jpg','asphalt.jpg')]); pg=np.full((1024,1536+60,3),255,np.uint8); pg[:,:512]=t; pg[0:256,520:1544]=q3; pg[262:262+340,520:1540]=cc; pg[612:1024,520:1032]=u[:412]; cv2.imwrite('work/tex.png',pg)
