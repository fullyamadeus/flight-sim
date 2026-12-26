import licenceUrl from '../../data/aircraft/mig29a-exterior/LICENSE-GPL-3.0.txt?url';
import cockpitLicenceUrl from '../../data/aircraft/mig29a-cockpit/LICENSE-GPL-3.0.txt?url';
import soundMig29Url from '../../data/aircraft/mig29a-sound/GPL-3.0-mig29.txt?url';
import soundF16Url from '../../data/aircraft/mig29a-sound/GPL-2.0-f16.txt?url';
import { PRESET_NAMES, isPresetName, type PresetName } from '../Graphics';
import { VOLUMES, loadSound, saveSound, type SoundSettings } from '../audio/settings';

/** DOM menu and controls screen. Plain HTML over the canvas; not counted in render stats. */
export interface MenuHandlers {
  resume: () => void;
  cold: () => void;
  apron: () => void;
  runway: () => void;
  airborne: () => void;
  controls: () => void;
  benchmark: () => void;
  credits: () => void;
  /** The sound settings changed. */
  sound: () => void;
  /** Another graphics preset was chosen; it is stored and the page reloads. */
  graphics: (name: PresetName) => void;
}

/** Mouse sensitivity, a multiplier for looking and for the mouse as stick. */
const SENS = { key: 'mig29.mouseSens', min: 0.2, max: 3 };

function loadSensitivity(): number {
  const v = parseFloat(localStorage.getItem(SENS.key) ?? '');
  return Number.isFinite(v) ? Math.max(SENS.min, Math.min(SENS.max, v)) : 1;
}

export class Menu {
  readonly el: HTMLDivElement;
  readonly help: HTMLDivElement;
  readonly credits: HTMLDivElement;
  mouseSensitivity = loadSensitivity();
  readonly sound: SoundSettings = loadSound();

  constructor(parent: HTMLElement, h: MenuHandlers, labels: { cold: string; apron: string; runway: string; airborne: string }, graphics: PresetName) {
    this.el = document.createElement('div');
    this.el.id = 'menu';
    this.el.hidden = true;
    this.el.innerHTML = `
      <h1>MiG-29A</h1>
      <p class="sub">773rd Fighter Aviation Regiment · Damgarten · 1989–90<br>M4.4 test build</p>
      <button data-a="resume">Resume</button>
      <button data-a="cold">Start: ${labels.cold}</button>
      <button data-a="apron">Start: ${labels.apron}</button>
      <button data-a="runway">Start: ${labels.runway}</button>
      <button data-a="airborne">Start: ${labels.airborne}</button>
      <button data-a="controls">Controls (H)</button>
      <button data-a="benchmark">Performance benchmark</button>
      <button data-a="credits">Credits</button>
      <label>Graphics <select id="graphics">${PRESET_NAMES.map((n) => `<option value="${n}"${n === graphics ? ' selected' : ''}>${PRESET_LABELS[n]}</option>`).join('')}</select><span class="hint">a change reloads the game</span></label>
      <label>Mouse sensitivity <input id="sens" type="range" min="${SENS.min}" max="${SENS.max}" step="0.1" value="${this.mouseSensitivity}"><output>${this.mouseSensitivity.toFixed(1)}</output></label>
      <div class="sound">
        ${VOLUMES.map((k) => `<label>${VOLUME_NAMES[k]} <input type="range" data-v="${k}" min="0" max="1" step="0.05" value="${this.sound[k]}"><output>${percent(this.sound[k])}</output></label>`).join('')}
        <label><input type="checkbox" data-v="breathing"${this.sound.breathing ? ' checked' : ''}> Pilot breathing</label>
      </div>
      <p class="hint">Esc closes this menu</p>`;
    this.el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).dataset.a as Exclude<keyof MenuHandlers, 'graphics'> | undefined;
      if (a) h[a]();
    });
    this.el.querySelector('#graphics')!.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      if (isPresetName(v)) h.graphics(v);
    });
    this.el.querySelector('#sens')!.addEventListener('input', (e) => {
      this.mouseSensitivity = parseFloat((e.target as HTMLInputElement).value);
      this.el.querySelector('output')!.textContent = this.mouseSensitivity.toFixed(1);
      localStorage.setItem(SENS.key, String(this.mouseSensitivity));
    });
    this.el.querySelector('.sound')!.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      const k = t.dataset.v as keyof SoundSettings;
      if (k === 'breathing') this.sound.breathing = t.checked;
      else {
        this.sound[k] = parseFloat(t.value);
        t.parentElement!.querySelector('output')!.textContent = percent(this.sound[k]);
      }
      saveSound(this.sound);
      h.sound();
    });

    this.help = document.createElement('div');
    this.help.id = 'help';
    this.help.hidden = true;
    this.help.innerHTML = HELP_HTML;
    this.help.addEventListener('click', () => (this.help.hidden = true));

    this.credits = document.createElement('div');
    this.credits.id = 'credits';
    this.credits.hidden = true;
    this.credits.innerHTML = CREDITS_HTML;
    this.credits.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('a')) this.credits.hidden = true;
    });
    parent.append(this.el, this.help, this.credits);
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  show(v: boolean): void {
    this.el.hidden = !v;
  }

  toggleHelp(v?: boolean): void {
    this.help.hidden = v === undefined ? !this.help.hidden : !v;
  }

  toggleCredits(v?: boolean): void {
    this.credits.hidden = v === undefined ? !this.credits.hidden : !v;
  }
}

