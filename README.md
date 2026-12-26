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

The game opens cold and dark on the stand at Damgarten, in front of an open
shelter. Press **K** for the kneeboard
checklist (Russian or English; amber corners mark the next control), **H** for the
controls screen, **Esc** for the menu: cold start, quick start on the stand
with the engines running, runway 07, airborne, graphics, benchmark, credits. **C** switches
between the cockpit and the chase view. Metric units throughout.

Click in the view to look around with the mouse. The dot at the screen centre
is the pointer: put it on a control for its Russian and English name. Left
click moves a switch to its next position or presses a button (held while the
mouse button is down), right click moves it back; knobs turn up and down the
same way and keep turning while held (Shift: ×10). The wheel zooms (**Z** zoom,
**Y** centre). **J** hides the stick, which covers part of the panel. **U**, a middle click or **Esc** releases the cursor for the
kneeboard and menus. With the mouse as stick (**M**), hold **T** to look
around. Mouse sensitivity is in the menu.
Sound starts with the first click or key press; volumes and the pilot's
breathing are in the menu.
**\\** opens the ground crew menu (ground power, chocks), **End** is the
throttle idle latch, **I** shows the status overlay.

Key bindings use physical key positions (QWERTY layout); no Ctrl combinations.
Gamepads and joysticks work through the browser's Gamepad API: press a button
on the device after the page loads so the browser exposes it.

## Graphics

**Esc → Graphics** chooses Low (1280×720, the default), Medium (up to 1080p,
shadows, more detail) or High (window size, antialiasing, best models). The
choice is stored in the browser and a change reloads the game. Presets change
drawing only, never the flight. Their values are in `data/graphics-presets.json`.

## Data and tests

Aircraft, cockpit, procedure and map numbers live in `data/` with a source on
every value (`ESTIMATED` where no source was found). `npm test` checks the
flight model and systems against them, including a take-off, circuit and
landing flown through the keyboard and a full cold start through the cockpit
switches.

## Performance benchmark (M1)

Open `?bench` (or **Esc → Performance benchmark**). The page flies a scripted
240 s route on the Low preset (`?bench=medium` and `?bench=high` measure the
others). From M4.3 on the route passes over Damgarten. The overlay shows fps, frame time,
draw calls and triangles against the budget (red = over). At the end a
PASS/FAIL report appears; the same numbers are logged to the console and stored
in `window.benchResult`.

Keys: `C` chase/cockpit view, `R` restart the benchmark, `H` hide the overlay,
`Esc` back to the game.

Keep the browser window visible and focused during a run: browsers throttle
hidden or covered windows, which shows up as ~1 fps.
