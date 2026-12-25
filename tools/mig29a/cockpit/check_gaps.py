import sys,json,struct,numpy as np
import embreex.rtcore_scene as rs;from embreex.mesh_construction import TriangleMesh
b=open(sys.argv[1],'rb').read();n=struct.unpack('<I',b[12:16])[0];g=json.loads(b[20:20+n]);o=28+n;P=[]
for pr in g['meshes'][0]['primitives']:
    if g['materials'][pr['material']]['name'] in('glass','hudglass','lamp','mirror','ext1','ext2'):continue
    A=g['accessors'][pr['attributes']['POSITION']];I=g['accessors'][pr['indices']];va,vi=g['bufferViews'][A['bufferView']],g['bufferViews'][I['bufferView']]
    p=np.frombuffer(b,np.float32,A['count']*3,o+va['byteOffset']).reshape(-1,3);P.append(p[np.frombuffer(b,np.uint16 if I['componentType']==5123 else np.uint32,I['count'],o+vi['byteOffset']).reshape(-1,3)])
s=rs.EmbreeScene();TriangleMesh(s,np.concatenate(P).astype(np.float32))
tot=0
for e in[(0,1.06,-3.32),(.12,1.1,-3.35),(-.12,1.02,-3.4),(0,1.1,-3.22)]:
    y,p=np.meshgrid(np.arange(-180,180,.4),np.arange(-89,-20,.4));Y,Q=np.radians(y),np.radians(p);d=np.stack([np.sin(Y)*np.cos(Q),np.sin(Q),-np.cos(Y)*np.cos(Q)],-1).reshape(-1,3).astype(np.float32)
    h=s.run(np.broadcast_to(np.array(e,np.float32),d.shape).copy(),d,query='DISTANCE').reshape(y.shape)>1e3
    # sill: a leak is an escape below which structure exists, i.e. with something hit above it in the same column
    up=np.flipud(np.maximum.accumulate(np.flipud(~h),0));L=h&up;tot+=L.sum();yy,pp=y[L],p[L]
    print(e,'escapes under structure',L.sum(),'of',L.size)
    if L.sum():
        H,ye,pe=np.histogram2d(yy,pp,bins=[36,15]);
        for i,j in sorted(zip(*np.where(H>3)),key=lambda t:-H[t])[:10]:print('   yaw %d pitch %d: %d'%(ye[i],pe[j],H[i,j]))
sys.exit(1 if tot>int(sys.argv[2] if len(sys.argv)>2 else 0) else 0)
