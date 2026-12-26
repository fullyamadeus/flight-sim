"""Ural, UAZ and parked MiG-29 -> LOD meshes (npz). Frame: x right, y up, z back (nose at -z), metres, wheels at y=0."""
import bpy,sys,numpy as np,re,math
from mathutils import Matrix
UP='work/src/'
OUT='work/out/'
def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def lin2(c): return np.where(c<=.0031308,c*12.92,1.055*np.power(np.maximum(c,1e-9),1/2.4)-.055)
def dump(ob,name,lod):
    me=ob.data; me.calc_loop_triangles()
    n=len(me.loop_triangles)
    L=np.array([t.loops for t in me.loop_triangles]).ravel()
    V=np.array([v.co for v in me.vertices]); LV=np.array([l.vertex_index for l in me.loops])
    P=V[LV[L]]; N=np.array([me.corner_normals[i].vector for i in L])
    uv=np.array([d.uv for d in me.uv_layers.active.data])[L] if me.uv_layers.active else np.zeros((len(L),2))
    if 'Col' in me.color_attributes: C=np.array([d.color for d in me.color_attributes['Col'].data])[L][:,:3]
    else: C=np.ones((len(L),3))
    np.savez(OUT+f'{name}_l{lod}.npz',P=P.astype('f4'),N=N.astype('f4'),UV=uv.astype('f4'),C=C.astype('f4'))
    print(name,lod,n,P.min(0).round(2),P.max(0).round(2))
def lods(ob,name,targets,angle=40):
    base=ob.data.copy()
    for i,t in enumerate(targets):
        ob.data=base.copy(); ob.data.calc_loop_triangles(); n=len(ob.data.loop_triangles)
        bpy.context.view_layer.objects.active=ob
        if n>t:
            m=ob.modifiers.new('d','DECIMATE'); m.ratio=t/n; m.use_collapse_triangulate=True
            bpy.ops.object.modifier_apply(modifier='d')
        bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
        dump(ob,name,i)
