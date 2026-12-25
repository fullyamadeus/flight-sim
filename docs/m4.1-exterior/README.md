# M4.1 hand-over: MiG-29A exterior model

> Integrated on 2026-12-25. Assets, rig data and licence are now in `data/aircraft/mig29a-exterior/`, the schedules in
> `data/aircraft/mig29a-exterior.json`, the code in `src/render/exterior/` and the scripts in `tools/mig29a/`. Paths below are
> those of the hand-over folder. Deviations are logged in `docs/PLAN.md` (M4.1).

All design decisions are made. Integrate these files; do not redesign, replace or look for another model.
`preview.jpg` shows the expected result.

| File | What it is |
|---|---|
| `assets/mig29a.glb` | Airframe, seat and pilot. 29,217 triangles, 4 draw calls, 3 textures, 2.9 MB |
| `assets/mig29a-rig.json` | Axes, pivots and curves of 157 rigid joints |
| `assets/mig29a-shadow.png` | Ground shadow for Low (alpha, 20 x 20 m, nose at the top) |
| `src/mig29Rig.ts` | Poses the model from a state object |
| `src/mig29Fx.ts` | Afterburner, drag chute, ground shadow |
| `tools/` | Python scripts that built the assets. Not needed at run time |

Move them to where the repository keeps such files. Load the model with three's `GLTFLoader`.
Type-checked with the current three release; adapt imports if the project's version differs.

## Frame and dimensions

Model frame: x right, y up, z aft (nose = -z), metres. Convert to the simulation's body frame in ONE place.

| Item | Value (m) |
|---|---|
| Overall x / y / z | -5.729..5.729 / -2.055..2.635 / -8.919..8.457 |
| Span / length with probe | 11.46 / 17.38 |
| Nose tyre bottom, strut extended | (0, -2.055, -1.61) |
| Main tyre bottom, strut extended | (+-1.669, -2.024, 2.079) |
| Nozzle exits | (+-0.84, -0.40, 7.06) |

The model origin is NOT the centre of gravity. Place the model once with a constant offset so that its main tyre
contacts match the physics main gear contacts (strut extended) in z and y. Do not change the physics to suit the model.
If wheelbase or track differ from the physics, let the struts below absorb the height difference and log the numbers in PLAN.md.

## Channels (`rig.state`), then call `rig.update()` once per rendered frame

| Channel | Unit | Positive / meaning | Range |
|---|---|---|---|
| `stabL` `stabR` | deg | trailing edge down | simulation's limits |
| `aileronL` `aileronR` | deg | trailing edge down | +-20 |
| `rudder` | deg | trailing edge right | +-25 |
| `flap` | 0..1 | 1 = 25 deg down | |
| `slat` | 0..1 | 1 = leading edge 20 deg down | |
| `airbrake` | 0..1 | 1 = open | |
| `gearN` `gearL` `gearR` | 0..1 | 0 = up, 1 = down; doors included | |
| `steerDeg` | deg | nosewheel right | simulation's limits |
| `strutN` `strutL` `strutR` | m | compression | 0..0.30 / 0..0.25 |
| `spinN` `spinL` `spinR` | deg | rolling forwards; wrap at 360 | tyre radius 0.285 / 0.425 m |
| `canopy` | 0..1 | 1 = open | |
| `chuteDoor` | 0..1 | 0.2 or more = open | |
| `nozzleL` `nozzleR` | 0..1 | 0 = narrow, 1 = wide | |
| `inletL` `inletR` | 0..1.44 | 0 = intake open; 1.44 = intake doors shut, upper louvres open | |

Rules
- Signs: derive them from the simulation's own signs and prove them with the tests below. Do not guess.
- Struts: set each compression so the tyre bottom lies on the ground plane while the wheel is on the ground; ease to 0 in
  0.2 s in the air. Tyres never sink into or float above the runway by more than 2 cm.
- Slats have no simulation state: 0 below 8 deg angle of attack, 1 above 10 deg, moving in 1 s; always 1 with flaps down (ESTIMATED).
- Nozzles: engine off 1, idle 0.8, falling to 0 at MIL, then 0.6 to 1 across the afterburner range; 1 s lag (ESTIMATED).
- Intake doors: shut (1.44) on the ground with that engine running, open (0) above 200 km/h or with the engine off; 2 s travel (ESTIMATED).
- Gear, flap, airbrake, canopy, chute and steering: take the simulation's actual positions, never the lever positions.
- All values are interpolated between the fixed steps like the aircraft position.

## Effects

- `Afterburner`: add one per side to the model scene. `set(power, time, gain)`; power 0 below minimum afterburner, 0.4 at
  minimum, 1 at full. It fades over 0.3 s. Gain stays 1 until M4.5.
- `DragChute`: add to the model scene. `set(open, time)`; opens in 1 s when deployed, disappears when released.
- `makeGroundShadow`: a world object. Each frame: x and z of the aircraft, 3 cm above the ground, aircraft heading;
  opacity 0.5 on the ground falling to 0 at 60 m height; hidden above that.

## Rendering

- Shown in chase view only. In cockpit view hide the exterior, its effects and the pilot; the cockpit view stays as it is.
- Low: no shadow maps. Three's standard materials from the GLB are fine; if the frame time on Low rises by more than
  2 ms, swap them for Lambert with the same maps and vertex colours.
- The model needs ambient light: use the scene's existing hemisphere light. Do not add an environment map on Low.
- Texture anisotropy 4 on Low. Remove the old placeholder airframe.
- Preload at start-up, so switching view never stutters.

## Tests

1. Joint count in GLB and rig JSON match; bounding box equals the table above within 1 cm.
2. Pulling the stick back moves both stabilator trailing edges up; right roll moves the left aileron down and the right one up;
   right pedal moves both rudder trailing edges right and turns the nosewheel right.
3. Gear 0 puts every wheel above y = -0.5; gear 1 gives the contact points above.
4. Parked: every tyre bottom is within 2 cm of the ground. Rolling forwards at 10 m/s turns the main wheels 23.5 rad/s.
5. Each remaining channel follows its simulation state, including mid-travel.
6. Chase view adds at most 30k triangles and 10 draw calls.

## Source and licence

Converted from the FlightGear MiG-29 (9-12), https://github.com/alexeijd/MiG-29_9-12, commit 7aefb8c.
Authors: Sergey "Mercenary_Mercury" Salov; Enrique Laso Leon (external model); liveries by Oleg Ard; later updates in the
repository above. Licence: GNU GPL version 3 or later, see `LICENSE-GPL-3.0.txt`. Changed 2026-12-25: converted to glTF,
merged into one rigid-skinned mesh, grey and dark grey scheme repainted from the original base colours, shading template and
shared livery detail, right stabilator axis corrected, main strut compression added.
`mig29Rig.ts`, `mig29Fx.ts` and the tools are offered under the same licence.
Put these credits in the game's credits screen and keep the licence file in the repository.

ESTIMATED: tactical number 21 in red, dark grey patches instead of the original green, dark grey nose cone and black wheel hubs (user's choice), chute shape and size, and the schedules marked above.
To change the number: `python3 tools/build_mig29.py <checkout of the source repository> assets 45`.
