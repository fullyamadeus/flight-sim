# MiG-29A simulator — plan

## Scope

One MiG-29A, one map, finished properly. In priority order:

1. **Playable:** the player flies the aircraft, from cold and dark to shutdown.
2. **Realistic procedures and flight behaviour,** performed from the cockpit.
3. **Russian ground control (GC)** by voice, with Russian and English subtitles.
4. **Weather and time of day** that change how the mission is flown, above all night and rain.
5. **Good, sober graphics:** 30+ fps on the target laptop, better on stronger PCs.

More aircraft, maps and missions are **future work** (see the end). Do not build
them, or a framework for them, now. Just keep aircraft, map, mission and voice
data in data files, separate from engine code.

**Setting:** Soviet 773rd Fighter Aviation Regiment, Damgarten, East Germany,
southern Baltic, 1989-90. The mission itself is fictional.

Legend: ☐ not started · ◐ in progress · ☑ done

One milestone at a time. Each ends with passing tests, a play check by the user
on the target laptop, and a commit.

---

## Performance budget

Target laptop: Intel Core i3-N305, integrated graphics, 8 GB DDR4.

| Preset | For | Resolution | Triangles | Draw calls | Goal |
|---|---|---|---|---|---|
| Low | Target laptop | 1280 × 720 | < 150k | < 150 | 30+ fps in the worst case |
| Medium | Newer laptops | up to 1080p | < 300k | < 250 | 60 fps |
| High | Internet café PC | 1080p+ | < 1M | < 500 | 60 fps |

Medium and High are ESTIMATED until measured on real hardware. An Ultra preset
can follow if High leaves headroom.

Allocation on Low:

| Part | Triangles | Draw calls |
|---|---|---|
| Terrain, sea, airfield | 80k | 80 |
| Cockpit | 35k | 30 |
| Other aircraft, missiles, effects | 20k | 20 |
| Reserve | 15k | 20 |

M1 already uses about 80k triangles, so terrain and airfield must not grow on Low.

**Worst case to test from M4 onward:** cockpit view, night, rain, low over the
airfield. Transparent rain and cloud cost fill rate, which triangle counts do
not show, so judge by frame time.

---

## M1 — Performance test ☑

Vite, TypeScript and Three.js skeleton, 120 Hz fixed-step loop, floating origin,
300 × 300 km quadtree terrain, performance counter, scripted benchmark flight.

Result on the target laptop: 60 fps, about 70 draw calls, about 80k triangles.

The aircraft follows a scripted path, so there is no player control yet. That is
by design and is what M2 adds. Keep the benchmark as a separate menu entry.

## M2 — Playable flight ☑ 

Goal: the player takes off, flies a circuit and lands using the keyboard.

Controls
- The game opens in free flight, on the runway, engines running.
- Keyboard, optional mouse-as-stick, and gamepad/joystick (Gamepad API).
- Keyboard input ramps the stick smoothly and recentres it. This shapes input
  only and never changes the physics.
- Pitch trim, pause, instant reset, and a controls screen.
- No Ctrl-key bindings: Ctrl+W closes the browser tab.
- Start options: runway or airborne. Cold start is added in M3.

Flight model
- 6-DOF rigid body in the fixed step, quaternions, SI units, ISA atmosphere.
- Coefficient tables against Mach and angle of attack: lift, drag, side force,
  moments, control surfaces, flaps, airbrake, gear.
- Two RD-33 engines: thrust against Mach and altitude, spool-up, afterburner.
- Fuel burn and mass change; angle-of-attack and G limiting.
- Ground handling: struts, nosewheel steering, wheel brakes, drag chute, crash
  detection.

Views and display
- Simple cockpit view (placeholder frame and HUD) and external chase view.
- Temporary HUD: speed (km/h), Mach, altitude (m), vertical speed, heading,
  angle of attack, G, throttle, gear, flaps, fuel.

Acceptance
- A new player can take off, turn, climb, descend and land from the controls
  screen alone.
