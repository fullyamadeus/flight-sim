import { CHOICES, UNAVAILABLE_HINT, choose, type FlightOptions, type OptionGroup } from '../../app/sandbox';
import { button, element } from './MenuShell';

const TITLES: Record<OptionGroup, string> = { start: 'Start', time: 'Time of day', weather: 'Weather', weapons: 'Weapons' };

/** The Sandbox screen: one choice in each group, and Fly. `onChange`: a choice was made, but not yet flown. */
export function sandboxView(initial: FlightOptions, onFly: (o: FlightOptions) => void, onChange: (o: FlightOptions) => void = () => {}): HTMLElement {
  let options = initial;
  const root = element('div', 'sandbox');
  root.dataset.entries = '';
  const all: { b: HTMLButtonElement; group: OptionGroup; id: string }[] = [];
  const show = (): void => all.forEach(({ b, group, id }) => b.setAttribute('aria-pressed', String(options[group] === id)));
  for (const group of Object.keys(CHOICES) as OptionGroup[]) {
    const box = element('div', `choices choices-${group}`);
    for (const c of CHOICES[group]) {
      const b = button(
        c.label,
        () => {
          options = choose(options, group, c.id);
          show();
          onChange(options);
        },
        { hint: c.available ? c.hint : UNAVAILABLE_HINT, disabled: !c.available },
      );
      b.dataset.choice = `${group}:${c.id}`;
      all.push({ b, group, id: c.id });
      box.append(b);
    }
    root.append(element('h3', '', TITLES[group]), box);
  }
  show();
  const fly = button('Fly', () => onFly(options), { className: 'primary' });
  fly.dataset.first = '';
  root.append(fly);
  return root;
}
