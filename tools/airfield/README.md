Not needed to build the game. To remake the assets, run from a folder that holds this folder's scripts as `tools/`, and `work/`:

    pip install numpy shapely mapbox_earcut opencv-python-headless scipy pillow matplotlib bpy
    python3 tools/osm.py work/src/damgarten.osm; python3 tools/vehicles.py uaz ural mig; python3 tools/crew.py
    python3 tools/textures.py; python3 tools/airfield.py

Inputs: `work/src/` damgarten.osm, ural.glb, uaz.glb; `work/` mesh_airframe.ac and Mig-29.rgb (FGMEMBERS/MiG-29);
`work/mh/` base.obj, default.mhskel, default_weights.mhw, caucasian-male-young.target and
universal-male-young-averagemuscle-averageweight.target (makehumancommunity/makehuman, `makehuman/data`). Results appear in `work/out/`; the game reads them from `data/airfields/damgarten/`.