- Hands off and trimmed, the aircraft neither diverges nor oscillates.
- Automated tests against cited data: take-off roll, stall speed, climb rate,
  maximum level speed, sustained turn rate. Every number cited or ESTIMATED.
- Reference check from the DCS manual (secondary source): rotate at 125-135 kt
  (232-250 km/h), lift off at 140-150 kt (259-278 km/h).
- Still 30+ fps on the target laptop.

Status (2026-12-25): built and tested. The user moved on to M3 without a
recorded play check on the target laptop; that check is folded into M3's.
80 automated tests passed at the end of M2. Results against the reference figures
(model value → reference, source):

| Check | Model | Reference |
|---|---|---|
| Rotate / lift-off, MIL, normal take-off mass | 125 kt / 149 kt at 9° pitch | 125-135 kt / 140-150 kt at 8-10° (DCS) |
| Ground roll MIL / AB | ~510 m / ~290 m | 450-800 / 250-450 m (ESTIMATED) |
| Climb-out at 270 kt, 985-1480 ft/min | ~82-85 % RPM | 83-85 % (DCS) |
| Max climb rate, sea level | 329 m/s | 330 m/s (WP; AW 65,000 ft/min) |
| Max level speed, 11 km | Mach 2.32, 2,466 km/h | Mach 2.3, 2,445 km/h (AW) |
| Max level speed, sea level | 1,472 km/h | ≥ 1,200 (AW); ≤ 1,550 (ESTIMATED) |
| Sustained turn, sea level, full AB | 21.8 °/s | 17-22 °/s (ESTIMATED) |
| Stall, clean, 1 g, at AOA limit | 233 km/h | 210-260 km/h (ESTIMATED) |
| Touchdown in the keyboard circuit | 147 kt, 12° AOA, 2.0 m/s sink | ~140 kt (+5-10 heavy), ≤ 13° AOA (DCS) |
| Landing roll with chute and brakes | ~740 m | none |
| Hands-off, trimmed, subsonic | holds height ±60 m/min; upsets decay | neither diverges nor oscillates |

## M3 — Cockpit and cold start ☑

Goal: from a dark cockpit to airborne, using cockpit controls.

- 3D cockpit within the Low allocation, with legible working gauges.
- Around 40 working controls; the rest are modelled but inert.
- Russian cockpit labels, with English and Russian tooltips on hover.
- Mouse look and zoom, clickable switches, key bindings for common controls.
- Systems as tested state machines: ground power, battery, generators, GTDE-117
  starter, engines, hydraulics, fuel, canopy, lights, warnings.
- Full sequence: ground power, pre-start checks, engine start, post-start
  checks, taxi, take-off, landing, shutdown.
- Mistakes have consequences: a wrong order gives a failed start or a warning,
  not a scripted refusal.
- Kneeboard checklist in both languages, with optional highlighting of the next
  control. Quick start for players who want to skip it.
- Verify the voice-warning system fitted to this variant before modelling it.

Acceptance
- A scripted test runs the full start and both engines reach stable idle with no
  warnings; further tests cover wrong orders.
- The user completes a cold start, take-off and landing without leaving the
  cockpit view.

Status (2026-12-25): built and tested; awaiting the user's cold start, take-off
and landing in the browser and a frame-rate check on the target laptop.
126 automated tests and the build pass.

What was built
- Systems (`src/sim/sys/`), each a state machine with unit tests: switches with
  guards and interlocks, electrical (battery, ground power, generators,
  converter), hydraulics (main pump on the left engine, booster on the right,
  accumulators), pneumatic brakes, GTDE-117 starter (lighting → crank right →
  crank left → run-down; cold crank), RD-33 start and run-down (light-off, EGT,
  hot, wet and hung starts, over-temperature damage), gyros and navigation
  alignment, AFCS with BIT, canopy, TLP lamps with master caution, AEKRAN,
  voice warnings, ground crew (power, chocks).
- Cockpit (`data/aircraft/mig29a-cockpit.json`, `src/render/cockpit/`):
  8 panels, 65 controls (51 working, 14 modelled but inert), 16 gauges, 42
  lamps incl. a 24-lamp TLP, AEKRAN display, ADI, HSI. Built procedurally from
  the data with one painted texture atlas; Russian labels, RU/EN tooltips.
  About 15 draw calls and a few thousand triangles; whole frame in the cold
  cockpit 88 calls, ~89k triangles.
