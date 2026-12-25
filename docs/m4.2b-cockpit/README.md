# M4.2b hand-over: cockpit

The look, layout and lighting are finished. Integrate them as they are: do not redesign, look for other models or ask the
user to choose. `preview.jpg` shows the result by day and by night. Where this file and PLAN.md differ, this file is newer;
update PLAN.md (see "Plan" at the end).

| File | What it is |
|---|---|
| `assets/mig29a-cockpit.glb` | Cockpit, canopy frame, glass, HUD glass, lamps, nearby outer skin. 65,867 triangles, 7 meshes, one 4096 x 4096 texture, 5.5 MB |
| `assets/cockpit-rig.json` | 390 joints: needles, switches, levers, lamps |
| `assets/cockpit-controls.json` | 209 clickable controls: box, kind, and the value of each position |
| `src/cockpitRig.ts` | `set(channel, value)`, `lamp(name, on)`, `setStickVisible(on)`, `update()` |
| `tools/` | Python and Node scripts that built the assets, and `check_gaps.py` |

It replaces the old boxes, panels, canopy bars and painted atlas completely. **Systems, control ids, key bindings, tooltips
and the checklist stay as they are**: only what draws a control and where it sits changes.

## Causes of the reported faults

The old cockpit was made of separate boxes that did not meet, so the ground showed between them; the canopy bars ended in
mid-air; the right canopy rail passed through the warning panel and covered its lamps. The new shell is closed: of 156,000 rays
downwards from each of four head positions, at most 9 escape, all of them single rays at edges.

## Placement and drawing

- Same frame, origin and offset as the exterior model (x right, y up, z aft): one constant offset serves both.
- Eye at (0, 1.06, -3.32), head pitched 12 degrees down, field of view 58 degrees; keep the zoom. Head turn: 150 degrees left
  and right, 75 up, 70 down. Do not move the eye: the shell was closed for head positions within 13 cm sideways and 7 cm in height.
- Draw in the existing second pass after clearing depth, near plane 0.03 m. The exterior model stays hidden in this view.
- Materials `ext1` and `ext2` have no texture: give them the exterior's `fuselage` and `wings` textures. `lamp` is unlit.
- Light: hemisphere light and sun as in the outside scene, no shadow maps; the corner shading is baked into the vertex
  colours. If the whole frame gets more than 4 ms slower than with the old cockpit, switch `panel` to Lambert first, then
  halve the texture on Low.
- Anisotropy 8. Preload with the exterior model.

## Channels

`cockpitRig.channels` lists them all; an unknown one is ignored. Take simulation positions, not levers, where both exist.

| Instrument or part | Channel | Unit |
|---|---|---|
| Airspeed | `US-1600/airspeed-kmh` | km/h |
| Barometric altitude, setting drums | `UV-30-3/indicated-altitude-m`; `UV-30-3/setting-mmhg-1`, `-2`, `-3a` | m; digits of mmHg |
| Mach and true airspeed | `UMS/Mach`, `UMS/TAS-kmh` | |
| Angle of attack, load, highest load | `orientation/alpha-deg`, `accelerations/Nz`, `UAP/pilot-g-max` | deg, g |
| Attitude (KPP) | `KPP/pitch-indicated-deg`, `KPP/roll-indicated-deg` | deg |
| Heading, course, bearing (PNP) | `PNP-72-12/heading-indicated-deg`, `/course`, `/bearing-indicated-deg` | deg |
| Vertical speed, turn, ball | `SVS/vertical-speed-mps`, `turn-indicator/indicated-turn-rate`, `slip-skid-ball/indicated-slip-skid` | m/s |
| Radio altitude, its warning mark | `RV-21/indicated-altitude-m`, `RV-21/DAMarker` | m |
| Engine speed L, R | `engines/engine[0]/n2`, `engines/engine[1]/n2` | % |
| Gas temperature L, R | `engines/engine[0]/egt-degf`, `[1]` | **degrees Fahrenheit**: 1.8 x C + 32 |
| Fuel | `fuel-kg` | kg |
| Hydraulics main, booster | `hs/hs1-pressure`, `hs/hs2-pressure` | kgf/cm2 |
| Air main, emergency; brakes | `IKG/main`, `IKG/emergency`; `controls/gear/brake-left`, `-right` | see rig table; 0..1 |
| Voltage | `electrical/v27` | V (the dial reads V x 10) |
| Clock | `clock/indicated-sec` | s since midnight |
| Standby compass | `magnetic-compass/indicated-heading-deg` | deg |
| Stick, pedals | `controls/flight/elevator` (-1 = pulled), `/aileron` (1 = right), `/rudder` | -1..1 |
| Throttles | `controls/engines/engine[0]/throttle`, `[1]` | 0..1, afterburner included |
| Gear lever, canopy lever, canopy | `controls/gear/gear-down`, `fcs/canopy-cmd-norm`, `canopy` | 0..1 |

