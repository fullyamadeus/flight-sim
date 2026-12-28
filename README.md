# MiG-29A simulator

Browser flight simulator (TypeScript, Three.js, Vite). See `docs/PLAN.md` for
milestones and `CLAUDE.md` for project rules.

## Run

Needs Node.js 20+.

```sh
npm install
npm run dev        # http://127.0.0.1:5173
npm test           # unit tests
npm run build && npm run preview   # optimised build, use this for benchmarking
```

## Playing

The game opens in the main menu, with the aircraft on its stand at Damgarten.
Drag turns the view, the wheel zooms, a right drag moves along the aircraft.
**Start → Sandbox** chooses the start (cold start, engines running, runway 07,
airborne) and the time of day (dawn, day, dusk, night) and the weather (clear, scattered cloud,
overcast, rain, storm); **Fly** begins.
**Start → Missions** holds trial flights for the night intercept (M6.2): from the runway, from a cold start, and near
the target. After take-off the command post takes over, and the HUD shows the heading, speed and height to fly and the
distance to the target. The caret on the heading tape points the way round. Ask for a talk-down (`\\`) to come home.

**Settings** holds graphics, brightness, sound, mouse, controls and the
benchmark; **Aircraft** the technical file; **Credits** the sources.

A cold start begins cold and dark, in front of an open shelter. Press **K** for
the kneeboard checklist (Russian or English; amber corners mark the next
control), **H** for the controls screen. **C** switches between the cockpit and
the chase view. Metric units throughout.

**L** switches taxi and landing light (gear down only), **N** the position lights.
The thin needle of the compass instrument (HSI) points to Damgarten, the counter
beside it shows the distance in km; the controls screen explains the way home.

**Esc** pauses the flight: resume, restart, settings (volume, brightness, mouse)
and the way back to the main menu.

The mouse looks around. The dot at the screen centre is the pointer: put it on a
control for its Russian and English name. Left click moves a switch to its next
position or presses a button (held while the mouse button is down), right click
moves it back; knobs turn up and down the same way and keep turning while held
(Shift: ×10). The wheel zooms (**Z** zoom, **Y** centre). **J** hides the stick,
which covers part of the panel. **U** or a middle click releases the cursor for
the kneeboard and the radio menu without pausing; a click in the view takes it
back. With the mouse as stick (**M**), hold **T** to look around.
**\\** opens the radio menu (ground crew, tower and a talk-down by radar for landing in cloud, in Russian with subtitles), **End** is the
throttle idle latch, **I** shows the status overlay.

Key bindings use physical key positions (QWERTY layout); no Ctrl combinations.
Gamepads and joysticks work through the browser's Gamepad API: press a button
on the device after the page loads so the browser exposes it.

## Graphics

**Main menu → Settings → Graphics** chooses Low (1280×720, the default), Medium (up to 1080p,
shadows, more detail) or High (window size, antialiasing, best models). The
choice is stored in the browser and a change reloads the game. Presets change
drawing only, never the flight. Their values are in `data/graphics-presets.json`.

## Addresses

`?start=cold`, `?start=apron`, `?start=runway` and `?start=airborne` begin a
flight without the menu, with `&time=dawn`, `dusk` or `night` at another time of day and `&weather=scattered`, `overcast`, `rain` or `storm`, and `&intercept=full` or (with `airborne`) `near` for a target; `?bench` opens the benchmark.

## Data and tests

Aircraft, cockpit, procedure and map numbers live in `data/` with a source on
every value (`ESTIMATED` where no source was found). `npm test` checks the
flight model and systems against them, including a take-off, circuit and
landing flown through the keyboard and a full cold start through the cockpit
switches.

`tools/time-of-day/` has scripts for the running game (Python with Playwright and
Pillow, `npm run dev`): contact sheets, frame times day against night, and checks for
stalls and leaks.

## Performance benchmark (M1)

Open `?bench` (or **main menu → Settings → Performance benchmark**). The page flies a scripted
240 s route on the Low preset (`?bench=medium` and `?bench=high` measure the
others). From M4.3 on the route passes over Damgarten. The overlay shows fps, frame time,
draw calls and triangles against the budget (red = over). At the end a
PASS/FAIL report appears; the same numbers are logged to the console and stored
in `window.benchResult`.

Keys: `C` chase/cockpit view, `R` restart the benchmark, `H` hide the overlay,
`Esc` back to the game.

Keep the browser window visible and focused during a run: browsers throttle
hidden or covered windows, which shows up as ~1 fps.