- Mouse: left click next position or press, right click previous, right drag
  look, wheel knobs or zoom. Keys: arrows look, Z zoom, Y centre, End idle
  latch, O canopy, L lights, K kneeboard, \ ground crew, I info overlay.
- HUD: shown only with the avionics bus powered, clipped to the combiner glass.
- Kneeboard: 65 steps in 7 phases (`data/procedures/mig29a-checklist.json`),
  Russian and English, next control highlighted, skip, phase tabs.
- Starts: cold and dark (default), quick start on the apron (engines running,
  chocks in), runway, airborne.

Results of the scripted cold start (same controls as the player, test
`tests/sim/coldstart.test.ts`): ground power to both engines at idle in 152 s
of simulated time, everything through chocks out in 203 s. GND START to right
engine light-off 13 s, right idle 32 s, left idle 46 s. Peak start EGT 620 °C
(yellow mark 750). Idle 70 % RPM, 426 °C, hydraulics 210 kgf/cm², 28.5 V.
No red lamps, AEKRAN queue empty.

Wrong orders tested: no ENGINE CONTROL power, no fuel pump, weak battery (and
a battery-only start with a full one), throttle left at STOP, throttle open
(hot start), wet engine with and without a cold crank, anti-surge off (hung
start, damage; an abort saves it), AEKRAN not self-tested, AFCS on before the
hydraulics, stick moved during the BIT, heading not aligned, battery run flat,
taxiing with ground power connected, chocks at MIL, gear lever on the ground,
canopy unlocked at speed, shutdown, idle latch above idle.

Voice warnings: no primary source on the voice-warning unit of the 9-12
(searches found nothing citable). The DCS manual describes a voice warning
system with TEST and REPEAT buttons, powered with the battery. Modelled from
that secondary source as subtitles (Russian and English) with a tone; recorded
voice comes with the sound work. The Russian phrases are our own wording.

Known limits of M3
- Start timings, battery, EGT and hydraulic dynamics are ESTIMATED (no
  source reachable); the DCS manual gives only the order and a few limits.
- Shutdown order has no source (the DCS manual gives none): ESTIMATED.
- Russian labels and texts are not checked by a Russian speaker.
- Panel layout is simplified and ESTIMATED, not a measured copy of the 9-12
  cockpit; the geometry is plain boxes with a painted atlas.
- Oxygen quantity, radios, weapons, IFF and lighting panels are inert.
- Frame rate checked only in a software renderer here; must be checked on the
  target laptop.

## M4 — Baltic map, weather and graphics ☐

Goal: a real place that looks good, in any weather, on any preset.

Map
- True scale 300 × 300 km, centred near 55.0° N, 13.3° E. Covers Damgarten,
  Rügen, Bornholm, southern Sweden and eastern Denmark.
- Free elevation data (Copernicus GLO-30 or SRTM), converted offline to tiles.
- Damgarten in detail: runway 07/25, about 2,600 m (verify), taxiways, shelters,
  tower, lighting. Everywhere else stays simple.
- Navigation beacons needed for take-off and landing procedures.

Weather and time
- Presets: clear, scattered cloud, overcast, rain, storm. Any time of day.
- Wind, gusts, turbulence, cloud layers, visibility, lightning in storms.
- Rain on the canopy, wet runway with longer braking distance.
- Night: runway, city and aircraft lights as cheap emissive sprites; cockpit
  lighting; landing light.

Graphics and sound
- Low, Medium and High presets with automatic first-run detection.
- Better exterior aircraft model based off of the MiG 29A, sea, haze, sky, materials; shadows and
  reflections on Medium and above.
- Muted, desaturated look. Never cartoonish.
- Engine, afterburner, wind, rain, gear and switch sounds.

Release
- First public build on GitHub Pages, for testing at the internet café.
- Warn the player if the browser is not using hardware acceleration.
- Export and import of settings and progress, since café PCs may wipe data.

