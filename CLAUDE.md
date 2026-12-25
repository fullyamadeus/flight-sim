# MiG-29A simulator
Browser flight sim: TypeScript, Three.js, Vite. Single player, offline.

## Priorities, in order
1. Realistic procedures and flight behaviour
2. 30+ fps at 720p on an i3 with integrated graphics
3. Sober, realistic visuals, never cartoonish

## Rules
- Fixed-step physics, separate from rendering, SI units internally
- True-scale 300x300 km map with a floating origin
- Budget: under 150k triangles and 150 draw calls per frame
- Aircraft systems are state machines with automated tests
- Cite sources for aircraft numbers; mark guesses ESTIMATED
- Use only assets with free licences; log them in CREDITS.md
- One milestone at a time; commit when it works
- Track progress and decisions in docs/PLAN.md
