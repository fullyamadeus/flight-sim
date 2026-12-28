/** What the Sandbox screen can choose, and the last choice. No DOM. */
import raw from '../../data/sandbox.json';
import type { TimeOfDay } from '../data/timeOfDay';
import type { Weather } from '../data/weather';
import type { InterceptStart } from '../intercept/Intercept';
import type { StartKind } from '../sim/Simulation';

/** How a flight begins. */
export interface FlightOptions {
  start: StartKind;
  time: TimeOfDay;
  weather: Weather;
  /** Mission trial (M6.2): there is a target, and the command post leads to it. Never set by the Sandbox. */
  intercept?: InterceptStart;
}
export type OptionGroup = Exclude<keyof FlightOptions, 'intercept'>;

export interface Choice {
  id: string;
  label: string;
  hint?: string;
  available: boolean;
}

export const CHOICES: Readonly<Record<OptionGroup, readonly Choice[]>> = { start: raw.start, time: raw.time, weather: raw.weather };
export const DEFAULT_OPTIONS = raw.default as Readonly<FlightOptions>;
export const UNAVAILABLE_HINT = raw.unavailableHint;
/** The trial flights of M6.2 on the Missions screen. M6.4 puts the mission in their place. */
export const TRIALS = raw.trials as readonly { label: string; hint: string; options: FlightOptions }[];
const GROUPS = Object.keys(CHOICES) as OptionGroup[];
/** `mig29.start` is older than this screen. */
const KEYS: Record<OptionGroup, string> = { start: 'mig29.start', time: 'mig29.time', weather: 'mig29.weather' };

export function isAvailable(group: OptionGroup, id: unknown): boolean {
  return CHOICES[group].some((c) => c.id === id && c.available);
}

/** The options with one of them changed; the same options if that choice does not exist or is greyed out. */
export function choose(o: FlightOptions, group: OptionGroup, id: string): FlightOptions {
  return isAvailable(group, id) ? { ...o, [group]: id } : o;
}

/** The last choice. What is missing, invalid or not available gets its default. */
export function loadOptions(storage: Pick<Storage, 'getItem'>): FlightOptions {
  let o: FlightOptions = { ...DEFAULT_OPTIONS };
  try {
    for (const g of GROUPS) o = choose(o, g, storage.getItem(KEYS[g]) ?? '');
  } catch {
    // storage is blocked: defaults
  }
  return o;
}

export function saveOptions(o: FlightOptions, storage: Pick<Storage, 'setItem'>): void {
  try {
    for (const g of GROUPS) storage.setItem(KEYS[g], o[g]);
  } catch {
    // storage is blocked: the choice lasts until the page closes
  }
}

/** `?start=runway` opens a flight directly, `&time=night` at that time of day, `&weather=rain` in that weather, `&intercept=full` or `near` with a target, for checks in the browser. Null: open the menu. */
export function optionsFromAddress(search: string): FlightOptions | null {
  const asked = new URLSearchParams(search);
  const start = asked.get('start');
  if (start === null || !isAvailable('start', start)) return null;
  const at = choose(choose({ ...DEFAULT_OPTIONS }, 'start', start), 'time', asked.get('time') ?? '');
  const o = choose(at, 'weather', asked.get('weather') ?? '');
  const intercept = asked.get('intercept');
  return intercept === 'full' || (intercept === 'near' && start === 'airborne') ? { ...o, intercept } : o;
}
