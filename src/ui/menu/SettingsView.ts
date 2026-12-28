import { settingsFor, type SettingAction, type SettingDef, type SettingValues, type Settings } from '../../settings';
import { button, element } from './MenuShell';

/**
 * The settings of one menu, drawn from their definitions. It holds no values:
 * it shows what `Settings` has and follows every change, wherever it is made.
 */
export function settingsView(menu: 'main' | 'pause', settings: Settings, act: (a: SettingAction) => void): HTMLElement {
  const root = element('div', 'settings');
  root.dataset.entries = '';
  let group = '';
  for (const d of settingsFor(menu)) {
    if (d.group !== group) root.append(element('h3', '', (group = d.group)));
    root.append(row(d, settings, act));
  }
  return root;
}

function row(d: SettingDef, settings: Settings, act: (a: SettingAction) => void): HTMLElement {
  if (d.kind === 'action') {
    const b = button(d.label, () => act(d.id), { className: 'row' });
    b.dataset.setting = d.id;
    return b;
  }
  const line = element(d.kind === 'choice' ? 'div' : 'label', 'row', `<span>${d.label}${d.hint ? `<small>${d.hint}</small>` : ''}</span>`);
  line.dataset.setting = d.id;
  let show: () => void;
  if (d.kind === 'choice') {
    const box = element('span', 'segments');
    const items = d.options.map((o) => {
      const b = button(o.label, () => settings.set(d.id, o.id as SettingValues[typeof d.id]));
      box.append(b);
      return { b, id: o.id };
    });
    line.append(box);
    show = () => items.forEach(({ b, id }) => b.setAttribute('aria-pressed', String(settings.get(d.id) === id)));
  } else {
    const input = document.createElement('input');
    line.append(input);
    if (d.kind === 'toggle') {
      input.type = 'checkbox';
      input.addEventListener('change', () => settings.set(d.id, input.checked));
      show = () => (input.checked = settings.get(d.id));
    } else {
      input.type = 'range';
      Object.assign(input, { min: String(d.min), max: String(d.max), step: String(d.step) });
      const out = document.createElement('output');
      line.append(out);
      input.addEventListener('input', () => settings.set(d.id, parseFloat(input.value)));
      show = () => {
        const v = settings.get(d.id);
        input.value = String(v);
        out.textContent = d.format(v);
      };
    }
  }
  show();
  settings.onChange((id) => {
    if (id === d.id) show();
  });
  return line;
}