def join(obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active=obs[0]
    if len(obs)>1: bpy.ops.object.join()
    ob=bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    return ob
def weld(ob,d):
    import bmesh
    b=bmesh.new(); b.from_mesh(ob.data); bmesh.ops.remove_doubles(b,verts=b.verts,dist=d); b.to_mesh(ob.data); b.free()
def tris(o): o.data.calc_loop_triangles(); return len(o.data.loop_triangles)
def ypr(ob,flip,length):
    """Blender z-up, vehicle along y or x -> game frame, scaled to real length"""
    v=np.array([x.co for x in ob.data.vertices]); mn,mx=v.min(0),v.max(0); s=mx-mn
    M=Matrix.Translation((-(mn[0]+mx[0])/2,-(mn[1]+mx[1])/2,-mn[2])); 
    if s[0]>s[1]: M=Matrix.Rotation(math.pi/2,4,'Z')@M
    if flip: M=Matrix.Rotation(math.pi,4,'Z')@M
    k=length/max(s[0],s[1]) if length else 1
    # blender (x,y,z) -> game (x,z,-y): blender +y = forward = -z
    G=Matrix(((1,0,0,0),(0,0,1,0),(0,-1,0,0),(0,0,0,1)))
    ob.data.transform(G@Matrix.Scale(k,4)@M); return k,s
def paint(ob,fn=None):
    me=ob.data; col=me.color_attributes.new('Col','FLOAT_COLOR','CORNER')
    cs=[]
    for m in me.materials:
        c=(1,1,1)
        if m:
            b=[n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED']
            if b: c=tuple(b[0].inputs['Base Color'].default_value)[:3]
        cs.append((m.name if m else '',c))
    for p in me.polygons:
        nm,c=cs[p.material_index]
        if fn: c=fn(nm,c)
        for l in p.loop_indices: col.data[l].color=(*c,1)
def which(): return sys.argv[1:] or ['uaz','ural','mig']
if 'uaz' in which():
    clear(); bpy.ops.import_scene.gltf(filepath=UP+'uaz.glb')
    img=[i for i in bpy.data.images]; print([(i.name,tuple(i.size)) for i in img])
    obs=[o for o in bpy.data.objects if o.type=='MESH']
    body=[o for o in obs if 'glass' not in o.name.lower()]
    for i,im in enumerate(img): im.filepath_raw=OUT+f'uaz_img{i}.png'; im.file_format='PNG'; im.save()
    ob=join(body); weld(ob,1e-4); print(ypr(ob,'uazflip' in sys.argv,4.36)); lods(ob,'uaz',[8000,2600,700])

def box(name,x0,x1,y0,y1,z0,z1,col):
    """blender axes"""
    v=[(x,y,z) for x in(x0,x1) for y in(y0,y1) for z in(z0,z1)]
    f=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]
    me=bpy.data.meshes.new(name); me.from_pydata(v,[],f); me.uv_layers.new(name='UVMap')
    m=bpy.data.materials.new('c_'+name); m.use_nodes=True
    b=[n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED'][0]; b.inputs['Base Color'].default_value=(*col,1)
    me.materials.append(m); o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o); return o
def cyl(name,y0,y1,rx,rz,cz,col,n=20,cx=0):
    v=[(cx+rx*math.cos(a),y,cz+rz*math.sin(a)) for y in(y0,y1) for a in[2*math.pi*k/n for k in range(n)]]
    f=[(k,(k+1)%n,n+(k+1)%n,n+k) for k in range(n)]+[tuple(range(n))[::-1],tuple(range(n,2*n))]
    o=box(name,0,1,0,1,0,1,col); me=o.data; mat=me.materials[0]; me.clear_geometry(); me.from_pydata(v,[],f)
    if not me.uv_layers: me.uv_layers.new(name='UVMap')
    if not len(me.materials): me.materials.append(mat)
    return o
OLIVE=(.062,.085,.040)
if 'ural' in which():
  for kind in('cargo','fuel','apa'):
    clear(); bpy.ops.import_scene.gltf(filepath=UP+'ural.glb'); bpy.context.view_layer.update()
    obs=[]
    for o in [o for o in bpy.data.objects if o.type=='MESH']:
        if kind!='cargo' and o.name in('Object_72','Object_74','Object_5','Object_6','Object_7','Object_85','Object_87','Object_83'): bpy.data.objects.remove(o); continue
        obs.append(o)
    D=(.03,.03,.03)
    if kind=='fuel':
        obs+=[cyl('tank',-.15,3.05,1.2,.78,.95,OLIVE),box('frame',-1.0,1.0,-.2,3.1,.02,.25,D),box('cabinet',-1.15,1.15,3.05,3.7,.05,1.55,OLIVE),
              box('walk',-.35,.35,.1,2.9,1.70,1.76,D),cyl('hatch',1.2,1.8,.3,.16,1.80,OLIVE,10),box('hoseL',-1.24,-1.18,.3,2.7,.1,.3,(.02,.02,.02)),box('hoseR',1.18,1.24,.3,2.7,.1,.3,(.02,.02,.02)),
              box('stripe',-1.16,1.16,3.70,3.72,.9,1.1,(.5,.3,.02))]
    if kind=='apa':
        obs+=[box('body',-1.22,1.22,-.25,3.65,.1,1.55,OLIVE),box('roof',-1.12,1.12,-.1,3.5,1.55,1.68,OLIVE),
              box('ventL',-1.235,-1.22,.2,1.6,.7,1.35,D),box('ventR',1.22,1.235,.2,1.6,.7,1.35,D),box('panL',-1.24,-1.22,2.0,3.3,.4,1.35,(.09,.10,.075)),box('panR',1.22,1.24,2.0,3.3,.4,1.35,(.09,.10,.075)),
              box('armL',-1.38,-1.28,-.2,3.6,1.62,1.72,(.35,.27,.03)),box('armR',1.28,1.38,-.2,3.6,1.62,1.72,(.35,.27,.03)),box('reelL',-1.36,-1.22,1.65,1.95,.3,.9,D),box('reelR',1.22,1.36,1.65,1.95,.3,.9,D),
              cyl('exh',.4,.6,.08,.3,1.85,D,8,.6)]
    ob=join(obs); paint(ob,lambda n,c:(.058,.078,.038) if n.split('.0')[0]=='material' else ((.075,.085,.05) if n.startswith('.020') else c))
    weld(ob,1e-4); ypr(ob,True,0); lods(ob,'ural_'+kind,[8200,2600,700])
def acparse(f):
    from PIL import Image
    L=open(f,errors='ignore').read().split('\n'); i=0; objs=[]; mats=[]
    def rd(i,off,out):
        o=dict(name='',tex=None,loc=np.zeros(3),v=[],s=[]); rot=np.eye(3)
        while i<len(L):
            t=L[i].split()
            if not t: i+=1; continue
            k=t[0]
            if k=='name': o['name']=L[i].split('"')[1]
            elif k=='texture': o['tex']=L[i].split('"')[1]
            elif k=='rot': rot=np.array(list(map(float,t[1:10]))).reshape(3,3)
            elif k=='loc': o['loc']=np.array(list(map(float,t[1:4])))
            elif k=='data': i+=1
            elif k=='numvert':
                n=int(t[1]); o['v']=np.array([list(map(float,L[i+1+j].split()[:3])) for j in range(n)]).reshape(-1,3)@rot+off+o['loc']; i+=n
            elif k=='SURF':
                fl=int(t[1],16); m=int(L[i+1].split()[1]); n=int(L[i+2].split()[1]); r=[L[i+3+j].split() for j in range(n)]
                if fl&15==0 and n>2: o['s'].append((m,[int(q[0]) for q in r],[(float(q[1]),float(q[2])) for q in r]))
                i+=2+n
            elif k=='kids':
                out.append(o); n=int(t[1]); i+=1
                for _ in range(n): i=rd(i+1,off+o['loc'],out)
                return i
            i+=1
        return i
    while i<len(L):
        if L[i].startswith('MATERIAL'):
            t=L[i].split(); mats.append(tuple(float(x) for x in t[t.index('rgb')+1:t.index('rgb')+4]))
        if L[i].startswith('OBJECT'): i=rd(i+1,np.zeros(3),objs)
        else: i+=1
    return objs,mats
if 'mig' in which():
    clear(); objs,mats=acparse('work/mesh_airframe.ac')
    from PIL import Image
    TX=np.array(Image.open('work/Mig-29.rgb').convert('RGB')).astype(float)/255; tr={o['name']:o['tex'] for o in objs}
    skip=('Interior','ChuteCase','Combustion','Flameholder','GearWell','IntakeScreen','LouverDuct','IRglass','Louvers','LouverFrame','nosegeaerwell','WheelGuard','AirBrakeU_')
    obs=[]
    for o in objs:
        if not len(o['v']): continue
        v=o['v']; print(o['name'],len(o['s']),v.min(0).round(2),v.max(0).round(2))
        if o['name'].startswith(skip): continue
        me=bpy.data.meshes.new(o['name']); fs=[s for s in o['s'] if len(set(s[1]))==len(s[1])]
        me.from_pydata([tuple(p) for p in v],[],[s[1] for s in fs]); uv=me.uv_layers.new(name='UVMap'); col=me.color_attributes.new('Col','FLOAT_COLOR','CORNER')
        nm=o['name']; g=(.36,.385,.39)
        for p,s in zip(me.polygons,fs):
            c=np.array(g); m=p.center; 
            if 'wheel' in nm.lower(): c=np.array((.02,.02,.02))
            elif 'gear' in nm.lower() and 'door' not in nm.lower(): c=np.array((.28,.29,.29))
            elif nm in('Canopy','Windscreen'): c=np.array((.02,.03,.035))
            elif nm.startswith('Engine'): c=np.array((.07,.065,.06))
            elif tr[nm] :
                q=np.mean(s[2],0)%1; r,gg,b=TX[int((1-q[1])*(TX.shape[0]-1)),int(q[0]*(TX.shape[1]-1))]
                if gg>b+.01: c=np.array((.17,.185,.19))
                if m.x<1.9 and nm=='fuselage': c=np.array((.13,.14,.145))
            for l,q in zip(p.loop_indices,s[2]): uv.data[l].uv=q; col.data[l].color=(*c,1)
        x=bpy.data.objects.new(nm,me); bpy.context.collection.objects.link(x); obs.append(x)
    ob=join(obs); weld(ob,1e-3)
    v=np.array([p.co for p in ob.data.vertices]); print('all',v.min(0),v.max(0))
    if 'raw' not in sys.argv:
        # ac: x aft, y up, z left -> game x right, y up, z aft
        mn,mx=v.min(0),v.max(0)
        ob.data.transform(Matrix(((0,0,-1,0),(0,1,0,-mn[1]),(1,0,0,-(mn[0]+mx[0])/2),(0,0,0,1))))
        lods(ob,'mig',[8000,3000,1300,450],50)
