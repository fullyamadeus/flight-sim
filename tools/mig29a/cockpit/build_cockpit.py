#!/usr/bin/env python3
"""Builds the MiG-29A cockpit (GLB, rig, controls) from the FlightGear MiG-29 (9-12), GPL-3.0-or-later.
usage: build_cockpit.py <MiG-29_9-12 checkout> <out dir>    needs numpy pillow scipy opencv embreex rectpack
Output frame as the exterior model: x right, y up, z aft (nose = -z), metres, same origin."""
import sys,os,json,struct,io,math,collections
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2, rectpack
from PIL import Image
import scene; from scene import cockpit, load, flat
SRC,OUT=sys.argv[1],sys.argv[2]; scene.ROOT=SRC.rstrip('/')+'/'
A=np.array([[0,1,0],[0,0,1],[1,0,0]],float)                       # FlightGear (aft,right,up) -> ours
EYE=np.array([0,1.06,-3.32])
SKIP=('ILS-31i','IPV-31i','Pilot','LabelText','ST-1','SM-1BM')    # HUD and radar pictures are drawn by the game; light cones go
rng=np.random.default_rng(29)
short=lambda p:p.strip().lstrip('/').replace('mig29/','').replace('instrumentation/','').replace('fdm/jsbsim/','').replace('systems/','')
def thin(t,tol=.15):
    if len(t)<3:return t
    (x0,y0),(x1,y1)=t[0],t[-1];d=[abs(y-(y0+(y1-y0)*(x-x0)/((x1-x0) or 1))) for x,y in t];i=int(np.argmax(d))
    return [t[0],t[-1]] if d[i]<tol else thin(t[:i+1],tol)[:-1]+thin(t[i:],tol)
def chains(r,M):
    """animations of one model file -> ops per object, in cockpit coordinates"""
    ch=collections.defaultdict(list); f=lambda e,k:float(e.findtext(k) or 0)
    if r is None:return ch
    for a in r.findall('animation'):
        ty=a.findtext('type'); on=[o.text.strip() for o in a.findall('object-name')]; p=(a.findtext('property') or '').strip()
        if ty in('rotate','translate') and p and not p.startswith('o/'):
            ax=a.find('axis'); c=a.find('center')
            if ax.find('x1-m') is not None:
                s=np.array([f(ax,k) for k in('x1-m','y1-m','z1-m')]);d=np.array([f(ax,k) for k in('x2-m','y2-m','z2-m')])-s
            else: d=np.array([f(ax,k) for k in'xyz']);s=np.array([f(c,k) for k in('x-m','y-m','z-m')]) if c is not None else np.zeros(3)
            d=d/np.linalg.norm(d); o={'t':ty[0],'ch':short(p),'axis':(A@M[:3,:3]@d).round(5).tolist()}
            if ty=='rotate':o['c']=(A@(M[:3,:3]@s+M[:3,3])).round(5).tolist()
            it=a.find('interpolation')
            if it is not None:o['tab']=[[round(v,5) for v in x] for x in thin(sorted((float(e.findtext('ind')),float(e.findtext('dep'))) for e in it),.15 if ty=='rotate' else .0003)]
            else:
                o['k']=float(a.findtext('factor') or 1); z=float(a.findtext('offset-deg') or a.findtext('offset-m') or 0)
                if z:o['o']=z
            for n in on:ch[n].append(o)
    return ch
