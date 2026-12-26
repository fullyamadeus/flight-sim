# M4.3 — Damgarten airfield and graphics presets

> Integrated. The supplied files are now at the destinations below; deviations are in the M4.3 section of `docs/PLAN.md`.

Design is finished; this step is integration only. Expected look: `preview.jpg` (top row Low, bottom row High).
Where this document and the simulation disagree, the simulation wins; record it in PLAN.md.

## Contents and destination

| Here | Goes to | What |
|---|---|---|
| `assets/` | `data/airfields/damgarten/` | Model (4.1 MB), textures, tree list. 5.1 MB in total |
| `data/airfield.json` | `data/airfields/damgarten/` | Layout: runway, starts, objects, colliders, lights, beacons, taxi route |
| `data/graphics-presets.json` | `data/` | Low, Medium, High |
| `code/Airfield.ts` | `src/render/airfield/` | Loads and draws the airfield |
| `code/SunShadow.ts` | `src/render/` | Shadow map for Medium and High |
| `code/AirfieldCollision.ts` + test | `src/sim/`, `tests/` | Solid objects, no rendering |
| `code/Graphics.ts` + test | `src/`, `tests/` | Reads, stores and returns the preset |
| `tools/` | `tools/airfield/` | Scripts that made the assets |
| `CREDITS.md` | repository and credits screen | Licences |

Adapt import paths to the project. The code passed the strict TypeScript compiler and 7 tests against three 0.188;
if the project uses an older version, fix the code, do not upgrade three for it.

## Frame and placement

- Airfield frame: x east, y up, z south, metres, no rotation. Origin: aerodrome reference point,
  54°15'51" N, 12°26'46" E, elevation 7 m. The whole surface is flat at y = 0.
- World position, map centre 55.0° N, 13.3° E: x = (lon − 13.3) · 111,320 · cos 55°, z = −(lat − 55.0) · 111,250.
  That is about x −54.5 km, z +81.8 km. DERIVED; M4.4 must use the same projection. Do not rescale the airfield.
- The group follows the floating origin like other scenery. Pass the camera to `update()` in the airfield frame.
- Headings are true degrees, 0 = north (−z), clockwise; models have the nose at −z.
- The old runway, painted stand and flags are removed. Runway 07/25 and all starts come from `airfield.json`:
  `starts.stand` (cold start and quick start), `starts.runway07`, `starts.runway25`. The start point is the CG projected
  on the ground. "Taxi back to the stand" uses the same point.
- The flight tests must not depend on the airfield's place. If a test assumes the old runway heading or position,
  transform it by the runway's frame; do not change expected flight results.

## Terrain around it (until M4.4)

- Ground height for the physics is the pad surface inside `pad`, terrain outside.
- Sink the terrain to 2.5 m below the pad inside `pad` and 100 m beyond, then blend to the natural height over 500 m.
  The pad's own grass skirt runs from its edge down to −3 m over 40 m and hides the step.
- Coarse terrain levels have wide cells: check from 5 and 20 km that no terrain shows through the pad.
- There is no lagoon beside the airfield yet; it comes with M4.4.
- The ground is one layer without overlaps (paint, runway, taxiway, road, grass share their edges), so it needs no
  polygon offset and does not flicker. Keep it that way: never lay another surface on top.

## Ground crew and equipment

`update(camera, state)` takes the state from the existing crew simulation. No animation; people are fixed poses.

| State | Source | Effect |
|---|---|---|
| `chocksIn` | M3 chocks | Chocks at the wheels and a man kneeling beside them; when out, he stands clear |
| `groundPower` | M3 ground power | Cable from the power truck to the aircraft |
| `ladder` | chocks in, both engines stopped, canopy open | Boarding ladder |

`AircraftPoints` holds the positions on the aircraft. Take the main wheels from the physics contact points. Set the ladder
(left cockpit edge) and power socket against the exterior model. Values used for the preview, ESTIMATED: wheels
(±1.55, 0.62), ladder (−1.05, −4.4), socket (−1.1, 0.95, −1.2).

These objects appear only at the stand. All stay 2 m or more clear of the taxi route; the tests check it.

## Collisions

- `AirfieldCollision.hit(points)` in the fixed step, with the aircraft's nose, tail, wing tips, fin tips and belly in the
  airfield frame. A hit is a crash through the existing crash path, with the object named in the message.
- Skip the test above 25 m or outside the pad. People, benches, chocks, ladder, fence and trees are not solid.
- Open shelters are hollow: walls, back and roof are separate boxes, so the player can taxi in.

## Presets

One setting, `low`, `medium` or `high`, in the menu; stored in the browser. A change saves and reloads the page, because
antialiasing cannot be changed while running. Default Low. Automatic detection comes in M4.5.

- **Low is today's picture**: 1280 × 720, no antialiasing, no shadows. It must not lose frames except for the airfield.
- **Medium**: up to 1920 × 1080, one shadow map around the aircraft, details, more trees.
- **High**: window size, antialiasing, larger shadow map, close trees with more volume, most detailed models.
- `width: 0` means window size. Keep the aspect ratio and the pixel ratio at 1.
- Shadows: airfield, player's exterior model, chute. The Low ground shadow is switched off where the shadow map is on.
  Not in the cockpit pass and not on terrain. Focus on the aircraft, or on the camera when parked in the cockpit.
- The preset is read by rendering only. A test must show that a scripted flight gives identical results on all three.
- The scripted benchmark always runs on Low unless asked otherwise, so old results stay comparable.

**Rule for all later work:** every new model, texture, effect or map feature declares what it does on Low, Medium and
High in `graphics-presets.json`, has a cheaper version for Low, and is measured on all three. Write this into CLAUDE.md.

Measured here, airfield only, including its shadow pass, highest of 9 views (software renderer, so no fps):

| | Triangles | Draw calls | Budget |
|---|---|---|---|
| Low | 46,036 | 30 | 50k / 40 |
| Medium | 115,304 | 55 | 120k / 65 |
| High | 208,356 | 66 | 250k / 100 |

## Lights and beacons (data only for now)

`lights` lists runway edge, threshold, taxiway, approach and flood light positions; fixtures are modelled, unlit until M4.5.
`beacons` has positions and frequencies; use them only if the existing navigation can take them without new systems.

## Sources and guesses

- OpenStreetMap: runway line, taxiways, aprons, 18 shelters, roads, building outlines. This is today's map. Newer buildings
  may be included and demolished ones are missing.
- mil-airfields.de: 07/25, length 2,600 m, width 50 m, beacon frequencies, reference point, elevation.
- The map shows 2,490 m of runway; the missing 110 m were added at the eastern end (ESTIMATED).
- ESTIMATED: taxiway width 14 m, shelter shape and size (all 28 × 23 m), which shelters are open, tower position and form,
  fuel store, radar, flood lights, fence, markings, building heights and materials, tree positions, places of all vehicles.
- The Ural is a later variant (4320-31); the power truck and tanker bodies are our own simplified ones, not a measured APA-5D.

## Acceptance

- The user starts at the stand, taxis to runway 07, flies a circuit, taxis back and accepts the look.
- At least 24 fps on Low on the target laptop, low over the airfield and at the stand.
- Taxiing into a shelter wall or a truck is a crash; taxiing beside them is not.
- Switching between the three presets works and survives a reload.