Acceptance
- The worst-case scene holds 30+ fps on Low on the target laptop.
- The user has run High on a café PC and recorded the result in the log.

## M5 — Ground control ☐

Goal: a controller who guides the player from start-up to landing.

- Two roles: tower (start, taxi, take-off, landing) and intercept controller
  (heading, altitude, speed, target range and bearing).
- Calls are generated from the real positions of player and target. The
  controller corrects deviations, repeats on request and notices silence.
- Player replies through a short radio menu, voiced in Russian.
- Metric units, as in Soviet service: km, m, km/h.
- One phrase file holds the Russian text, English text and audio reference.
  Audio and both subtitles always come from the same entry.
- Subtitles: Russian, English, both or off.
- Audio is generated offline by a free Russian text-to-speech tool (for example
  Piper; check each voice's licence), joined from phrases and numbers, then
  given radio filtering, noise and clicks. No live service is needed.
- Priority queue so urgent calls interrupt and nothing overlaps.

Sample phrases (draft; to be checked by a Russian speaker)

| Russian | English |
|---|---|
| 521-й, запуск разрешаю. | 521, cleared to start. |
| 521-й, взлёт разрешаю. | 521, cleared for take-off. |
| 521-й, курс 040, высота 5000. | 521, heading 040, altitude 5,000. |
| Цель прямо, удаление 30. | Target ahead, range 30. |
| Цель на запросы не отвечает. | Target is not responding to calls. |
| Цель уничтожить. Пуск разрешаю. | Destroy the target. Cleared to launch. |

Acceptance
- The player can fly a full practice intercept of an unarmed target in cloud by
  following GC alone, then be guided home to land.
- Tests confirm that vectors lead to the target from varied start positions.

## M6 — Sensors, missiles and the night intercept ☐

Goal: the main mission, start to finish.

Sensors and weapons
- N019 radar (search, lock, limits), IRST, helmet sight, HUD symbology, SPO-15
  warning receiver. Simplified, but with realistic limits.
- Cloud and rain degrade the IRST and infrared seekers.
- R-27R (radar-guided), R-73 and R-60M (infrared), and the cannon. Launch zones,
  seeker limits, flares and chaff. Performance figures cited or ESTIMATED.

Mission: night, rain, one intruder
1. Alert in a dark cockpit. GC reports an unidentified aircraft in the airspace.
2. Cold start, taxi and take-off in rain, cleared by GC.
3. GC vectors the player through cloud towards the target.
4. The player finds it on radar, closes in and reports.
5. The target ignores calls. GC orders it destroyed and clears the launch.
6. Missile engagement. The target may manoeuvre and use countermeasures.
7. GC confirms the result and guides the player home to land.

- Firing without clearance fails the mission.
- The start position, route and behaviour of the target vary on each attempt.
- Debrief: procedure errors, time to intercept, weapon use, landing.

Acceptance
- Playable from cold start to shutdown without leaving the cockpit view.
- 30+ fps on Low throughout, including the missile launch.

## M7 — Release polish ☐

- Main menu, settings, bindings, and training for cold start, take-off and
  landing, and intercept.
- Visual, sound and flight-feel fixes from play notes.
- Loading time and download size kept small for café use.
- Benchmark on every preset; credits, sources and controls documented.

---

## Future — not now

Start only after M7, one at a time, each with its own plan.

- **Missions:** armed intruders, an intruder that complies and is escorted,
  pairs, patrol. The cheapest additions.
- **Maps:** a second region through the same elevation-data pipeline.
- **Aircraft:** each needs its own flight data, cockpit, systems and procedures,
  so treat each as a project the size of M2 and M3 combined.

---

## Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-25 | Three.js + Vite + TypeScript, no physics engine library | Matches CLAUDE.md; a custom flight model is needed anyway. |
| 2026-12-25 | World frame: metres, x = east, y = up, z = south; map spans ±150 km, origin at map centre | Keeps rendering and physics in one frame; SI units. |
| 2026-12-25 | Fixed step 1/120 s, at most 10 steps per frame, render interpolates states | Stable integration independent of frame rate; spiral-of-death guard. |
| 2026-12-25 | Floating origin re-centres when the camera is > 2 km from the render origin | Float32 precision at 150 km is ~1 cm; at 2 km it is ~0.1 mm. |
| 2026-12-25 | Terrain: quadtree LOD, 16 × 16-cell chunks with skirts, one shared Lambert material, no shadows | Keeps draw calls and triangles under budget. Applies to Low; M4 may add more on higher presets. |
| 2026-12-25 | Fixed 1280 × 720 internal resolution, pixel ratio 1, no MSAA | Comparable benchmarks. Applies to Low and the benchmark; other presets differ from M4. |
| 2026-12-25 | DCS manual PDF kept out of git | Third-party document: secondary reference, not redistributable. |
| 2026-12-25 | Soviet unit at Damgarten, 1989-90 | Makes the Russian GC, aircraft, base and airspace consistent. |
| 2026-12-25 | Player control comes before the cockpit | The game must be playable as early as possible. |
| 2026-12-25 | GC is its own milestone, before weapons | It is a main priority and can be tested without combat. |
| 2026-12-25 | Pre-generated voice audio | Works on any PC, costs nothing to run, no dependence on installed voices. |
| 2026-12-25 | Metric units in the cockpit and on the radio | Soviet service practice; SI stays the internal standard. |
| 2026-12-25 | More aircraft, maps and missions deferred until after M7 | One finished aircraft and map matter more. |
| 2026-12-25 | Data files hold every number as {v, src}; a test rejects values without a known source, ESTIMATED or DERIVED | Enforces the sourcing rule mechanically. |
| 2026-12-25 | Sources: Wikipedia spec box (citing RAC MiG, Gordon 2006), Aerospaceweb, DCS manual for procedures | The only figures that could be read and quoted directly. Aerodynamic coefficients: no source found, all ESTIMATED and tuned to the cited points. |
| 2026-12-25 | Operating mass = AW normal take-off weight 15,240 kg − WP internal fuel 3,500 kg | Starting full of fuel then gives the published normal take-off weight. |
| 2026-12-25 | Direct stick-to-stabilator control with q- and Mach-scheduled gearing, dampers and a soft AOA/g limiter | The 9-12 has mechanical controls with an ARU gearing unit and dampers, not fly-by-wire. The limiter is a gameplay stand-in, to be checked against the real system in M3. |
| 2026-12-25 | Pitch trim offsets the stabilator; trim rate scales with the gearing | A fixed stabilator gives natural speed stability hands-off; full-rate trim at high q was too sensitive. |
| 2026-12-25 | Keyboard stick ramps to full in 0.5 s (pitch) and recentres at 4/s | Smooth keyboard control without touching the physics. |
| 2026-12-25 | Throttle: R stops at MIL; a fresh press selects afterburner; F stops at minimum AB, a fresh press cancels it | Separate afterburner step with keys only. Joystick throttle: top 15 % of travel is AB. |
| 2026-12-25 | Flaps on one key cycle up → take-off → landing → up | Only V was assigned; retracting after take-off takes two presses. |
| 2026-12-25 | CG 2.1 m above the runway, tail clearance ~13.6° | The DCS take-off attitude (8-10°) and maximum touchdown AOA (13°) must clear the nozzles. ESTIMATED. |
| 2026-12-25 | Cockpit frame drawn in a second pass after clearing depth; runway uses polygon offset | Keeps the world near plane at 1 m without z-fighting or clipping the frame. |
| 2026-12-25 | Gamepad axes from non-standard devices are used only after they move | Avoids an absent rudder or a centred throttle axis taking over. |
| 2026-12-25 | The end-to-end test flies the circuit by pressing keys through Keyboard → PilotInput | Tests exactly the path the player uses. |
| 2026-12-25 | Procedures follow the DCS MiG-29A manual (secondary source), page and item cited per step | No primary 9-12 flight manual available; the DCS one is detailed and consistent. |
| 2026-12-25 | The checklist is data: each step has the control to highlight, the actions the test performs and the conditions that mark it done | One file drives the kneeboard, the highlight and the acceptance test. |
| 2026-12-25 | The scripted start works the same Switches, keys and crew menu as the player | The test proves the player's path, not a shortcut. |
| 2026-12-25 | Mistakes are modelled physically (no fuel, no ignition, wet engine, hung start), never refused by script | CLAUDE.md and the M3 goal: consequences, not refusals. |
| 2026-12-25 | Voice warnings as subtitles with a tone until recorded audio exists; failure phrases inhibited on the ground until an engine lights (ESTIMATED) | No source for the real unit's inhibit logic; a cold cockpit would otherwise call out every off system. |
| 2026-12-25 | Cockpit built procedurally from a data file, one canvas atlas, instanced needles and switches | Stays inside the Low budget (~15 draw calls) and keeps layout in data. |
| 2026-12-25 | Default start is cold and dark; the menu also offers a quick start on the apron with the engines running | M3 goal; players who want to skip the procedure can. |
| 2026-12-25 | Engines default to running in code; a cold start calls setColdAndDark() | Keeps the M2 flight tests valid without changes. |
| 2026-12-25 | Cockpit field of view 58° vertical (~90° across), zoom 28°, head pitched 9° down | Shows the HUD, the instrument panel and the horizon together. |

## Log

- 2026-12-25 — M1 built. 18 tests and the build pass. Dev machine, partial run,
  vsync-capped: 60 fps, ~80-90 draw calls, ~85-90k triangles, ~0.8 ms/frame
  median JS cost (4.5 ms worst).
- 2026-12-25 — M1 on the target laptop (i3-N305, 8 GB), reported by the user:
  60 fps, ~70 draw calls, ~80k triangles. 1 % low and worst frame not reported.
  60 fps may be the display cap, so true headroom is unknown.
- Known limits: placeholder terrain is blotchy and low-detail near the ground
  (~29 m vertex spacing). Replaced in M4.
- 2026-12-25 — M2 built in four commits: controls, cameras and HUD; flight
  model and engines; ground handling and crash detection; reference tests.
  80 tests and the build pass. A scripted pilot flew take-off, left-hand
  circuit and landing through the keyboard path: lift-off 149 kt, touchdown
  147 kt at 12° AOA and 2.0 m/s sink, 320 m past the threshold, stop after
  ~740 m. Dev machine, flight mode: 60 fps (vsync), 78-83 draw calls, 84-89k
  triangles. Not yet checked on the target laptop.
- Fixed while testing: tail clearance was ~8° (nozzle strike on a normal
  rotation), raised to ~13.6°; nose strut bottomed under braking, stiffened;
  high-speed nosewheel steering rolled the aircraft 10°, reduced to ±4°;
  brakes crept at MIL, friction slip region narrowed; trim reported success
  in the thrust gap between MIL and minimum afterburner, now flagged.
- Known limits of M2:
  - Transonic (about Mach 0.95-1.1): hands off, trimmed flight is speed
    unstable (Mach tuck). No Mach trim modelled; source needed.
  - Afterburner take-off lifts off at up to ~159 kt with the same rotation;
    the DCS 140-150 kt figure belongs to the MIL procedure.
  - No wind, turbulence or engine failures; no departure or spin modelling
    beyond the AOA limiter; no slat schedule (folded into the lift table).
  - Placeholder airframe and cockpit frame; gear legs do not compress visibly.
  - Gamepad and joystick mapping fixed (no rebinding until M7); untested on
    real devices here.
- 2026-12-25 — M3 built: systems, cockpit, kneeboard, ground crew, voice
  subtitles, cold start. 126 tests and the build pass. Checked in Chrome and a
  headless browser: clicking switches, tooltips, kneeboard, crew menu and the
  powered HUD work. Fixed while testing: chocks held only the main wheels;
  the quick start began without chocks; a flat battery still read 21 V; the
  inlet check let the crew refuse the chocks while RPM was still above idle;
  starter voltage sag was too high for any battery start; the glare shield hid
  the top of the instrument panel.