LAMP=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'lamps.json')))
OUTSIDE=('fuselage','Radome','Pitot','Tube','DUALeft','DUARight','DUS','WingL','WingR','LERXL','LERXR','FinL','FinR','RudderL','RudderR','AileronL','AileronR','FlapL','FlapR','Antena','FP-8.L','FP-8.R','KOLS','KOLS.MH','Chaff_dispenserL','Chaff_dispenserR','UpperIntakeBoxL','UpperIntakeBoxR','forstabs','StabL','StabR','fuselage.piece','Stab_RootL','Stab_RootR')
INSIDE=('Canopy','MirrorC.Case','MirrorL.Case','MirrorR.Case','MirrorC.M','MirrorL.M','MirrorR.M','MirrorC.K','MirrorL.K','MirrorR.K')
TAPE_KG=0.5/0.0001245                                            # full bar, from the source
objs=[]                                                           # model, name, tex, V, faces, ops, kind
picks=[]
for n,p,M,r in cockpit()+[('EXT',scene.ROOT+'Models/MiG-29.ac',np.eye(4),None)]:
    if any(s in n or s in p for s in SKIP):continue
    ch=chains(r,M); _,root=load(p); boxes={}; used=set()
    for name,par,tex,V,S,rot in flat(root):
        V=np.array([(v[0],-v[2],v[1]) for v in V])@M[:3,:3].T+M[:3,3]; V=V@A.T; name=name.strip()
        if 'cz' in name.lower().split('.')[-1]: boxes[name]=[V.min(0).round(4).tolist(),V.max(0).round(4).tolist()];continue
        t=os.path.join(os.path.dirname(p),tex) if tex else None
        kind='panel'
        if n=='EXT':
            if name in('CanopyGlass','FrontGlass'):kind='glass'
            elif name in OUTSIDE:kind='ext1' if tex=='MiG-29_1.png' else 'ext2'
            elif name in INSIDE:kind='mirror' if name.endswith('.M') else 'panel'
            else:continue
        elif name=='ILSGlass':kind='hudglass'
        elif t and 'glass' in os.path.basename(t).lower():continue # instrument glass: costs blending, hides the dials
        elif name in LAMP:kind='lamp'
        if not t or not os.path.exists(t):continue
        ops=ch.get(name) or ch.get(__import__('re').sub(r'_\d$','',name)) or next((ch[g.strip()] for g in reversed(par.split('/')) if g.strip() in ch),[])
        if ops:used.add(name);used.add(__import__('re').sub(r'_\d$','',name));used.update(g.strip() for g in par.split('/'))
        if name=='ISTR4-2.tape':                                  # sliding texture in the source -> a bar that grows with fuel
            ops=[{'t':'s','ch':'fuel-kg','axis':[0,1,0],'c':[round(float(v),5) for v in(V[:,0].mean(),V[:,1].min(),V[:,2].mean())],'k':round(1/TAPE_KG,9)}]
        if n=='EXT' and (name.startswith('Canopy')or name.startswith('Mirror')):ops=[{'t':'canopy'}]
        F=[(rf,bool(fl&16)) for fl,_,rf in S if not fl&15 and len(rf)>2]
        if F:objs.append(dict(m=n,n=name,t=t,V=V,F=F,ops=ops,k=kind))
    miss=[k for k in ch if k not in used and 'cz' not in k]
    if miss:print('not found:',n,miss)
    if r is not None:
        for a in r.findall('animation'):
            if a.findtext('type')!='pick':continue
            on=[o.text.strip() for o in a.findall('object-name')]
            for b in a.iter('binding'):
                q=b.findtext('property') or '';c=b.findtext('command') or '';sc=b.findtext('script') or ''
                im_=__import__('re').match(r'interpolate\("([^"]+)"\s*,\s*([-\d.]+)',sc.strip())
                if im_:q,c=im_.group(1),'property-assign';val_=im_.group(2)
                else:val_=b.findtext('value')
                picks.append((n,[boxes[x] for x in on if x in boxes],on,c,short(q) or sc.strip()[:40],val_,b.findtext('step') or b.findtext('factor')));break
print('objects',len(objs),'triangles',sum(len(rf)-2 for o in objs for rf,_ in o['F']))
rigx=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'mig29a-rig.json')))
canopy=[j['ops'] for j in rigx['joints'] if j['ops'] and j['ops'][0].get('ch')=='canopy'][0]
for o in objs:
    if o['ops'] and o['ops'][0]['t']=='canopy':o['ops']=canopy