Signs above are the source's. Prove each with a test against the dial or the part's movement; if one is reversed, negate it in
the mapping, not in the rig.

## Controls

Give every control in the existing cockpit data file a `model` entry: `{ control: id in cockpit-controls.json, values: [value for
each position] }`. Then `rig.set(control, value)` moves the part. Match by function and Russian label:

| Existing control | Model control |
|---|---|
| Battery / ground power | `switches/Akkum-Bort-Aerodrom` |
| Generators, converter | `switches/generator-1`, `-2`, `switches/PTO` |
| Engine systems, fuel pump, anti-surge | `switches/engine_systems`, `switches/fuel_pump`, `switches/SPP` |
| Radio, on-board systems, gyros main and reserve | `switches/radio`, `/bortsyst`, `/KVosn`, `/KVzap` |
| Navigation, AFCS, IFF, recorder, weapons, fire control | `switches/navigation`, `/SAU`, `/SRO_SO`, `/regist`, `/weapon`, `/SUV` |
| Start mode, its guard, engine selection, GND START | `controls/engines/espz`, `/msb`, `/engine_start_select`, `/start` |
| Fuel shut-off L, R and guards | `controls/ese/left_perekr_kran`, `right_perekr_kran`, each with `_block` |
| Air start L, R | `controls/engines/start_in_air_left`, `_right`, with `_block` |
| Glass and pitot heat; cabin heat | `switches/glass-pito-heat`; the lever of panel `hcgp` |
| Navigation lights, lamp test | `controls/lighting/ano`, `controls/lighting/kontr_lamp` |
| Instrument, panel, warning-lamp brightness, flood lamps | `controls/lighting/instruments-norm`, `panel-norm`, `tablo-norm`, `floodlight-norm` |
| Voice warning test, repeat | `controls/RI/check`, `controls/RI/repeat` |
| Heading alignment, gyro correction | `controls/SN/smc`, `controls/SN/kurs_zadan` |
| AEKRAN call | `controls/Ekran/call` |
| AFCS: dampers, recovery, height hold, attitude hold, approach | `controls/PU-189/damp`, `uvod`, `stabvys`, `ap`, `povt_zahod` |
| AFCS off | `controls/SAU/vrSAU` (on the stick) |
| Flaps up, take-off, landing | panel `flaps29`: `controls/flight/flaps`, one zone each |
| Landing light | `controls/lighting/fary` |
| Gear, emergency gear | `controls/gear/gear-down`, `system.EGEfunc()` |
| Canopy, canopy pin | `fcs/canopy-cmd-norm`, `controls/Canopy/ASF` |
| Drag chute out, release | `fcs/parachute_reef-cmd-norm`: panels `RUFCcp2` and `ARU` |
| Rudder trim | `controls/flight/rudder-trim` |
| Oxygen, mixture, emergency oxygen | `controls/oxygensystem/on`, `mix-100p_O2`, `emerg_feed` |
| Radio channel, AM/FM, compass channel | `R-862/channel`, `controls/R-862/AM_FM`, `ARK-19/channel` |
| Nosewheel brake | `controls/gear/nwb` |
| Pressure setting | `altimeter/setting-inhg` (zones only; steps are yours) |
| Throttle, ejection handle | the throttles; the red handles of the seat, or omit |

- An existing control with no entry here goes to the model control with the nearest function. List those in PLAN.md. No working
  control may be left without a place, and no two may share one.
