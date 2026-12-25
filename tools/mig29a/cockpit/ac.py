"""Reader for AC3D (.ac) files."""
def load(p):
    L=open(p,encoding='latin1').read().split('\n');i=[0];mats=[]
    def nx():
        s=L[i[0]];i[0]+=1;return s
    def obj(kind):
        o=dict(kind=kind,name='',loc=(0,0,0),rot=None,tex=None,v=[],s=[],k=[],crease=45)
        while True:
            t=nx().split(None,1)
            if not t: continue
            c=t[0];a=t[1].strip() if len(t)>1 else ''
            if c=='name':o['name']=a.strip('"')
            elif c=='loc':o['loc']=tuple(map(float,a.split()))
            elif c=='rot':o['rot']=tuple(map(float,a.split()))
            elif c=='texture':o['tex']=a.strip('"')
            elif c=='data':nx()
            elif c=='numvert':
                for _ in range(int(a)):o['v'].append(tuple(map(float,nx().split()[:3])))
            elif c=='SURF':
                fl=int(a,16);m=0
                while True:
                    q=nx().split()
                    if q[0]=='mat':m=int(q[1])
                    elif q[0]=='refs':
                        r=[]
                        for _ in range(int(q[1])):
                            z=nx().split();r.append((int(z[0]),float(z[1]),float(z[2])))
                        break
                o['s'].append((fl,m,r))
            elif c=='kids':
                for _ in range(int(a)):
                    k=nx().split();o['k'].append(obj(k[1]))
                return o
    nx();root=None
    while i[0]<len(L):
        t=L[i[0]]
        if t.startswith('MATERIAL'):mats.append(t);i[0]+=1
        elif t.startswith('OBJECT'):i[0]+=1;root=obj(t.split()[1]);break
        else:i[0]+=1
    return mats,root
def flat(o,off=(0,0,0),out=None,par=''):
    out=[] if out is None else out
    l=tuple(a+b for a,b in zip(off,o['loc']))
    if o['s']:out.append((o['name'],par,o['tex'],[tuple(a+b for a,b in zip(l,v)) for v in o['v']],o['s'],o['rot']))
    for k in o['k']:flat(k,l,out,par+'/'+o['name'])
    return out
