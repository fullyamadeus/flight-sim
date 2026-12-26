import blueprintUrl from '../../../data/aircraft/mig29a-file/blueprint.svg?url';
import { printed, sourceOf, type AircraftFile } from '../../data/aircraftFile';
import { element } from './MenuShell';

const PHOTOS = import.meta.glob<string>('../../../data/aircraft/mig29a-file/*.jpg', { eager: true, query: '?url', import: 'default' });

/** The technical file: a typed sheet with photographs, then the blueprint. */
export function aircraftFileView(f: AircraftFile): HTMLElement {
  const sources: string[] = [];
  const mark = (text: string): number => {
    if (!sources.includes(text)) sources.push(text);
    return sources.indexOf(text) + 1;
  };
  const tables = f.sections.map((s) => {
    const rows = s.rows
      .map((r) => `<tr><th scope="row">${r.label}${r.remark ? `<small>${r.remark}</small>` : ''}</th><td>${printed(r)}<sup>${mark(sourceOf(r, f))}</sup></td></tr>`)
      .join('');
    return `<section><h4>${s.title}${s.note ? `<em>${s.note}</em>` : ''}</h4><table>${rows}</table></section>`;
  });
  const photos = f.photos
    .map((p) => `<figure><img src="${PHOTOS[`../../../data/aircraft/mig29a-file/${p.file}`] ?? ''}" alt="${p.caption}" loading="lazy"><figcaption>${p.caption}</figcaption></figure>`)
    .join('');
  return element(
    'div',
    'techfile',
    `<article class="paper">
      <div class="formline"><span>${f.form}</span><span>${f.sheet}</span></div>
      <h3>${f.title}</h3>
      <p class="subject">${f.subtitle}</p>
      ${f.stamps.map((s, i) => `<span class="stamp stamp-${i}">${s}</span>`).join('')}
      <div class="body"><div class="tables">${tables.join('')}</div><div class="photos">${photos}</div></div>
      <ol class="sources">${sources.map((s) => `<li>${s}</li>`).join('')}</ol>
      <p class="disclaimer">${f.disclaimer}</p>
    </article>
    <img class="blueprint" src="${blueprintUrl}" alt="МиГ-29 (изделие 9-12), общий вид" loading="lazy">
    <p class="disclaimer below">${f.disclaimer}</p>`,
  );
}