- Model controls without an existing control stay inert: tooltip from their label, "not used" in both languages, no highlight.
- Pointing: test the ray through the centre dot against the boxes, grown to at least 26 mm per side. Of the boxes hit, the
  one whose centre is nearest the ray wins; ignore boxes behind a nearer panel. The stick never blocks a click.
- Under the dot: four small corner brackets around the control, warm white, and the dot becomes a ring. The checklist's next
  control: the same brackets in amber, pulsing once per second. Inert controls get the tooltip only.
- Add one free key, "hide stick", for `setStickVisible`. Hidden stick still flies.
- Switch movement 0.08 s, levers 0.25 s. Clicks from M4.2 stay; pan from the control's position in the view.

## Lamps and displays

- `rig.lamp(name, on)`. Warning panel: names start with `Tablo-1.` and say what they mean (`FireLeft`, `OilRight`, `ReduceLeft`,
  `Fuel550`, `DamperOff`, `StartLeft`, `AugLeft`, `TrimStabil` and so on). `OtkazCOC` = SOS failure, `BGF` = both hydraulic
  systems, `ANS` = emergency pump. Also `Tablo-2.ZF` = close canopy, `Tablo-3.OV` = dangerous height, `Tablo-6.*` = navigation
  ready, transformer, intakes; `IP-52.*` = gear, flaps, slats, airbrake; `PU-189.Lamp1-6` = AFCS; `KSTs-2.S` = master caution.
- Lamps of the existing simulation without a counterpart: use the five blank ones, `Tablo-1.06`, `.07`, `.09`, `.10`, `.11`,
  and draw their Russian text on them in the existing atlas style. Lamp test lights all.
- HUD: draw the existing one on the glass, clipped to the quad (+-0.092, 1.134, -3.848) to (+-0.092, 0.946, -4.049).
- AEKRAN text: canvas on the quad x 0.2551 to 0.3043, y 0.625 to 0.661, z -3.9976 (left) to -3.989 (right), moved 1 mm towards the eye.
- Radar repeater, quad x 0.162 to 0.274, y 0.797 to 0.879, z -3.913 to -3.927: stays dark until M6.

## Night (used from M4.5, build the switch now)

Three warm spot lights without shadows, colour #ffb878, driven by `floodlight-norm` and the avionics bus: from (-0.37, 0.83, -3.15)
to (-0.30, 0.50, -3.70); from (0.37, 0.83, -3.15) to (0.30, 0.50, -3.60); from (0, 0.95, -3.45) to (0, 0.60, -4.00). Distance 1.6 m, angle
0.75 rad, penumbra 0.8, intensity 0.35 at full. Off means removed from the scene, so day costs nothing.

## Tests

1. GLB and rig match: 390 joints; every lamp and control part exists.
2. `python3 tools/check_gaps.py assets/mig29a-cockpit.glb 40` passes (needs numpy, embreex). If Python is not available, do the same with
   three's raycaster at 1 degree steps, and count only cockpit meshes as structure.
3. Every working control has its own model control, and its part moves for every position.
4. Each instrument shows the simulated value: compare the needle angle at three values.
5. The scripted cold start passes unchanged, and each of its controls can be selected by pointing at the middle of its box.
6. Fixed-camera pictures: ahead, down, left, right, up, behind left, behind right; none shows the outside below the sill.
7. Cockpit view adds at most 70k triangles and 15 draw calls. Record frame time and fps on the i3-N305 in the log.

## Known limits

- Number drums for distance, course digits, flare count and radio channel do not turn; they show 0.
- The mirrors are plain dark glass.
- Instrument glass was left out: it cost draw time and hid the dials.

## Plan

Change in PLAN.md: M4.2b as built from this folder; Low budget: cockpit view 70k triangles, 25 draw calls; exterior model in chase
view 30k; total on Low below 230k triangles (ESTIMATED; judge by frame time).

## Source and licence

FlightGear MiG-29 (9-12), https://github.com/alexeijd/MiG-29_9-12, commit 7aefb8c, S. Salov, E. Laso Leon and contributors, GPL-3.0 or
later (text included). Changed 2026-12-25: merged into one mesh and texture, hidden faces removed, simplified, gaps closed, repainted
dark grey, corner shading baked. The DCS World screenshots were used for mood only; nothing was copied from them.
