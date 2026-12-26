/** Whose airspace is this? Land plus territorial sea. Pure functions, no rendering. */
import { Areas, type Polygon } from '../core/polygon';

export type ZoneId = 'GDR' | 'POL' | 'SWE' | 'DNK' | 'FRG';
export interface ZoneData { id: ZoneId; name: { en: string; ru: string }; friendly: boolean; areas: Polygon[] }
export interface Zone { id: ZoneId; name: { en: string; ru: string }; friendly: boolean }
export interface AirspaceMessage { en: string; ru: string }

/** Outside every zone: international airspace, `null`. */
export class Airspace {
  private readonly zones: (Zone & { areas: Areas })[];
  constructor(zones: readonly ZoneData[]) {
    this.zones = zones.map((z) => ({ id: z.id, name: z.name, friendly: z.friendly, areas: new Areas(z.areas.map((outer) => ({ outer, holes: [] }))) }));
  }
  at(x: number, z: number): Zone | null {
    return this.zones.find((q) => q.areas.contains(x, z)) ?? null;
  }
}

/** Seconds of simulated time the message stays, and between two looks at the map. */
const SHOW = 8;
const EVERY = 0.5;
/** A border must be crossed this long before it counts, so that flying along it does not repeat the message. */
const SETTLE = 3;

/** Warns once on entering foreign airspace, and says when the aircraft has left it. Ground control takes this over in M5. */
export class AirspaceWatch {
  message: AirspaceMessage | null = null;
  current: Zone | null = null;
  private pending: { zone: Zone | null; since: number } | null = null;
  private next = 0;
  private until = 0;
  constructor(private readonly airspace: Airspace) {}

  reset(x: number, z: number): void {
    this.current = this.airspace.at(x, z);
    this.message = this.pending = null;
    this.next = this.until = 0;
  }
  /** `time`: simulated seconds since the start. */
  step(time: number, x: number, z: number): void {
    if (this.message && time > this.until) this.message = null;
    if (time < this.next) return;
    this.next = time + EVERY;
    const zone = this.airspace.at(x, z);
    if (zone?.id === this.current?.id) { this.pending = null; return; }
    if (!this.pending || this.pending.zone?.id !== zone?.id) { this.pending = { zone, since: time }; return; }
    if (time - this.pending.since < SETTLE) return;
    const from = this.current;
    this.current = zone;
    this.pending = null;
    if (zone && !zone.friendly) this.say(time, `Foreign airspace: ${zone.name.en}. Turn back.`, `Чужое воздушное пространство: ${zone.name.ru}. Возвращайтесь.`);
    else if (from && !from.friendly) this.say(time, 'You have left foreign airspace.', 'Вы покинули чужое воздушное пространство.');
  }
  private say(time: number, en: string, ru: string): void { this.message = { en, ru }; this.until = time + SHOW; }
}
