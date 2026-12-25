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

## M1 performance test

The page flies a scripted 240 s route and renders at a fixed 1280×720.
The overlay shows fps, frame time, draw calls and triangles against the
budget (red = over). At the end a PASS/FAIL report appears; the same numbers
are logged to the console and stored in `window.benchResult`.

Keys: `V` chase/cockpit view, `R` restart the benchmark, `H` hide the overlay.

Keep the browser window visible and focused during a run: browsers throttle
hidden or covered windows, which shows up as ~1 fps.
