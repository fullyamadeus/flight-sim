# Credits

Third-party code and assets, with licences. Only free licences are allowed.
The same credits are in the game: main menu → Credits.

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

### MiG-29A cockpit — GPL-3.0-or-later

- Files: `data/aircraft/mig29a-cockpit/` (model, rig, click areas, licence text),
  `src/render/cockpit/cockpitRig.ts`, `tools/mig29a/cockpit/`,
  `docs/m4.2b-cockpit/`.
- FlightGear MiG-29 (9-12), <https://github.com/alexeijd/MiG-29_9-12>, commit
  7aefb8c, S. Salov, E. Laso Leon and contributors.
- Licence: GNU GPL version 3 or later, full text in
  `data/aircraft/mig29a-cockpit/LICENSE-GPL-3.0.txt`.
- Changed 2026-12-25: merged into one mesh and texture, hidden faces removed,
  simplified, gaps closed, repainted dark grey, corner shading baked.

### SR-71 — GPL

- Files: `data/aircraft/sr71/` (model, licence text), `tools/sr71/`, `docs/m6.2-intruder/`.
- From the FlightGear `Lockheed-SR71`, <https://svn.code.sf.net/p/flightgear/fgaddon/trunk/Aircraft/Lockheed-SR71>,
  read on 2026-12-28. Author of the model: Emmanuel Baranger.
- Licence: GNU GPL. The folder holds the text of version 2 (`data/aircraft/sr71/LICENSE-GPL-2.0.txt`) and does not
  say whether later versions apply; the MiG-29 is under version 3 or later. Settle this before any public release.
- Changed 2026-12-28: converted to glTF, wheels, struts, brake chute, interior and burners left out, gear doors closed,
  turbine replaced by a picture of it, fins turned, a simpler version added.

### Aircraft sound — GPL

- Files: `data/aircraft/mig29a-sound/` (45 sounds, loop points, licence texts),
  `src/audio/mix.ts`, `src/audio/AircraftAudio.ts`,
  `tools/mig29a/build_sounds.py`.
- FlightGear MiG-29 (9-12), <https://github.com/alexeijd/MiG-29_9-12>, commit
  7aefb8c, S. Salov and contributors, GPL-3.0 or later
  (`GPL-3.0-mig29.txt`): `eng-whine`, `eng-intake`, `eng-roar`, `eng-mil`,
  `eng-far`, `cabin-l`, `cabin-r`.
- FlightGear F-16, <https://github.com/NikolaiVChr/f16>, commit 7c320fd,
  E. Hofman, J Maverick 16 (sound) and contributors, GPL (version 2 text
  supplied, `GPL-2.0-f16.txt`; no version stated for the sounds): `eng-ab`,
  `gtde`, `ground-power`, `canopy-motor`, `canopy-lock`, `gear-unlock`,
  `gear-lock`, `gear-transit`, `ground-roll`, `breathing` and the base of
  `touchdown`.
- All other sounds are synthesised by the build script.
- Changed 2026-12-25: trimmed, levelled, looped, converted to MP3.
- The F-16 project does not say where each recording came from: settle this, or
  replace them, before any public release.

### Weather sound — recordings, CC BY 3.0, public domain and GPL-2.0

- Files: `data/weather-sound/` (19 sounds, loop points, licence text), built by
  `tools/weather/build_sounds.py`. Licences read on each source page on 2026-12-27.
