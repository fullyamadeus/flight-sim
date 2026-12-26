exec(open('tools/map/mapdata.py').read())
# ---- inner ----
N=16384; wc=read(sorted(glob.glob(RAW+'wc/*.tif')),N,150000,Resampling.nearest,np.uint8,0); px=300000/N
lon=lambda c:int((c-bounds(150000)[0])*KX/px); lat=lambda c:int((bounds(150000)[3]-c)*KZ/px)
wc[lat(55.615):lat(55.585),lon(12.725):lon(12.80)]=80     # Peberholm, built 1995-2000
w,d,fo,ur,gr=cover(wc,4,px); del wc
print('water',w.mean(),'forest',fo.mean(),'urban',ur.mean())
np.savez('work_inner.npz',w=w,d=d.astype('f4'),fo=fo,ur=ur,gr=gr)
M=2560; dem=read(sorted(glob.glob(RAW+'dem/*.tif')),M*4,150000,Resampling.bilinear,np.float32,-9999); dem[dem<-500]=0
np.save('work_dem.npy',dem)
