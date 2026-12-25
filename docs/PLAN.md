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

## M2 — Playable flight ☐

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

## M3 — Cockpit and cold start ☐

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
- Better exterior aircraft model, sea, haze, sky, materials; shadows and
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

## Log

- 2026-12-25 — M1 built. 18 tests and the build pass. Dev machine, partial run,
  vsync-capped: 60 fps, ~80-90 draw calls, ~85-90k triangles, ~0.8 ms/frame
  median JS cost (4.5 ms worst).
- 2026-12-25 — M1 on the target laptop (i3-N305, 8 GB), reported by the user:
  60 fps, ~70 draw calls, ~80k triangles. 1 % low and worst frame not reported.
  60 fps may be the display cap, so true headroom is unknown.
- Known limits: placeholder terrain is blotchy and low-detail near the ground
  (~29 m vertex spacing). Replaced in M4.
