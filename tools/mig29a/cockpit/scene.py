import os,sys,math,xml.etree.ElementTree as E,numpy as np
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from ac import load,flat
ROOT=''                                  # set by build_cockpit.py
def R(axis,d):
    a=np.array(axis,float);a/=np.linalg.norm(a);t=math.radians(d);K=np.array([[0,-a[2],a[1]],[a[2],0,-a[0]],[-a[1],a[0],0]]);return np.eye(3)+math.sin(t)*K+(1-math.cos(t))*K@K
def off(o):
    M=np.eye(4)
    if o is None:return M
    g=lambda k:float(o.findtext(k) or 0)
    M[:3,:3]=R((0,0,1),g('heading-deg'))@R((1,0,0),g('roll-deg'))@R((0,1,0),g('pitch-deg'));M[:3,3]=[g('x-m'),g('y-m'),g('z-m')];return M
def walk(f,M,out,pre=''):
    r=E.parse(f).getroot();p=r.findtext('path')
    if p:
        ac=os.path.join(os.path.dirname(f),p.strip()) if not p.startswith('Aircraft') else ROOT+p.split('MiG-29_9-12/')[1]
        out.append((pre+os.path.basename(f)[:-4],ac,M@off(r.find('offsets')),r))
    for m in r.findall('model'):
        q=(m.findtext('path') or '').strip()
        q=ROOT+q.split('MiG-29_9-12/')[1] if q.startswith('Aircraft') else os.path.join(os.path.dirname(f),q)
        if not os.path.exists(q):print('missing',q);continue
        N=M@off(m.find('offsets'))
        if q.endswith('.xml'):walk(q,N,out,pre)
        else:out.append((os.path.basename(q)[:-3],q,N,None))
    return out
def cockpit():return walk(ROOT+'Models/Cockpit/Cockpit.xml',np.eye(4),[])
