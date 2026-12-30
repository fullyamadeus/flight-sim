# MiG-29A simulator — plan

## Scope

One MiG-29A, one map, finished properly. In priority order:

1. **Playable:** the player flies the aircraft, from cold and dark to shutdown.
2. **Realistic procedures and flight behaviour,** performed from the cockpit.
3. **A convincing aircraft and place:** MiG-29A model, aircraft sound, a realistic
   Damgarten, the Baltic map. Sober graphics, 30 fps target on the target laptop.
4. **Russian ground control (GC)** by voice, with Russian and English subtitles.
5. **Extras:** weather and time of day. Night and rain are needed before the M6
   mission. (Graphics presets were moved forward to M4.3.)

More aircraft, maps and missions are **future work** (see the end). Do not build
them, or a framework for them, now. Just keep aircraft, map, mission and voice
data in data files, separate from engine code.

**Setting:** Soviet 773rd Fighter Aviation Regiment, Damgarten, East Germany,
southern Baltic, 1989-90. The mission itself is fictional.

Legend: ☐ not started · ◐ in progress · ☑ done

**Progress on 2026-12-30**

| Milestone | State |
|---|---|
| M1 Performance test, M2 Playable flight, M3 Cockpit and cold start | Done |
| M4.0 Fixes, M4.1 Exterior model, M4.2 Sound | Done |
| M4.2b Cockpit revamp | Done; accepted by the user |
| M4.3 Damgarten airfield and graphics presets | Done; accepted by the user |
| M4.4 Baltic map | Done; accepted by the user |
| M4.4b Main menu | Done; accepted by the user |
| M4.5a Time of day and lights | Done; accepted by the user |
| M4.5b Weather | Done; accepted by the user. M4.5 and M4 are complete |
| M5 Ground control | Done; accepted by the user |
| M6 Night intercept | Planned in five steps, M6.1-M6.5; M6.1 and M6.2 done and accepted; M6.3 (a to f) done and accepted; M6.4 (a to c) done, accepted by the user and merged; M6.5 is next |
| M7 | Not started |

One milestone at a time. Each ends with passing tests, a play check by the user
on the target laptop, and a commit.

---

## Performance budget

Target laptop: Intel Core i3-N305, integrated graphics, 8 GB DDR4.

| Preset | For | Resolution | Triangles | Draw calls | Goal |
|---|---|---|---|---|---|
| Low | Target laptop | 1280 × 720 | < 230k | < 180 | 30 fps target; 24+ fps accepted near the airfield |
| Medium | Newer laptops | up to 1080p | < 300k | < 250 | 60 fps |
| High | Internet café PC | 1080p+ | < 1M | < 500 | 60 fps |

Medium and High are ESTIMATED until measured on real hardware. An Ultra preset
follows later: the user may soon play on a stronger PC. Not now.

**Rule for all work from M4.3 on:** every new model, texture, effect, map feature
or update has its own quality on Low, Medium and High.
- Its values stand in `data/graphics-presets.json`, not in the code.
- It has a cheaper version for Low, with fewer triangles, or is left out there.
- It is measured on all three presets, and the numbers go into the log.
- Presets change drawing only: never physics, collisions, layout, systems or sound.
- Models made before M4.3 (exterior, cockpit) stay the same on every preset until
  a better version for High is worth it.

Allocation on Low:

