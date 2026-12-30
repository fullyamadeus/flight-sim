import { NIGHT_INTERCEPT } from '../../data/mission';
import { clock, type Debrief, type Row } from '../../intercept/debrief';
import type { PhotoId } from '../../intercept/Mission';
import { element } from './MenuShell';

/** One photograph of the flight, and the time written on it. */
export interface Photo { id: PhotoId; time: number; picture: HTMLCanvasElement }

const table = (title: string, rows: readonly Row[]): string =>
  `<section><h4>${title}</h4><table>${rows.map(([l, v]) => `<tr><th scope="row">${l}</th><td>${l === 'Result' ? `<b>${v}</b>` : v}</td></tr>`).join('')}</table></section>`;

/** The paper after the mission: one typed sheet with the photographs of the gun camera. Look: docs/m6.4c-debrief/sample.jpg. */
export function debriefView(d: Debrief, photos: readonly Photo[]): HTMLElement {
  const { debrief: t, photos: P } = NIGHT_INTERCEPT;
  const root = element('div', 'techfile debrief', `<article class="paper">
    <div class="formline"><span>${t.form}</span><span>${t.sheet}</span></div>
    <h3>${t.title}</h3><p class="subject">${t.subject}</p>
    <span class="stamp stamp-0${d.success ? '' : ' failed'}">Mission ${d.success ? 'accomplished' : 'failed'}</span><span class="stamp stamp-1">${t.unit}</span>
    <div class="body"><div class="tables">
      <div>${table('Mission', d.mission)}${table('Course, from the alert', d.course)}</div>
      <div>${table('Discipline', d.discipline)}${table('Weapons, fuel, landing', d.figures)}
        <section class="verdict"><div><h4>Remarks</h4>${(d.remarks.length ? d.remarks : ['None.']).map((r) => `<p>${r}</p>`).join('')}</div><div class="mark"><b>${d.mark}</b><span>${d.verdict}</span></div></section></div>
    </div><div class="photos"></div></div>
    <p class="disclaimer">${t.signatures}</p>
  </article>`);
  // The sheet takes the focus, not a button: a brake key still held down must not start the next flight.
  root.tabIndex = -1;
  root.dataset.first = '';
  root.querySelector('.photos')!.append(...photos.map(({ id, time, picture }, n) => {
    const f = element('figure', '', `<div class="film"><svg viewBox="0 0 160 90"><path d="M80 32v9M80 49v9M67 45h9M84 45h9"/><text x="5" y="85">${t.board}</text><text x="155" y="85" text-anchor="end">${clock(time)}</text></svg></div><figcaption>${n + 1}. ${P[id].caption}</figcaption>`);
    picture.setAttribute('role', 'img');
    picture.setAttribute('aria-label', P[id].caption);
    f.querySelector('.film')!.prepend(picture);
    return f;
  }));
  return root;
}