const PRESET_LABELS: Record<PresetName, string> = { low: 'Low', medium: 'Medium', high: 'High' };
const VOLUME_NAMES: Record<(typeof VOLUMES)[number], string> = { master: 'Volume', engines: 'Engines', cockpit: 'Cockpit', warnings: 'Warnings' };
const percent = (v: number): string => `${Math.round(v * 100)} %`;

const row = (k: string, v: string): string => `<tr><td class="k">${k}</td><td>${v}</td></tr>`;

const HELP_HTML = `
<h2>Controls</h2>
<div class="cols">
<table>
<tr><th colspan="2">Flight</th></tr>
${row('W / S', 'Stick forward / back (nose down / up)')}
${row('A / D', 'Roll left / right')}
${row('Q / E', 'Rudder and nosewheel steering')}
${row('R / F', 'Throttle up / down. The lever stops at MIL (100 %).<br>Release and press R again for afterburner; hold R for more.<br>F stops at minimum afterburner; press again to cancel it.')}
${row('[ / ]', 'Pitch trim nose down / nose up')}
${row('M', 'Mouse as stick on / off: the mouse moves the stick, which stays where you leave it (small ring)')}
${row('T (hold)', 'Look around with the mouse while it is the stick')}
<tr><th colspan="2">Systems</th></tr>
${row('G', 'Landing gear up / down (not on the ground)')}
${row('V', 'Flaps: up → take-off → landing → up')}
${row('B', 'Airbrake in / out (not with the gear down)')}
${row('Space', 'Wheel brakes (hold)')}
${row('X', 'Brake chute: release; press again to jettison')}
${row('End', 'Throttle idle latch: STOP ↔ IDLE (only with the lever at idle)')}
${row('O', 'Canopy handle: open → closed → closed and locked')}
${row('L', 'Landing / taxi lights: off → taxi → landing')}
<tr><th colspan="2">Cockpit</th></tr>
${row('Mouse', 'Look around. The dot in the centre is the pointer: names and clicks act on the control under it')}
${row('Left click', 'Next position, or press a button (held while the mouse button is down)')}
${row('Right click', 'Previous position')}
${row('Click on a knob', 'Turn it up (left) or down (right); hold to keep turning, Shift: ×10')}
${row('Wheel', 'Zoom')}
${row('U · middle click', 'Release the cursor for the kneeboard and menus (Esc also does). Click in the view to look around again')}
${row('Z · Y', 'Zoom in / out · centre the view')}
${row('J', 'Hide / show the control stick, which covers part of the panel. It still flies')}
${row('K', 'Kneeboard checklist (RU / EN, highlight of the next control, skip)')}
${row('\\', 'Ground crew: ground power, chocks (keys 1-4)')}
${row('I', 'Info overlay: status, controls and text warnings')}
</table>
<table>
<tr><th colspan="2">Simulator</th></tr>
${row('C', 'Cockpit / chase camera')}
${row('P', 'Pause')}
${row('Backspace', 'Reset to the last start')}
${row('H', 'This screen')}
${row('Esc', 'Release the cursor; again: menu with start options, mouse sensitivity, graphics, sound volumes, benchmark')}
<tr><th colspan="2">Gamepad (standard layout)</th></tr>
${row('Left stick', 'Pitch and roll')}
${row('Right stick ↔', 'Rudder')}
${row('RT / LT', 'Throttle up / down')}
${row('A · B · X · Y', 'Brakes · airbrake · flaps · gear')}
${row('LB · RB', 'Chute · camera')}
${row('D-pad ↑ / ↓', 'Trim nose down / up')}
${row('Start', 'Pause')}
<tr><th colspan="2">Joystick</th></tr>
${row('Axes 1-4', 'Roll, pitch, twist rudder, throttle (used once moved; top 15 % = afterburner)')}
${row('Buttons 1-8', 'Brakes, gear, flaps, airbrake, trim down, trim up, chute, camera')}
</table>
</div>
<h2>Cold start</h2>
<p>The default start is cold and dark on the stand, in front of an open shelter. Open the kneeboard (<b>K</b>): with highlighting on, amber corners
mark the next control. Put the centre dot on any control for its Russian and English names. The quick start (menu) begins there with the engines running.</p>
<h2>First flight</h2>
<ol>
<li>From the runway start you are lined up with the engines at idle and flaps at take-off. Hold <b>Space</b>, hold <b>R</b> until 100 %, then release Space.</li>
<li>At 230–250 km/h hold <b>S</b> gently to raise the nose to 8–10°. The aircraft lifts off at 260–280 km/h.</li>
<li>Above 10 m: <b>G</b> gear up. Above 100 m: <b>V</b> twice for flaps up. Climb at about 500 km/h.</li>
<li>Use <b>[ ]</b> to trim so it holds attitude with the stick released.</li>
<li>To land: slow below 400 km/h, gear down, flaps to landing, fly a shallow approach at 320–340 km/h,
flare at 6–9 m, touch down at about 260 km/h, nose no higher than 13° AOA. Then <b>F</b> to idle, <b>X</b> chute, and <b>Space</b> below 210 km/h.</li>
</ol>
<p class="hint">Click or press H to close.</p>`;

