import type { Bilingual } from '../data/cockpit';
import type { Checklist } from '../sim/Checklist';
import type { RequestId } from '../radio/GroundControl';
import type { RadioLink } from '../radio/RadioLink';
import { subtitle, type SubtitleLanguage } from '../radio/subtitle';
import type { Spot } from '../render/cockpit/spots';
import type { AircraftSystems } from '../sim/sys/AircraftSystems';

export type Lang = 'ru' | 'en';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * DOM overlays of the cockpit: centre dot (the pointer) with a tooltip for
 * the control under it (Russian and English), bar shown with a free cursor,
 * kneeboard checklist (K), radio menu (\) and subtitles for the radio, the voice
 * warnings and, without a radio, foreign airspace. Plain HTML over the canvas.
 */
export class CockpitUI {
  readonly tip: HTMLDivElement;
  readonly knee: HTMLDivElement;
  readonly crew: HTMLDivElement;
  readonly subs: HTMLDivElement;
  readonly dot: HTMLDivElement;
  readonly stick: HTMLDivElement;
  readonly bar: HTMLDivElement;
  lang: Lang = (localStorage.getItem('mig29.lang') as Lang) ?? 'en';
  highlight = localStorage.getItem('mig29.highlight') !== '0';
  private kneeKey = '';
  private voiceSerial = 0;
  private radioKey = '';
  private subsHtml = '';
  /** The rows of the radio menu as they stand on the screen. */
  private rows: { id: RequestId; enabled: boolean }[] = [];
  onRadio: (id: RequestId) => void = () => {};
  onSkip: () => void = () => {};
  onPhase: (phase: string) => void = () => {};
  onMenu: () => void = () => {};
  /** A voice warning starts: play its tone. */
  onVoice: () => void = () => {};