# ------------------------------------------------ triangles with smooth normals
T=[]                                                              # per object arrays
for o in objs:
    V=o['V'];tri=[];uv=[];fn=[];sm=[]
    for rf,s in o['F']:
        for i in range(1,len(rf)-1):
            q=[rf[0],rf[i],rf[i+1]];a=np.cross(V[q[1][0]]-V[q[0][0]],V[q[2][0]]-V[q[0][0]])
            if np.linalg.norm(a)<1e-12:continue
            tri.append([x[0] for x in q]);uv.append([(x[1],1-x[2]) for x in q]);fn.append(a);sm.append(s)
    if not tri:o['dead']=1;continue
    # large shell faces are split so that the baked shading has somewhere to live
    P=V[np.array(tri)];U=np.clip(np.array(uv,float),0,1);N=np.array(fn);S=np.array(sm);keep=np.array(tri)
    un=N/np.linalg.norm(N,axis=1,keepdims=True);nn=np.repeat(un[:,None],3,1)
    near=collections.defaultdict(list)
    for i,tt in enumerate(np.round(P,4)):
        for v in tt:near[tuple(v)].append(i)
    for i in range(len(P)):
        if S[i]:
            for j in range(3):
                g=[k for k in near[tuple(np.round(P[i,j],4))] if un[k]@un[i]>.6];s=N[g].sum(0);nn[i,j]=s/np.linalg.norm(s)
    lim=.16 if o['k'] in('panel',) and not o['ops'] else 9
    while True:
        L=np.linalg.norm(P-np.roll(P,-1,1),axis=2);b=L.max(1)>lim
        if not b.any() or lim>8:break
        e=L[b].argmax(1);r=np.arange(b.sum());i0,i1,i2=e,(e+1)%3,(e+2)%3
        def sp(X):
            X=X[b];m=(X[r,i0]+X[r,i1])/2;return np.concatenate([np.stack([X[r,i0],m,X[r,i2]],1),np.stack([m,X[r,i1],X[r,i2]],1)])
        P2,U2,n2=sp(P),sp(U),sp(nn);P=np.concatenate([P[~b],P2]);U=np.concatenate([U[~b],U2]);nn=np.concatenate([nn[~b],n2])
    o.update(P=P,U=U,N=nn)
objs=[o for o in objs if not o.get('dead')]
for o in objs:
    if o['n']=='ISTR4-2.tape':o['U'][...]=(181/256,400/512)    # plain white, moved by the bar joint
    if o['n']=='tapen':o['U'][...]=(181/256,400/512)
for o in list(objs):
    if o['k']=='ext1' and o['n']=='fuselage':
        c=o['P'].mean(1);i=(np.abs(c[:,0])<.46)&(c[:,1]<.93)&(c[:,2]>-5.4)&(c[:,2]<-2.2)
        if i.any():
            d={**o,'k':'panel','n':'innerskin','P':o['P'][i],'U':o['U'][i],'N':o['N'][i]};objs.append(d)
            for q_ in'PUN':o[q_]=o[q_][~i]
# ------------------------------------------------ what can be seen from the head positions, and corner shading
import embreex.rtcore_scene as rs; from embreex.mesh_construction import TriangleMesh
stat=[o for o in objs if not o['ops'] and o['k'] in('panel','ext1','ext2')]
sc=rs.EmbreeScene();SP=np.concatenate([o['P'] for o in stat]).astype(np.float32);TriangleMesh(sc,SP)
eyes=[EYE+np.array(d) for d in[(0,0,0)]+[(x,y,z) for x in(-.13,.13) for y in(-.07,.06) for z in(-.10,.12)]]
bary=np.array([(1/3,1/3,1/3),(.9,.05,.05),(.05,.9,.05),(.05,.05,.9),(.48,.48,.04),(.48,.04,.48),(.04,.48,.48),(.6,.2,.2),(.2,.6,.2),(.2,.2,.6)])
def visible(P):
    v=np.zeros(len(P),bool);pts=np.einsum('bk,ikd->ibd',bary,P)
    for e in eyes:
        d=pts-e;L=np.linalg.norm(d,axis=2,keepdims=True);d/=L
        h=sc.run(np.broadcast_to(e,pts.shape).reshape(-1,3).astype(np.float32).copy(),d.reshape(-1,3).astype(np.float32),query='DISTANCE').reshape(L.shape[:2])
        v|=(h>L[...,0]-.0025).any(1)
    return v
for o in objs:
    if o['k'] in('glass','mirror','lamp','hudglass'):continue
    v=visible(o['P'])
    if o['ops'] and len(o['P'])<40:v[:]=v.any()
    for k in'PUN':o[k]=o[k][v]
objs=[o for o in objs if len(o['P'])]
# backing plates: dark cells behind the panel and the seat, only where a gap would otherwise show the outside
def shoot(e,q):
    d=q-e;L=np.linalg.norm(d,axis=1,keepdims=True);return full.run(np.broadcast_to(e,q.shape).astype(np.float32).copy(),(d/L).astype(np.float32),query='DISTANCE')
