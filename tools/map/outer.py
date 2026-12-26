exec(open('tools/map/mapdata.py').read())
import concurrent.futures as cf
dem=[f'/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N{n:02d}_00_E{e:03d}_00_DEM/Copernicus_DSM_COG_10_N{n:02d}_00_E{e:03d}_00_DEM.tif' for n in range(52,58) for e in range(8,19)]
wc=[f'/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{n:02d}E{e:03d}_Map.tif' for n in(51,54,57) for e in(6,9,12,15,18)]
with cf.ThreadPoolExecutor(8) as ex:
    A=list(ex.map(lambda f:read([f],1024,300000,Resampling.average,np.float32,-9999),dem))
    B=list(ex.map(lambda f:read([f],4096,300000,Resampling.nearest,np.uint8,0),wc))
D=np.max(A,0); D[D<-500]=0; C=np.max(B,0); np.savez('work_outer.npz',D=D,C=C); print(D.max(),D.mean(),np.unique(C,return_counts=True))
