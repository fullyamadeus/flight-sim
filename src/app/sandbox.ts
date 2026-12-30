/** What the Sandbox screen can choose, and the last choice. No DOM. */
import mission from '../../data/missions/night-intercept.json';
import raw from '../../data/sandbox.json';
import type { TimeOfDay } from '../data/timeOfDay';
import type { Weather } from '../data/weather';
import type { InterceptStart } from '../intercept/Intercept';
import type { StartKind } from '../sim/Simulation';

/** What hangs under the wings. */
export type WeaponChoice = 'none' | 'r27r';

/** How a flight begins. */
export interface FlightOptions {
  start: StartKind;
  time: TimeOfDay;
  weather: Weather;
  weapons: WeaponChoice;
  /** Trial flight: where the target and the player begin. The Sandbox never sets it: there the missiles are fired freely, without a target. */
  intercept?: InterceptStart;
  /** Trial flight: the radar is on the air from the start. */
  radarOn?: boolean;
  /** The night intercept with its script; needs a target and missiles. */
  mission?: boolean;
}
export type OptionGroup = Exclude<keyof FlightOptions, 'intercept' | 'radarOn' | 'mission'>;

/** How the target of this flight begins; null without one, as always in the Sandbox. */
export const targetOf = (o: FlightOptions): InterceptStart | null => o.intercept ?? null;

/** Which missiles hang on the parked aircraft behind the menu: on the Sandbox screen as chosen there, elsewhere both. */
export const menuRails = (page: string | null, chosen: Pick<FlightOptions, 'weapons'>): readonly [boolean, boolean] | null =>
  page === 'sandbox' && chosen.weapons === 'none' ? null : [true, true];

export interface Choice {
  id: string;
  label: string;
  hint?: string;
  available: boolean;
}

export const CHOICES: Readonly<Record<OptionGroup, readonly Choice[]>> = { start: raw.start, time: raw.time, weather: raw.weather, weapons: raw.weapons };
export const DEFAULT_OPTIONS = raw.default as Readonly<FlightOptions>;
export const UNAVAILABLE_HINT = raw.unavailableHint;
/** The mission, first on the Missions screen. It always begins the same way. */
export const MISSION = mission as { label: string; hint: string; options: Readonly<FlightOptions> };
/** The trial flights of M6.2 on the Missions screen. They are for testing and leave the menu in M6.5. */
export const TRIALS = raw.trials as readonly { label: string; hint: string; options: FlightOptions }[];
const GROUPS = Object.keys(CHOICES) as OptionGroup[];
/** `mig29.start` is older than this screen. */
const KEYS: Record<OptionGroup, string> = { start: 'mig29.start', time: 'mig29.time', weather: 'mig29.weather', weapons: 'mig29.weapons' };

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

/** `?mission` opens the mission. `?start=runway` opens a flight directly, `&time=night` at that time of day, `&weather=rain` in that weather, `&weapons=r27r` with missiles, `&intercept=full` or `near` with a target, for checks in the browser. Null: open the menu. */
export function optionsFromAddress(search: string): FlightOptions | null {
  const asked = new URLSearchParams(search);
  if (asked.has('mission')) return { ...MISSION.options };
  const start = asked.get('start');
  if (start === null || !isAvailable('start', start)) return null;
  const at = choose(choose({ ...DEFAULT_OPTIONS }, 'start', start), 'time', asked.get('time') ?? '');
  const o = choose(choose(at, 'weather', asked.get('weather') ?? ''), 'weapons', asked.get('weapons') ?? '');
  const intercept = asked.get('intercept');
  return intercept === 'full' || (intercept === 'near' && start === 'airborne') ? { ...o, intercept } : o;
}