full=rs.EmbreeScene();TriangleMesh(full,np.concatenate([o['P'] for o in objs if o['k'] =='panel' and not any(q.get('ch','').startswith('controls/flight') for q in o['ops'])]).astype(np.float32))
bt=[o for o in objs if o['t'].endswith('cockpit_9-12_1.png')][0];bi=np.array(Image.open(bt['t']).convert('L'));by,bx=np.argwhere(cv2.erode((bi<14).astype(np.uint8),np.ones((9,9)))>0)[0];bu=((bx+.5)/bi.shape[1],(by+.5)/bi.shape[0])
cells=[]
for o in objs:
    if o['n']=='innerskin':o['t']=bt['t'];o['U'][...]=bu
for z in(-4.125,-2.30):
    st=.0125;gx,gy=np.meshgrid(np.arange(-.80,.80,st),np.arange(.05,.95,st));q=np.stack([gx.ravel()+st/2,gy.ravel()+st/2,np.full(gx.size,z)],1);bad=np.zeros(len(q),bool);need=np.zeros(len(q),bool)
    for e in eyes:
        for dx,dy in((0,0),(.0058,.0058),(-.0058,.0058),(.0058,-.0058),(-.0058,-.0058)):
            p=q+[dx,dy,0];esc=shoot(e,p)>1e3
            if not esc.any():continue
            d=p-e;yaw=np.arctan2(d[:,0],-d[:,2]);pit=np.arcsin(d[:,1]/np.linalg.norm(d,axis=1));under=np.zeros(len(q),bool)
            for up in np.radians([.7,1.5,2.5,4,6,8]):
                a=pit+up;v=np.stack([np.sin(yaw)*np.cos(a),np.sin(a),-np.cos(yaw)*np.cos(a)],1);under|=(full.run(np.broadcast_to(e,v.shape).astype(np.float32).copy(),v.astype(np.float32),query='DISTANCE')<1e3)&(a<np.radians(-9))
            need|=esc&under;bad|=esc&~under
    sel=need&~bad&(np.abs(q[:,0])<.44)&(q[:,1]<(.80 if z<-4 else .95))
    if z<-4:sel|=(np.abs(q[:,0])<.36)&(q[:,1]>.62)&(q[:,1]<.79)      # always closed behind the main panel
    for c in q[sel]:
        a=c+[-st/2,-st/2,0];b=c+[st/2,st/2,0];A_,B_,C_,D_=a,np.array([b[0],a[1],z]),b,np.array([a[0],b[1],z]);cells+=[[A_,B_,C_],[A_,C_,D_]]
