# M4.2 hand-over: aircraft sound

> Integrated on 2026-12-25. Sounds, loop points and licences are now in `data/aircraft/mig29a-sound/`, the mixer and player in
> `src/audio/`, the build script in `tools/mig29a/`. Paths below are those of the hand-over folder. Deviations are logged in
> `docs/PLAN.md` (M4.2).

Finished and to be integrated as it is: do not look for other recordings, redesign the mix or ask the user to choose.

| File | What it is |
|---|---|
| `assets/*.mp3`, `assets/sounds.json` | 45 sounds, 1.75 MB; the JSON holds the loop points |
| `src/mix.ts` | Pure functions: aircraft state to volumes, pitches, filters and one-off sounds. Unit-test this |
| `src/AircraftAudio.ts` | Web Audio player for that mix |
| `tools/build_sounds.py` | Built the assets. Not needed at run time |

## How it works

- 31 loops run all the time; only volume, speed and a low-pass filter change. Nothing is started by a script or timer.
- Each engine has its own whine, intake, roar, military-power and afterburner layers. Whine pitch follows compressor speed.
- Outside sounds pass through one canopy filter. Closed: quiet and dull. Open: loud and clear.
- The buses `warnings` and `voice` are there for the existing warning tone and for M5.

## Integration

1. One `AudioContext`, created at start-up. Call `unlock()` on every click and key press; the first one starts sound. Load during the loading screen; the game must start even if sound fails.
2. Fill `SoundState` from the simulation in one function, the same way `src/sim/Exterior.ts` does. It only reads. Call `update()` once per rendered frame with the interpolated state.
3. In every fixed step call `shotsBetween(previous, current)` and play the result with `shot()`. Not per frame: a frame may skip a touchdown. After a reset, start or view of a new flight, drop the previous state, so nothing fires.
4. Pause, a hidden tab and the menu call `setPaused(true)`. A crash plays its sound, then engine speeds and airspeed go to 0.

| Field | Take it from |
|---|---|
| `n` | Compressor RPM / 100, while cranking and running down too |
| `lit`, `ab` | Combustion; afterburner 0 = off, else 0.01 at minimum to 1 at full |
| `gtde` | GTDE-117 speed, 0..1 |
| `groundPower`, `powered` | Ground power connected; avionics bus live |
| `hydraulic`, `hydFlow` | Pressure / 210 kgf/cm2; 1 while flaps, gear or airbrake move, else stabilator rate / its maximum. Smooth over 0.1 s |
| `gear`, `gearLegs`, `airbrake`, `flaps`, `canopy`, `chute` | Actual positions 0..1, never levers. Exactly 0 and 1 at the stops |
| `gearMoving`, `canopyMoving` | Position changed in this step |
| `ias`, `groundSpeed`, `sinkRate` | m/s; sink rate from the step before contact |
| `camFront` | Cosine of the angle between the nose direction and the direction to the camera |

A canopy that has separated counts as open (1), not moving.

## Clicks

Call `click(kind, pan, back)` when a control really changes, by mouse, key or gamepad; not when it is blocked, and not in the scripted tests.

| Kind | Controls |
|---|---|
| `toggle` | Two- and three-position switches |
| `button` | Push-buttons, lamp test, master caution |
| `knob` | Rotary knobs, one click per step, at most 14 per second while held |
| `guard` | Opening and closing a switch guard |
| `lever` | Gear lever, flaps selection, canopy handle, throttle idle latch, chute |

Put the kind in the cockpit data file for each control. `pan` = horizontal position in the view, -1..1. `back` = true when switched off or turned down. Moving the throttle, stick and trim makes no click.

## Settings

Sliders for master (0.8), engines, cockpit, warnings (1.0 each) and a switch for pilot breathing (on). M mutes, if that key is free. Store with the other settings. Route the existing warning tone through `buses.warnings`; its level must stay clearly audible at full afterburner.

## Tests

1. Every `LoopId` has a file in `sounds.json` with loop points, and every file exists.
2. Cold aircraft: every gain is 0 except breathing. All gains are finite and at least 0 for extreme states.
3. Raising `n` raises whine pitch; one engine running leaves the other side at 0; no roar while cranking without combustion.
4. Afterburner layers are 0 at military power. Outside, intake is louder ahead and roar louder behind.
5. Opening the canopy raises `outGain` and `outCut`; interior layers are 0 in the outside view.
6. The scripted cold start gives exactly 2 light-offs; the circuit gives 1 touchdown per wheel on the landing (bounces may add), 3 gear-unlocks and 3 gear-locks per gear cycle; taxi turns below 15 m/s give no touchdown; a reset gives none.
7. Clicks: one per real change, none for a blocked control.
8. Frame time on the target laptop rises by less than 0.5 ms.

## Sources

- FlightGear MiG-29 (9-12), https://github.com/alexeijd/MiG-29_9-12, commit 7aefb8c, S. Salov and contributors, GPL-3.0 or later: `eng-whine` `eng-intake` `eng-roar` `eng-mil` `eng-far` `cabin-l` `cabin-r`.
- FlightGear F-16, https://github.com/NikolaiVChr/f16, commit 7c320fd, E. Hofman, J Maverick 16 (sound) and contributors, GPL (version 2 text supplied; no version stated for the sounds): `eng-ab` `gtde` `ground-power` `canopy-motor` `canopy-lock` `gear-unlock` `gear-lock` `gear-transit` `ground-roll` `breathing` and the base of `touchdown`.
- Everything else is synthesised by the build script.

The F-16 project does not say where each original recording came from; settle this before any public release.
Changed 2026-12-25: trimmed, levelled, looped, converted to MP3. Put both projects in the credits screen and keep the licence files.
ESTIMATED: all volumes, pitches and thresholds; the afterburner, starter, gear, canopy and tyre sounds are from an F-16, not a MiG-29.
