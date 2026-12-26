import sys,xml.etree.ElementTree as ET,math,collections,json
r=ET.parse(sys.argv[1]).getroot()
print(r.find('bounds').attrib)
N={n.get('id'):(float(n.get('lat')),float(n.get('lon'))) for n in r.iter('node')}
la0,lo0=54+15/60+51/3600,12+26/60+46/3600
def xy(p): return (round((p[1]-lo0)*111320*math.cos(math.radians(la0)),1),round((p[0]-la0)*111250,1))
c=collections.Counter()
W=[]
for w in r.iter('way'):
  t={k.get('k'):k.get('v') for k in w.findall('tag')}
  pts=[xy(N[n.get('ref')]) for n in w.findall('nd') if n.get('ref') in N]
  W.append((w.get('id'),t,pts))
  for k in t:
    if k in('aeroway','military','building','bunker_type','landuse','natural','highway','barrier','man_made','leisure','power') or 'aeroway' in k: c[k+'='+t[k]]+=1
json.dump(W,open('work/ways.json','w'))
print(c.most_common(80))
for i,t,p in W:
  if any('aeroway' in k or k in('military','bunker_type') for k in t) or t.get('building') in('hangar','bunker'): 
    xs=[q[0] for q in p];ys=[q[1] for q in p]
    print(i,t,len(p),(min(xs),min(ys),max(xs),max(ys)))