print('backing cells',len(cells)//2)
if cells:
    P=np.array(cells);objs.append(dict(m='Cockpit',n='backing',t=bt['t'],V=P.reshape(-1,3),F=[],ops=[],k='panel',P=P,U=np.tile(np.array(bu),(len(P),3,1)),N=np.tile(np.array([0,0,1.]),(len(P),3,1))))
DIR=rng.normal(size=(56,3));DIR/=np.linalg.norm(DIR,axis=1,keepdims=True)
def shade(P,N,far=.30):
    p=P.reshape(-1,3);n=N.reshape(-1,3).copy();flip=((EYE-p)*n).sum(1)<0;n[flip]*=-1
    d=n[:,None]+DIR[None]*.999;d/=np.linalg.norm(d,axis=2,keepdims=True)+1e-9;org=np.repeat(p[:,None]+n[:,None]*.0025,len(DIR),1)
    h=sc.run(org.reshape(-1,3).astype(np.float32),d.reshape(-1,3).astype(np.float32),query='DISTANCE').reshape(len(p),-1)
    open_=np.clip(h/far,0,1)**.6;return (.22+.78*np.clip(open_.mean(1)*1.12,0,1)).reshape(P.shape[:2])
for o in objs:o['C']=shade(o['P'],o['N']) if o['k']=='panel' else np.ones(o['P'].shape[:2])
for o in objs:
    if o['n']=='backing':o['C'][:]=.4
cnt=collections.Counter()
for o in objs:cnt[o['k']+('*' if o['ops'] else '')]+=len(o['P'])
print('after removing hidden faces',dict(cnt),sum(cnt.values()))
# ------------------------------------------------ atlas
def grade(im):
    """Blue-grey primer -> dark warm grey with light wear; labels slightly warm; reds and greens calmed."""
    a=np.array(im.convert('RGBA')).astype(np.float32);r,g,b=a[...,0],a[...,1],a[...,2];mx=np.maximum(a[...,:3].max(2),1);mn=a[...,:3].min(2)
    w=np.clip(((b-r)/mx-.035)/.03,0,1)*(np.abs(r-g)/mx<.05);L=mx/201
    h,wd=L.shape;ns=cv2.resize(rng.normal(size=(h//24+2,wd//24+2)).astype(np.float32),(wd,h),interpolation=cv2.INTER_CUBIC)*.05+rng.normal(size=(h,wd)).astype(np.float32)*.022
    paint=np.stack([(L**1.05)*c*(1+ns) for c in(87,88,84)],2)
    sat=(mx-mn)/mx;neutral=(sat<.12)
    other=a[...,:3].copy();other[neutral]*=np.array([.92,.87,.77]);hot=sat>.45;grey=other.mean(2,keepdims=True)
    other=np.where(hot[...,None],(grey+(other-grey)*.72)*.78,other)
    grn=(g>1.35*np.maximum(r,b))&(g>90)&hot;a[...,:3]=paint*w[...,None]+other*(1-w[...,None]);return Image.fromarray(np.clip(a,0,255).astype(np.uint8)),grn
use={}
for o in objs:
    if o['k'] in('panel','lamp','mirror'):
        u=o['U'].reshape(-1,2);k=o['t'];b=use.setdefault(k,[1,1,0,0]);use[k]=[min(b[0],u[:,0].min()),min(b[1],u[:,1].min()),max(b[2],u[:,0].max()),max(b[3],u[:,1].max())]
SC={'cockpit_9-12_2.png':.45,'cockpit_9-12_3.png':.5,'cockpit_9-12_4.png':.7,'cockpit_9-12_5.png':.7,'MiG-29_1.png':.7,'IPV.png':.6,'ILS-31c.png':.5}
DULL={'ESEP.png':222,'ESEPs.png':222,'dac.png':256,'ISTR4-2_sup.png':256,'UV-30-3_sup.png':256,'UAP-7.png':200}
W,H=4096,4096
def attempt(q):
    pk=rectpack.newPacker(rotation=False);cr={}
    for k,b in use.items():
        w,h=Image.open(k).size;s=SC.get(os.path.basename(k),1)*q;x0,y0,x1,y1=[int(math.floor(b[0]*w)),int(math.floor(b[1]*h)),int(math.ceil(b[2]*w)),int(math.ceil(b[3]*h))]
        x1=max(x1,x0+1);y1=max(y1,y0+1);cr[k]=(x0,y0,x1,y1,max(2,round((x1-x0)*s)),max(2,round((y1-y0)*s)),w,h);pk.add_rect(cr[k][4]+8,cr[k][5]+8,k)
    pk.add_bin(W,H);pk.pack();return (cr,pk.rect_list()) if len(pk.rect_list())==len(use) else None
q=1.0
while not(res:=attempt(q)):q*=.97
cr,rects=res;assert all((r[3],r[4])==(cr[r[5]][4]+8,cr[r[5]][5]+8) for r in rects)
print('atlas',W,H,'textures',len(use),'panel scale',round(q,2))
atlas=np.zeros((H,W,4),np.uint8);atlas[...,:3]=60;atlas[...,3]=255;pos={}
for _,x,y,w,h,k in rects:
    x0,y0,x1,y1,tw,th,sw,sh=cr[k];im=Image.open(k).convert('RGBA')
    if os.path.basename(k)=='MiG-29_1.png':im=Image.open(scene.ROOT+'Models/Liveries/UaAF_[61]/MiG-29_UaAF61_1.png').convert('RGBA')
    im,g_=grade(im.crop((x0,y0,x1,y1)))
    z=np.array(im).astype(np.float32);mx=z[...,:3].max(2);sat=(mx-z[...,:3].min(2))/np.maximum(mx,1);bn=os.path.basename(k)
    if bn in DULL:                                                # panels painted white in the source: same dark grey as the rest
        z[(sat<.22)&(mx>95)&(mx<DULL[bn])]*=np.array([.42,.42,.41,1])
    if bn=='IP-52.png':z[(sat>.2)&(sat<.8)&(z[...,1]>90)&(z[...,1]>=z[...,2])]*=np.array([.3,.3,.3,1])
    im=Image.fromarray(np.clip(z,0,255).astype(np.uint8))
    if bn=='ILS-31c.png':z=np.array(im);z[g_,:3]=(24,62,34);im=Image.fromarray(z)
    if os.path.basename(k)=='cockpit_9-12_3.png':z=np.array(im);z[g_,:3]=(34,37,34);im=Image.fromarray(z)
    im=im.resize((tw,th),Image.LANCZOS)
    assert im.size==(tw,th);a=cv2.copyMakeBorder(np.array(im),4,4,4,4,cv2.BORDER_REPLICATE);atlas[y:y+h,x:x+w]=a[:h,:w];pos[k]=(x+4,y+4,tw,th)
for o in objs:
    if o['t'] in pos and o['k'] in('panel','lamp','mirror'):
        x0,y0,x1,y1,tw,th,sw,sh=cr[o['t']];x,y,_,_=pos[o['t']];u=o['U'];o['U']=np.stack([(x+(u[...,0]*sw-x0)/(x1-x0)*tw)/W,(y+(u[...,1]*sh-y0)/(y1-y0)*th)/H],2)
# ------------------------------------------------ joints, lamps, output to the mesh step
joints=[{'name':'static','ops':[]}];jid={json.dumps([]):0};lamps={}
raw=collections.defaultdict(lambda:dict(P=[],N=[],U=[],C=[],J=[]))
for o in objs:
    if o['k']=='lamp':
        jid_=len(joints);joints.append({'name':'lamp:'+o['n'],'ops':[]});lamps[o['n']]=jid_;j=jid_;joints[j]['ops']=o['ops']
    else:
        k=json.dumps(o['ops'])
        if k not in jid:jid[k]=len(joints);joints.append({'name':o['m']+':'+o['n'],'ops':o['ops']})
        j=jid[k]
    o['j']=j;R=raw[o['k']]
    for s in'PNUC':R[s].append(o[s].reshape(len(o['P'])*3,-1))
    R['J'].append(np.full(len(o['P'])*3,j))
out={k:{s:np.concatenate(v[s]).round(5).tolist() for s in v} for k,v in raw.items()}
json.dump(out,open(OUT+'/mesh.json','w'))
im=Image.fromarray(atlas);im.save(OUT+'/atlas.webp',quality=90,method=5,exact=True);im.save(OUT+'/atlas.png',compress_level=1)
# ------------------------------------------------ clickable controls
ctl={}
for m,bx,on,c,prop,val,step in picks:
    e=ctl.setdefault((m,prop),dict(id=prop,panel=m,kind=None,zones=[],parts=[]))
    z=dict(box=bx[0]) if bx else {}
    if c=='property-assign':z['set']=float(val) if val else 1
    elif c=='property-toggle':z['toggle']=True
    elif c=='property-adjust':z['step']=float(step or 0)
    e['zones'].append(z)
for (m,prop),e in ctl.items():
    e['parts']=sorted({o['j'] for o in objs if o['m']==m and any(q.get('ch')==prop for q in o['ops'])})
    pts=[o['V'] for o in objs if o['j'] in e['parts'] and o['m']==m]+[np.array(z['box']) for z in e['zones'] if 'box' in z]
    if pts:q_=np.concatenate(pts);e['box']=[q_.min(0).round(4).tolist(),q_.max(0).round(4).tolist()]
    st={z.get('set') for z in e['zones']};e['kind']='knob' if any('step' in z for z in e['zones']) else 'toggle' if any('toggle' in z for z in e['zones']) else 'switch' if len(st)>1 else 'button'
json.dump({'source':'FlightGear MiG-29 (9-12), GPL-3.0-or-later','eye':EYE.tolist(),'joints':joints,'lamps':lamps},open(OUT+'/rig.json','w'),separators=(',',':'))
json.dump(list(ctl.values()),open(OUT+'/controls.json','w'),indent=0)
print('joints',len(joints),'lamps',len(lamps),'controls',len(ctl))
for nm in('ILSGlass','UST.screen'):
    for o in objs:
        if o['n']==nm:print(nm,o['P'].reshape(-1,3).round(4).tolist()[:12])
print([(o['n'],o['P'].reshape(-1,3).min(0).round(3).tolist(),o['P'].reshape(-1,3).max(0).round(3).tolist()) for o in objs if o['m']=='UST'][:12])
os.remove(OUT+'/atlas.png')
