"""Copernicus GLO-30 + ESA WorldCover -> height grids and land-cover grids, inner 300 km and outer 600 km.
World frame: x = (lon-13.3)*111320*cos55, z = -(lat-55)*111250. Rows run north to south, columns west to east."""
import numpy as np,rasterio,cv2,glob,math,os,gzip,json,sys
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from scipy import ndimage as nd
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',GDAL_HTTP_MULTIRANGE='YES')
RAW='raw/';OUT='out/'
KX=111320*math.cos(math.radians(55));KZ=111250
def bounds(half): return 13.3-half/KX,55-half/KZ,13.3+half/KX,55+half/KZ
def read(files,n,half,rs,dtype,fill):
    out=np.full((n,n),fill,dtype); t=from_bounds(*bounds(half),n,n)
    for f in files:
        try:
            with rasterio.open(f) as s, WarpedVRT(s,crs='EPSG:4326',transform=t,width=n,height=n,resampling=rs,nodata=None if dtype==np.uint8 else -9999) as v:
                b=s.bounds; w=bounds(half)
                c0=max(0,int((b.left-w[0])/(w[2]-w[0])*n)-1);c1=min(n,int((b.right-w[0])/(w[2]-w[0])*n)+2)
                r0=max(0,int((w[3]-b.top)/(w[3]-w[1])*n)-1);r1=min(n,int((w[3]-b.bottom)/(w[3]-w[1])*n)+2)
                if c1<=c0 or r1<=r0: continue
                a=v.read(1,window=((r0,r1),(c0,c1))); ok=(a!=fill)&(a>-1000); out[r0:r1,c0:c1][ok]=a[ok]
        except rasterio.errors.RasterioIOError as e: print('skip',f.split('/')[-1],str(e)[:60])
    return out
def blockmean(a,k): h,w=a.shape; return a.reshape(h//k,k,w//k,k).mean((1,3),dtype=np.float32)
def pack(a,name):
    """a: (planes,h,w) uint8/int16 -> each row as difference to the row above and the sample before, gzip"""
    a=a.astype(np.int32); d=a.copy(); d[:,1:,:]-=a[:,:-1,:]; e=d.copy(); e[:,:,1:]-=d[:,:,:-1]
    b=e.astype(np.int16) if name.startswith('height') else e.astype(np.uint8) if False else (e&255).astype(np.uint8)
    if name.startswith('height'): u=b.astype(np.uint16); b=np.concatenate([(u&255).astype(np.uint8).ravel(),(u>>8).astype(np.uint8).ravel()])
    z=gzip.compress(b.tobytes(),9,mtime=0); open(OUT+name+'.bin','wb').write(z); print(name,a.shape,round(len(z)/1e6,2),'MB')
def cover(cls,k,px,clean=True):
    """class raster -> water mask, SDF, forest, urban, grass at 1/k size; px: metres per class pixel"""
    wat=(cls==80)|(cls==0); 
    if clean:
        c=cv2.morphologyEx(wat.astype(np.uint8),cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(13,13)))>0
        wat|=c&(cls==50)                                   # bridges
    f=blockmean(wat,k//2) ; w=f>.5
    lab,n=nd.label(w); sz=np.bincount(lab.ravel()); small=sz*(px*k/2)**2<5e4; small[0]=False; w&=~small[lab]
    lab,n=nd.label(~w); sz=np.bincount(lab.ravel()); small=sz*(px*k/2)**2<2e4; small[0]=False; w|=small[lab]
    d=cv2.distanceTransform((~w).astype(np.uint8),cv2.DIST_L2,5)-cv2.distanceTransform(w.astype(np.uint8),cv2.DIST_L2,5)
    d=blockmean(d,2)*px*k/2
    fr=lambda *c: blockmean(np.isin(cls,c),k)
    return w,d,fr(10),fr(50),fr(30,20,90,100)