- From Wikimedia Commons:
  - [Regen in de tent](https://commons.wikimedia.org/wiki/File:Regen_in_de_tent_-_SoundCloud_-_luc_de_bruijn.ogg) by luc de bruijn, CC BY 3.0: rain on a tent: single drops, patter and drumming on the canopy, rain on the skin, spray of the wheels.
  - [rbh thunder storm](https://commons.wikimedia.org/wiki/File:Rhumphries_-_rbh-thunder-storm.ogg) by RHumphries, CC BY 3.0: open rain, one near and one distant thunder.
  - [Thunder](https://commons.wikimedia.org/wiki/File:Thunder.ogg) by Bidgee, CC BY 3.0: near thunder.
  - [Distant storm in the city (5)](https://commons.wikimedia.org/wiki/File:Distant_storm_in_the_city_(5).flac) by Matucha, CC BY 3.0: distant thunder.
  - [Storm, Thunderbolts](https://commons.wikimedia.org/wiki/File:Storm_thunderbolts.ogg) by stephan (PDSounds.org), recorded by “Jc” Guan, public domain: near thunder.
- CC BY 3.0: <https://creativecommons.org/licenses/by/3.0/>.
- FlightGear base package, <https://gitlab.com/flightgear/fgdata>, commit 9f50a03,
  FlightGear contributors, GNU GPL version 2 (`GPL-2.0-flightgear.txt`):
  `rain-windshield.wav` (`canopy-rush`), `rain.wav` (`rain-open-2`), `wind1.wav`
  (`storm-wind`). The package does not say who recorded each of them.
- Changed 2026-12-27: cut, filtered, levelled, looped, resonance of acrylic glass
  and of sheet metal added, converted to MP3; 24 single drops cut out. The hiss of
  `wet-roll` is synthesised.

### Weather pictures

- `data/weather-textures/cloud-atlas.webp`: made for this project by
  `tools/weather/build_clouds.py`; no source picture. Rain, drops on the canopy,
  cloud layers and lightning are drawn by shaders written for this project.

### Damgarten airfield — several licences

- Files: `data/airfields/damgarten/` (model, textures, layout, tree list),
  `tools/airfield/`, `docs/m4.3-airfield/preview.jpg`.

| Part | Author, source | Licence | Changes |
|---|---|---|---|
| Airfield layout | © OpenStreetMap contributors, <https://www.openstreetmap.org/copyright> | ODbL 1.0 | Selected, simplified, runway extended |
| Ural-4320-31 truck | kuwalol93, <https://sketchfab.com/3d-models/ural-4320-31-military-truck-870869cec0a94d7788d4db3861184b1d> | CC BY 4.0 | Recoloured, reduced, tanker and power truck bodies added |
| UAZ-452 | Sergey Egelsky, <https://sketchfab.com/3d-models/uaz-452-4f45aa2e9180437b9687b3d567069ca9> | CC BY 4.0 | Glass removed, reduced, smaller texture |
| Parked MiG-29 | FlightGear MiG-29 (9-12), same source and authors as the player's aircraft | GPL-3.0 or later, `data/aircraft/mig29a-exterior/LICENSE-GPL-3.0.txt` | Reduced, recoloured |
| Ground crew | MakeHuman base mesh, <http://www.makehumancommunity.org> | CC0 1.0 | Overalls, boots, cap and poses added |
| Buildings, shelters, tower, props, trees, all other textures | Made for this project | — | — |

- Licence texts: <https://creativecommons.org/licenses/by/4.0/>,
  <https://opendatacommons.org/licenses/odbl/1-0/>,
  <https://creativecommons.org/publicdomain/zero/1.0/>.
- `airfield.json` is derived from OpenStreetMap; if it is published, it stays
  under the ODbL.
- Runway length and width, beacon frequencies, reference point and elevation:
  mil-airfields.de.

### Baltic map — several licences

- Files: `data/maps/baltic/`, `tools/map/`, `docs/m4.4-map/preview.jpg`.

| Part | Source | Licence | Changes |
|---|---|---|---|
| Elevation | Copernicus DEM GLO-30. © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved | Free licence of the Copernicus DEM; this notice is required | Resampled to 117 m, forest and buildings lowered, airfield fitted in |
| Land cover, coastline | © ESA WorldCover project 2021. Contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium | CC BY 4.0 | Resampled to 73 m, bridges removed, shore beside the airfield widened |
| Roads, towns, borders | Natural Earth, naturalearthdata.com | Public domain | Selected; airspace limits derived |
| Textures, buildings, code | Made for this project | — | — |

- CC BY 4.0: <https://creativecommons.org/licenses/by/4.0/>.

### Radio and warning voices

| Part | Source | Licence | Changes |
|---|---|---|---|
| Pilot | Piper voice "dmitri" (ru_RU, medium), trained on recordings of <https://github.com/NabuCasa/voice-datasets> | Recordings CC0 | Pitch and formants changed, headset sound |
| Ground control | Piper voice "denis" (ru_RU, medium), same recordings project | Recordings CC0 | Pitch and formants changed, radio sound |
| Command post (M6.2) | Piper voice "dmitri", the same as the pilot, much deeper | Recordings CC0 | Pitch and formants changed, radio sound |
| Voice warnings | Piper voice "irina" (ru_RU, medium), trained on recordings of <https://github.com/RHVoice/RHVoice> | **Unknown** (so the voice's model card) | Pitch and formants changed |
| Texts, code | Made for this project | — | — |

- Files: `data/radio/`, `tools/radio/`. Synthesised with Piper (GPL-3.0, not included).
- All three voices were trained further from Piper's English "lessac" voice.
- Settle these terms, above all of "irina", or replace the voices before any public release.

### Weapons (M6.3)

| Part | Source | Licence | Changes |
|---|---|---|---|
| R-27R and its pylon, `data/weapons/r27r/r27r.glb` | Made for this project by `tools/weapons/build_missile.py`, from the published size | — | — |
| Smoke, fire and the sound of the hit, `src/render/Smoke.ts`, `src/audio/blast.ts` | Made for this project, in code; no files | — | — |
| Blueprint `data/weapons/r27r/blueprint.svg` | Drawn by `tools/weapons/build_blueprint.py` from that model and the MiG-29 above | GPL-3.0 or later, as the aircraft | — |
| Photographs `data/weapons/r27r/*.jpg` | Taken in the game by `tools/weapons/photos.py` | As the parts they show | — |

- Figures: Wikipedia, GlobalSecurity.org and Deagel.com, named one by one in `data/weapons/r27r.json`.

### Technical file — fonts, blueprint, photographs

| Part | Author, source | Licence | Changes |
|---|---|---|---|
| Courier Prime (regular, bold) | © 2015 The Courier Prime Project Authors, <https://github.com/quoteunquoteapps/CourierPrime> | SIL Open Font License 1.1, `data/fonts/CourierPrime-OFL.txt` | None |
| PT Serif (regular, bold) | © 2010 ParaType Ltd., <https://www.paratype.com> | SIL Open Font License 1.1, `data/fonts/PTSerif-OFL.txt` | None |
| PT Sans Narrow | © 2010 ParaType Ltd. | SIL Open Font License 1.1, `data/fonts/PTSansNarrow-OFL.txt` | Font not included; the letters of the blueprint are drawn from it |
| Blueprint `blueprint.svg` | Drawn from the exterior model above by `tools/mig29a/build_blueprint.py` | GPL-3.0 or later, as the model | — |
| Photographs `*.jpg` | Taken in the game by `tools/mig29a/photos.py`; they show the models, airfield and map credited above | As those parts | — |

- Files: `data/fonts/`, `data/aircraft/mig29a-file/`.
- Figures: Wikipedia, "Mikoyan MiG-29", and the sources named on the sheet.

The sky, stars, lamps and light pools are generated in code.

## Reference documents (not redistributed)

- *DCS MiG-29A Early Access Manual* (Eagle Dynamics), kept locally in `docs/`,
  excluded from git. Secondary reference for cockpit procedures only.