const link = (url: string, text: string): string => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;

/** Kept in step with CREDITS.md. */
const CREDITS_HTML = `
<h2>Credits</h2>
<h3>MiG-29A exterior model</h3>
<p>Converted from the FlightGear MiG-29 (9-12), ${link('https://github.com/alexeijd/MiG-29_9-12', 'github.com/alexeijd/MiG-29_9-12')}, commit 7aefb8c.</p>
<p>Authors: Sergey “Mercenary_Mercury” Salov; Enrique Laso Leon (external model); liveries by Oleg Ard; later updates in the repository above.</p>
<p>Licence: GNU General Public License, version 3 or later (${link(licenceUrl, 'full text')}). No warranty.</p>
<p>Changed 2026-12-25: converted to glTF, merged into one rigid-skinned mesh, grey and dark grey scheme repainted from the
original base colours, shading template and shared livery detail, right stabilator axis corrected, main strut compression added.
The rig, effects and build scripts for this model are under the same licence.</p>
<h3>MiG-29A cockpit</h3>
<p>From the same FlightGear MiG-29 (9-12), commit 7aefb8c. Authors: S. Salov, E. Laso Leon and contributors.
Licence: GNU General Public License, version 3 or later (${link(cockpitLicenceUrl, 'full text')}). No warranty.</p>
<p>Changed 2026-12-25: merged into one mesh and texture, hidden faces removed, simplified, gaps closed, repainted dark grey, corner shading baked.</p>
<h3>Aircraft sound</h3>
<p>Engine recordings: FlightGear MiG-29 (9-12), ${link('https://github.com/alexeijd/MiG-29_9-12', 'github.com/alexeijd/MiG-29_9-12')}, commit 7aefb8c,
S. Salov and contributors. Licence: GNU GPL, version 3 or later (${link(soundMig29Url, 'full text')}).</p>
<p>Afterburner, starter, ground power, gear, canopy, wheel roll, touchdown and breathing: FlightGear F-16,
${link('https://github.com/NikolaiVChr/f16', 'github.com/NikolaiVChr/f16')}, commit 7c320fd, E. Hofman, J Maverick 16 (sound) and contributors.
Licence: GNU GPL (${link(soundF16Url, 'version 2 text supplied')}; no version stated for the sounds).</p>
<p>Changed 2026-12-25: trimmed, levelled, looped, converted to MP3. All other sounds are synthesised. No warranty.</p>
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
<h3>Software</h3>
<p>three.js (MIT). Built with Vite (MIT) and TypeScript (Apache-2.0).</p>
<p class="hint">Click or press Esc to close.</p>`;
