import licenceUrl from '../../../data/aircraft/mig29a-exterior/LICENSE-GPL-3.0.txt?url';
import cockpitLicenceUrl from '../../../data/aircraft/mig29a-cockpit/LICENSE-GPL-3.0.txt?url';
import sr71LicenceUrl from '../../../data/aircraft/sr71/LICENSE-GPL-2.0.txt?url';
import soundMig29Url from '../../../data/aircraft/mig29a-sound/GPL-3.0-mig29.txt?url';
import soundF16Url from '../../../data/aircraft/mig29a-sound/GPL-2.0-f16.txt?url';
import weatherSoundUrl from '../../../data/weather-sound/GPL-2.0-flightgear.txt?url';
import courierLicenceUrl from '../../../data/fonts/CourierPrime-OFL.txt?url';
import ptSerifLicenceUrl from '../../../data/fonts/PTSerif-OFL.txt?url';
import ptSansLicenceUrl from '../../../data/fonts/PTSansNarrow-OFL.txt?url';

const link = (url: string, text: string): string => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;

/** Kept in step with CREDITS.md. */
export const CREDITS_HTML = `
<h3>MiG-29A exterior model</h3>
<p>Converted from the FlightGear MiG-29 (9-12), ${link('https://github.com/alexeijd/MiG-29_9-12', 'github.com/alexeijd/MiG-29_9-12')}, commit 7aefb8c.</p>
<p>Authors: Sergey “Mercenary_Mercury” Salov; Enrique Laso Leon (external model); liveries by Oleg Ard; later updates in the repository above.</p>
<p>Licence: GNU General Public License, version 3 or later (${link(licenceUrl, 'full text')}). No warranty.</p>
<p>Changed 2026-12-25: converted to glTF, merged into one rigid-skinned mesh, grey and dark grey scheme repainted from the
original base colours, shading template and shared livery detail, right stabilator axis corrected, main strut compression added.
The rig, effects and build scripts for this model, and the blueprint drawn from it, are under the same licence.</p>
<h3>MiG-29A cockpit</h3>
<p>From the same FlightGear MiG-29 (9-12), commit 7aefb8c. Authors: S. Salov, E. Laso Leon and contributors.
Licence: GNU General Public License, version 3 or later (${link(cockpitLicenceUrl, 'full text')}). No warranty.</p>
<p>Changed 2026-12-25: merged into one mesh and texture, hidden faces removed, simplified, gaps closed, repainted dark grey, corner shading baked.</p>
<h3>SR-71</h3>
<p>From the FlightGear Lockheed-SR71 by Emmanuel Baranger, ${link('https://svn.code.sf.net/p/flightgear/fgaddon/trunk/Aircraft/Lockheed-SR71', 'FGAddon')}.
Licence: GNU General Public License (${link(sr71LicenceUrl, 'version 2 text supplied')}). No warranty.</p>
<p>Changed 2026-12-28: converted to glTF, wheels, struts, brake chute and interior left out, gear doors closed, fins turned, a simpler version added.</p>
<h3>R-27R missile</h3>
<p>Model and pylons made for this project from the published size. Its blueprint also shows the MiG-29 above and is under the same licence as that model.</p>
<h3>Aircraft sound</h3>
<p>Engine recordings: FlightGear MiG-29 (9-12), ${link('https://github.com/alexeijd/MiG-29_9-12', 'github.com/alexeijd/MiG-29_9-12')}, commit 7aefb8c,
S. Salov and contributors. Licence: GNU GPL, version 3 or later (${link(soundMig29Url, 'full text')}).</p>
<p>Afterburner, starter, ground power, gear, canopy, wheel roll, touchdown and breathing: FlightGear F-16,
${link('https://github.com/NikolaiVChr/f16', 'github.com/NikolaiVChr/f16')}, commit 7c320fd, E. Hofman, J Maverick 16 (sound) and contributors.
Licence: GNU GPL (${link(soundF16Url, 'version 2 text supplied')}; no version stated for the sounds).</p>
<p>Changed 2026-12-25: trimmed, levelled, looped, converted to MP3. All other sounds are synthesised. No warranty.</p>
<h3>Weather sound</h3>
<p>Recordings from Wikimedia Commons: ${link('https://commons.wikimedia.org/wiki/File:Regen_in_de_tent_-_SoundCloud_-_luc_de_bruijn.ogg', 'Regen in de tent')} by luc de bruijn, ${link('https://creativecommons.org/licenses/by/3.0/', 'CC BY 3.0')}; ${link('https://commons.wikimedia.org/wiki/File:Rhumphries_-_rbh-thunder-storm.ogg', 'rbh thunder storm')} by RHumphries, ${link('https://creativecommons.org/licenses/by/3.0/', 'CC BY 3.0')}; ${link('https://commons.wikimedia.org/wiki/File:Thunder.ogg', 'Thunder')} by Bidgee, ${link('https://creativecommons.org/licenses/by/3.0/', 'CC BY 3.0')}; ${link('https://commons.wikimedia.org/wiki/File:Distant_storm_in_the_city_(5).flac', 'Distant storm in the city (5)')} by Matucha, ${link('https://creativecommons.org/licenses/by/3.0/', 'CC BY 3.0')}; ${link('https://commons.wikimedia.org/wiki/File:Storm_thunderbolts.ogg', 'Storm, Thunderbolts')} by stephan (PDSounds.org), recorded by “Jc” Guan, public domain.</p>
<p>Fast rain on the canopy, part of the open rain, and wind: FlightGear base package, ${link('https://gitlab.com/flightgear/fgdata', 'gitlab.com/flightgear/fgdata')}, commit 9f50a03,
FlightGear contributors. Licence: GNU GPL, version 2 (${link(weatherSoundUrl, 'full text')}).</p>
<p>Changed 2026-12-27: cut, filtered, levelled, looped, resonance added, converted to MP3. The hiss of wet wheels is synthesised. No warranty. Clouds, rain and lightning were made for this project.</p>
<h3>Radio and warning voices</h3>
<p>Synthesised with ${link('https://github.com/OHF-Voice/piper1-gpl', 'Piper')}. Pilot and command post “dmitri” and ground control “denis”: from the CC0 recordings of
${link('https://github.com/NabuCasa/voice-datasets', 'NabuCasa/voice-datasets')}. Voice warnings “irina”: from ${link('https://github.com/RHVoice/RHVoice', 'RHVoice')} recordings, licence unknown.
Changed 2026-12-28: pitch and formants changed, radio sound added.</p>
<h3>Damgarten airfield</h3>
<p>Layout: © OpenStreetMap contributors (${link('https://www.openstreetmap.org/copyright', 'openstreetmap.org/copyright')}),
${link('https://opendatacommons.org/licenses/odbl/1-0/', 'ODbL 1.0')}; selected, simplified, runway extended. Runway and beacon data: mil-airfields.de.</p>
<p>${link('https://sketchfab.com/3d-models/ural-4320-31-military-truck-870869cec0a94d7788d4db3861184b1d', 'Ural-4320-31 truck')} by kuwalol93,
${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}; recoloured, reduced, tanker and power truck bodies added.</p>
<p>${link('https://sketchfab.com/3d-models/uaz-452-4f45aa2e9180437b9687b3d567069ca9', 'UAZ-452')} by Sergey Egelsky,
${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}; glass removed, reduced, smaller texture.</p>
<p>Parked MiG-29s: from the exterior model above, GNU GPL version 3 or later; reduced, recoloured.
Ground crew: MakeHuman base mesh (${link('https://creativecommons.org/publicdomain/zero/1.0/', 'CC0 1.0')}); overalls, boots, cap and poses added.
Buildings, shelters, trees and other textures were made for this project.</p>
<h3>Baltic map</h3>
<p>Elevation: Copernicus DEM GLO-30. © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS
by the European Union and ESA; all rights reserved. Resampled to 117 m, forest and buildings lowered, airfield fitted in.</p>
<p>Land cover and coastline: © ESA WorldCover project 2021. Contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium,
${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}; resampled to 73 m, bridges removed, shore beside the airfield widened.</p>
<p>Roads, towns and borders: Natural Earth, ${link('https://www.naturalearthdata.com/', 'naturalearthdata.com')}, public domain; selected, airspace limits derived.
Textures and buildings were made for this project.</p>
<h3>Technical file</h3>
<p>Fonts: ${link('https://github.com/quoteunquoteapps/CourierPrime', 'Courier Prime')}, © 2015 The Courier Prime Project Authors, SIL Open Font License 1.1 (${link(courierLicenceUrl, 'full text')}).
PT Serif and PT Sans Narrow, © 2010 ParaType Ltd., SIL Open Font License 1.1 (${link(ptSerifLicenceUrl, 'PT Serif')}, ${link(ptSansLicenceUrl, 'PT Sans Narrow')});
the letters of the blueprint are drawn from PT Sans Narrow.</p>
<p>Blueprint and photographs: made for this project from the models named above; the photographs show the map and airfield data credited above.
Figures: ${link('https://en.wikipedia.org/wiki/Mikoyan_MiG-29', 'Wikipedia, “Mikoyan MiG-29”')}, and the sources named on the sheet.</p>
<h3>Software</h3>
<p>three.js (MIT). Built with Vite (MIT) and TypeScript (Apache-2.0).</p>`;
