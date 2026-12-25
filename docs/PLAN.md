# MiG-29A simulator — plan

Priorities (from CLAUDE.md): 1) realistic procedures and flight behaviour,
2) 30+ fps at 720p on an i3 with integrated graphics, 3) sober, realistic visuals.

Budget per frame: **< 150k triangles, < 150 draw calls**. One milestone at a time;
each ends with a commit once its acceptance checks pass.

Legend: ☐ not started · ◐ in progress · ☑ done

---

## M1 — Performance test ☑ (built, pending measurement on target i3)

Goal: prove the rendering architecture fits the budget on the weakest target
before any aircraft work depends on it.

Deliverables
- Vite + TypeScript + Three.js project skeleton, `npm run dev / build / test`.
- Fixed-step simulation loop (120 Hz), decoupled from rendering, with
  interpolation of the rendered state.
- Floating origin: world positions kept in float64 on the CPU, scene re-centred
  on the camera whenever it moves more than 2 km from the render origin.
- 300 × 300 km procedural terrain (placeholder heightfield) drawn through a
  quadtree LOD with skirts, frustum culling and distance cut-off.
- Representative scene load: sky dome, sun + ambient light, distance fog,
  placeholder airframe, airfield runway, instanced buildings.
- On-screen counter: fps, frame time, draw calls, triangles, terrain chunks,
  geometries, altitude; turns red when over budget.
- Scripted 240 s benchmark flight (~86 km, ~360 m/s, kinematic spline) (low pass, climb, high-altitude horizon view,
  dive) at a fixed 1280 × 720 internal resolution, with a result report
  (avg fps, 1 % low, worst frame, peak draw calls, peak triangles).
- Unit tests: fixed-step loop, floating origin, terrain LOD stays within budget.

Acceptance
- `npm test` passes; `npm run build` passes.
- Benchmark on the target i3/iGPU: avg ≥ 30 fps, peak draw calls < 150,
  peak triangles < 150k. **Not yet measured on target hardware** — record the
  result in the log below.

## M2 — Flight model ☐

Goal: a 6-DOF flight model that matches published MiG-29A performance.
- Rigid-body integrator in the fixed step (RK4 or semi-implicit), quaternions,
  SI units, ISA atmosphere (ICAO Doc 7488).
- Aerodynamic coefficient tables vs. Mach/AoA (lift, drag, side force, moments),
  control surfaces, flaps, airbrake, gear drag; ground contact with oleo struts,
  nosewheel steering, wheel brakes.
- Two RD-33 engines: thrust vs. Mach/altitude, spool-up dynamics, afterburner.
- Fuel mass and CG shift; AoA and G limiter behaviour of the SAU/ARU as
  documented.
- Instrument-free test HUD (IAS, Mach, alt, AoA, G).
- Automated tests against cited data: stall speed, max level speed at altitude,
  sustained turn rate, climb rate, take-off roll. Every number cited or marked
  ESTIMATED.

## M3 — Cockpit and cold start ☐

Goal: an interactive 3D cockpit and a faithful cold-start procedure.
- Low-poly cockpit with legible gauges (render-to-texture or canvas dials kept
  within the draw-call budget).
- Systems as state machines with tests: electrical (battery, generators, buses),
  APU/GTDE-117 start, engine start sequence, hydraulics, fuel, canopy, lighting,
  warning panel and voice warnings (RI-65 / VIWAS).
- Clickable switches, head look (mouse), keyboard and joystick (Gamepad API)
  bindings.
- Cold-start checklist follows the flight manual step by step; test runs a
  scripted start and asserts the engine reaches idle with no warnings.

## M4 — Map, weather and sound ☐

Goal: a believable true-scale world and environment.
- Real 300 × 300 km region from free DEM data (e.g. Copernicus GLO-30 or SRTM),
  converted offline to tiled heightmaps; free-licence imagery or procedural
  land-cover textures; airfields with correct runway headings and lengths.
- Navaids for the flight manual's procedures (RSBN / PRMG beacons, NDB).
- Weather: ISA deviations, wind layers, turbulence, cloud layers (cheap
  impostors), visibility, time of day.
- Sound: engines (spool, afterburner), wind, gear, warnings; Web Audio, free
  samples logged in CREDITS.md.
- Re-run the M1 benchmark on the real map; budget must still hold.

## M5 — Sensors and intercept ☐

Goal: the core MiG-29A mission — a ground-controlled intercept.
- N019 radar modes and limits, IRST/laser rangefinder, helmet sight, HUD
  symbology per manual.
- SPO-15 RWR.
- AI target aircraft with simple behaviour; GCI vectoring (Lazur-style
  commands).
- Missiles (R-27R, R-73) and cannon with kinematic models and cited limits.
- Scenario: scramble, vectored intercept, engagement, return and landing.

## M6 — Polish ☐

Goal: something a stranger can pick up and fly.
- Main menu, settings (graphics presets, bindings), save/restore.
- Training missions for cold start, take-off/landing, intercept.
- Visual polish within budget: better aircraft model, lighting, terrain
  shading, contrails, heat haze — sober, never cartoonish.
- Performance regression check (M1 benchmark) as part of release.
- Documentation: controls, sources, credits.

---

## Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-25 | Three.js + Vite + TypeScript, no physics engine library | Matches CLAUDE.md; a custom flight model is needed anyway. |
| 2026-12-25 | World frame: metres, x = east, y = up, z = south (Three.js default); map spans x,z ∈ [−150 km, 150 km], origin at map centre | Keeps rendering and physics in one frame; SI units. |
| 2026-12-25 | Fixed step 1/120 s, at most 10 steps per frame, render interpolates prev/current state | Stable integration independent of frame rate; spiral-of-death guard. |
| 2026-12-25 | Floating origin re-centres when the camera is > 2 km from the render origin | Float32 vertex precision at 150 km is ~1 cm; at 2 km it is ~0.1 mm. |
| 2026-12-25 | Terrain: quadtree LOD, 16×16-cell chunks with skirts, normals from the height function, one shared Lambert material, no shadows | Keeps draw calls ≈ visible chunks (≈ 40–90) and triangles well under budget; skirts hide LOD cracks cheaply. |
| 2026-12-25 | Render at a fixed 1280 × 720 internal resolution, pixel ratio 1, no MSAA | Matches the 720p target and makes benchmark numbers comparable across screens. |
| 2026-12-25 | `docs/DCS MiG-29A Early Access Manual EN.pdf` kept out of git | Third-party copyrighted document; usable as a secondary procedures reference, not redistributable. Primary sources preferred for numbers. |

## Log

- 2026-12-25 — M1 built. `npm test` (18 tests) and `npm run build` pass.
  Dev machine (GPU name masked by the browser), partial run, vsync-capped:
  60 fps, ~80–90 draw calls, ~85–90k triangles, JS cost ~0.8 ms/frame median
  (4.5 ms worst). Benchmark result on target i3: _not yet measured_.
- Known limits: placeholder heightfield is blotchy and low-detail near the
  ground (~29 m vertex spacing); benchmark flight is a kinematic spline with
  coordinated-turn bank, not a flight model; the app cannot measure above the
  display refresh rate.
