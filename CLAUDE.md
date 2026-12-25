# MiG-29A simulator
Browser flight sim: TypeScript, Three.js, Vite. Single player, offline.
Setting: Soviet 773rd Fighter Aviation Regiment, Damgarten, 1989-90.

## Priorities, in order
1. Realistic procedures and flight behaviour
2. 30+ fps at 720p on an i3 with integrated graphics
3. Sober, realistic visuals, never cartoonish

## Rules
- One aircraft and one map until M7 is done; build nothing from the Future
  section of docs/PLAN.md, nor a framework for it
- Keep aircraft, map, mission and voice data in data files (`data/`),
  separate from engine code
- Fixed-step physics, separate from rendering, SI units internally
- Metric units in the cockpit and on the radio (km/h, m, km); SI internally
- True-scale 300x300 km map with a floating origin
- Budget per preset from the table in docs/PLAN.md; on Low: under 150k
  triangles and 150 draw calls per frame
- Aircraft systems are state machines with automated tests
- Cite sources for aircraft numbers; mark guesses ESTIMATED; never invent sources
- Never bind Ctrl key combinations
- Use only assets with free licences; log them in CREDITS.md
- One milestone at a time; commit when it works
- Track progress and decisions in docs/PLAN.md
