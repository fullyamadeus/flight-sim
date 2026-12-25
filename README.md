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

## Playing (M2)

The game opens on the runway, lined up, engines at idle, flaps at take-off.
Press **H** for the controls screen and a first-flight guide, **Esc** for the
menu (runway or airborne start, benchmark). Metric units throughout.

Key bindings use physical key positions (QWERTY layout); no Ctrl combinations.
Gamepads and joysticks work through the browser's Gamepad API: press a button
on the device after the page loads so the browser exposes it.

Aircraft and map numbers live in `data/` with a source on every value
(`ESTIMATED` where no source was found). `npm test` checks the flight model
against them, including a take-off, circuit and landing flown through the
keyboard input path.

## Performance benchmark (M1)

Open `?bench` (or **Esc → Performance benchmark**). The page flies a scripted
240 s route and renders at a fixed 1280×720. The overlay shows fps, frame time,
draw calls and triangles against the budget (red = over). At the end a
PASS/FAIL report appears; the same numbers are logged to the console and stored
in `window.benchResult`.

Keys: `C` chase/cockpit view, `R` restart the benchmark, `H` hide the overlay,
`Esc` back to the game.

Keep the browser window visible and focused during a run: browsers throttle
hidden or covered windows, which shows up as ~1 fps.