| Part | Triangles | Draw calls |
|---|---|---|
| Terrain, sea, trees and houses of the map | 80k | 80 |
| Airfield | 50k | 40 |
| Cockpit (the player's exterior model in chase view: 30k) | 70k | 25 |
| Other aircraft, missiles, effects | 20k | 20 |
| Reserve | 10k | 15 |

M1 already uses about 80k triangles, so terrain must not grow on Low. The
airfield has its own share: the user accepts lower fps for a realistic airfield.
The 24 fps floor and the new limits are ESTIMATED until measured.

**Worst case to test:** cockpit view, low over the airfield; from M4.5 also at
night in rain. Transparent rain and cloud cost fill rate, which triangle counts
do not show, so judge by frame time.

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

Status (2026-12-25): built, tested and played by the user, who reports gameplay
and performance are good (no fps figures recorded). Two fixes follow in M4.0.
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
  (M4.0 replaces the mouse controls.)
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
voice comes with the voice audio in M5. The Russian phrases are our own wording.

Known limits of M3
- Start timings, battery, EGT and hydraulic dynamics are ESTIMATED (no
  source reachable); the DCS manual gives only the order and a few limits.
- Shutdown order has no source (the DCS manual gives none): ESTIMATED.
- Russian labels and texts are not checked by a Russian speaker.
- Panel layout is simplified and ESTIMATED, not a measured copy of the 9-12
  cockpit; the geometry is plain boxes with a painted atlas.
- Oxygen quantity, radios, weapons, IFF and lighting panels are inert.
- Frame rate measured only in a software renderer here; the user reports good
  performance, but fps on the target laptop is still to be recorded.

## M4 — Aircraft, sound, airfield and map ☑

Goal: the MiG-29A looks and sounds right, at a realistic Damgarten, on a real
Baltic map.

Nine steps in priority order. Each is its own prompt, and ends with passing
tests, a play check by the user, fps on the target laptop in the log, and a
commit. All existing flight and cold-start tests must keep passing.

### M4.0 — Two fixes ☑

Mouse look
- Moving the mouse looks around the cockpit, with no button held (Pointer Lock).
- The wheel always zooms, smoothly, between a wide and a close view.
- A small dot at the screen centre is the pointer: tooltips and clicks act on
  the control under it. Left click next or press, right click previous. Knobs
  use the same clicks and repeat while held, since the wheel is now zoom only.
- Right-drag look is removed. Arrow keys stay as an unadvertised alternative.
- One free key releases the cursor for the kneeboard and menus. Esc also
  releases it (browser rule); a click in the view captures it again.
- With mouse-as-stick on, the mouse flies and a held key gives mouse look.
- Mouse sensitivity setting. Update the controls screen and tooltips.

Touchdown message
- Shown only if ground speed is above 150 km/h and the aircraft was airborne
  for at least 1 s before contact (both ESTIMATED). Disappears after 4 s.
- Once per landing: bounces do not repeat it. Cleared on reset.

Acceptance
- Tests: no message from a taxi turn at 30 km/h or from wheel skips on the
  take-off roll; one message on a normal landing, gone after 4 s.
- The user completes a cold start using only mouse movement, clicks and wheel.

Status (2026-12-25): built and tested; awaiting the user's cold start in the
browser. 139 automated tests and the build pass.

- Cause of the false touchdown message: in a tight turn the inner main wheel
  lifts off, and any main wheel meeting the ground again was counted as a
  touchdown, at any speed and with the other wheels still down. The message then
  stayed for as long as the aircraft kept rolling. The new taxi test reproduces
  it on the old code. A landing is now counted in the ground model by the rules
  above; a new one needs a climb above 15 m first (ESTIMATED), so bounces longer
  than 1 s do not repeat it. The kneeboard's touchdown step uses the same count.
- Mouse keys: U or a middle click releases the cursor, hold T to look around
  with mouse-as-stick on. While the cursor is free, a bar offers the checklist,
  ground crew and menu, so these can be reached without the keyboard.
- Mouse-as-stick moves a virtual stick (small ring), since a captured mouse has
  no position. It centres when the cursor is released.
- Held knobs repeat from 10 up to 60 steps/s; Shift gives ×10.
- Two cold-start steps still need a key, as in M3, or the kneeboard's Skip: the
  brake check (Space) and the inlet check at 80-90 % RPM (R / F).
- Open: full pedal held above about 25 km/h tips the aircraft onto a wingtip.
  Found while tracing the message; not changed here.

### M4.1 — MiG-29A exterior model ☑

Design is finished; this step is integration only. The specification is
`docs/m4.1-exterior/README.md`, with the expected look in `preview.jpg` beside it.

- Model: FlightGear MiG-29 (9-12) by Sergey Salov and Enrique Laso Leon, GPL-3.0
  or later, converted to glTF: 29,217 triangles, 4 draw calls, 2.9 MB. Light
  grey with dark grey patches and nose cone, black wheel hubs (user's choice),
  panel lines, red stars and a red number 21 (ESTIMATED).
- Rig code and data supplied: gear and doors, steering, strut compression, wheel
  spin, flaps, slats, ailerons, stabilators, rudders, airbrake, canopy, nozzle
  petals, intake doors and louvres, chute door.
- Effects supplied: afterburner, drag chute, ground shadow for Low.
- Wheels must meet the ground where the physics says they do; the physics does
  not change to suit the model.
- Same model on every preset for now.
- Credits and the licence file go into the repository and the credits screen.

Acceptance
- The user accepts the look from chase view, parked and in flight.
- Tests: every moving part follows its simulation state; dimensions match.

Status (2026-12-25): built and tested; awaiting the user's acceptance of the
look. 165 automated tests and the build pass.

- Files: assets, rig data and licence in `data/aircraft/mig29a-exterior/`,
  schedules and offsets in `data/aircraft/mig29a-exterior.json`, rig and effects
  in `src/render/exterior/`, build scripts in `tools/mig29a/`. The placeholder
  airframe is gone; the benchmark flies the new model, gear up.
- `src/sim/Exterior.ts` derives every channel in the fixed step from the
  simulation's actual positions and is interpolated with the pose. It only
  reads; flight results are unchanged.
- Placement: model origin at (0, -0.076, -1.479) m from the CG, so the main
  contacts match in y and z. Model against physics: track 3.34 / 3.10 m,
  wheelbase 3.69 / 3.70 m, nose tyre 3.1 cm lower. The struts absorb this.
- Tyres measured on the posed model through a whole circuit: at most 1 mm into
  and 5 mm above the runway.
- Cost with both flames, chute and shadow shown: 29,795 triangles, 9 draw calls.
- Frame time on an i3-N305, 720p, runway chase view, render plus GPU wait,
  median: 5.9 ms without the aircraft, 7.2 ms with it (+1.3 ms). Lambert
  materials gave 7.3 ms, so the GLB's standard materials stay.

Where the README and the simulation disagreed (simulation followed)
- Ailerons: README ±20°, simulation up to ±25°; the simulation's angle is shown.
- Struts: README up to 0.25 m (main), physics stroke 0.35 m. The strut follows
  the physics, since a tyre in the runway looks worse; 0.18 m in a normal landing.
- Chute: README opens in 1 s, the simulation inflates in 1.5 s; its inflation is
  shown.
- Intake doors shut from 35 % RPM (`rampsCloseRpm_pct`, DCS), not from light-off.
  Between lift-off and 200 km/h they stay as they are: the README leaves it open.
- The simulation has no differential stabilator, so both sides move together.
- The canopy disappears once the simulation says it has separated.
- Shadow centred on the model origin, not the CG, as its texture is.
- Flames: 2 length segments instead of 8, same shape. As supplied, both flames
  took the total to 31.2k triangles, over the README's own 30k limit.
- Wheels run down in the air with a 4 s time constant (ESTIMATED).

Known limits of M4.1
- The supplied flame fades when seen along its axis, so the chase camera, which
  sits directly behind, shows only a faint glow in the nozzles. From the side it
  matches the preview. Changing it is a design decision; not done.
- The physics tail-strike point (7.4 m behind the CG) lies about 1.8 m behind the
  model's nozzles, and the stabilator points about 0.8 m behind its tips. They
  date from the placeholder; the physics was not to change here.

### M4.2 — Aircraft sound ☑

Design is finished; this step is integration only. The specification is
`docs/m4.2-sound/README.md`.

- 45 sounds (1.75 MB): RD-33 recordings from the FlightGear MiG-29; afterburner,
  starter, gear, canopy, touchdown and breathing from the FlightGear F-16; wind,
  clicks and thumps synthesised. Credits and licences included.
- Mixer supplied: aircraft state to volume, pitch and filter, driven by the
  simulation, never by scripts or timers. Left and right engines separate.
- Starter, light-off, idle to MIL, afterburner, run-down; airflow, buffet, gear,
  airbrake, canopy, wheel roll, brakes, touchdown, chute, hydraulics, avionics.
- A click for every switch, button, knob, guard and lever.
- Cockpit and outside mixes; opening the canopy lets outside sound in.
- Volume settings for master, engines, cockpit and warnings. Pause mutes sound.
- Sound starts after the first click (browser rule).
- No voices here: GC and the voice warnings get theirs in M5. Weapon sounds: M6.

Acceptance
- The user completes a cold start and circuit and accepts the sound.
- Tests: each sound follows its state. No measurable fps loss.

Status (2026-12-25): built, tested and accepted by the user, who reports it fully
functional. 189 automated tests and the build pass.

- Files: sounds, loop points and licences in `data/aircraft/mig29a-sound/`, mixer
  and player in `src/audio/` (as supplied), build script in `tools/mig29a/`.
- `src/sim/Sound.ts` fills the sound state in the fixed step, like `Exterior.ts`;
  it only reads, and flight results are unchanged. One-off sounds are found per
  fixed step, the mix is updated per frame with the interpolated state.
- `src/audio/GameAudio.ts` holds the one audio context, loading, settings, pause
  and the knob limit. The game starts without sound if there is no audio device,
  the files are missing or decoding takes over 8 s (all three tried).
- Clicks: each control has a `click` kind in the cockpit data; `Switches` reports
  every accepted move by the pilot. An ALL ON frame is one click.
- Settings in the menu: volume, engines, cockpit, warnings, pilot breathing.
- Warning tone through the warnings bus, peak raised from 0.12 to 0.4. Measured at
  full afterburner in its third-octave band: 14-19 dB above the rest in flight and
  on the runway, 12 dB with the canopy open.
- Cost on an i3-N305 (the target laptop's processor), 720p, headless Chromium:
  0.2 ms per frame in the cockpit, 0.3 ms in the chase view, 60 fps throughout.

Where the README and the simulation disagreed (simulation followed)
- Hydraulic pressure: the accumulators hold 90 kgf/cm² in a cold aircraft, which
  as pressure / 210 would hum although no pump runs. The sound counts from the
  accumulator charge up to 210, using the higher of the two systems.
- GTDE-117: the simulation has states, no speed. The speed runs up in the
  spin-up time and down in the run-down time of its data; 0.3 in APU COLD CRANK
  (ESTIMATED).
- Gear: one position for all three legs, so they unlock and lock together: 3
  unlocks and 3 locks per movement, 6 and 6 in a circuit.
- Canopy position runs the other way (0 = open) and is inverted.
- Brake is the brake pressure, not the lever.
- M is mouse-as-stick, not free, so there is no mute key; the volume slider mutes.
- The airbrake switch is not in the cockpit yet; its key clicks as a toggle.

Known limits of M4.2
- Levels were set by measurement; the user accepts the sound by ear.
- Flap, chute and gear keys also click in the chase view.

### M4.2b — Cockpit revamp ☑

Numbered 2b so that M4.3 to M4.5 keep their names. Design is finished; this step
is integration only. The specification is `docs/m4.2b-cockpit/README.md`. The
hand-over folder was split up: model, rig and click areas are in
`data/aircraft/mig29a-cockpit/`, the scripts in `tools/mig29a/cockpit/`.

Faults reported by the user (2026-12-25), and their causes in the old cockpit
- Lamps of the warning panel (табло) covered: the canopy rail ran through it.
- Canopy broken when looking up: its bars ended in mid-air.
- Ground visible below and beside the pilot: loose boxes that did not meet.
Each gets a test or a fixed-camera picture.

What replaces it
- The FlightGear 9-12 cockpit, same source, frame and licence as the exterior:
  closed shell, canopy frame, glass, mirrors, all instruments, panels, seat,
  stick, throttles, pedals. Repainted dark grey, with shading in the corners.
- 65,867 triangles in 7 meshes, one texture, 5.5 MB. More than the old 30k limit,
  because knobs and labels need it; the budget above is changed.
- 390 moving joints, 144 lamps, 209 click areas. The existing controls are mapped
  onto them; systems, control ids, key bindings and the checklist stay as they are.
- The control under the centre dot gets corner brackets and the dot becomes a
  ring; the checklist's next control gets the same brackets in amber.
- A key hides the stick, which covers part of the panel. M is taken.
- The airbrake switch, missing in the old cockpit (M4.2), is on the right
  throttle: channel `controls/flight/speedbrake`. It follows the airbrake key; it
  has no click area, so add one around the part.
- M4.2 clicks keep working: every control keeps its `click` kind.
- Warm flood lamps for the night, built now and used from M4.5.

Acceptance
- Looking in every direction, zoomed in and out, on the ground and in the air:
  nothing pokes through, flickers or shows the outside where structure should be.
- The scripted cold start still passes; the user completes one with mouse only.
- The user accepts the look.

As built
- `data/aircraft/mig29a-cockpit.json` keeps every control id, position, click kind
  and text; the old panel layout is replaced by a `model` entry per control.
- Unused controls of the model (148) show a name and "not used". The names were
  written for this step from the panel texts and the source's ids, so check them.
- 13 lamps without a counterpart are rows on the five blank lamps. Failure flags,
  AEKRAN text and these rows are drawn on small quads in two draw calls.
- J hides the stick. The flood lamps got a knob (`floodLights`), because no existing
  control drove them. The airbrake key and its switch are one control.
- Rig channel `o/snv` moved the cabin heat lever together with unrelated parts; the
  code gives the lever its own channel. The rig file is unchanged.
- ESTIMATED: throttle lever angles, ball gain, brake gauge scale, panel glow.

Doubtful matches, for the user to judge
- ALL ON bars (`elecAll`, `sysAll`): the painted frames round the switches.
- `chute`: two buttons, release and jettison; both do the one existing command.
- `ejectArm`: the red-brown loops at the front of the seat.
- `clockButton`: the right crown of the clock. `compZero`: ВК / ОБНУЛ.
- `gyroSel`: ИКВ ОСН / ЗАП. `adfMode`: КУР РСБН / АРК. `heatMode`: ХОЛ / АВТ / ГОР.
- Flap buttons: front up, middle take-off, rear landing; the texture has no labels.
- `startMode`: ЗАПУСК, ДВИГ ПРОКРУТКА and Э/УЗЕЛ positions.
- `genDC` is generator 1 (−ТОКА), `genAC` generator 2 (~ТОКА).
- Lamps: `IP-52.flaps1/2` for the flap lamps, `IP-52.cp` for gear in transit,
  СБРОСЬ ОБОР for engine overheat.
- 17 controls are fixed in the model and do not move when used: the two bars, flap
  buttons, chute, five AFCS buttons, `compZero`, `masterCaution`, `clockButton`,
  `ejectArm`, the throttle idle latch and the altimeter knob. The last two show on
  the throttle and on the pressure drums.
- Without a function, because the simulation has none: fuel shut-off guards, air
  start, AFCS off, nosewheel brake, emergency oxygen, ARK channel, canopy pin.

### M4.3 — Damgarten airfield ☑

Design is finished; this step is integration only. The specification is
`docs/m4.3-airfield/README.md`, with the expected look in `preview.jpg` beside it.

Airfield
- Runway 07/25, 2,600 × 50 m, taxiways, aprons, 18 shelters, roads and 93
  buildings at their real places from OpenStreetMap. Tower, fuel store, radar,
  flood lights and fence are ESTIMATED. An exact copy of 1989 is not required.
- Weathered concrete, slab joints, tyre marks, markings, up to 9,000 trees.
- The start stand is outside, in front of an open shelter. Beside it: power truck,
  fuel truck, UAZ van and four ground crew in fixed poses. No animation (user's
  choice). Chocks, power cable and ladder follow the M3 ground crew.
- Ten parked MiG-29s and more vehicles elsewhere.
- Hitting a building, shelter, mast, vehicle or parked aircraft is a crash. People
  are not solid.
- Light fixtures modelled, lit in M4.5. Beacon positions and frequencies as data.
- Own local frame on level ground at its true coordinates, so that M4.4 can fit
  the terrain around it. Until then it sits on a flat pad without the lagoon.

Graphics presets (moved forward from M4.5)
- Low, Medium and High in the menu, stored; a change reloads the game.
- Low is today's picture plus the airfield. Medium adds 1080p, shadows and more
  detail. High adds window resolution, antialiasing and the best models.
- Airfield alone, highest of 9 test views: Low 46k triangles and 30 draw calls,
  Medium 115k and 55, High 208k and 66, shadow pass included.

Acceptance
- The user taxis from the stand to runway 07, flies a circuit, taxis back and
  accepts the look.
- At least 24 fps on Low on the target laptop, at the stand and low over the field.
- Tests: the taxi route is clear of all solid objects; a wall or truck is a crash;
  a scripted flight gives identical results on all three presets.
- Switching presets works and survives a reload.

Status: built 2026-12-26 and accepted by the user in play the same day.

As built
- Presets: values in `data/graphics-presets.json`, read by `src/Graphics.ts`; choice
  in the Esc menu; sun shadows in `src/render/SunShadow.ts` (Medium and High). The
  benchmark runs on Low; `?bench=medium` and `?bench=high` measure the others. The
  HUD keeps its size at every resolution.
- Airfield: files in `data/airfields/damgarten/`, drawn by
  `src/render/airfield/Airfield.ts`. `src/data/map.ts` takes runway, stand and starts
  from `airfield.json`; `src/world/heightfield.ts` fits the terrain round the pad.
- Ground queries are cheaper: `src/core/polygon.ts` and `src/sim/GroundModel.ts`.
- Ground crew: `src/sim/standCrew.ts` turns the crew state into what is drawn. The
  ladder stands there with chocks in, canopy open and engines stopped.
- Collisions: `src/sim/Obstacles.ts` and `src/sim/AirfieldCollision.ts`; the crash
  message names the object. Open shelters can be taxied into.
- Credits in `CREDITS.md` and on the credits screen; the scripts that made the
  assets are in `tools/airfield/`.
- New tests: presets, airfield budget on Low, polygons, collisions, taxi route,
  crew views, identical flight on all presets. Tests that assumed the old runway
  now use the runway's frame, with unchanged limits.

Results: i3-N305, headless Chromium, development-mode build. Medium and High at
1920 × 1080, Low at 1280 × 720. Mean frame time without vsync; the baseline is the
build before M4.3, measured in the same session. "Low over" is 50 m above the
runway at 200 m/s; triangles and draw calls are the highest seen, shadow pass
included.

| View | Baseline | Low | Medium | High |
|---|---|---|---|---|
| Stand, cockpit | 3.7 ms, 152k, 89 | 4.0 ms, 180k, 112 | 8.8 ms, 234k, 137 | 21.9 ms, 328k, 147 |
| Stand, chase | 3.0 ms, 111k, 80 | 3.5 ms, 141k, 106 | 7.4 ms, 224k, 133 | 11.5 ms, 318k, 143 |
| Runway 07, cockpit | 4.7 ms, 155k, 93 | 5.0 ms, 169k, 100 | 10.5 ms, 213k, 118 | 19.2 ms, 259k, 136 |
| Low over, cockpit | 4.1 ms, 155k, 93 | 4.8 ms, 178k, 109 | 9.4 ms, 220k, 130 | 19.6 ms, 274k, 149 |
| Low over, chase | 2.8 ms, 115k, 83 | 3.1 ms, 139k, 102 | 5.7 ms, 211k, 126 | 11.4 ms, 263k, 143 |

- With vsync: Low 58-60 fps, Medium 43-49, High 31-42. All presets are within
  their triangle and draw call budgets; Medium and High miss their 60 fps goal on
  this laptop, which is not their target hardware.
- Pictures of all requested views on all three presets. Paving hidden by terrain
  was counted from 1.5 to 20 km: none on Low and Medium; on High only blended edge
  pixels, which vanish with antialiasing off.

Deviations from the specification
- The pad is at 120.25 m, the height of the old runway, not 7 m: air density and
  so the flight results stay the same. True elevation comes with M4.4.
- The placeholder landscape was moved and turned with the runway, because its hills
  at the true coordinates stand 200-440 m above the pad.
- Terrain under the pad is sunk 2.5 m, and more in coarse distant cells, against
  terrain showing through from far away. The sloping edge of the pad is part of the
  physics ground.
- The old box buildings and cone trees went with the old runway. The benchmark route
  moved with the runway, so its numbers are not comparable with earlier ones.
- Scripted circuit, before and after: take-off is the same to 11 digits. Touchdown is
  272.4 instead of 273.0 km/h, sink 2.02 instead of 1.87 m/s, roll-out 741 instead of
  752 m. Attributed to the shorter runway (2,600 instead of 3,000 m), which moves the
  scripted pilot's turns, but not proven: a trial with the old length did not give the
  old landing either, because that runway reaches beyond the new paving.
- Medium has `shrinkToWindow`: never more pixels than the window has.
- Collisions: the aircraft's outline is sampled every 0.6 m, not only at a few
  points, so that a mast cannot pass through a wing. The belly height is ESTIMATED.
- The chase camera comes closer when a building is behind the aircraft; at the stand
  it was inside the shelter.
- Ladder and cable end were moved outboard to fit the exterior model.
- The cold start test that rolls straight ahead at full power now does so for 4 s
  instead of 10 s: the shelter across the taxiway is in the way. Its limits are
  unchanged.

Known limits
- Chocks, cable and ladder are drawn only when the aircraft stands within 1 m and 5°
  of the stand point (the cable a little further), because their places are fixed.
  The crew's functions work as before.
- The pad's grass has another colour than the terrain, so its edge is visible from
  the air. No lagoon. Both belong to M4.4.
- Without vsync, single frames of 0.1-0.45 s occur in the cockpit on Medium and High;
  with vsync the worst was 67 ms. Cause not found.
- No start on runway 25 in the menu.

### M4.4 — Baltic map ☑

Design is finished; this step is integration only. The specification is
`docs/m4.4-map/README.md`, with the expected look in `preview.jpg` beside it.

Map
- True scale 300 × 300 km, centred at 55.0° N, 13.3° E, with a coarse surround of
  600 × 600 km, so that no edge shows from high up. 8.6 MB.
- Real heights (Copernicus GLO-30, 117 m grid) and real coast, forest, towns and
  grassland (ESA WorldCover, 73 m). Same heights for the physics on every preset.
- Land and sea are one surface; the material decides what is water.
- Trees and houses near the camera, churches as landmarks, chalk cliffs on Rügen
  and Møn, main roads. Not solid. Muted colours.
- The airfield is at its true 7 m, with the lagoon beside it.
- One airfield. More, smaller ones may follow after M7.

Sky and airspace
- Sky, sun and haze in one place (`Atmosphere`), ready for M4.5.
- Airspace limits as data: East Germany, Poland, Sweden, Denmark, West Germany.
  Entering foreign airspace gives a message, nothing more. Ground control takes it
  over in M5. Enemy fighters are far future.

Presets, landscape alone, highest of 12 test views: Low 80k triangles and 72 draw
calls, Medium 160k and 106, High 395k and 147.

Acceptance
- Tests: known places are land or water, known hills have their height, no step
  round the airfield and no terrain through it, airspace of known points.
- The user flies from Damgarten to Rügen and back by landmarks and accepts the look.
- 30 fps target on Low away from the airfield, 24+ near it.

Status: built 2026-12-26 and accepted by the user in play the same day.

As built
- Files in `data/maps/baltic/`; `map.json` there replaces `placeholder.json`. The
  scripts that made them are in `tools/map/`.
- `loadHeights` runs before the `Simulation` is created, in the game and the
  benchmark; `World.loadLandscape` runs with the other loading. `Sky.ts` and the
  placeholder landscape are gone.
- Airspace: the zones are part of the map data, `AirspaceWatch` is part of
  `Simulation`, so every start resets it. The message stands with the subtitles, in
  Russian and English, for 8 s; a crash removes it.
- All tests run on the real heights (`tests/realHeights.ts`). New tests: the 8
  supplied ones, detail with a full terrain cache, runway and approaches clear of
  trees, airspace message in flight. The benchmark route must keep 50 m.
- Water: touching the sea or a lagoon, gear down or up, is a crash ("Crashed into the
  water"), in `src/sim/GroundModel.ts`. Water is ground at exactly 0 m; of all points
  at 0 m only 0.02 % are land. Same on every preset. Tests in `tests/sim/water.test.ts`.
- Credits in `CREDITS.md` and on the credits screen.

Results: i3-N305, headless Chromium, development-mode build. Low at 1280 × 720, Medium
and High at 1920 × 1080. "Before" is the build before M4.4, measured in the same session.

Low, time to draw one frame of the scene without the cockpit, the graphics chip
included (three runs each): the largest loss is 1.5 ms, at 5,000 m, so the reductions
listed in the README were not needed.

| View | Before | M4.4 |
|---|---|---|
| Stand | 3.0-3.6 ms | 2.9-3.2 ms |
| Runway 07 | 3.1-4.0 ms | 2.8-3.3 ms |
| Low over the field | 3.8-4.5 ms | 2.7-3.5 ms |
| 5,000 m | 3.4-3.9 ms | 3.8-5.0 ms |
| 1,000 m, looking down | 3.3-4.0 ms | 3.6-4.3 ms |

Whole game: fps with vsync (60 at most), highest triangles and draw calls, before → M4.4.
Runway 07 was not measured with vsync.

| View, cockpit | Low | Medium | High |
|---|---|---|---|
| Stand | 60 → 60, 180k → 171k, 111 → 103 | 60 → 60, 234k → 277k, 135 → 148 | 41 → 41, 328k → 493k, 145 → 207 |
| Runway 07 | 168k → 168k, 100 → 105 | 213k → 254k, 118 → 141 | 259k → 420k, 136 → 213 |
| Low over | 60 → 60, 176k → 167k, 109 → 105 | 60 → 60, 219k → 258k, 130 → 152 | 41 → 39, 256k → 418k, 136 → 210 |
| 5,000 m | 60 → 60, 127k → 136k, 65 → 67 | 60 → 52, 141k → 218k, 67 → 90 | 46 → 29, 164k → 498k, 67 → 133 |

- All within the budgets. With vsync the worst frame was 23 ms on Low, 22 on Medium,
  43 on High. High is not meant for this laptop.
- Route Damgarten, Rügen, Bornholm and back, 360 km, scripted camera without cockpit.
  It moved 20 m per frame on Low and 40 m on Medium and High, two to four times the
  real speed at 30 fps, so loading was harder than in play. Most of the longest frames
  fall on pauses of the measuring script. Loading itself costs little on Low and Medium;
  on High single frames take up to 29 ms of processor time. Memory stays level at
  135-170 MB and the terrain cache at its limit of 700 squares.

| | Low | Medium | High |
|---|---|---|---|
| 300 m, mean / worst | 3.8 / 17.5 ms | 7.0 / 38.8 ms | 14.6 / 64 ms |
| 5,000 m, mean / worst | 5.1 / 27.1 ms | 8.6 / 43.2 ms | 17.1 / 63.6 ms |
| Processor only, mean / worst | 0.3 / 6.7 ms | 0.7 / 8.1 ms | 2.2 / 28.7 ms |

- Pictures of all requested views on all presets agree with `preview.jpg`. Counted in
  pixels: practically no flicker on coasts from 1,000 to 10,000 m (at most 0.002 %); terrain over the level field at most
  28 of 5.5 million, all from 10 km or more; no tree or house within 150 m of the runway
  line up to 4.5 km out.
- Loading takes about 0.6 s longer.

Scripted circuit, before → M4.4. No limit was changed.

| | Before | M4.4 |
|---|---|---|
| Lift-off | 275.6 km/h | 276.0 km/h |
| Ground roll | 510 m | 502 m |
| Touchdown | 272.4 km/h, 2.02 m/s | 270.9 km/h, 1.97 m/s |
| Touchdown point past the threshold | 319 m | 242 m |
| Roll-out | 741 m | 719 m |

- Take-off changes because the air at 7 m is denser than at 120 m: over flat ground
  at 7 m the scripted flight gives the same take-off.
- The landing changes mostly because the scripted pilot flies by height above the
  ground, and the ground under the circuit is now real: over flat ground the
  touchdown point moves by 1 m only.
- The benchmark route is unchanged; its lowest point is 50.5 m above the ground. Its
  numbers are not comparable with earlier ones.

Deviations from the specification
- `Terrain.ts`: the cache threw out squares that were still needed, because the
  squares above those drawn did not count as used. With a full cache on High the
  detail fell from 337 squares to 5 for several frames. One line and a test.
- `map.test.ts`: one check collects its largest step before it is asserted; with an
  assertion for every metre it took over 5 s under load. The limit is the same.
- The test that keeps presets out of the simulation now lets the six drawing files in
  `src/world/` name the preset types, and forbids the simulation to use those files.
- `AirspaceWatch` is stepped inside `Simulation`, not by the app, so that tests cover it.

Known limits
- Inland lakes and a narrow strip at some shores are still solid ground, 1.6 % of all
  water on the map: only ground at exactly 0 m counts as water.
- Houses and churches appear at the edge of their circle without fading in (trees
  grow in); most visible on Low, at 1.8 km.
- On Low and Medium single light pixels can show between a sea and a land square:
  71 pixels in 210 pictures without antialiasing, none on High.
- On High a few trees stand at the foot of the chalk cliffs, at the water's edge.
- Single long frames in the cockpit, known from M4.3, are still there.

M4.4b follows directly, then M4.5a and M4.5b, all before M5.

### M4.4b — Main menu ☑

Numbered 4b so that M4.5 keeps its name. Built before the weather, so that M4.5 only
has to switch on choices that are already there. This section is the specification.

Main screen
- The game opens here, no longer in a flight. The aircraft stands cold and dark on its
  start stand at Damgarten, with the surroundings as at a cold start.
- The player looks at it from all sides: drag turns, wheel zooms, right drag moves the
  point looked at along the aircraft. Low enough to look up at the belly. The camera
  never enters the ground, the aircraft, the shelter or a vehicle.
- Start button at the bottom centre. It opens the second screen, with the aircraft
  still visible behind it. Every screen has a way back.

Second screen
1. **Sandbox**, today's mode. Start: cold start, engines running, runway, airborne.
   Time: dawn, day, dusk, night. Weather: clear, scattered cloud, overcast, rain,
   storm. Only day and clear can be chosen until M4.5; the rest is greyed out. The
   last choice is remembered.
2. **Missions**, greyed out until M6.
3. **Settings**, see the table.
4. **Aircraft**: a list, for now only the MiG-29A. A click opens its technical file.
5. **Credits**: the existing credits screen, moved here.

Settings: one definition and one stored value each, shown in one or both places

| Setting | Main menu | Pause menu |
|---|---|---|
| Graphics preset (a change reloads the game and returns to Settings) | yes | no |
| Brightness | yes | yes |
| Volumes: master, engines, cockpit, warnings, breathing | yes | yes |
| Mouse sensitivity, mouse-as-stick | yes | yes |
| Controls list | yes | yes |
| Fullscreen, fps counter, benchmark | yes | no |

Pause menu (Esc in flight; replaces the old Esc menu)
- Resume, Restart (same choices), Settings, Main menu (asks first).
- A changed volume can be heard at once, although pause mutes the sound.
- A change to mouse or volume applies on Resume without restarting the flight.

Aircraft technical file
- Looks like a Soviet-era technical document. Text in English; only the blueprint is
  labelled in Russian, as decoration (user's choice).
- Basic information, dimensions, masses, engines, performance and armament. Figures
  come from the game's own data where it has them, otherwise cited in a data file.
- Blueprint: side, top and front view, drawn by a script from our own exterior model,
  with dimension lines. No downloaded drawing, so no licence question.
- Screenshots taken in the game at Damgarten.
- One data file per aircraft. No further framework for future aircraft.

Loading
- The menu appears as soon as map, airfield and exterior model are loaded; cockpit and
  sounds load behind it.
- Main menu → flight → main menu works without reloading the page and leaves nothing
  behind: no sound, damage, switch position or message.

Acceptance
- Tests: every start option gives the same state from the menu as before; a flight
  started after a crash and a return to the menu is identical to a fresh one; settings
  agree in both menus; no graphics preset in the pause menu; camera limits.
- The menu view costs no more than the chase view at the stand, on every preset.
- The user looks round the aircraft, starts a flight, changes volume and mouse
  sensitivity in flight, returns to the menu, and accepts the look.

Status: built 2026-12-26 and accepted by the user in play the same day.

As built
- `src/app/GameApp.ts` runs menu and flights; `src/app/FlightView.ts` draws and controls
  a flight; `src/app/FlightSession.ts` holds everything that belongs to one flight, needs
  no browser page and is what the reset tests use.
- Choices of the Sandbox: `data/sandbox.json` and `src/app/sandbox.ts`. Start, time and
  weather go to `FlightSession.begin` as one object. M4.5 sets `available` and reads it.
- Settings: one list in `src/settings.ts` with the menus each appears in. Old storage keys
  kept; new is `mig29.brightness`.
- Menu camera: `src/render/MenuCamera.ts`. It keeps clear of the aircraft with a distance
  field of the posed model (`ClearanceField.ts`), of shelter, vehicles and crew with
  boxes (`standScene.ts`). Its near plane is 0.25 to 1 m, always less than the distance
  to the aircraft.
- Brightness is an exposure in the materials' own shaders, no full-screen pass.
- In the menu the shadow map is drawn on demand (at most 4 times a second, while the
  camera moves), as nothing else there moves.
- Technical file: `data/aircraft/mig29a-file.json`, `src/data/aircraftFile.ts`. Blueprint:
  `tools/mig29a/build_blueprint.py` (SVG, 111 KB). Photographs: `tools/mig29a/photos.py`
  (105-150 KB each).
- `?start=cold|apron|runway|airborne` begins a flight without the menu.
- Left over from one flight to the next in the old code, now reset: the ground crew's
  clock, counters that swallowed a repeated subtitle, the last attitude on dead gyros, a
  jettisoned canopy that stayed away, sound loops that never stopped.

Results: i3-N305, headless Chromium. Low at 1280 × 720, Medium and High at 1920 × 1080.
Median time to draw one frame, views measured in turn in one session; "close" is the
dearest of 7 directions at the closest zoom.

| | Low | Medium | High |
|---|---|---|---|
| Chase view at the stand, before M4.4b | 7.1 ms, 133k, 99 | 7.9 ms, 265k, 145 | 13.2 ms, 477k, 202 |
| Chase view at the stand, now | 7.2 ms, 133k, 99 | 8.1 ms, 265k, 145 | 12.7 ms, 478k, 202 |
| Menu, opening view | 7.8 ms, 133k, 100 | 8.1 ms, 184k, 118 | 11.1 ms, 348k, 163 |
| Menu, close (other session; chase then 5.5 / 6.8 / 12.6) | 10.8 ms | 12.3 ms | 19.8 ms |

- The smaller near plane adds no flicker (12 close views compared with a near plane of 1 m).
- Brightness 100 %: every pixel equal to drawing without it, on all presets; about 0.1 ms.
- Production build, median of 4: old game until the flight appeared 2.0 / 2.1 / 2.1 s;
  menu now after 1.5 / 1.6 / 1.7 s. Fly pressed at once: 0.7 s, 2.2 / 2.3 / 2.4 s in
  all. Fly after loading: under 0.1 s.
- Six rounds of menu, crash, menu, cold start: from the second on 245 geometries, 25
  textures, 25 shader programs, no sound playing in the menu.
- Model against published size: length +0.3 %, span +0.9 %, height -0.8 %.

Deviations from the specification
- Close to the aircraft the menu costs more than the chase view, up to about 1.5 to 2
  times: the aircraft's surface then fills the picture. The opening view costs the same
  on Medium, less on High, 0.6 ms more on Low. Accepted by the user: looking closely
  matters more.
- The file shows the game's empty mass, 11,740 kg with pilot, oil, ammunition and pylons,
  not the 11,000 kg of Wikipedia.
- The landing photograph is a roll along the runway at landing speed with the chute out,
  not the end of a flown approach.

Known limits
- Where the browser cannot hand over the Esc key in fullscreen (only Chrome and Edge
  can), the first Esc may leave fullscreen.
- Anything else that takes the mouse away, such as Alt-Tab, also opens the pause menu.
- Volume sliders in the main menu are silent: no aircraft sound runs there.
- After resuming, some browsers refuse to capture the mouse for about a second; a click
  in the view does it.

### M4.5 — Extras: time of day and weather ☑

Done after M4.4b and before M5 (user's decision), in two steps with a prompt each:
M4.5a is mostly drawing; M4.5b carries the fps risk and changes the physics. "M4.5"
elsewhere in this plan means both. Sky and haze come from `Atmosphere`; town positions
for the night lights are in the land cover. The choice holds for the whole flight and
the whole map.

### M4.5a — Time of day and lights ☑

This section is the specification.

Time of day
- Switches on dawn, day, dusk and night in the Sandbox (M4.4b). The aircraft view
  behind the menu shows the choice at once.
- Day stays exactly as it is today.
- Dawn: sun just above the eastern horizon. Dusk: sun just set, lights on. Night:
  stars and a moon bright enough to make out coast, horizon and runway surroundings.

Lights
- Airfield: the fixtures of M4.3 are lit at dawn, dusk and night. Light pools on the
  apron, some lit windows.
- Towns and villages: lights from the land cover, visible from far away.
- Aircraft: position lights, landing and taxi light, both working from the cockpit.
- Cockpit: panel glow and flood lamps with their knobs, fed by the electrical system.
  A cold start at night must be possible: with the power off, the first switches can
  still be found.

Finding the airfield
- The cockpit's direction needle and distance readout lead to Damgarten, from the M4.3
  beacon data. No tuning and no glide path. Needed because ground control only comes in
  M5 and the radios are inert.

Other
- A warning if the browser runs without hardware acceleration.

Acceptance
- Tests: a scripted flight gives identical results at all four times of day; Day on
  every preset gives the same picture as before; lights follow their switches and the
  electrical supply; needle and distance agree with the true position.
- Budgets of every preset are kept. At least 24 fps on Low at night.
- The user makes a cold start at night, flies away, finds the airfield by the needle and
  lands, and accepts the look of all four times.

Status: built 2026-12-27 and accepted by the user in play the same day; about 30 fps on
High at night in the user's own browser. The user would like the clear night a little
brighter; done in M4.5b.

As built (2026-12-27)
- `data/time-of-day.json` holds every value of the four times, all ESTIMATED: dawn sun 4°
  up at 092°; dusk sun 4° down at 279°; night moon 35° up at 150°. The simulation does
  not read it; only the switch positions at the start and the checklist depend on it.
- Lamps are sprites (`src/render/Lamps.ts`): one draw call each for the airfield, the
  towns, the aircraft and the stars. Flood light on ground, buildings, vehicles and
  aircraft is painted by the shaders from one small light map; lit windows as well.
- The landing light is one spot light, always in the scene, switched by its strength.
- Lights, colours, light stands and beacon: `data/airfields/damgarten/lights.json`.
- Stars and town lights per preset: 900 / 1,600 / 2,600 and at most 9,000 / 16,000 / 30,000.
- Night additions to checklist and starts: `data/procedures/mig29a-night.json`.
- New key **N**: position lights. The knob LAMP BRIGHTNESS now works.
- Needle and distance: the model had both, but nothing drove them. `src/sim/Beacon.ts`
  does. A striped flag covers the readout without reception.
- Scripts in `tools/time-of-day/`: contact sheets, measurements, checks in the browser.
  Contact sheets: `docs/m4.5a-time-of-day/`.

Results (i3-N305, integrated graphics, 1280×720 window, development build)

Milliseconds per frame without vsync, each frame waited for; then fps with vsync.
One run; the same scene differed by up to about 2 ms between runs, so read trends, not tenths.

| Preset | Scene | Day ms | Night ms | Night − day | fps day / night | Draw calls | Triangles, k |
|---|---|---|---|---|---|---|---|
| Low | stand | 6.7 | 6.9 | +0.2 | 60 / 60 | 99 / 103 | 133 / 133 |
| Low | stand cockpit | 8.0 | 9.7 | +1.7 | 60 / 60 | 104 / 108 | 171 / 171 |
| Low | runway 07 | 8.1 | 9.8 | +1.7 | 60 / 60 | 105 / 109 | 168 / 168 |
| Low | low field | 8.6 | 9.7 | +1.1 | 60 / 60 | 96 / 99 | 153 / 153 |
| Low | 5000 m | 9.3 | 10.4 | +1.1 | 60 / 60 | 67 / 71 | 134 / 134 |
| Low | approach | 9.1 | 9.6 | +0.5 | 60 / 60 | 95 / 99 | 159 / 159 |
| Medium | stand | 7.1 | 6.7 | -0.4 | 60 / 60 | 145 / 150 | 266 / 266 |
| Medium | stand cockpit | 9.2 | 8.9 | -0.3 | 60 / 60 | 150 / 155 | 277 / 277 |
| Medium | runway 07 | 9.3 | 11.0 | +1.7 | 60 / 60 | 141 / 144 | 254 / 250 |
| Medium | low field | 9.1 | 11.1 | +2.0 | 60 / 60 | 143 / 146 | 248 / 247 |
| Medium | 5000 m | 10.8 | 12.8 | +2.0 | 60 / 60 | 85 / 89 | 193 / 193 |
| Medium | approach | 9.7 | 12.0 | +2.3 | 60 / 60 | 137 / 139 | 239 / 234 |
| High | stand | 13.8 | 14.7 | +0.9 | 60 / 60 | 202 / 207 | 480 / 480 |
| High | stand cockpit | 15.8 | 16.4 | +0.6 | 60 / 61 | 207 / 212 | 491 / 490 |
| High | runway 07 | 14.3 | 15.4 | +1.1 | 60 / 60 | 213 / 216 | 420 / 416 |
| High | low field | 17.0 | 17.8 | +0.8 | 58 / 51 | 185 / 188 | 389 / 388 |
| High | 5000 m | 20.8 | 22.1 | +1.3 | 59 / 59 | 134 / 138 | 392 / 392 |
| High | approach | 16.3 | 19.1 | +2.8 | 50 / 59 | 176 / 178 | 362 / 356 |

- The aim of 1.5 ms on Low is met or missed narrowly: +1.7 ms on runway 07 here, +2.7 and
  +1.9 ms in two earlier runs. The largest part measured there is the three flood lamps in
  the cockpit (M4.2b), about 1 ms; turning the knob to zero saves it. Nothing was cut.
  Landing light and lamp sprites cost at most about 0.5 ms, within the noise. The cold
  stand has the flood lamps off; its +1.7 ms was -0.3 ms in an earlier run.
- By day no extra cost against the build before could be measured on Low.
- Day is the same picture as before on all presets outside the HSI, except for up to 4
  pixels per picture that differ by 1 of 255 (rounding in the new shaders). Two runs of
  the old build already differ by about 20 pixels at the stand on Medium.
- Six rounds of menu and flight: textures and shader programs constant; geometries
  constant from the second round. No light and no time of day compiles a shader or stalls.

Deviations
- The HSI changes by day too: needle, distance and course arrow now work.
- The course arrow starts at 071° in every start, so the cold start's step for the course
  selector is ticked by itself. The state of the starts before M4.4b, which a test keeps,
  has this one exception.
- Tests changed because the specification changed what they said: which times can be
  chosen, and that the time of day has no effect. No limit was changed.
- Approach lights were already modelled in M4.3 and are lit; none were added.
- The mast nearest to the stand points away from it. Two portable light stands were added.
  They appear only with the lamps, and are not solid: the simulation is the same at all times.
- Medium has glitter on the sea at dawn, dusk and night only; Low keeps its weak glint by day.
- The distance drums of the supplied model cannot turn (three printed faces each). The
  strip of digits moves over them instead.
- Outside the day, a fault of the far shore (white dashes) is put right. By day it stays,
  because Day may not change.
- The budget with all lights on is checked by a browser script, not by `npm test`.

Known limits
- Stars are scattered at random; there are no constellations.
- The landing light casts no shadows and shines through things.
- The pressure window of the altimeter does not show the pressure set (760 mmHg at the start).
  Found here, but older (M4.2b): its drums have the same fault as those of the distance.
  Needles and knob work. Not repaired, because it would change the picture by day.
- The switch RSBN / ADF stays without function: the needle always points to Damgarten.

### M4.5b — Weather ☑

This section is the specification. The user's priority is immersion: above all the sound
of rain on the canopy, then storm sound, and darker light in rain and storm.

| | Wind, gusts | Cloud base to top | Visibility | Character |
|---|---|---|---|---|
| Clear | none | none | as today | flies exactly as today |
| Scattered cloud | 4 m/s | 1,500-2,500 m | 30 km | easy |
| Overcast | 5 m/s | 800-3,000 m | 12 km | easy, needs instruments in cloud |
| Rain | 8, 10 m/s | 500-5,000 m | 5 km | moderate crosswind, landable with practice |
| Storm | 14, 20 m/s | 300-9,000 m | 2 km | really difficult |

All figures ESTIMATED. The wind blows about 40° off runway 07, always with a headwind
part, because the menu has no start on runway 25.

Sound
- Rain on the closed canopy, heard from the pilot's seat: single drops when parked,
  dense drumming with speed. Open canopy and outside view sound different.
- Wind in the storm, near and distant thunder, wheels on wet concrete.
- A weather volume in both settings menus. Rain, wind and thunder are also heard softly
  in the main menu when the chosen weather has them.

Light
- The clear night becomes a little brighter than in M4.5a. Clear day stays as it is.
- Under overcast it is darker than under a clear sky, in rain darker still, in a storm
  darkest, at all four times. At night under rain and storm only lights stand out, but
  the player's own landing light still shows the runway.
- In rain and storm the airfield and town lights are on by day too.

Sky and rain
- Clouds have a top: the player climbs through them into clear sky, with sun or moon.
- Rain in the air, drops and streaks on the canopy, lightning, wet ground.
- Beyond the visibility nothing of the landscape is drawn, which saves time for the rain.
- Each effect has its own quality on Low, Medium and High; reflections on Medium and
  above.
- One picture of each of the 20 combinations of time and weather, and a sound sample, for
  the user to judge before the final work on fps.

Flight
- Wind, gusts and turbulence act on the aircraft in the air and on the ground. Wet runway
  with longer braking distance and less grip.
- Weather is the same on every graphics preset.

Acceptance
- Tests: wet stopping distance longer than dry; crosswind landing possible; clear
  weather gives the same flight results as before.
- The user accepts the sound of rain on the canopy by ear.
- The user lands at night in rain with at least 24 fps on Low. High may fall below 24 in
  bad weather on the target laptop; the user then plays on Medium or Low.

Status: built 2026-12-27 and accepted by the user the same day. At the stop before the work
on fps the user judged the contact sheets and the sound sample: sound and light are right.

As built (2026-12-27)
- `data/weather.json` holds every value of the five weathers, all ESTIMATED: `sim` acts on
  the aircraft, `look` and `sound` only on what is drawn and heard.
- Wind (`src/sim/AirMass.ts`) is a velocity of the air, with gusts and turbulence as
  band-limited noise from a seed: fixed in tests, new for every flight in play.
- Wet ground: braking grip 60 %, sideways grip 70 % of dry.
- Light, haze and lamps follow the height of the camera (`src/weather/look.ts`). A closed
  layer is drawn from beneath by the sky dome and from above as a relief; single clouds are
  sprites. Inside a cloud there is only haze, 75 m of visibility.
- Above a closed layer landscape and airfield are not drawn; below it nothing beyond the
  visibility is.
- Drops on the canopy are simulated one by one (`src/render/cockpit/CanopyRain.ts`).
  Refraction on High only, a simpler version on Low.
- Lightning (`src/weather/Lightning.ts`): every 6 to 24 s, strokes at least 0.36 s apart, so
  never more than three in one second. Thunder follows by distance / 340 m/s.
- Wet concrete is darker and shinier; on Medium and High lamps are mirrored in it.
- Sound: real recordings for rain, wind and thunder (Wikimedia Commons, FlightGear base
  package; see CREDITS.md), and 24 single drops cut from one of them, played at random
  moments, pitches and places. Only the hiss of wet wheels is mostly synthesised.
- While a warning sounds the weather steps back. The tone stays at least 13 dB above the
  rest in its third of an octave, even with a near clap at the same moment.
- Clear night about 25 % brighter (`data/time-of-day.json`).
- Address: `&weather=scattered`, `overcast`, `rain` or `storm`.
- Scripts in `tools/weather/`: sounds, clouds, pictures, sound sample, checks, measurements.
  Pictures and sample: `docs/m4.5b-weather/`.

Results (i3-N305, integrated graphics, production build; Low 1280×720, Medium and High
1920×1080; headless Chromium)

Milliseconds per frame, each frame waited for; difference to clear sky at the same time.

| Preset | Scene | Night clear | Night rain | Night storm | Day clear | Day scattered |
|---|---|---|---|---|---|---|
| Low | stand cockpit | 7.8 | 8.4 (+0.6) | 8.0 (+0.2) | 7.7 | 7.6 (-0.1) |
| Low | runway 07 | 9.4 | 9.6 (+0.2) | 9.3 (-0.1) | 7.4 | 7.3 (-0.1) |
| Low | low over the field | 9.5 | 9.5 (0.0) | 9.4 (-0.1) | 7.7 | 7.6 (-0.1) |
| Low | approach 2 km | 9.7 | 9.9 (+0.2) | 11.9 (+2.2) | 9.9 | 8.4 (-1.5) |
| Low | inside cloud | 16.2 | 11.3 (-4.9) | 10.7 (-5.5) | 13.0 | 13.1 (+0.1) |
| Low | storm at 1,000 m | 15.1 | | 11.1 (-4.0) | | |
| Medium | stand cockpit | 13.2 | 14.2 (+1.0) | 14.3 (+1.1) | 13.1 | 13.2 (+0.1) |
| Medium | runway 07 | 15.2 | 16.5 (+1.3) | 16.6 (+1.4) | 12.4 | 12.3 (-0.1) |
| Medium | low over the field | 15.6 | 16.6 (+1.0) | 16.8 (+1.2) | 13.5 | 14.4 (+0.9) |
| Medium | approach 2 km | 17.1 | 17.9 (+0.8) | 17.4 (+0.3) | 14.2 | 14.4 (+0.2) |
| Medium | inside cloud | 17.9 | 12.3 (-5.6) | 12.3 (-5.6) | 14.9 | 15.3 (+0.4) |
| Medium | storm at 1,000 m | 17.6 | | 12.4 (-5.2) | | |
| High | stand cockpit | 46.7 | 51.1 (+4.4) | 50.8 (+4.1) | 44.0 | 48.4 (+4.4) |
| High | runway 07 | 51.9 | 54.6 (+2.7) | 55.9 (+4.0) | 42.7 | 43.8 (+1.1) |
| High | low over the field | 26.1 | 28.3 (+2.2) | 27.4 (+1.3) | 24.1 | 23.8 (-0.3) |
| High | approach 2 km | 27.4 | 28.9 (+1.5) | 27.7 (+0.3) | 25.6 | 26.4 (+0.8) |
| High | inside cloud | 30.8 | 18.2 (-12.6) | 17.9 (-12.9) | 28.8 | 28.2 (-0.6) |
| High | storm at 1,000 m | 32.1 | | 18.4 (-13.7) | | |

Just above the closed layer (overcast): Low 11.4 night / 9.5 day, Medium 12.4 / 9.4, High
18.5 / 16.5; that is 3.5 to 13 ms less than clear sky there.

fps shown with vsync: Low and Medium 59 to 60 in every scene and weather. High, best
undisturbed runs: clear 32 to 49, rain 36 to 60, storm 33 to 60, scattered 33 to 51.

- The rows come from several runs. Only figures within one row were measured in turn. On High
  the level differs by up to a factor of two between runs (runway 07 by night, clear: 24 to
  52 ms), so read the differences, not the level.
- Runs in which clear sky fell below 24 fps too were thrown away and repeated: Medium once,
  High three times in part. The user's own browser was open with the game in it, and in long
  runs on High the laptop reached 90 °C. The exact cause of each drop was not found. In play
  such drops may happen on High after a long time.
- Aims: Low at most +5 ms, met (largest +2.2; a first, disturbed run gave +5.2 low over the
  field in the storm, two repeats -0.1). Low and Medium above 24 fps, met. Nothing was cut.
- Draw calls and triangles at most: Low 109 and 171k, Medium 153 and 280k, High 216 and 494k,
  all in clear weather; haze and cloud hide more than the weather adds.
- Clear day, dawn and dusk on Low and High give the same picture as the build before: 29 of 30
  pictures are identical, one differs in one pixel by 1 of 255.
- Six rounds of menu and flight with changing weather: geometries, textures, shader programs
  and audio nodes constant. No weather compiles a shader in flight.
- The scripted pilot lands in rain with six of six seeds.

Deviations
- Clouds seen from below are painted on the sky, so they do not pass in front of hills.
- The spray of the wheels is heard but not drawn.
- Lit objects are not mirrored in wet concrete, only lamps and lit windows.
- Torn cloud shows farther through the haze than the ground does; otherwise a storm had a
  plain grey sky from the cockpit.
- Tests changed because the specification changed what they said: the list of settings
  (Weather), and which weathers can be chosen. No limit was changed.
- Freesound and OpenGameArt do not allow automated access. Nothing was taken from them
  directly; two of the Commons files were first published on Freesound.

Known limits
- FlightGear does not say who recorded each of its sounds: settle this, or replace them,
  before any public release.
- The aircraft does not get wet, and clouds cast no shadows on the ground.
- Storm is meant to be really difficult; the scripted pilot was not made to land in it.

### Playing on another PC

`git pull`, `npm install`, then the start command, documented in the README. The
PC needs Git and Node.js. Where these cannot be installed, a GitHub Pages build
that opens from a link is the fallback; add it only if needed.
No export or import of settings or progress.

## M5 — Ground control ☑

Goal: a controller and a pilot who talk on the radio in Russian, in the Sandbox. Vectors, target
calls and firing orders moved to M6 (user's decision, 2026-12-28).

- `\` opens the radio menu. Ground crew: power on and off, chocks in and out. Tower: radio check,
  engine start, taxi, take-off, landing, say again.
- The pilot speaks every request; ground control answers with a copy, a clearance or the reason
  why not, and reports when the crew is done.
- Unasked calls: take-off and landing with or without clearance, gear not down on final, go around,
  foreign airspace before and on entering, welcome back, a call after a crash.
- No clearance is needed for anything. Ignoring the tower only brings a remark.
- The checklist has five calls (radio check, start, taxi, take-off, landing), and the menu marks
  the row it asks for. Each ticks itself off once the flight has gone past it.
- English subtitles by default; Russian, both or off in the settings. Own volume.
- The M3 voice warnings speak.

Acceptance
- The user plays from cold start to shutdown with the radio menu and accepts voices, wording and
  loudness.
- Flight results and crew timings are unchanged; no measurable fps loss.

Status: built 2026-12-28; played and accepted by the user the same day. 427 automated tests and the build pass.

As built
- `data/radio/phrases.json`: 88 lines with Russian and English text; 98 clips, 2.6 MB. Audio and
  subtitles always come from the same entry. Whole sentences, not joined from numbers: the Sandbox
  has only five winds and one runway.
- `src/radio/`: `RadioChannel` (one line at a time, priorities), `GroundControl` (what is said and
  when), `RadioLink` (reads the simulation in each fixed step), `RadioPlayer`, `subtitle`.
- One `RadioLink` per flight, in `FlightSession`. It only reads the simulation; the one thing it
  does is pass a request to the ground crew, at once, as before.
- `GroundCrew` now reports a key instead of a text; its phrases left `map.json`.
- The airspace message of M4.4 shows only without a working radio.
- Tower calls need the RADIO switch and power; the line to the ground crew needs neither.
- A line cut by a voice warning is said once more; one cut by an urgent call is dropped.
- `tools/radio/`: phrases and voices (Piper, offline). Stress was checked word by word from the
  phonemes and corrected where wrong; every clip was checked with a speech recogniser.

Results
- Full afterburner, cockpit, 500-2,500 Hz: speech about 9 dB above the engines, which step back
  6 dB while somebody speaks; the voice warnings likewise.
- Cost, headless Chromium: 0.005 ms per frame. No draw calls.
- Clear circuit and cold start without the radio calls: bit for bit as before.

Deviations
- Tests changed because the specification changed what they said: list of settings; the bit for bit
  cold start leaves out the five calls, because waiting for the answers shifts it in time.

Known limits
- The Russian is not checked by a Russian speaker. "Yantar" (amber) and 521 are fictional.
- Clearances name the wind of `data/weather.json`; if those values change, record again. No wind
  direction is spoken, and the gusts in rain are not mentioned.
- Synthetic voices: fairly calm in urgent calls too.
- fps in the user's own browser still to be recorded.

## M6 — The night intercept ☐

Goal: one mission, from a cold cockpit to shutdown, about 25 minutes or more. Planned with the user on
2026-12-28. Built in five steps, each with tests, a play check by the user and a commit.

Philosophy: silent until the end. Ground control is the brain, the aircraft the weapon. The guidance
link (Lazur) leads the player with cues in the cockpit; the radio stays quiet and the radar off until
the command post orders otherwise.

Briefing text, written by the user, to be used as it is:

> Soviet air defense relied on absolute centralized control. The MiG-29 was merely the weapon; Ground
> Control was the brain.
>
> Through the automated Lazur system, controllers dictated the intercept path in total silence—keeping
> the fighter's radar dark until the final, lethal moment.

The mission
1. Briefing text on black, then a skippable camera shot of the aircraft at its stand in the storm
   (10-15 s), with a low, melancholic trumpet. Then the cockpit.
2. Fixed: night, storm, cold start. Ground control reports an unidentified aircraft in East German
   airspace, now over the Baltic: intercept it, and destroy it if it does not respond.
3. Start, taxi and take-off as in M5. After take-off the command post takes over with one short call.
4. Silence. Heading, altitude and speed cues lead through the cloud (300-9,000 m) into clear moonlight.
   The voice speaks only if the player ignores the cues for long.
5. The target is an SR-71 that has lost an engine: slow, and down from its usual height to about 10,000 m,
   just above the cloud. North and east of Rügen, 90-100 km out, inside the 12-mile limit. Between Rügen
   and Bornholm, the earlier choice, the map has international airspace.
6. Close to it, at 300 m, the player identifies it, rocks the wings, calls it and fires a warning burst. It does not respond.
7. The cues lead him back to about 3 km. The command post orders radar on, lock and fire. The target burns and falls into the cloud.
   The full script with stages, lines and rules is in M6.4; where the two differ, M6.4 counts.
8. Guidance home, talk-down, landing, taxi, shutdown, debrief.

Rules
- The target's clock starts at take-off, so that a slow cold start does not spoil the intercept. A
  separate, generous limit runs from the alert to take-off.
- Failed: see M6.4.
- Start point and route of the target vary with a seed.
- The Sandbox keeps its flight results by default. From M6.3 it has a Weapons choice (user's decision, 2026-12-29).

### M6.1 — Storm landing ☑

First, because it decides whether the mission can use the storm at all.
- Talk-down by radar: ground control calls course, glide path and distance to runway 07. Asked for on
  the radio menu; also in the Sandbox, in every weather.
- Tests: the scripted pilot, following only the calls and its instruments, lands in the storm at night
  with several gust seeds. Clear weather results unchanged.
- The user lands in the storm. If it stays unfair, the mission gets less wind, not the Sandbox.

Status: built 2026-12-28 and accepted by the user the same day, then with subtitles only. The voices were
recorded afterwards and accepted after several hours of play. 455 automated tests and the build pass.

As built
- `src/radio/TalkDown.ts`, values in `data/radio/talkdown.json` (all ESTIMATED: no Soviet source for the
  procedure was found). Radio menu, in the air: "Request talk-down"; the same row stops it.
- From anywhere within 120 km: headings to a point 28 km before the runway and 8 km beside it, then onto
  the runway line at 600 m; gear, flaps and landing clearance; glide path of 2°40' from about 13 km.
  An aircraft already near the glide path, as in the airborne start, is taken down from there.
- On the glide path a call every few seconds: distance, metres left or right, heading to fly, metres
  above or below. The headings allow for the wind. It ends about 1 km before the runway.
- Too far off close to the runway: sent around and led in again. Dangerously low: an urgent call.
- The calls are built from short clips; a call shares one subtitle and is never repeated later.
- It only reads the simulation: flights are the same with and without it.

Results
- A scripted pilot who has only the voice and the instruments, and takes over by eye at the end: 90 of 90
  approaches in the storm landed (three starting places, 30 gust seeds each), 18 of 18 in rain. 3 of the 36
  airborne starts, close to the runway, needed a second approach. So the storm can stay.
- It was given an earlier flare in gusts; before that 2 of 41 storm approaches were hard landings.
- Found with the recorded voices: nobody warned a pilot who went on sinking after a go-around. The call
  "dangerously low" now works there too.

Voices
- 110 clips, 4.2 MB for all radio audio. The short lines of the calls have a milder radio effect and are a
  little slower than the rest: with the full effect two words alone were hard to understand.
- Checked with a speech recogniser as whole calls: in 87 of 93 number and side were recognised in full. The
  weakest are the calls for left and right; the heading to fly and the subtitle say the same.

### M6.2 — Intruder and guidance ☑

- SR-71 as the target (user's choice, instead of the RC-135). Model: FlightGear `Lockheed-SR71` by Emmanuel
  Baranger, folder with the text of the GPL version 2, from `svn.code.sf.net/p/flightgear/fgaddon/trunk/Aircraft`.
  32,334 triangles in all, but about 10,300 without wheels, gear struts, chute, burner and turbine, and
  less without the rest of the gear. Texture: one file, 0.4 MB. Check scale, look and texture first and
  show the user pictures. The other one, `SR71-BlackBird`, is split over several files and was not checked fully.
- Own quality on Low, Medium and High, within 20k triangles and 20 draw calls on Low together with missiles
  and effects. Position lights; one engine dead, the other lit.
- Speed and height: after the real engine failure of 29 June 1987 the SR-71 levelled at 25,000 ft and about
  380 knots (airandspaceforces.com, "Saving a Blackbird"). That is inside our storm cloud (300-9,000 m), so the
  game uses about 10,000 m: ESTIMATED.
- To check: the date of the mission against the retirement of the SR-71 around the turn of 1989-90.
- It flies a route from data, unarmed, without evasion.
- Guidance from the real positions of player and target; cues on the HUD; a second controller's voice.
- Check the thrust without afterburner: at 10,500 m the model seems to exceed Mach 1.1, which looks too fast.
- To check: which link a Soviet 9-12 had. Only forum sources so far (Lazur, Biryuza).
- Tests: the cues lead to the target from varied starts and in time.

Status: built 2026-12-28; played and accepted by the user on 2026-12-29, landing included. 488 automated tests and the build pass.

As built
- Try it: Start → Missions, four trial flights (`trials` in `data/sandbox.json`); they leave the menu in M6.5. The Sandbox has no target.
- Model: `data/aircraft/sr71/sr71.glb`, 0.64 MB, made by `tools/sr71/build_sr71.py`. 6,500 triangles, simpler version 4,900 (the only
  one on Low); 33.3 × 16.9 m with probe. With flame and lamps 3 draw calls. Pictures: `docs/m6.2-intruder/model.jpg`.
- The right engine is dead, as in 1987; the left one burns, and its nozzle glows from behind. Fins and bank hold against it.
- `data/missions/intercept.json`: route, speeds, guidance, all sourced or ESTIMATED. `src/intercept/`: `Intruder` flies the route,
  `Guidance` makes the cues, `Intercept` joins them to a flight and to the radio. They only read the simulation.
- Guidance looks for a turn, a line and a turn that ends 6 km behind the target exactly when the target is there, then closes in to
  300 m behind it. It allows for the wind. A cue that changes by more than 25° must hold for 5 s before it is shown.
- HUD: caret on the heading tape with the side to turn to, speed and height ordered, distance.
- Command post "Granit" (fictional), five lines: takes over 25 s after take-off, then speaks only if a cue is ignored for 45 s, and when
  the target has left. A radio without power has no cues; a talk-down hides them.

Results
- A scripted pilot with only the cues and the instruments: 35 of 35 flights reached the target in time (30 in the storm, following
  0 to 5 minutes late, 5 in clear weather), 10 to 12 minutes after take-off, without afterburner, with about 3,000 kg of fuel left.
  Between 3.5 and 6 minutes were left before the target would have been gone. Reached over the sea, between Rügen and Darss.
- Target against no target, same picture: +3 draw calls on every preset; +5,100 triangles on Low, +5,100 to +6,700 on Medium and High.
- fps not measured: this step was built in the cloud without a graphics chip. Reported by the user on 2026-12-29, close to the target:
  about 60 fps on Medium and 42 on High. Low not reported. This is the figure to compare M6.3 with.

Checked, as asked above
- Date: the SR-71s in England stopped operating on 22 November 1989, the last left on 18 January 1990 (thesr71blackbird.com). So the
  mission is set in autumn 1989; the briefing of M6.4 must say so.
- Thrust without afterburner: the model reached Mach 1.23 at 10,500 m. Dry thrust is now 28 % less at 6,000 m and 38 % less from 11,000 m up,
  unchanged below 4,000 m: at most about Mach 1.0. Source for "no supercruise": migflug.com, secondary. High flight in the Sandbox changes too.
- Guidance link: still only forums name Lazur or Biryuza. What the link shows stays ESTIMATED.

Deviations
- Route: in from the open Baltic north-east of Rügen as planned, but then west along the coast towards West Germany, where the real one landed.
  The strip north-east of Rügen alone is too small for a time limit. In East German airspace for at least 8 minutes with every seed tried.

Known limits
- No collision with the target, and no contrail or smoke. Smoke belongs to M6.3.
- The target makes no sound.

Fix of the guidance (2026-12-29, branch `fix-guidance`, played and accepted by the user)
- Fault, reported by the user as a wrong heading: closer than 3 km behind the target, beside it or ahead of it, `Guidance` found no plan and showed the target's own
  course. The player overtook it and was sent straight on for ever, the target up to 180° behind him.
- Now: near the target the cues lead straight to the station; a player who is ahead is turned away from the target's course by 110° to lose way, then led in behind it.
- Simple simulated aircraft, 924 starting positions, headings and speeds, 15 minutes each: 910 reach the target, 496 before. The other 14 start 30 km behind, flying away.
- Scripted pilot, full flight in the storm, 30 flights: all in time, on average earlier than before. Tests: `tests/guidance.test.ts`.

### M6.3 — Radar and missile ☑

This section is the specification, agreed with the user on 2026-12-29. It is gameplay for a
single-player game: what the player sees, does and hears in the cockpit.

Split into four steps (user's decision, 2026-12-29), and a fifth for the warning shot. Each has its own branch, is tested and pushed, and is merged into `main`
once the user has played and accepted it. Only then does the next one begin, so that nothing is lost.

| Step | Content | Branch | State |
|---|---|---|---|
| M6.3a | Missile on the aircraft and in the menu | `m6.3` | Done, accepted by the user on 2026-12-29 |
| M6.3b | Cockpit, HUD, Sandbox and trial flights | `m6.3b` | Done, accepted by the user on 2026-12-29 |
| M6.3c | Target: smoke, hit, fire and fall | `m6.3c` | Done, accepted by the user on 2026-12-29 |
| M6.3d | Flight of the missile | `m6.3d` | Done (simple version), accepted by the user on 2026-12-29 |
| M6.3f | Free firing in the Sandbox, before M6.3e | `m6.3f` | Done, accepted by the user on 2026-12-29 |
| M6.3e | Warning burst of the cannon | `m6.3e` | Done, accepted by the user on 2026-12-30 |

If a safety check stops a step: do not reword it and try again; tell the user, who decides. The simple version (radar as a cone and a
timer, the shot decided by distance and lock, the missile on a smooth path) is the fallback only if all else fails.

**M6.3a ☑: missile on the aircraft and in the menu**
- Exterior model of the R-27R with its published size, and pylons: our MiG-29 model has none. Built by a script, or a model with a
  free licence, logged in CREDITS.md. Own quality on Low, Medium and High.
- Two missiles, on the inner pylons under the wings as on the real aircraft. The place is checked against photographs and is ESTIMATED.
- They are seen when the player moves round the aircraft in the main menu, always (since M6.3f on the Sandbox screen only when chosen). In flight they are there when the flight has weapons,
  and one is gone after it has been fired. The menu camera keeps clear of them. They clear the ground, the gear and the flaps.
- The menu's technical file of the MiG-29A gets a button **Weapons**. It opens a document for the R-27R in the same style: facts and
  figures with their sources, and a blueprint drawn by a script from our own model, with dimension lines and Russian labels as decoration.
  A way back to the aircraft. The note "Not yet in the game" under Armament goes for the R-27R and stays for the others.
- One data file per weapon, so that another weapon needs only another file. Only the R-27R now.

**M6.3b ☑: cockpit, HUD, Sandbox and trial flights**
- Switches: WEAPON (`weapon`) and ACS (`acs`), both already in the ALL ON frame; radar panel ИЗЛ (`controls/RLPK/Izl`); lock button on
  the throttle (`controls/RUD/ZahvatMRK`); trigger on the stick. The radar warms up after switching on (ESTIMATED).
- Keys: `` ` `` radar transmit or off, Tab lock or release, Enter to fire. All letters are taken, and digits choose rows of the radio menu.
- Radar as a tested state machine: off, warming up, search, locking, lock. The scan follows the guidance link, so the player steers no
  cursor: he keeps the target inside the scan zone, its mark appears within a few seconds, Tab locks it in 1 to 4 s.
- HUD, and the same picture on the dark repeater screen: range scale, scan zone, target mark; with a lock a frame on the target,
  distance, closing speed, a bar with the launch zone, ПР when a launch is permitted, and after the launch the time to impact.
- Tones for search and lock.
- Cues: once the radar transmits they hold the player 3 km behind the target instead of 300 m, which is too close for this missile.
  Measure the added time with the scripted pilot (about 1.5 minutes, ESTIMATED); M6.2 left 3.5 to 6 minutes. If it is too tight, M6.4 makes the route longer.
- Sandbox: a fourth choice, **Weapons**: None (default, flight results as before) or 2 × R-27R with the SR-71 on its route and the
  guidance cues. Works with every start, time and weather.
- The two missiles count with their mass, about 500 kg, and a small drag (ESTIMATED). Repeat the M6.2 tests with them.
- Trial flights: the four of M6.2 get missiles. Two more start 9 km behind the target with the radar warm: night storm, and clear day.

As built (2026-12-29)
- `src/weapons/Radar.ts` (state machine), `src/weapons/WeaponSystem.ts` (switches, launch, missiles left, picture), values in
  `data/aircraft/mig29a-radar.json` and `launch` in `data/weapons/r27r.json`. One drawing for HUD and repeater screen: `src/render/radarPicture.ts`.
- `session.weapons` is null in a flight without weapons: the three keys then do nothing, and the flight is the same as before (tested).
- Firing already works: the missile leaves its rail, the aircraft gets lighter, the time to impact counts down. **Nothing hits yet**: the hit is M6.3c,
  the missile in the air M6.3d. Until then the time to impact is distance / mean speed (ESTIMATED).
- The radar warms up for 90 s (ESTIMATED) once ACS has power, whatever the radar switch says, so that nobody waits for it at the target.
  Cold start: cold. Other starts: ACS and WEAPON on, radar warm and silent. On the ground it never transmits.
- The scan zone follows the height of the target by the guidance link; sideways the player points the nose.
- Trials: the four of M6.2 have a warm, silent radar (identify first). The two new ones have it on the air from the start, with the cues at 3 km.
- Tones are synthesised (ESTIMATED). Weather, start and time of the Sandbox work with weapons; the target sets out at take-off.
- Scripted pilot, storm, three seeds: from the 300 m station to a shot at 2.3 km takes 130-137 s, more than the 90 s expected. After the shot
  the target is in East German airspace for another 103-150 s: enough, the route stays as it is.
- Measured without a graphics chip, same picture with and without weapons: 0 to +2 draw calls on Low, Medium and High, triangles unchanged. fps not measured.

After the user's first play check (2026-12-29)
- Enter fires on a click; it had to be held for 0.5 s. A lock asked for before there is a mark waits for it. A released target can be locked again at once.
- With a lock but no ПР the picture says why: БЛИЗКО, ДАЛЕКО or ПУСТО. ПР and the time to impact no longer share one place.
- The user expects ground control to give the order to fire by the end of M6: it is in M6.4, with radar on and lock.

Deviations
- The trigger on the stick cannot be clicked: it is hidden from the pilot's eye. Enter only. No gamepad or joystick button yet (rebinding is M7).
- One range limit (18 km, from behind) for the launch zone, also head-on, where the real one is longer.

**M6.3c ☑: target**
- Smoke from the dead engine. After a hit: flash, delayed thud, fire, smoke, a roll to one side and the fall into the cloud. Guidance ends.

As built (2026-12-29)
- A missile hits when its time to impact has run down, if ПР was lit at the launch and the lock held without a break until then. Otherwise it misses, and the
  second one can still be used. Until M6.3d there is no missile to be seen on the way.
- After the hit: lock and cues end at once, without the tone of a lost lock and without the call that the target has left. `Intercept.destroyed` is there for M6.4.
- The fall (`src/intercept/Intruder.ts`, values under `hit` in `data/missions/intercept.json`, all ESTIMATED): it rolls to the right, is in the storm cloud after about
  20 s and reaches the sea or the ground after about a minute, with a second flash there.
- Smoke and fire: `src/render/Smoke.ts`, one draw call for all of it, and `src/render/TargetSmoke.ts`. M6.3d can use the first for the motor and its trail.
  Per preset 120 / 220 / 400 puffs, 10 / 18 / 30 of them for each explosion, and plain, billowing or finer smoke.
- The thud is synthesised (`src/audio/blast.ts`) and arrives with the speed of sound: from 3 km about 6 s after the flash, because the player flies towards it. Measured in
  the cockpit: about 8 dB louder than the rest below 200 Hz from 3 km, 6 dB from 8 km.
- Smoke, fire and explosion add 1 draw call and 250 to 810 triangles; after the hit flame and lamps go, so there are fewer draw calls than before it.
  fps not measured: built in the cloud without a graphics chip.
- Pictures: `docs/m6.3c-target/hit-high.jpg`, made by `tools/intercept/hit.py`.

Known limits
- The aircraft does not break up, and no pilot leaves it. The smoke does not drift with the wind.
- The flash does not light up cloud or cockpit.

**M6.3d ☑: flight of the missile**

Progress (update with every commit; a new chat starts here: `git checkout m6.3d`)
- A safety check stopped the first chat. The simple version is the one being built; the full flight model is dropped.
- [x] Code written: `src/weapons/MissilePath.ts`, `src/render/MissilesInFlight.ts`, `src/audio/launch.ts`, values under `show` in `data/weapons/r27r.json`
- [x] Tests: path, misses, two missiles, restart, smoke per preset (`tests/launch.test.ts`)
- [x] Look at it in the browser (`tools/intercept/launch.py`)
- [x] Triangles and draw calls on Low, Medium and High
- [x] As-built notes and log
- [x] Played and accepted by the user, merged into `main`

As built (2026-12-29)
- The picture of the shot only: a smooth path from the rail to the target that takes exactly the time to impact on the HUD. It knows no forces. Hit or miss is
  decided as in M6.3c, by launch permission and lock.
- Without the lock it falls away. Fired outside the launch zone it goes past the target at about 60 m. All values under `show` in `data/weapons/r27r.json`, ESTIMATED.
- Drop from the rail, motor for 3.5 s, smoke trail, thump and roar. Puffs of smoke per preset 100 / 180 / 320; the model gets simpler with the distance.
- Cost of one missile in the air, measured in the cockpit: at most 2 draw calls, and 930 / 1,090 / 1,370 triangles on Low / Medium / High.
- fps: 60 on High, reported by the user on 2026-12-29.
- Picture: `docs/m6.3d-launch/launch-medium.jpg`.

Known limits
- The sound was tested by nobody's ear yet. The motor does not light up cloud, aircraft or cockpit. The smoke does not drift with the wind.

- First choice: the missile flies as its own object in the fixed step of the game, with published mass and top speed; thrust, drag and
  turning limit are game values, ESTIMATED.
- If a safety check stops that work: do not try the same again and do not reword it. Tell the user and build the simple version: the shot hits or misses by
  distance and by whether the lock was held, the speed follows a simple curve (ESTIMATED), and the missile moves on a smooth path.
  If that is stopped too, leave the flight out and say so; M6.3a to M6.3c stand on their own.
- The same for the player in both versions: without a lock it stays on the rail; outside the launch zone it can be fired and misses;
  the lock must hold until impact, within the radar's limits, or it misses. The real missile's internal guidance is not modelled.
- Launch: thump, roar, bright motor that burns out, smoke trail. Every effect has its own quality per preset.

Figures found on 2026-12-29, all secondary sources; read them again before use

| | Value | Source |
|---|---|---|
| Mass, length, diameter, span | 253 kg, 4.08 m, 0.23 m, 0.772 m | Wikipedia, R-27 (air-to-air missile) |
| Top speed | Mach 4.5 | Wikipedia; deagel.com |
| Longest shot, head-on / from behind | 60 / 18 km | globalsecurity.org, R-27R1 |
| Shortest shot | 2 km | deagel.com |
| Radar finds a fighter from behind, high up | 25-35 km, holds it 20-35 km | toad-design.com, N019 Radar |
| Lock from behind | 1-4 s | the same |
| Antenna limits | 65° to each side, 56° up, 36° down | the same |
| Scan zone from behind, below 20 km | 40° wide, 16.5° high | the same |

Tests
- Hits inside the limits; misses outside them and when the lock is lost; no launch without power, switches or lock.
- Sandbox without weapons: same flight results as before. Presets change nothing in the simulation.
- Document: a source for every figure, size of the model against the published size.

Acceptance
- The user plays it and compares the fps with M6.2: about 60 on Medium and 42 on High. Triangles and draw calls are measured on all presets;
  within the 20k triangles and 20 draw calls that Low has for target, missiles and effects.
- Merge into `main` only after the user has played and accepted it.

**M6.3f ☑: free firing in the Sandbox** (user's decision, 2026-12-29; built before M6.3e)

As built (2026-12-29)
- Sandbox with 2 × R-27R: no SR-71, no cues, no Granit. Tower and ground crew as before. The radar works but finds nothing.
- Enter fires without a lock, with ACS and WEAPON on and off the ground. The missile flies straight ahead until the motor has burnt out, then falls. It hits nothing.
  A small flash and a thud where it comes down. Values under `free` in `data/weapons/r27r.json`, all ESTIMATED.
- On the Sandbox screen the parked aircraft carries the missiles only when they are chosen (`menuRails` in `src/app/sandbox.ts`). On the other pages of the menu always, as before.
- Mission and trials do not change: there a launch needs a lock.
- Two missiles per flight; Restart gives new ones. The user wants no reloading by the ground crew and no radio lines for it.

Known gaps
- **No automated tests for the free firing itself**: a safety check stopped the reply that wrote them. Do not try the same again. The user played it, and it does what he expects.
- Triangles, draw calls and fps of the flash were not measured; it uses the smoke of M6.3d.

**M6.3e ☑: warning burst of the cannon**

The warning shot is part of the mission and comes before M7 (user's decision, 2026-12-29). Form confirmed by the user the same day:
the real cannon, GSh-30-1 with 150 rounds in the left wing root, but only as far as a warning needs it. After M6.3c and M6.3d, whose flash, smoke and sound it can use.
- One key of its own, held (proposal: `'`), so that a warning can never launch a missile. Needs the WEAPON switch and power. Count of rounds on the HUD.
- What one sees and hears: muzzle flash at the left wing root, tracers that fly straight ahead and burn out, a short hard rattle. Own quality per preset.
- Drawn as a stream of lights, not as single shells with ballistics. No gun sight, no damage model, no recoil on the flight.
- One simple check: was the target in the line of fire? Then the burst counts as an attack on it, not as a warning. The simulation says so; M6.4 judges it.
- To look up: rate of fire and muzzle velocity (Wikipedia: 1,500-1,800 rounds per minute, 900 m/s; secondary), and whether the belt had tracers. In 1983 the
  burst before the shot at KAL 007 had none and was not seen. Without a source the tracers are ESTIMATED.
- Not this: the cannon as a weapon (sight, hits, ground targets). That stays in the Future section.

Progress (update with every commit; a new chat starts here: `git checkout m6.3e`)
- [x] 1. Key, switches and round count
- [x] 2. Muzzle flash and tracers
- [x] 3. Sound
- [x] 4. Line-of-fire check
- [x] 5. Browser check and measurements on Low, Medium and High
- [x] 6. As-built notes and log
- [x] Played and accepted by the user, merged into `main`

As built (2026-12-29)
- Key `'`, held (by place, right of the semicolon; Ä on a German keyboard). Needs power, ACS and WEAPON, and works only off the ground, like the missiles.
  Every flight with weapons has it, Sandbox included. 150 rounds; Restart gives 150 again.
- `src/weapons/Cannon.ts`, part of `WeaponSystem`; values with sources in `data/weapons/gsh301.json`. 1,500 rounds per minute, so all rounds last 6 s.
- HUD and repeater screen: П and the rounds left, beside the missiles, with the radar silent too.
- Flash and lights: `src/render/CannonBurst.ts`. Every second round is a light that flies straight ahead at 900 m/s plus the speed of the aircraft and burns out
  after 1.5 s. The flash glows steadily during a burst instead of flickering at 25 times a second.
- Quality under `weapons.burst` in the presets: Low draws every second light and a simple flash, Medium all lights, High a glow round each as well.
- Rattle: `src/audio/rattle.ts`, synthesised, ESTIMATED; duller in the cockpit than outside.
- Line of fire: straight ahead of the muzzle, up to 1,800 m, passing within 20 m of the middle of the target. `cannon.bursts` keeps for every burst its rounds and how many
  of them had the target in the line; one is enough for an attack. Nothing in the game reacts yet: M6.4 judges it.
- The technical file of the aircraft now says of the gun "In the game for a warning burst only".

Looked up (secondary)
- Rate of fire 1,500-1,800 per minute, usually limited to 1,500; 900 m/s; range at most 1,800 m; MiG-29: left wing root, 150 rounds (Wikipedia, GSh-30-1).
- Tracer rounds exist for this cannon (the same). How Soviet belts were filled was not found, so "every second round" is ESTIMATED.

Results
- Measured by day, at night and in the storm, cockpit and outside: at most 1 draw call and 24 / 44 / 86 triangles on Low / Medium / High, nothing without a burst.
- 578 automated tests and the build pass. The flight is the same with and without a burst (tested). Real key presses tried in headless Chrome.
- Picture: `docs/m6.3e-burst/burst-high.jpg`, made with `tools/weapons/burst.py`.
- fps: 30 on High, reported by the user on 2026-12-30; scene, weather and PC not stated. Earlier reports on High: 42 (M6.2, close to the target), 60 (M6.3d).

Known limits
- From the cockpit the flash is only a warm glow at the lower left edge of the windscreen, and the lights soon run together at the boresight cross. The chase view shows more.
- The flash does not light up the aircraft, the cockpit or cloud, and there is no smoke. The weight of the rounds does not change.
- In play nothing shows whether a burst was in the line of fire.

Not in M6.3: the orders of the command post, and the penalty for firing without them. Both belong to M6.4.

### M6.4 — The mission ☑

Three steps (user's decision, 2026-12-29), each with its own branch, play check and merge, as in M6.3. All three follow the script below.

| Step | Content | Branch | State |
|---|---|---|---|
| M6.4a | Course of the mission, mission button, time at the target; orders as subtitles only | `m6.4a` | Done, approved by the user and merged on 2026-12-30; the heading fix flown and accepted the same day |
| M6.4b | Voices of all new lines | `m6.4b` | Done, played and accepted by the user and merged on 2026-12-30 |
| M6.4c | Failures and debrief | `m6.4c` | Done, played and accepted by the user and merged on 2026-12-30 |

**Script of the mission** (settled with the user on 2026-12-29)

Fixed: autumn 1989 (see M6.2), night, storm, cold start, two R-27R, 150 rounds. The mission button starts exactly this: no choice of start, time or weather.
Granit is the command post, Yantar the tower, 521 the player. The target never answers and never reacts: whether its crew refuses or cannot answer stays open.

Pattern: what Soviet pilots were expected to do before a shot, as told in accounts of KAL 007 (1983): rock the wings, call on the emergency frequency, fire a warning
burst, then an order from the ground, fall back, lock, launch (theweek.com, secondary). A T-39 over East Germany in 1964: signals and a warning shot,
according to Moscow (Wikipedia, secondary). The shot at an SR-71 is fiction.

Times are ESTIMATED. "Contact" is the moment when the player has come within 1 km behind the target.

| # | Stage | Time | What the player does | What leads on |
|---|---|---|---|---|
| 1 | Briefing | | Reads the text; opening shot (M6.5) | Click |
| 2 | Alert | 0 | In the cold cockpit. Yantar: line A1 | At once |
| 3 | Start | about 10 min | Cold start, taxi, take-off, as in M5 | Lift-off. The clock of the target starts |
| 4 | Climb | lift-off + 25 s | Granit takes over: A2. Cues through the cloud, radar silent, radio silent | Contact |
| 5 | Identify | contact | B1. Goes to 300 m, looks at it, reports: B2 | Within 500 m for 10 s, and the report |
| 6 | Signal | + 0:45 | B3. Rocks the wings beside it and calls it on 121.5: B4 | Wings rocked and call made, then 30 s of silence |
| 7 | No answer | + 2:00 | Reports: B5 | The report |
| 8 | Warning | + 2:10 | C1. Moves out beside the target, fires a burst past it, reports: C2 | A burst that does not hit, and the report |
| 9 | Fall back | + 3:00 | C3. The cues change to 3 km behind | More than 2.3 km |
| 10 | Lock | + 5:10 | D1. Radar on, Tab, reports the lock: D2 | Lock |
| 11 | Fire | + 5:30 | D3. Enter | Launch |
| 12 | Hit | + 5:45 | Sees it burn and fall, reports: D4 | Hit. A miss: D5, and again with the second missile |
| 13 | Home | | E1. Direction, talk-down, landing, taxi, shutdown | Engines off at the stand |
| 14 | Debrief | | Result, times, what went wrong | |

Lines. Draft: the Russian is not checked by a Russian speaker; short, as on the radio

| Line | Who | Russian | English subtitle |
|---|---|---|---|
| A1 | Yantar | 521-й, я Янтарь. Тревога! Неопознанный самолёт над Балтикой, идёт к границе ГДР. Запуск и вылет немедленно. | 521, this is Yantar. Alert! Unidentified aircraft over the Baltic, heading for the East German border. Start and take off at once. |
| A2 | Granit | (exists: `c.takeover`) | I have control. Follow the guidance cues. Keep radio silence. |
| B1 | Granit | 521-й, цель перед вами. Сблизиться и опознать. | 521, target ahead of you. Close in and identify. |
| B2 | 521 | Гранит, цель опознал: SR-71, американский. Правый двигатель не работает. | Granit, target identified: SR-71, American. Right engine dead. |
| B3 | Granit | 521-й, подать сигнал «следуй за мной». Вызвать на аварийной частоте. | 521, signal "follow me". Call it on the emergency frequency. |
| B4 | 521 | (English, Russian accent) | American aircraft, you are in East German airspace. Follow me and land. |
| B5 | 521 | Гранит, цель не отвечает, на сигналы не реагирует. | Granit, target does not answer, no reaction to signals. |
| C1 | Granit | 521-й, предупредительная очередь. По цели не стрелять. | 521, warning burst. Do not fire at the target. |
| C2 | 521 | Гранит, очередь выполнил. Цель курс не меняет. | Granit, burst fired. Target holds its course. |
| C3 | Granit | 521-й, отойти на три километра. Ждать команды. | 521, fall back to three kilometres. Wait for orders. |
| D1 | Granit | 521-й, включить излучение. Захват цели. | 521, radar on. Lock the target. |
| D2 | 521 | Захват есть. | Locked. |
| D3 | Granit | 521-й, цель уничтожить! | 521, destroy the target! |
| D4 | 521 | Пуск произвёл. Цель уничтожена. | Missile launched. Target destroyed. |
| D5 | Granit | 521-й, промах. Повторить пуск. | 521, missed. Fire again. |
| E1 | Granit | 521-й, задание выполнено. Возвращайтесь на аэродром. | 521, mission accomplished. Return to the airfield. |
| X1 | Granit | 521-й, выключить излучение! Команды не было. | 521, radar off! You had no order. |
| X2 | Granit | (exists: `c.gone`) | The target has left our airspace. Break off, return to the airfield. |

Rules
- The orders lead the cues, not the radar switch. The switch still works: radar on before D1 brings X1 and a remark in the debrief, but does not change the cues.
  In the trials and the Sandbox the switch goes on leading the cues, as built in M6.3b.
- The player's reports are rows of the radio menu, as in M5; the row that is due is marked. D2 and D4 come by themselves.
- Granit repeats an order that is not followed, a few times and not without end.
- Orders to shoot are given only while the target is in East German airspace. Identification may begin before it enters.

Failed
- Crash. Take-off too late. The target leaves East German airspace.
- A missile before D3, or a burst that hits the target.
- Both missiles gone without a hit.
- A burst before C1 is no failure, but is noted in the debrief.

Time at the target
- Measured on 2026-12-29 with the scripted pilot, storm, seeds 1 to 8, player at 300 m: the target leaves 4:14 to 5:39 later. It is in East German airspace for 9:39 to 9:54,
  but the player reaches it more than 4 minutes after it has entered.
- The script needs about 6 minutes from contact to hit without a mistake. Aim: at least 8 minutes from contact to the border, for every seed.
- So the two must meet earlier: a longer way in before the border for the target, a later start of its clock, or another route. To be measured in M6.4a.

**M6.4a ☑: course of the mission**
- Mission button on the Missions screen, above the trials. The trials stay there for testing until M6.5 (user's decision, 2026-12-29).
- Stages as a tested state machine, data in `data/missions/`, all lines as subtitles, checklist phase for the intercept, time at the target.
- Tests: the scripted pilot flies the whole mission; every stage waits for its condition; at least 8 minutes at the target.

As built (2026-12-30)
- `src/intercept/Mission.ts`: the stages as a state machine that only reads the flight. Its values and the start options of the button are in
  `data/missions/night-intercept.json`, all ESTIMATED. `session.mission` is null in the Sandbox and in the trials. Address: `?mission`.
- The player's four reports are rows 5 to 8 of the radio menu, from the contact to the warning burst. Only the one that is due can be chosen.
- An order that is not followed is said again three times. "Signal", "warning burst" and "destroy" wait until the target is in East German airspace.
- Rocking the wings: three swings of 15° or more to alternating sides within 12 s, within 1 km of the target.
- For the warning burst the cues lead 120 m out to the right of the target, so that a burst straight ahead passes it.
- Checklist: phase "Intercept" between take-off and landing (`data/procedures/mig29a-intercept.json`), only in the mission.
- The 16 new lines are marked `unvoiced` in `phrases.json` and stay on the screen for the time it takes to read them. They are shown even with subtitles off, until M6.4b.
- `mission.remarks` notes radar, burst or launch without an order, and a burst that had the target in the line of fire. Only the radar brings a line now (X1); M6.4c judges the rest.

Time at the target
- The target has a longer way in: 490 s more (390 s before the heading fix) over the open Baltic, from the east-north-east, before the old route begins. The trials keep the old route.
- Scripted pilot from the runway, storm, seeds 1 to 40: contact 13:40 to 15:15 after lift-off, then 8:24 to 10:28 until the target leaves. All 40 hit it, about 4:30 after the contact.
- A straight extension of the first leg led through Polish airspace with some seeds, and the guidance took that for East Germany. Both corrected.

Results
- 610 automated tests and the build pass. After the hit the scripted pilot also lands by talk-down in the storm (one seed).
- Seen in headless Chrome with a software renderer: button, alert in the dark cockpit, first report, checklist (`tools/intercept/mission.py`). Nothing new is drawn in the scene; fps not measured.

Known limits
- No scripted pilot flies from the cold start through taxi to take-off, or from the landing to the stand: these parts are tested separately or only as a state.
- A hit without an order, or both missiles gone, has no line of its own yet: M6.4c. After two misses the mission waits until the target has left.
- A player who follows the cues late has less than 8 minutes.

After the user's play check (2026-12-30)
- Fault: the heading cue jumped by more than 100° on the way to the target. In a trial with 600 simulated, not very exact pilots it did so in 586 flights, and 292 were called back out of a
  long turn. Causes: a player only a little early was sent 110° off the target's course, and the planned turn was shown in one step.
- Now: who is early and already flies across the target's course holds his track; a long turn keeps its way round; the cue stands at most 45° from the nose and moves on with it.
  The same 600: jumps in 7 flights, called back in 8, reached as early as before. Test in `tests/guidance.test.ts`. Trials and mission share this guidance.
- Granit's reminder for the heading no longer comes while the player turns the way he was told.
- Speed 0 while taxiing is no fault: the HUD shows airspeed, and in the storm the wind (14 m/s) comes from behind on the way to runway 07. Rolling with it at 20 to 40 km/h, there is no
  flow from the front. Left as it is. The user was offered ground speed on the HUD while taxiing and has not asked for it.

**M6.4b ☑: voices**

This section is the specification. Branch `m6.4b` from `main`. Nothing in the course of the mission changes.

What is recorded: the 16 lines marked `unvoiced` in `data/radio/phrases.json`, texts as in the script above

| Voice | Lines |
|---|---|
| Yantar (`gc`), line at the stand | A1 `g.alert` |
| Granit (`command`), radio | B1 `c.identify`, B3 `c.signal`, C1 `c.warn`, C3 `c.back`, D1 `c.lock`, D3 `c.fire`, D5 `c.again`, E1 `c.home`, X1 `c.radarOff` |
| 521 (`pilot`), radio | B2 `p.int.identified`, B4 `p.int.call`, B5 `p.int.silent`, C2 `p.int.burst`, D2 `p.int.lock`, D4 `p.int.destroyed` |

A2 and X2 have their recordings already (`c.takeover`, `c.gone`).

How
- Offline voices and radio effect of M5: `tools/radio/make_phrases.py` writes the lines, `tools/radio/build_voice.py --missing` records only what has no clip. Existing clips stay as they are.
- Check the stress of every new line from the phonemes, and correct it in `ST` where it is wrong (`tools/radio/README.md`). Look also at "ГДР", "SR-71" and "Янтарь".
- Audio and subtitle come from the same entry. Every Russian clip is checked with the speech recogniser of M5.
- B4 is the first English line: try the Russian pilot voice on the English text written in Cyrillic, for a Russian accent. Make a few versions and send them to the user, who
  chooses by ear. The Russian recogniser cannot judge this line. Its subtitle stays as it is.
- Remove the `unvoiced` mark from the generator and the data. The rule in `src/radio/subtitle.ts` that shows a line without a clip even with subtitles off then no longer applies to any line.
- `tests/radio.test.ts` again demands a clip for every line. Update the tests that use `c.fire` as the example without a clip (`tests/mission.test.ts`).
- Real clips are longer or shorter than the reading time used until now: run the scripted mission again. Still at least 8 minutes at the target, orders in the right order.
- Loudness as in M5: orders understandable at full power, voice warnings go first. Clip count and size into the notes; CREDITS.md if anything new is used.

Not in this step
- Failures, the debrief and lines for them (a hit without an order, both missiles gone): M6.4c. Opening shot and trumpet: M6.5.

Acceptance
- The user hears samples of all 16 lines, with the versions of B4, before the play check.
- The user plays the mission and accepts voices, wording and loudness. Also to look at in that flight: the heading cue after its fix, on the way to the target.

As built (2026-12-30)
- 16 new clips, 229 in all, 4.6 MB for all radio audio. The clips recorded before are unchanged. Same voices and radio effect as in M5, so nothing new in CREDITS.md.
- B4: the user chose version 3 of 4 by ear: strong Russian accent, slow, with pauses between the parts. It is written in Russian sounds, not in Cyrillic: Cyrillic put the
  stress wrong ("AmeriKAN"). A light accent was not possible, because this voice knows only Russian sounds. The clip is the very take the user heard; a new
  recording would sound different, so do not record it again without asking (`tools/radio/README.md`).
- Stress was right in all 15 Russian lines. Other sounds were wrong and are corrected in `ST_MISSION` in `make_phrases.py`, for these lines only: a hard l in "цель", "двигатель" and
  "предупредительная", a stray symbol in "включить" and "выключить", "над" spoken as "нат", a weak end of "выполнил". A comma keeps "я" and "Янтарь" apart.
- `build_voice.py`: `SLOWER` for single slow lines (A1 and B4), `ENGLISH` for lines the recogniser cannot judge.
- The `unvoiced` mark is gone. With subtitles off the orders are now heard only. A line without a clip would still be shown; there is none.

Results
- Speech recogniser on the finished clips: 11 of the 15 Russian lines word for word. The others: A1 without "я"; SR as "ср"; "выполнин" for "выполнил" in C2; "промох" for "промах", which sounds the same.
- An English recogniser understood B4 except for the last word: "love" instead of "land".
- Loudness of the clips as in M5 (-17 dB), on the same path through the mixer. Not measured again against the engines at full power.
- Length 0.9 to 8.8 s. Orders of Granit are 0.2 to 1.6 s longer than the reading time used before, most reports of the pilot shorter.
- Scripted mission from the runway, storm, seeds 1 to 40, before and after: contact 13:40 to 15:15 after lift-off and 8:24 to 10:28 at the target, both unchanged; hit 4:24 to 4:43
  after the contact, before 4:26 to 4:41. All 40 hit, stages and orders in the right order, no remarks.
- 610 automated tests and the build pass. Headless Chrome: all 229 clips load, the alert plays with subtitles off. The other new lines were not played in the browser.

Known limits
- The Russian is still not checked by a Russian speaker.

After the user's play check (2026-12-30)
- The whole mission flown; voices, wording, loudness and the heading fix accepted.
- Backspace restarted the mission at once, and the user lost a flight to a slip. It now pauses the flight and asks, with "Keep flying" preselected; a second Backspace does nothing.
  In every flight, Sandbox included. After a crash it restarts at once, as the message there says. Restart in the pause menu does not ask. Test in `tests/session.test.ts`.

**M6.4c ☑: failures and debrief**

This section is the specification. Branch `m6.4c` from `main`. The user accepted the proposal and the debrief sample on 2026-12-30.

Progress (update with every commit; a new chat starts here: `git checkout m6.4c`)
- [x] Five new lines recorded, each recognised word for word
- [x] The user has heard and accepted them (2026-12-30)
- [x] Failures, debrief, photographs, tests, measurements
- [x] Played and accepted by the user, merged into `main`

Decided by the user (2026-12-30)
- Failed in the air: Granit says so and orders him home; the debrief comes after the shutdown at the stand. A flight ended early from the Esc menu goes back to the main menu as now, without a debrief.
- After a crash the debrief comes straight away, a few seconds after the impact.
- 20 minutes from the alert to take-off. Yantar reminds him once at 15 minutes. Values in `data/missions/night-intercept.json`.
- Soviet school marks: 5 excellent, 4 good, 3 satisfactory, 2 failed. One mark less for each noted mistake; a failure is always a 2.
- The debrief is a paper document like the technical file of the aircraft and the weapon.

Failures, each with its line and its test

| Failure | What happens |
|---|---|
| Crash, at any time, also on the way home | Debrief |
| Not in the air 20 minutes after the alert | Yantar calls it off; debrief at once |
| Target leaves East German airspace | `c.gone` (exists), home, debrief |
| Missile launched before D3, hit or miss | New line, home, debrief |
| Burst that hits the target, before D3 | New line, home, debrief |
| Both missiles gone without a hit | New line, home, debrief |

- Noted, no failure: radar on before D1, a burst before C1. `mission.remarks` has both; the first failure counts, and it stays one whatever follows.
- After a failure there are no more orders to shoot, and the cues of the intercept end.
- `burstAtTarget` is noted at any time now: after D3 it must not count.

New lines. Draft, not checked by a Russian speaker; recorded as in M6.4b, and the user hears them first

| Id | Who | Russian | English subtitle |
|---|---|---|---|
| `g.hurry` | Yantar | 521-й, поторопитесь! Цель подходит к границе. | 521, hurry! The target is nearing the border. |
| `g.tooLate` | Yantar | 521-й, отбой. Вылет отменяю. | 521, stand down. Take-off cancelled. |
| `c.noOrder` | Granit | 521-й, пуск без команды! Возвращайтесь на аэродром. | 521, you launched without an order! Return to the airfield. |
| `c.hitTarget` | Granit | 521-й, вы стреляли по цели без команды! Возвращайтесь на аэродром. | 521, you fired at the target without an order! Return to the airfield. |
| `c.empty` | Granit | 521-й, ракет больше нет. Возвращайтесь на аэродром. | 521, no missiles left. Return to the airfield. |

Debrief: look as in `docs/m6.4c-debrief/sample.jpg`, a successful flight with invented figures. Its text and extra styles are in `sample.html` beside it, on top of `.techfile` and `.paper` in `src/style.css`
- Text in English. Whole sheet visible at 1280 × 720 without scrolling. Buttons: Fly again (the same mission), Main menu.
- Every figure comes from the flight: `mission.began`, weapons, fuel, touchdown. A stage that was not reached shows a dash.
- Two photographs from the flight itself, black and white like gun camera film, with cross, aircraft number and time: at the report "target identified", and about a second after the hit. Each is
  one extra small picture of the scene with a narrow view, without cockpit and HUD. Measure what that frame costs on all presets. Without the moment there is no photograph.
- Failed: red stamp "Mission failed", the reason under Result, mark 2. Remarks lists the noted mistakes.
- Sandbox and trials have no debrief.

Tests
- Every failure by itself, and two after each other; marks 5, 4, 3 and 2; the limits of 15 and 20 minutes; no debrief outside the mission or after a flight ended early; "Fly again" gives a fresh mission.
- The scripted pilot still flies the whole mission without a remark: mark 5.

Acceptance
- The user hears the new lines, sees the debrief of a good and of a failed flight, and plays it. Merge into `main` only then.

As built (2026-12-30)
- `Mission.failure` holds the first failure, `Mission.times` and `began` the times, `Mission.ended` says when the debrief opens. Limits and texts: `takeOff`, `photos` and `debrief` in
  `data/missions/night-intercept.json`. The paper: `src/intercept/debrief.ts` (what it says) and `src/ui/menu/DebriefView.ts` (how it looks).
- The debrief opens 3 s after the battery is switched off at the stand, because the checklist goes on after the engines have stopped. Who leaves the battery on gets it 2 minutes after the engines.
  After a crash 3.5 s, before the tower would call; after a cancelled take-off 5 s, when the line has been said.
- The two lines of Yantar sound like the radio, but are heard without power as well, like the alert. The player's "copy" follows Granit's three.
- After a failure the cues end and the target flies on. A missile already on its way can still hit; the debrief then has the time of the hit, and the flight stays failed.
- A crash is always a failure, also after the hit. If something else failed first, that is the result and the crash stands under Remarks.
- "Time to border" is the time that was left when the target was hit; its route is flown once more in big steps to find it.
- Photographs: `src/render/GunCamera.ts`, one extra drawing into a corner of the picture before the frame is drawn over it. From the pilot's eye towards the target; the own aircraft is hidden.
  Width per preset 480 / 640 / 960 pixels (`photo` in the presets).
- When the paper opens, the sheet has the focus, not a button: a brake key still held must not start the next flight. Esc leads to the main menu.

Results
- 624 automated tests and the build pass. The scripted pilot flies the mission with five seeds: mark 5, no remarks.
- One photograph costs one frame: at most 8 draw calls, and 11,100 / 20,700 / 44,300 triangles on Low / Medium / High. Its time in milliseconds was not measured: no graphics chip here.
- Seen in headless Chrome with a software renderer, in a shortened flight (`tools/intercept/debrief.py`): both papers fit into 1280 × 720 on all presets, Fly again, Esc.
  Pictures: `docs/m6.4c-debrief/good-high.jpg` and `failed-high.jpg`.

Known limits
- A target that has left before the missile reaches it counts as gone, even if the missile was launched on order and hits a moment later.
- What is fired after a failure is counted under "Missiles used" and "Rounds used", but has no time of its own.
- A player who stops the engines anywhere but at the stand gets no debrief; he can end the flight in the Esc menu.

### M6.5 — Opening and tuning ☐

- Camera shot, trumpet (free licence or an original piece, approved by the user by ear) with its own
  volume, difficulty, fps on all presets.
- Last of all, the trials leave the Missions screen: they are for testing and no part of the finished game. They stay reachable by address for tests.

Acceptance of M6
- The user plays from cold start to shutdown without leaving the cockpit view, and accepts it.
- 30 fps target on Low, including the launch; 24+ near the airfield.

## M7 — Release polish ☐

- Key and joystick rebinding, and training for cold start, take-off and landing, and
  intercept. (Main menu and settings were moved forward to M4.4b.)
- Visual, sound and flight-feel fixes from play notes.
- Loading time and download size kept small for café use.
- Benchmark on every preset; credits, sources and controls documented.
- High tested on a stronger PC, with the result in the log; first-run detection of the
  best preset. (Both moved here from M4.5.)

---

## Future — not now

Start only after M7, one at a time, each with its own plan.

- **Missions:** armed intruders, an intruder that complies and is escorted,
  pairs, patrol. The cheapest additions.
- **More sensors and weapons:** IRST, helmet sight, SPO-15, R-73, R-60M, the cannon as a weapon (its warning burst is M6.3e), flares and chaff.
- **Ultra preset** for a stronger PC.
- **More airfields** on the Baltic map, smaller than Damgarten.
- **Enemy fighters** that react to a violation of their airspace.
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
| 2026-12-25 | M4 split into M4.0-M4.5, ordered: fixes, aircraft model, sound, airfield, map, then extras | User's priorities; one milestone was too large to check. |
| 2026-12-25 | Mouse movement looks around, wheel zooms only, centre dot selects controls | User found arrow keys and right-drag inconvenient. |
| 2026-12-25 | Lower fps accepted for a realistic airfield; floor 24 fps on Low | User's choice; the floor figure is ESTIMATED. |
| 2026-12-25 | No export/import; other PCs use git pull | User is happy to start from the beginning each time. |
| 2026-12-25 | Weather, time of day and presets are extras, but due before M6 | User's priorities; the M6 mission needs night and rain. |
| 2026-12-25 | U releases the cursor, T held looks around with mouse-as-stick on | Both keys were free; T is in reach of the left hand while the right is on the mouse. |
| 2026-12-25 | Exterior model: FlightGear MiG-29 (9-12), not a model from a commercial game | Exact variant, already rigged, fits the Low budget, open licence. Models from commercial games may not be reused. |
| 2026-12-25 | If the game is given to others or published, its source is released under GPL-3.0 or later | Required by the model's licence. Private use has no such duty. |
| 2026-12-25 | Sound: layered loops whose volume and pitch follow the simulation, mostly real recordings | One recording per state would jump audibly; layers change smoothly with RPM, power and speed. |
| 2026-12-25 | Before any public release, settle the origin of the F-16 recordings or replace them | That project is GPL but does not say where each recording came from. |
| 2026-12-25 | Cockpit revamp added as M4.2b, after sound and before the airfield | User's request: faults in the canopy, lamps and floor, and a better, more organised look. |
| 2026-12-25 | Cockpit from the FlightGear 9-12, dark grey; DCS World pictures only as a reference for the mood | Complete, real layout under an open licence; the DCS cockpit itself may not be copied. |
| 2026-12-25 | Cockpit may use 70k triangles on Low, total limit 230k | The exterior's 30k cost 1.3 ms per frame on the i3-N305, so about 3 ms is expected (ESTIMATED). |
| 2026-12-26 | Graphics presets built in M4.3 instead of M4.5; everything after it has a quality per preset | User's choice: the map and weather can then be designed for the presets from the start. |
| 2026-12-26 | Changing the preset reloads the game | Antialiasing cannot be changed while running, and it is much simpler. |
| 2026-12-26 | Damgarten layout from OpenStreetMap, details estimated | The real layout is free and still mapped; the user does not need an exact copy. |
| 2026-12-26 | Start outside, in front of a shelter | User's choice; the crew and vehicles are visible, and MiG-29s did not fit the shelters at many bases (robdebie.home.xs4all.nl; not confirmed for Damgarten). |
| 2026-12-26 | Ground crew built from the CC0 MakeHuman body, fixed poses | No free Soviet technician found; the user needs no animation. |
| 2026-12-26 | The ground of the airfield is one layer without overlaps | No flicker between runway, markings and grass, and no hidden pixels to pay for. |
| 2026-12-26 | Airfield pad at 120.25 m until M4.4, placeholder landscape moved with the runway | Flight results stay comparable; the placeholder hills at the true place would bury the field. |
| 2026-12-26 | Aircraft outline sampled every 0.6 m for collisions | A few points let a mast pass through a wing. |
| 2026-12-26 | Chase camera shortens in front of buildings | At the start stand it was inside the shelter. |
| 2026-12-26 | Weather (M4.5) after the map and before ground control; sky and haze already in M4.4 | User agreed: haze decides how the map looks, clouds and rain need their own performance tests. |
| 2026-12-26 | Mission area between Rügen and Bornholm | User agreed. Soviet fighters from East Germany did intercept over the Baltic (Finow's MiG-25s against the SR-71, Wikipedia). Between Rügen and Sweden only 28.6 km are free. |
| 2026-12-26 | Foreign airspace gives a message only | User's choice; enemy fighters are far future. |
| 2026-12-26 | Land and sea drawn as one surface | Two surfaces would flicker in the distance: the depth buffer resolves only hundreds of metres at 70 km. |
| 2026-12-26 | Land cover of 2021 accepted, bridges and Peberholm removed | No free land cover of 1989 at this detail was looked for; the difference is small from the air. |
| 2026-12-26 | Touching water is a crash | User's choice; until then the aircraft could roll on the sea. Known by the height of 0 m, so the simulation needs no land cover. |
| 2026-12-26 | Main menu moved forward from M7 to M4.4b, before the weather | User's choice: the number of options needs it, and M4.5 then needs no temporary picker. |
| 2026-12-26 | Four times of day instead of any time | User's choice; four looks can be tuned and tested one by one. |
| 2026-12-26 | Pause menu has its own settings page with volume, mouse and brightness; graphics only in the main menu | User changes volume and mouse sensitivity while flying; a new preset needs a reload. |
| 2026-12-26 | Aircraft page in English, blueprint labels in Russian | User's choice; the Russian is decoration only. |
| 2026-12-26 | Blueprint drawn from our own exterior model | Matches the aircraft in the game; no licence question. |
| 2026-12-26 | Close-ups in the menu may cost more than the chase view | User's choice: closeness and full resolution matter more than equal cost in the menu. |
| 2026-12-26 | M4.5 split into M4.5a (time of day, lights) and M4.5b (weather) | User agreed: faults are easier to place, and weather is specified with the night's fps figures known. |
| 2026-12-26 | Direction needle and distance to Damgarten, without tuning | User agreed: without ground control and radios the airfield could not be found at night or in cloud. |
| 2026-12-26 | High may fall below 24 fps in bad weather on the target laptop | User agreed: High is not cut back for a laptop it is not meant for. |
| 2026-12-26 | Clear is calm, rain is landable with practice, storm is really difficult | User agreed; clear weather also keeps earlier flight results comparable. |
| 2026-12-26 | Test on a stronger PC and first-run detection moved from M4.5 to M7 | User agreed: neither is needed for the weather, and the first would keep M4.5 open. |
| 2026-12-27 | Clear night a little brighter; rain and storm darker at every time of day | User's wish after playing M4.5a. |
| 2026-12-27 | Rain on the canopy is the most important part of the weather; weather gets its own volume | User's priority: immersion. |
| 2026-12-28 | M5 is tower and ground crew only; intercept control moves to M6 | User's choice: the Sandbox needs only the standard calls, the mission gets its own, larger ground control. |
| 2026-12-28 | Ground control answers for the ground crew too, on the radio menu (`\`) | User's choice; one menu for everything that is said. |
| 2026-12-28 | Clearances are spoken, never enforced; the checklist says when they are due | User's choice: an aesthetic matter, but a player without experience should know when to call. |
| 2026-12-28 | Before any public release, settle the terms of the synthetic voices or replace them | The licence of the warning voice's recordings is unknown. |
| 2026-12-28 | M6 split into M6.1-M6.5, storm landing first | It carries the largest risk. The user has landed in the storm by hand; the scripted pilot never has. |
| 2026-12-28 | Mission in the storm instead of rain; target above the cloud at about 10,500 m | User's wish for a storm; the storm's cloud ends at 9,000 m, so the target can be seen in clear air. |
| 2026-12-28 | Target inside the 12-mile limit off Rügen, no longer between Rügen and Bornholm | Only there is it in East German airspace, which also gives the time limit. |
| 2026-12-28 | Only the radar and the R-27R; other sensors and weapons later | User agreed: the target is unarmed. |
| 2026-12-28 | Guidance by silent cues on the HUD; voice for the handover, corrections and the final orders | User's philosophy for the mission: silent until the end. |
| 2026-12-28 | Mission of 25 minutes or more, full cold start | User's choice: more game time. |
| 2026-12-28 | Target is an SR-71 with a failed engine, not an RC-135 | User's favourite aircraft. A healthy one cannot be caught by a MiG-29; a damaged one over the Baltic is a real event of 1987, though without a MiG-29 and without a shot. |
| 2026-12-28 | Landing in the storm stays as difficult as it is | User's choice after about 50 tries: it should take a skilled pilot. |
| 2026-12-28 | Each step of M6 gets its own chat | User's wish; this plan and CLAUDE.md carry what the next one must know. |
| 2026-12-28 | The target flies west along the coast instead of staying north-east of Rügen | About 115 km of East German airspace instead of a corner of it: room for a fair time limit. Accepted with M6.2. |
| 2026-12-28 | Dry thrust reduced above 4,000 m | The aircraft flew supersonic without afterburner. Accepted with M6.2. |
| 2026-12-28 | Command post spoken by the pilot's voice, much deeper | The fourth Russian Piper voice, "ruslan", is not known to be free. |
| 2026-12-29 | Fire from about 3 km, not from the 300 m of the identification | The shortest shot of the R-27R is about 2 km. 4 km would cost more of the time before the target leaves. |
| 2026-12-29 | No manual steering of the radar scan | User agreed: with one target it adds work but no decision. |
| 2026-12-29 | Weapons in the Sandbox, as a choice; None stays the default | User's wish; earlier flight results stay comparable. |
| 2026-12-29 | Missiles always shown on the aircraft in the main menu, and a Weapons document in its technical file | User's wish. One data file per weapon, only the R-27R for now. |
| 2026-12-29 | M6.3 split into M6.3a-d, each with its own branch and acceptance; full radar kept | User's decision after safety checks stopped several replies: nothing gets lost. The simple version only if all else fails. |
| 2026-12-29 | Missile's flight first as its own object, the simple version only if a safety check stops that | User's wish for realism. Done last, so that the rest of M6.3 does not depend on it. |
| 2026-12-29 | The target never answers | User's choice; it fits the briefing, and leaves open whether the crew refuses or cannot. |
| 2026-12-29 | A warning shot before the missile, already in M6 and not after M7 | User's decision: it belongs to a realistic interception. Not a missile, because only two are carried. |
| 2026-12-29 | In the mission the orders lead the cues, not the radar switch | User's wish: ground control leads first to the identification, then to the shot. |
| 2026-12-29 | M6.4 split into M6.4a-c; the mission button always starts at night, in the storm, cold and dark | User's decision. The voices come last but one, because they depend on the script. |
| 2026-12-29 | Warning shot with the real cannon, simple form; flares only if that is stopped | User's choice: tracers were the usual Soviet warning. |
| 2026-12-29 | Missiles in the Sandbox are fired freely, without target, cues or lock | User's decision: with the SR-71 in the Sandbox the mission would have nothing new. The real missile needs a lock. |
| 2026-12-29 | The trials stay in the menu until M6.5 | User's decision: useful for testing, but no part of the finished game. |
| 2026-12-30 | After a failure in the air the player flies home; 20 minutes to take-off; Soviet school marks in a debrief that looks like the technical file | User's decisions for M6.4c. |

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
- 2026-12-25 — M2 and M3 played by the user: gameplay and performance reported
  good, no fps figures given. To fix in M4.0: mouse look and zoom are
  inconvenient; the touchdown message appears in taxi turns at about 30 km/h
  and stays too long.
- 2026-12-25 — M4.0 built: mouse look with Pointer Lock, centre dot as pointer,
  wheel zoom only, held knobs repeat, sensitivity setting; touchdown message
  only for real landings, 4 s, once. Checked in headless Chromium: capture and
  release, dot, tooltips, clicks, zoom, mouse-as-stick, crew menu by mouse. Not
  yet checked on the target laptop, and no fps figure recorded.
- 2026-12-25 — User play check: hard landings came from cutting power early and
  flaring late, not from a fault; landing works with the corrected technique.
  The shutdown step "taxi back to the stand" seemed never to complete: it needs
  a stop within 40 m of the cold-start position, which nothing marked. Added a
  painted stand with a lead-in line and four flags (one draw call, under 200
  triangles); it moves to the real airfield in M4.3. CLAUDE.md now has the new
  Low budget and fps floor.
- 2026-12-25 — M4.1 built: FlightGear-derived MiG-29A exterior, rig driven by
  the simulation, flames, chute, ground shadow, credits screen. 165 tests and the
  build pass. Compared with `preview.jpg` in Chromium on an i3-N305, parked and in
  flight: paint, markings, gear, canopy, chute and flames agree. Lighting is a
  little darker than in the preview, from the scene's own lights.
  47-60 fps (vsync), 71-93 draw calls, 102-124k triangles in the chase view,
  headless Chromium; 60 fps at the start of the benchmark. Switching to the
  chase view does not stutter on the model's account (previous build measured
  alongside). fps in the user's own browser still to be recorded.
- 2026-12-25 — M4.2 built: 45 sounds and the supplied mixer driven by the
  simulation, clicks for every cockpit control, volume settings, credits. 189
  tests and the build pass. Checked in headless Chromium on an i3-N305: all 45
  sounds load, 31 loops run, pause mutes, no console errors, 0.2-0.3 ms per frame,
  60 fps.
- 2026-12-25 — M4.2 accepted by the user in play. fps in the user's own browser
  still to be recorded.
- 2026-12-25 — M4.2b built: FlightGear cockpit driven by the simulation, old
  geometry removed, airbrake switch, brackets, stick key, flood lamps. 233 tests, the
  gap check and the build pass. Pictures ahead, down, left, right, up and behind
  agree with `preview.jpg`; the outside light makes the panels slightly lighter.
  Production build, headless Chromium, 1280 × 720, i3-N305, no vsync, old → new
  mean frame time: cold start 2.9 → 3.4 ms, airborne 2.7 → 3.6 ms (about 280-300
  fps). When the processor throttles, both take 5.5-9 ms (115-180 fps). Whole
  scene in the cockpit view: 87-93 draw calls, 150-155k triangles. fps in the
  user's own browser still to be recorded.
- 2026-12-26 — M4.3 built in five commits: presets, airfield, ground crew,
  collisions, credits. 261 tests and the build pass. Low against the build before,
  mean frame time without vsync: stand 3.7 → 4.0 ms, low over the field 4.1 → 4.8 ms
  (cockpit). At most 180k triangles and 112 draw calls on Low, 234k and 137 on
  Medium, 328k and 149 on High. Fixed while building: ground queries were slow with
  the new layout (27 → 19 µs per physics step), terrain showed through the paving in
  high distant views, the chase camera sat inside the shelter. Not yet played by the
  user; fps in the user's own browser still to be recorded.
- 2026-12-26 — M4.4 built in four commits: heights, landscape, airspace message,
  credits. 275 tests and the build pass. Low against the build before: up to 1.5 ms per
  frame slower at 5,000 m, not slower at the airfield, 60 fps with vsync in every view
  measured. At most 171k triangles and 105 draw calls on Low, 277k and 152 on Medium, 498k
  and 213 on High. Fixed while building: the terrain lost its detail for several frames
  when its cache was full. Not yet played by the user; fps in the user's own browser
  still to be recorded.
- 2026-12-26 — Water is a crash (user's decision after M4.4). 279 tests and the build
  pass.
- 2026-12-26 — M4.4 flown and accepted by the user. No fps figure given.
- 2026-12-26 — M4.2b checked and accepted by the user. fps in the user's own browser:
  about 32 on High, higher on Low (no figure given); acceptable to the user.
- 2026-12-26 — M4.4b (main menu) planned with the user and placed before M4.5.
- 2026-12-26 — M4.4b built: menu, Sandbox, pause menu, settings, technical file. 310
  tests and the build pass. The menu appears about 0.5 s sooner than the old game did.
  Close-ups in the menu cost more than the chase view. Not yet played by the user.
- 2026-12-26 — M4.4b tested in play and accepted by the user; M4.4 is complete. M4.5 is next.
- 2026-12-26 — M4.5 discussed with the user and split into M4.5a and M4.5b.
- 2026-12-27 — M4.5a (time of day and lights) built: four times of day, airfield, town,
  aircraft and cockpit lights, needle and distance to Damgarten, message about missing
  hardware acceleration. 344 tests and the build pass. Not yet played by the user.
- 2026-12-27 — M4.5a played and accepted by the user: about 30 fps on High at night in the
  user's own browser. M4.5b (weather) specified.
- 2026-12-27 — M4.5b (weather) built: wind, gusts, wet ground, clouds, rain, drops on the
  canopy, lightning, weather sound. 392 tests and the build pass. The user judged sound and
  light right at the stop before the work on fps; nothing had to be cut for it. Fixed while
  building: single drops clipped at speed, and the warning tone was drowned by near thunder.
  Not yet accepted in play.
- 2026-12-27 — M4.5b accepted by the user; M4.5 and M4 are complete. M5 is next.
- 2026-12-28 — M5 (ground control) built: radio menu, Russian voices for pilot, ground control and
  voice warnings, subtitles, five calls in the checklist. 427 tests and the build pass. Checked in
  headless Chromium. Not yet played by the user.
- 2026-12-28 — M5 played and accepted by the user. M6 planned with the user in five steps; M6.1 is next.
- 2026-12-28 — M6.1 built: talk-down by landing radar, on the radio menu in every weather. 454 tests and the
  build pass. Checked in headless Chromium.
- 2026-12-28 — M6.1 accepted by the user and merged; its 110 voice clips recorded. 455 tests. M6.2 is next.
- 2026-12-28 — M6.1 with voices played for several hours and accepted by the user, who landed in the storm.
- 2026-12-28 — M6.2 built on branch `m6.2`: damaged SR-71, guidance cues, command post, trial flights. 488 tests and the build
  pass. Checked in headless Chromium with a software renderer: menu, all four trials, restart, return. Not yet played by the user.
- 2026-12-29 — M6.2 played and accepted by the user, who found the HUD cues clear and helpful and landed back at Damgarten.
  Merged into `main`. About 60 fps on Medium and 42 on High close to the target. M6.3 is next.
- 2026-12-29 — M6.3 specified with the user, including weapons in the Sandbox, missiles on the aircraft in the menu and a Weapons
  document. Nothing built: a safety check stopped a reply in the first chat, before any code was committed. It continues in a new chat.
- 2026-12-29 — M6.3a (missile on the aircraft, in the menu, Weapons document) built, seen and accepted by the user, merged into `main`.
  501 tests and the build pass. M6.3 is split into M6.3a-d; M6.3b is next.
- 2026-12-29 — M6.3b built on branch `m6.3b`: radar, lock, launch, HUD and repeater screen, tones, Weapons in the Sandbox, two radar trials.
  525 tests and the build pass. Checked in headless Chromium with a software renderer. Not yet played by the user.
- 2026-12-29 — M6.3b played and accepted by the user, merged into `main`. 527 tests and the build pass. Script of the mission settled and written into M6.4.
  M6.3c is next, in a new chat.
- 2026-12-29 — M6.3c built on branch `m6.3c`: smoke of the dead engine, hit or miss, flash, fire, fall, delayed thud. 541 tests and the build pass.
  Checked in headless Chromium with a software renderer. Not yet played by the user.
- 2026-12-29 — M6.3c played and accepted by the user, merged into `main`. No fps figure given. M6.3d is next.
- 2026-12-29 — M6.3d built on branch `m6.3d`, simple version: a safety check had stopped the first chat. 550 tests and the build pass.
  Checked in headless Chromium with a software renderer. Not yet played by the user.
- 2026-12-29 — M6.3d played and accepted by the user, merged into `main`. 60 fps on High.
- 2026-12-29 — M6.3f built on branch `m6.3f`, played and accepted by the user, merged into `main`. 551 tests and the build pass. M6.3e is next.
- 2026-12-29 — Guidance fixed on branch `fix-guidance`: wrong heading close to, beside and ahead of the target. Played and accepted by the user, merged into `main`. 554 tests and the build pass. M6.3e is next.
- 2026-12-29 — M6.3e built on branch `m6.3e`: warning burst of the cannon, count of rounds, flash, tracer lights, rattle, line-of-fire check. 578 tests and the build
  pass. Checked in headless Chrome with a software renderer. Not yet played by the user.
- 2026-12-30 — M6.3e played and accepted by the user, merged into `main`. 30 fps on High. M6.3 is complete; M6.4a is next, on branch `m6.4a`.
- 2026-12-30 — M6.4a built on branch `m6.4a`: mission button, stages, orders as subtitles, reports on the radio menu, checklist phase, longer way in for the target.
  609 tests and the build pass. Checked in headless Chrome with a software renderer. Not yet played by the user.
- 2026-12-30 — M6.4a played through and approved by the user. Heading cue that jumped by more than 100° fixed on the same branch. 610 tests and the build pass. The fix is not yet played.
- 2026-12-30 — M6.4a with the heading fix merged into `main` on the user's request. M6.4b specified; it is next, on branch `m6.4b`, in a new chat.
- 2026-12-30 — M6.4b built on branch `m6.4b`: voices of the 16 mission lines, the English call in the version chosen by the user. 610 tests and the build pass; scripted
  mission with the real clip lengths, 40 seeds: at least 8:24 at the target, as before. Not yet played by the user.
- 2026-12-30 — M6.4b played through and accepted by the user, heading fix included. Backspace asks before it restarts. 611 tests and the build pass. Merged into `main`. M6.4c is next, on branch `m6.4c`.
- 2026-12-30 — M6.4c specified with the user, with a sample picture of the debrief in `docs/m6.4c-debrief/`. It starts in a new chat.
- 2026-12-30 — M6.4c built on branch `m6.4c`: six failures, five new lines accepted by the user by ear, debrief with marks and two photographs. 624 tests and the build pass.
  Checked in headless Chrome with a software renderer. Not yet played by the user.
- 2026-12-30 — M6.4c played and accepted by the user, merged into `main`. No fps figure given. M6.4 is complete; M6.5 (opening and tuning) is next.
