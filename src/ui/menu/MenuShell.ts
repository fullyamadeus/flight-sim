import { PageStack } from './PageStack';

export interface Page {
  /** Heading beside the Back button; without one the page has neither. */
  title?: string;
  el: HTMLElement;
  /** Hides the 3D picture completely, so it need not be drawn. */
  covers?: boolean;
  /** Buttons at the right of the heading, instead of Back at its left. */
  actions?: HTMLElement[];
  onShow?: () => void;
}

export function element(tag: string, className = '', html = ''): HTMLElement {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.innerHTML = html;
  return e;
}

/** A button; `disabled` ones can be neither clicked nor reached with the keyboard, and say why. */
export function button(label: string, onClick: () => void, o: { className?: string; hint?: string; disabled?: boolean } = {}): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = o.className ?? '';
  b.append(element('span', '', label));
  if (o.hint) b.append(element('small', '', o.hint));
  b.disabled = o.disabled ?? false;
  b.addEventListener('click', onClick);
  return b;
}

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), a[href]';

/**
 * A menu made of pages, one open at a time, over the 3D picture. Esc and the
 * Back button go one step back; the arrow keys move between the entries.
 */
export class MenuShell<Id extends string> {
  readonly el = element('div', 'menu-shell');
  private readonly stack = new PageStack<Id>();
  private readonly frames = new Map<Id, HTMLElement>();

  /** `leave`: Back on the first page. */
  constructor(parent: HTMLElement, id: string, private readonly pages: Record<Id, Page>, private readonly leave: () => void = () => {}) {
    this.el.id = id;
    this.el.hidden = true;
    for (const [name, page] of Object.entries(pages) as [Id, Page][]) {
      const frame = element('section', `page page-${name}`);
      frame.hidden = true;
      if (page.title) {
        const head = element('header');
        if (page.actions) {
          const right = element('div', 'actions');
          right.append(...page.actions);
          head.append(element('h2', '', page.title), right);
        } else head.append(button('← Back', () => this.back(), { className: 'back' }), element('h2', '', page.title));
        frame.append(head);
      }
      frame.append(page.el);
      this.frames.set(name, frame);
      this.el.append(frame);
    }
    parent.append(this.el);
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  get current(): Id | null {
    return this.open ? this.stack.current : null;
  }

  /** The open page hides the whole 3D picture. */
  get covers(): boolean {
    return this.current !== null && !!this.pages[this.current!].covers;
  }

  /** Width in CSS pixels that the open page takes from the left of the picture. */
  get panelWidth(): number {
    const f = this.current && this.frames.get(this.current);
    return f && f.offsetWidth < innerWidth * 0.6 ? f.offsetWidth : 0;
  }

  /** Opens the menu with these pages behind each other; the last one shows. */
  show(...pages: Id[]): void {
    this.stack.reset(...pages);
    this.el.hidden = false;
    this.refresh();
  }

  go(page: Id): void {
    this.stack.push(page);
    this.refresh();
  }

  back(): void {
    if (this.stack.back()) this.refresh();
    else this.leave();
  }

  hide(): void {
    if (this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); // or Space would press it in flight
    this.el.hidden = true;
  }

  /** Returns true if the key was for the menu. */
  key(e: KeyboardEvent): boolean {
    if (!this.open || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.code === 'Escape') {
      if (!e.repeat) this.back();
      return true;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.code];
    const range = document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range';
    if (!step) return false;
    const frame = this.frames.get(this.stack.current!)!;
    if (!range && frame.scrollHeight > frame.clientHeight + 4 && !frame.querySelector('[data-entries]')) return false; // a long text scrolls
    const all = [...frame.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!all.length) return false;
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[at < 0 ? 0 : (at + step + all.length) % all.length].focus();
    return true;
  }

  private refresh(): void {
    const now = this.stack.current;
    for (const [id, f] of this.frames) f.hidden = id !== now;
    this.el.dataset.page = now ?? '';
    if (!now) return;
    this.pages[now].onShow?.();
    const frame = this.frames.get(now)!;
    frame.scrollTop = 0;
    (frame.querySelector<HTMLElement>('[data-first]:not(:disabled)') ?? frame.querySelector<HTMLElement>(':is(button:not(.back), input):not(:disabled)') ?? frame.querySelector<HTMLElement>(FOCUSABLE))?.focus({ preventScroll: true });
  }
}
