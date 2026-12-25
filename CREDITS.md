# Credits

Third-party code and assets, with licences. Only free licences are allowed.

## Libraries (npm, bundled)

| Package | Use | Licence |
|---|---|---|
| [three](https://github.com/mrdoob/three.js) | WebGL rendering; `BufferGeometryUtils` and `GLTFLoader` from its examples | MIT |
| [vite](https://github.com/vitejs/vite) | Dev server and bundler (build only) | MIT |
| [vitest](https://github.com/vitest-dev/vitest) | Unit tests (dev only) | MIT |
| [typescript](https://github.com/microsoft/TypeScript) | Type checking (dev only) | Apache-2.0 |

## Assets

### MiG-29A exterior model — GPL-3.0-or-later

- Files: `data/aircraft/mig29a-exterior/` (model, rig, shadow, licence text),
  `src/render/exterior/`, `tools/mig29a/`, `docs/m4.1-exterior/preview.jpg`.
- Converted from the FlightGear MiG-29 (9-12),
  <https://github.com/alexeijd/MiG-29_9-12>, commit 7aefb8c.
- Authors: Sergey "Mercenary_Mercury" Salov; Enrique Laso Leon (external
  model); liveries by Oleg Ard; later updates in the repository above.
- Licence: GNU GPL version 3 or later, full text in
  `data/aircraft/mig29a-exterior/LICENSE-GPL-3.0.txt`.
- Changed 2026-12-25: converted to glTF, merged into one rigid-skinned mesh,
  grey and dark grey scheme repainted from the original base colours, shading
  template and shared livery detail, right stabilator axis corrected, main strut
  compression added.
- If the game is given to others or published, its source must be released under
  GPL-3.0 or later (see the decision in `docs/PLAN.md`).

The same credits are in the game: Esc → Credits.

Terrain, sky, airfield and scenery are generated procedurally in code.

## Reference documents (not redistributed)

- *DCS MiG-29A Early Access Manual* (Eagle Dynamics), kept locally in `docs/`,
  excluded from git. Secondary reference for cockpit procedures only.
