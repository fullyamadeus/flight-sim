import type { Bilingual } from '../data/cockpit';
import type { Checklist } from '../sim/Checklist';
import type { CrewAction } from '../sim/GroundCrew';
import type { Hit } from '../render/cockpit/Picker';
import type { AircraftSystems } from '../sim/sys/AircraftSystems';

export type Lang = 'ru' | 'en';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * DOM overlays of the cockpit: centre dot (the pointer) with a tooltip for
 * the control under it (Russian and English), bar shown with a free cursor,
 * kneeboard checklist (K), ground-crew menu (\) and subtitles for the voice
 * warnings and the ground crew. Plain HTML over the canvas.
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
  private audio: AudioContext | null = null;
  private voiceSerial = 0;
  private crewTime = -1;
  private voiceUntil = 0;
  private crewUntil = 0;
  private voiceLine = '';
  private crewLine = '';
  onCrew: (a: CrewAction) => void = () => {};
  onSkip: () => void = () => {};
  onPhase: (phase: string) => void = () => {};
  onMenu: () => void = () => {};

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
      else if (a === 'crew') this.toggleCrew();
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
    this.crew.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).dataset.a as CrewAction | undefined;
      if (a) this.onCrew(a);
      e.stopPropagation();
    });
    addEventListener('keydown', (e) => {
      if (this.crew.hidden || e.ctrlKey || e.metaKey) return;
      const k = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
      if (k < 0) return;
      this.onCrew((['powerOn', 'powerOff', 'chocksIn', 'chocksOut'] as const)[k]);
      this.crew.hidden = true;
      e.preventDefault();
    });
    this.renderCrew();
    this.renderBar();
  }

  setLang(l: Lang): void {
    this.lang = l;
    localStorage.setItem('mig29.lang', l);
    this.kneeKey = '';
    this.renderCrew();
    this.renderBar();
  }

  /** Must be called from a user gesture once, so the warning tone may play. */
  unlockAudio(): void {
    if (!this.audio) this.audio = new AudioContext();
    else if (this.audio.state === 'suspended') void this.audio.resume();
  }

  toggleKneeboard(): void {
    this.knee.hidden = !this.knee.hidden;
    this.kneeKey = '';
  }

  toggleCrew(): void {
    this.crew.hidden = !this.crew.hidden;
  }

  hideAll(): void {
    this.tip.hidden = true;
  }

  /**
   * Pointer overlays: the dot (bright on a control), the mouse-stick ring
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
      <button data-a="crew">${ru ? 'Техник' : 'Ground crew'}</button>
      <button data-a="menu">${ru ? 'Меню' : 'Menu'}</button>`;
  }

  private text(b: Bilingual): string {
    return this.lang === 'ru' ? b.ru : b.en;
  }

  /** Tooltip for the item under the dot, at client position (x, y). */
  tooltip(hit: Hit | null, x: number, y: number, sys: AircraftSystems): void {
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
    } else if (hit.kind === 'display') {
      ru = hit.tipRu;
      en = hit.tipEn;
    } else {
      ru = hit.def.ru.replace(/\n/g, ' ');
      en = hit.def.en.replace(/\n/g, ' ');
    }
    const first = this.lang === 'ru' ? ru : en;
    const second = this.lang === 'ru' ? en : ru;
    this.tip.innerHTML = `<b>${esc(first)}</b><br><span>${esc(second)}</span>${extra ? `<br><em>${extra}</em>` : ''}`;
    this.tip.style.left = `${Math.min(x + 16, innerWidth - 300)}px`;
    this.tip.style.top = `${Math.min(y + 18, innerHeight - 80)}px`;
    this.tip.hidden = false;
  }

  private renderCrew(): void {
    const ru = this.lang === 'ru';
    const items: [CrewAction, string, string][] = [
      ['powerOn', 'Подключить аэродромное питание', 'Connect ground power'],
      ['powerOff', 'Отключить аэродромное питание', 'Disconnect ground power'],
      ['chocksIn', 'Поставить колодки', 'Chocks in'],
      ['chocksOut', 'Убрать колодки', 'Remove chocks'],
    ];
    this.crew.innerHTML = `<h3>${ru ? 'Техник' : 'Ground crew'}</h3>` + items.map(([a, r, e], i) => `<button data-a="${a}">${i + 1}. ${ru ? r : e}</button>`).join('') + `<p class="hint">\\ ${ru ? 'закрыть' : 'close'}</p>`;
  }

  /** Per frame: kneeboard, subtitles and the warning tone. */
  update(sys: AircraftSystems, crewMsg: { text: Bilingual; time: number } | null, simTime: number, now: number): void {
    // Kneeboard (re-rendered only when something changes).
    if (!this.knee.hidden) {
      const key = `${this.list.index}|${this.list.state.join('')}|${this.lang}|${this.highlight}`;
      if (key !== this.kneeKey) {
        this.kneeKey = key;
        this.renderKnee();
      }
    }
    // Voice warnings: subtitle and a tone (the recorded voice comes with the sound milestone).
    const v = sys.voice;
    if (v.serial !== this.voiceSerial && v.current) {
      this.voiceSerial = v.serial;
      this.voiceLine = `<span class="voice">${esc(v.current.text.ru)}</span><span class="en">${esc(v.current.text.en)}</span>`;
      this.voiceUntil = now + 2600;
      this.beep();
    }
    if (crewMsg && crewMsg.time !== this.crewTime) {
      this.crewTime = crewMsg.time;
      this.crewLine = `<span class="crew">${this.lang === 'ru' ? 'Техник' : 'Crew'}: ${esc(this.text(crewMsg.text))}</span>`;
      this.crewUntil = now + 4500;
    }
    void simTime;
    const lines = [now < this.voiceUntil ? this.voiceLine : '', now < this.crewUntil ? this.crewLine : ''].filter(Boolean);
    const html = lines.join('<br>');
    if (this.subs.innerHTML !== html) this.subs.innerHTML = html;
  }

  private beep(): void {
    const a = this.audio;
    if (!a || a.state !== 'running') return;
    const o = a.createOscillator();
    const g = a.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12, a.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.35);
    o.connect(g).connect(a.destination);
    o.start();
    o.stop(a.currentTime + 0.4);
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
