Not needed to build the game. Run from the repository's root, in this order: `build.py`, `outer.py`, `grids.py`, `vector.py`, `textures.py`.
Python packages: numpy scipy opencv-python-headless rasterio shapely. About 5 GB of memory.

Inputs, not in git: `raw/dem/N53E010.tif` to `N56E015.tif` (copernicus-dem-30m.s3.amazonaws.com), `raw/wc/N51E009.tif` to
`N54E015.tif` (esa-worldcover.s3.eu-central-1.amazonaws.com, v200, 2021), `raw/ne_10m_*.json` and `raw/ne_admin1.json`
(github.com/nvkelso/natural-earth-vector). `outer.py` reads the coarse surround from the network. Results appear in `out/`,
intermediate files in the root. The scripts ran as they are here except for the folder names.