  constructor(parent: HTMLElement, private readonly list: Checklist) {
    this.tip = div('ck-tip');
    this.knee = div('kneeboard');
    this.crew = div('crew');
    this.subs = div('subs');
    this.knee.hidden = true;
    this.crew.hidden = true;
    this.tip.hidden = true;
    this.crew.innerHTML = '';
    this.dot = div('dot');
    this.stick = div('mouse-stick');
    this.bar = div('cursor-bar');
    parent.append(this.tip, this.knee, this.crew, this.subs, this.dot, this.stick, this.bar);
    this.bar.addEventListener('mousedown', (e) => e.preventDefault()); // keep keyboard focus on the page
    this.bar.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).dataset.a;
      if (a === 'knee') this.toggleKneeboard();
      else if (a === 'crew') this.toggleRadio();
      else if (a === 'menu') this.onMenu();
    });
    this.knee.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const a = t.dataset.a;
      if (a === 'lang') this.setLang(this.lang === 'ru' ? 'en' : 'ru');
      else if (a === 'hl') {
        this.highlight = !this.highlight;
        localStorage.setItem('mig29.highlight', this.highlight ? '1' : '0');
      } else if (a === 'skip') this.onSkip();
      else if (a === 'phase' && t.dataset.p) this.onPhase(t.dataset.p);
      this.kneeKey = '';
      e.stopPropagation();
    });
    this.crew.addEventListener('mousedown', (e) => e.preventDefault());
    this.crew.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest('button')?.dataset.row;
      if (row) this.choose(Number(row));
      e.stopPropagation();
    });
    addEventListener('keydown', (e) => {
      if (this.crew.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
      const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
      if (!digit) return;
      this.choose((Number(digit) + 9) % 10); // 1 is the first row, 0 the tenth
      e.preventDefault();
    });
    this.renderBar();
  }

  private choose(row: number): void {
    const r = this.rows[row];
    if (!r?.enabled) return;
    this.crew.hidden = true;
    this.onRadio(r.id);
  }

  setLang(l: Lang): void {
    this.lang = l;
    localStorage.setItem('mig29.lang', l);
    this.kneeKey = '';
    this.radioKey = '';
    this.renderBar();
  }

  toggleKneeboard(): void {
    this.knee.hidden = !this.knee.hidden;
    this.kneeKey = '';
  }

  toggleRadio(): void {
    this.crew.hidden = !this.crew.hidden;
    this.radioKey = '';
  }

  /** A flight begins or ends: closes everything and forgets what was said. Language and highlighting stay. */
  reset(): void {
    for (const e of [this.tip, this.knee, this.crew, this.dot, this.stick, this.bar]) e.hidden = true;
    this.kneeKey = '';
    this.voiceSerial = 0;
    this.radioKey = this.subsHtml = this.subs.innerHTML = '';
    this.rows = [];
  }

  /**
   * Pointer overlays: the dot (a ring on a control), the mouse-stick ring
   * (null = off), and the bar with buttons and a hint while the cursor is free.
   */
  pointer(s: { dot: boolean; onControl: boolean; stick: { x: number; y: number } | null; free: boolean }): void {
    this.dot.hidden = !s.dot;
    this.dot.classList.toggle('on', s.onControl);
    this.stick.hidden = !s.stick;
    if (s.stick) this.stick.style.transform = `translate(${(s.stick.x * 60).toFixed(1)}px, ${(s.stick.y * 60).toFixed(1)}px)`;
    this.bar.hidden = !s.free;
  }

  private renderBar(): void {
    const ru = this.lang === 'ru';
    this.bar.innerHTML = `<span>${ru ? 'Щёлкните в кабине — обзор мышью' : 'Click in the view to look around'}</span>
      <button data-a="knee">${ru ? 'Карта проверок' : 'Checklist'}</button>
      <button data-a="crew">${ru ? 'Радио' : 'Radio'} (\\)</button>
      <button data-a="menu">${ru ? 'Меню' : 'Menu'}</button>`;
  }

  /** Tooltip for the item under the dot, at client position (x, y). */
  tooltip(hit: Spot | null, x: number, y: number, sys: AircraftSystems): void {
    if (!hit) {
      this.tip.hidden = true;
      return;
    }
    let ru = '';
    let en = '';
    let extra = '';
    if (hit.kind === 'control') {
      const d = hit.def;
      ru = d.tipRu || d.ru;
      en = d.tipEn || d.en;
      const pos = d.positions?.[sys.sw.get(d.id)];
      if (pos) extra = `${pos[0]} · ${pos[1]}`;
      else if (d.kind === 'knob') extra = String(+sys.sw.get(d.id).toFixed(2));
      if (!d.working) extra += `${extra ? ' — ' : ''}<i>not simulated</i>`;
    } else if (hit.kind === 'inert') {
      ({ ru, en } = hit.label);
      extra = '<i>не используется · not used</i>';
    } else if (hit.kind === 'display') {
      ru = hit.def.tipRu;
      en = hit.def.tipEn;
    } else {
      ru = hit.def.ru.replace(/\n/g, ' ');
      en = hit.def.en.replace(/\n/g, ' ');
      if (hit.kind === 'gauge' && hit.def.tipEn) extra = esc((this.lang === 'ru' ? hit.def.tipRu : hit.def.tipEn) ?? '');
    }
    const first = this.lang === 'ru' ? ru : en;
    const second = this.lang === 'ru' ? en : ru;
    this.tip.innerHTML = `<b>${esc(first)}</b><br><span>${esc(second)}</span>${extra ? `<br><em>${extra}</em>` : ''}`;
    this.tip.style.left = `${Math.min(x + 16, innerWidth - 300)}px`;
    this.tip.style.top = `${Math.min(y + 18, innerHeight - 80)}px`;
    this.tip.hidden = false;
  }

  /** The radio menu. The row that the checklist asks for is marked while highlighting is on. */
  private renderRadio(radio: RadioLink): void {
    const items = radio.menu();
    const wish = this.highlight ? this.list.current?.do.map((a) => ('crew' in a ? a.crew : 'tower' in a ? a.tower : null)).find(Boolean) : null;
    const key = `${this.lang}|${wish}|${items.map((i) => i.id + (i.enabled ? 1 : 0)).join()}`;
    if (key === this.radioKey) return;
    this.radioKey = key;
    this.rows = items;
    const ru = this.lang === 'ru';
    const titles = { ground: ru ? 'Наземная команда' : 'Ground crew', tower: ru ? 'Руководитель полётов' : 'Tower', command: ru ? 'Командный пункт «Гранит»' : 'Command post Granit' };
    let group = '';
    const html = items.map((i, n) => {
      const off = i.group === 'tower' && !radio.powered ? (ru ? ' — РАДИО выключено' : ' — RADIO switch is off') : '';
      const head = i.group === group ? '' : `<h3>${titles[(group = i.group) as keyof typeof titles]}${off}</h3>`;
      return `${head}<button data-row="${n}"${i.enabled ? '' : ' disabled'}${i.id === wish ? ' class="next"' : ''}>${(n + 1) % 10}. ${ru ? i.ru : i.en}</button>`;
    });
    this.crew.innerHTML = `${html.join('') || `<h3>${ru ? 'Нет связи' : 'No contact'}</h3>`}<p class="hint">\\ ${ru ? 'закрыть' : 'close'}</p>`;
  }

  /** Per frame: kneeboard, radio menu, subtitles and the warning tone. */
  update(sys: AircraftSystems, radio: RadioLink, airspace: Bilingual | null, language: SubtitleLanguage): void {
    // Kneeboard (re-rendered only when something changes).
    if (!this.knee.hidden) {
      const key = `${this.list.index}|${this.list.state.join('')}|${this.lang}|${this.highlight}`;
      if (key !== this.kneeKey) {
        this.kneeKey = key;
        this.renderKnee();
      }
    }
    if (!this.crew.hidden) this.renderRadio(radio);
    // The tone of a voice warning; the voice itself comes over the radio channel.
    const v = sys.voice;
    if (v.serial !== this.voiceSerial && v.current) {
      this.voiceSerial = v.serial;
      this.onVoice();
    }
    const now = radio.speaking;
    const said = subtitle(now, language);
    // Without a radio nobody can warn the pilot, so the message of M4.4 stays.
    const zone = airspace && !radio.powered ? `<span class="warning">${esc(airspace.ru)}<br>${esc(airspace.en)}</span>` : '';
    const line = said ? `<span class="${now!.phrase.who}"><b>${esc(said.speaker)}</b> ${said.lines.map(esc).join('<br>')}</span>` : '';
    const html = [line, zone].filter(Boolean).join('<br>');
    if (html !== this.subsHtml) this.subs.innerHTML = this.subsHtml = html;
  }

  private renderKnee(): void {
    const L = this.list;
    const ru = this.lang === 'ru';
    const cur = L.current;
    const phase = cur?.phase ?? L.data.phases[L.data.phases.length - 1].id;
    const tabs = L.data.phases
      .map((p) => `<button data-a="phase" data-p="${p.id}" class="${p.id === phase ? 'on' : ''}">${esc(ru ? p.ru : p.en)}</button>`)
      .join('');
    const rows = L.data.steps
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.phase === phase)
      .map(({ s, i }) => {
        const st = i === L.index ? 'cur' : L.state[i];
        const mark = st === 'done' ? '✓' : st === 'skipped' ? '–' : st === 'cur' ? '▶' : '';
        return `<li class="${st}"><span class="m">${mark}</span>${esc(ru ? s.ru : s.en)}<span class="ref">${esc(s.ref)}</span></li>`;
      })
      .join('');
    this.knee.innerHTML = `
      <div class="bar"><b>${ru ? 'Карта контрольных проверок' : 'Checklist'}</b>
        <button data-a="lang">${ru ? 'EN' : 'RU'}</button>
        <button data-a="hl" class="${this.highlight ? 'on' : ''}">${ru ? 'Подсветка' : 'Highlight'}</button>
        <button data-a="skip">${ru ? 'Пропустить' : 'Skip step'}</button></div>
      <div class="tabs">${tabs}</div>
      <ol>${rows}</ol>
      ${cur ? '' : `<p>${ru ? 'Все пункты выполнены.' : 'All items complete.'}</p>`}
      <p class="hint">K ${ru ? 'закрыть' : 'close'} · ${ru ? 'источник: руководство DCS MiG-29A' : 'source: DCS MiG-29A manual'}</p>`;
  }
}

function div(id: string): HTMLDivElement {
  const d = document.createElement('div');
  d.id = id;
  return d;
}
