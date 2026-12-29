import { printed, sourceOf, type AircraftFile } from '../../data/aircraftFile';
import { element } from './MenuShell';

const PHOTOS = Object.fromEntries(
  Object.entries({
    ...import.meta.glob<string>('../../../data/aircraft/mig29a-file/*.jpg', { eager: true, query: '?url', import: 'default' }),
    ...import.meta.glob<string>('../../../data/weapons/*/*.jpg', { eager: true, query: '?url', import: 'default' }),
  }).map(([path, url]) => [path.split('/').pop()!, url]),
);

/** What belongs to one document beside its text. */
export interface FileParts {
  /** The sourced file that its rows point into; without it that of the aircraft. */
  data?: unknown;
  blueprint: string;
  /** Title of the blueprint. */
  drawing: string;
  /** Buttons above the sheet. */
  links: HTMLElement[];
}

const ABSENT = 'Not yet in the game';

/** The technical file: a typed sheet with photographs, then the blueprint. */
export function aircraftFileView(f: AircraftFile, parts: FileParts): HTMLElement {
  const { data } = parts;
  const sources: string[] = [];
  const mark = (text: string): number => {
    if (!sources.includes(text)) sources.push(text);
    return sources.indexOf(text) + 1;
  };
  const tables = f.sections.map((s) => {
    const rows = s.rows
      .map((r) => `<tr><th scope="row">${r.label}${r.remark || r.absent ? `<small>${r.remark ?? ABSENT}</small>` : ''}</th><td>${printed(r, data)}<sup>${mark(sourceOf(r, f, data))}</sup></td></tr>`)
      .join('');
    return `<section><h4>${s.title}${s.note ? `<em>${s.note}</em>` : ''}</h4><table>${rows}</table></section>`;
  });
  const photos = f.photos
    .map((p) => `<figure><img src="${PHOTOS[p.file] ?? ''}" alt="${p.caption}" loading="lazy"><figcaption>${p.caption}</figcaption></figure>`)
    .join('');
  const root = element(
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
    <img class="blueprint" src="${parts.blueprint}" alt="${parts.drawing}" loading="lazy">
    <p class="disclaimer below">${f.disclaimer}</p>`,
  );
  const links = element('nav');
  links.append(...parts.links);
  root.prepend(links);
  return root;
}
