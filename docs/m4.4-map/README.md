# M4.4 — Baltic map

Design is finished; this step is integration only. Expected look: `preview.jpg` (top row Low, bottom row High).
Where this document and the simulation disagree, the simulation wins; record it in PLAN.md.

## Contents and destination

| Here | Goes to | What |
|---|---|---|
| `assets/` | `data/maps/baltic/` | Heights, land cover, textures, buildings, towns, roads, airspace. 8.6 MB |
| `data/graphics-presets.json` | `data/` | The present file plus a `landscape` section and budget per preset |
| `code/Graphics.ts` | `src/` | The present file plus the types for `landscape` |
| `code/World.ts` | `src/render/` | The present file with map, sky and haze connected |
| `code/heightfield.ts`, `quadtree.ts`, `Terrain.ts` | `src/world/` | Replace the files of the same name |
| `code/mapfiles.ts`, `Atmosphere.ts`, `TerrainMaterial.ts`, `Landscape.ts`, `Scatter.ts`, `Roads.ts`, `Airspace.ts` | `src/world/` | New. `Atmosphere.ts` replaces `Sky.ts` |
| `tests/map.test.ts` | `tests/` | 8 tests on the real data |
| `tools/` | `tools/map/` | Scripts that made the assets |
| `CREDITS.md` | repository and credits screen | Required notices |

`World.ts`, `Graphics.ts` and the presets file were made from the versions the user sent on 2026-12-26. If yours changed
since, merge instead of overwriting. The code was type-checked, tested and drawn with three 0.188 together with the real
M4.3 airfield, but never inside the complete game. `World.ts` was only type-checked.

## Still to be connected

1. **Map file.** Rename `data/maps/placeholder.json` to `data/maps/baltic/map.json`, set `airfieldElevation` to 7 (reference
   point, mil-airfields.de). Keep the projection: lat 55, lon 13.3, 111,320 and 111,250 m per degree. All map data uses it.
2. **Loading order.** `await loadHeights(mapFile)` before the `Simulation` is created, in the game and in the benchmark;
   then `world.loadLandscape()` together with the other loading.
3. **`world.place(camera, time)`** has a second argument, seconds, for the waves. Use simulated time, so pause stops them.
4. **Tests.** Until heights are set the world is flat sea with the airfield. Load the real heights in a shared test setup, as
   `map.test.ts` does with `gunzipSync`.
5. **Airspace.** Create `AirspaceWatch` with `airspace.json`, `reset` at every start, `step` in the fixed step after the
   aircraft. Show its message, English and Russian, with the existing subtitle lines. It must not cover a crash message.
   It only informs: no mission failure, no enemy fighters.
6. **`.bin` files** are gzip data read by the game itself. The server must not add `Content-Encoding: gzip`.

## How it works

- **One surface for land and sea.** The material decides from the shore distance what is water. Never add a separate sea
  plane: at 70 km the depth buffer cannot separate two surfaces and they would flicker.
- **Heights** are a 117 m grid (300 × 300 km) and a 1.2 km surround (600 × 600 km). Physics and drawing use the same
  function on every preset. The sea is at exactly 0 m.
- **Airfield:** level ground at 7 m. The terrain passes 2.5 m below it and meets natural ground 130-400 m outside. The
  shore on its west side was moved outwards, because the real lagoon touches the level ground.
- **Sky, sun and haze** come from `Atmosphere`. Haze thins with height, and always hides the end of the terrain. M4.5
  changes the weather there and nowhere else.
- **Trees and houses** stand only near the camera; farther away the ground texture shows forest and town. They keep clear
  of the airfield and both approaches. Not solid: the aircraft passes through them.
- **More airfields later:** the land cover and `heightfield.ts` know one airfield now. Do not build more.

## Flight results

The field was at 120.25 m and is now at 7 m, so the air is slightly denser. Take-off, climb and landing figures shift a
little. Compare with the old ones and explain the differences. Do not change limits to make a test pass; if a cited limit is
missed, stop and report it. The scripted circuit and the benchmark route now cross water and forest: check that no point of
the benchmark route is less than 50 m above the ground.

## Measured here

Landscape alone, highest of 12 views (software renderer, so no fps):

| | Triangles | Draw calls | Budget |
|---|---|---|---|
| Low | 79k | 72 | 80k / 80 |
| Medium | 160k | 106 | 170k / 120 |
| High | 395k | 147 | 420k / 170 |

Processor time per frame while flying at 300 m/s, 200 m up: Low 0.07 ms on average and 7 ms at worst, High 0.22 and 11 ms.
Loading and unpacking: about 0.5 s.

**The graphics chip is the open question.** The ground now reads up to 11 textures per pixel where M4.3 read none. If Low
loses more than 3 ms per frame, try in this order and record the gain: `anisotropy` 1 for the ground, one copy of the
`fields` texture instead of two, no `tOuter` lookup inside the detailed map. Keep the look otherwise.

## Sources and guesses

- Heights, coast, forest, towns and grassland are real, but of 2011-2021, not 1989. Bridges and the artificial island of
  Peberholm (1995-2000) were removed.
- Roads are from a coarse world map: often some hundred metres off, and broken at lakes.
- Fields, house and tree positions, church places and all colours are ESTIMATED.
- Airspace: land plus 12 nautical miles for East Germany (US State Department, from 1985), Sweden (1979 announcement) and
  Poland (ESTIMATED); 3 for Denmark and West Germany. Distances are from a coarse coastline and the lines are ESTIMATED.
  The free gap between East German and Swedish airspace is 28.6 km.
- Haze and visibility (45 km) are ESTIMATED.

## Acceptance

- The user flies from Damgarten to Rügen and back by landmarks and accepts the look.
- Low: 30 fps target away from the airfield, at least 24 fps near it.
- No terrain through the airfield, no step at its edge, no flicker on coasts seen from high up.
- A flight into Swedish airspace gives one warning, and one message on leaving.
