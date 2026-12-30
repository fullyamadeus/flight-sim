import type { CrewAction, CrewReport } from '../sim/GroundCrew';
import type { StartKind } from '../sim/Simulation';
import type { Weather } from '../data/weather';
import type { ZoneId } from '../world/Airspace';
import { PHRASES } from './phrases';
import { RadioChannel } from './RadioChannel';
import { TALKDOWN, TalkDown, type RadarFix } from './TalkDown';

export type ForeignZone = Exclude<ZoneId, 'GDR'>;
export type TowerRequest = 'check' | 'start' | 'taxi' | 'takeoff' | 'land' | 'par' | 'again';
/** The player's reports to the command post in the mission. */
export type ReportId = 'identified' | 'call' | 'silent' | 'burst';
export type RequestId = CrewAction | TowerRequest | ReportId;

/** What the controller can know. Filled from the simulation in each fixed step (RadioLink). */
export interface RadioState {
  weather: Weather;
  /** The aircraft's radio works. The line to the ground crew at the stand needs no power. */
  radioPowered: boolean;
  /** The start sequence has begun, or an engine is lit. */
  starting: boolean;
  enginesRunning: number;
  chocksIn: boolean;
  onGround: boolean;
  onRunway: boolean;
  /** Stopped at the start stand. */
  onStand: boolean;
  gearDown: boolean;
  groundSpeed_mps: number;
  verticalSpeed_mps: number;
  heightAboveGround_m: number;
  distanceToAirfield_m: number;
  /** Lined up for runway 07 and still short of it. */
  onFinal: boolean;
  zone: ForeignZone | null;
  /** Zone at the point reached in 60 s on the present track. */
  zoneAhead: ForeignZone | null;
  crashed: boolean;
  radar: RadarFix;
}

export interface MenuItem {
  id: RequestId;
  group: 'ground' | 'tower' | 'command';
  ru: string;
  en: string;
  enabled: boolean;
}

const ITEMS: Omit<MenuItem, 'enabled'>[] = [
  { id: 'powerOn', group: 'ground', ru: 'Подключить питание', en: 'Request ground power' },
  { id: 'powerOff', group: 'ground', ru: 'Отключить питание', en: 'Request ground power off' },
  { id: 'chocksIn', group: 'ground', ru: 'Поставить колодки', en: 'Request chocks in' },
  { id: 'chocksOut', group: 'ground', ru: 'Убрать колодки', en: 'Request chocks out' },
  { id: 'check', group: 'tower', ru: 'Проверка связи', en: 'Radio check' },
  { id: 'start', group: 'tower', ru: 'Прошу запуск', en: 'Request engine start' },
  { id: 'taxi', group: 'tower', ru: 'Прошу руление', en: 'Request taxi' },
  { id: 'takeoff', group: 'tower', ru: 'Прошу взлёт', en: 'Request take-off' },
  { id: 'land', group: 'tower', ru: 'Прошу посадку', en: 'Request landing' },
  { id: 'par', group: 'tower', ru: 'Прошу заход по радиолокатору', en: 'Request talk-down' },
  { id: 'again', group: 'tower', ru: 'Повторите', en: 'Say again' },
];

const PAR_OFF = { ru: 'Прекратить заход по радиолокатору', en: 'Stop the talk-down' };

const CREW: Record<CrewAction, string> = { powerOn: 'power.on', powerOff: 'power.off', chocksIn: 'chocks.in', chocksOut: 'chocks.out' };
const REFUSAL = { already: 'g.no.already', moving: 'g.no.moving', engines: 'g.no.rpm', busy: 'g.no.busy' } as const;

/** All ESTIMATED. */
const LAND_REQUEST_MAX_M = 30_000;
const AIRBORNE_S = 6;
const FIELD_M = 5_000;
const GEAR_WARN = { height_m: 300, distance_m: 6_000 };
const GO_AROUND_HEIGHT_M = 90;
const VACATE_SPEED_MPS = 30;
const TAXI_SPEED_MPS = 2;
const CRASH_CALL_S = 4;
const BORDER_REPEAT_S = 45;

/**
 * Tower and voice of the ground crew: answers requests and makes the standard calls. It has no
 * influence on the aircraft. No clearance is ever needed; ignoring the tower only brings a remark.
 */
export class GroundControl {
  readonly channel = new RadioChannel();
  readonly talkDown: TalkDown;
  /**
   * For the checklist: the call was answered, or the flight has gone past the point where it was
   * due. So a player who does not want to talk is never held up.
   */
  readonly did = { check: false, start: false, taxi: false, takeoff: false, land: false };
  private s: RadioState | null = null;
  private takeoffCleared = false;
  private landCleared = false;
  private flying = false;
  private airTime = 0;
  private landedCall = false;
  private homeCall = false;
  private gearCalled = false;
  private goAroundCalled = false;
  private zone: ForeignZone | null = null;
  private warnedAhead: ForeignZone | null = null;
  private zoneTime = 0;
  private crashTime = -1;
  private lastGc: string | null = null;
  private readonly answers = new Map<string, number>();

  constructor(private readonly start: StartKind, runway_deg: number) {
    this.talkDown = new TalkDown(this.channel, runway_deg, () => {
      if (this.landCleared) return [];
      this.landCleared = this.did.land = true;
      return [{ id: `g.land.${this.s!.weather}`, pause: 0.5 }];
    });
  }

  step(dt: number, s: RadioState): void {
    if (!this.s) this.begin(s);
    this.s = s;
    if (!s.radioPowered && !s.crashed) this.channel.drop((p) => p.ch === 'radio');
    if (s.crashed) this.watchCrash(dt);
    else {
      this.watchFlight(dt, s);
      this.watchBorder(dt, s);
    }
    if (this.talkDown.active && (s.crashed || s.onGround || !s.radioPowered)) this.talkDown.stop();
    this.talkDown.step(dt, s.radar);
    this.channel.step(dt);
    const now = this.channel.current?.phrase;
    if (now?.who === 'gc') {
      if (now.id !== 'g.again.none' && !now.live) this.lastGc = now.id;
      if (/^g\.check\./.test(now.id)) this.did.check = true;
      if (/^g\.start\./.test(now.id)) this.did.start = true;
      if (/^g\.taxi\.\d/.test(now.id)) this.did.taxi = true;
    }
    this.moveOn(s);
  }

  menu(): MenuItem[] {
    const { s } = this;
    if (!s || s.crashed) return [];
    return ITEMS.filter((i) => {
      if (i.id === 'check' || i.id === 'again') return true;
      return i.id === 'land' || i.id === 'par' ? !s.onGround : s.onGround;
    }).map((i) => ({ ...i, ...(i.id === 'par' && this.talkDown.active ? PAR_OFF : {}), enabled: i.group === 'ground' || s.radioPowered }));
  }

  /** The pilot is asking and has no answer yet: one request at a time. */
  get asking(): boolean {
    if (this.s?.crashed) return true;
    for (const p of PHRASES.values()) if (p.who === 'pilot' && !p.id.endsWith('.rb') && this.channel.has(p.id)) return true;
    return false;
  }

  /** The pilot asked the ground crew, and this is what they said. The voices never delay their work. */
  askedCrew(action: CrewAction, answer: CrewReport): void {
    const id = CREW[action];
    const refusal = answer in REFUSAL ? REFUSAL[answer as keyof typeof REFUSAL] : null;
    this.channel.say({ id: `p.${id}` }, { id: refusal ?? this.vary(`g.${id}.ack`), pause: 0.6 });
  }

  /** The crew reports by itself: work done, or stopped. */
  crewReports(r: CrewReport): void {
    if (r in CREW) this.channel.say({ id: `g.${CREW[r as CrewAction]}.done` });
    else if (r === 'moving') this.channel.say({ id: 'g.stopped' });
    else if (r === 'torn') this.channel.say({ id: 'g.torn' });
  }

  requestTower(id: TowerRequest): void {
    const { s } = this;
    if (!s?.radioPowered || this.asking) return;
    const ask = (p: string, g: string, readback?: string): void =>
      this.channel.say({ id: p }, { id: g, pause: 0.7 }, ...(readback ? [{ id: readback, pause: 0.4 }] : []));
    switch (id) {
      case 'check':
        return ask('p.check', this.vary('g.check'));
      case 'again':
        return ask('p.again', this.lastGc ?? 'g.again.none');
      case 'start':
        if (s.enginesRunning === 2) return ask('p.start', 'g.start.running');
        return ask('p.start', this.vary('g.start'), 'p.start.rb');
      case 'taxi':
        if (s.enginesRunning < 2) return ask('p.taxi', 'g.taxi.engines');
        if (s.chocksIn) return ask('p.taxi', 'g.taxi.chocks');
        return ask('p.taxi', this.vary('g.taxi'), 'p.taxi.rb');
      case 'takeoff':
        if (!s.onGround) return;
        if (s.enginesRunning < 2) return ask('p.takeoff', 'g.takeoff.engines');
        if (!s.onRunway) return ask('p.takeoff', 'g.takeoff.runway');
        // Cleared from the request on: a pilot who rolls during the answer is not blamed.
        this.takeoffCleared = this.did.takeoff = true;
        return ask('p.takeoff', `g.takeoff.${s.weather}`, 'p.takeoff.rb');
      case 'par':
        return this.askTalkDown(s, ask);
      case 'land':
        if (s.onGround) return;
        if (s.distanceToAirfield_m > LAND_REQUEST_MAX_M) return ask('p.land', 'g.land.far');
        this.landCleared = this.did.land = true;
        return ask(s.gearDown ? 'p.land.gear' : 'p.land', `g.land.${s.weather}`, 'p.land.rb');
    }
  }

  private askTalkDown(s: RadioState, ask: (p: string, g: string, readback?: string) => void): void {
    if (s.onGround) return;
    if (this.talkDown.active) {
      this.talkDown.stop();
      return ask('p.par.off', 'g.par.off');
    }
    if (s.distanceToAirfield_m > TALKDOWN.maxDistance_m) return ask('p.par', 'g.par.far');
    if (this.talkDown.canJoin(s.radar)) {
      ask('p.par', 'g.par.descend', 'p.par.rb');
      return this.talkDown.join(s.radar);
    }
    ask('p.par', 'g.par.ack', 'p.par.rb');
    this.talkDown.begin(s.radar);
  }

  /** A voice warning starts. The warning unit has its own order: a new phrase takes the place of the last. */
  warn(id: string): void {
    this.channel.drop((p) => p.who === 'warning');
    this.channel.say({ id: `w.${id}` });
  }

  /** Alternates between base.1 and base.2. */
  private vary(base: string): string {
    const n = (this.answers.get(base) ?? 0) + 1;
    this.answers.set(base, n);
    return `${base}.${n % 2 ? 1 : 2}`;
  }

  private begin(s: RadioState): void {
    this.zone = this.warnedAhead = s.zone;
    if (!s.onGround) this.flying = true;
    if (this.start === 'runway') {
      this.takeoffCleared = this.did.takeoff = true;
      this.channel.say({ id: `g.takeoff.${s.weather}`, pause: 2.5 }, { id: 'p.takeoff.rb', pause: 0.4 });
    }
  }

  private moveOn(s: RadioState): void {
    const d = this.did;
    if (!s.onGround || (s.onRunway && s.groundSpeed_mps > VACATE_SPEED_MPS)) d.takeoff = true;
    if (d.takeoff || (s.enginesRunning === 2 && !s.onStand && s.groundSpeed_mps > TAXI_SPEED_MPS)) d.taxi = true;
    if (d.taxi || s.starting) d.start = true;
    if (d.start) d.check = true;
  }

  private watchFlight(dt: number, s: RadioState): void {
    if (!s.onGround) {
      this.airTime += dt;
      if (!this.flying && this.airTime > AIRBORNE_S) {
        this.flying = true;
        this.landedCall = this.homeCall = false;
        this.channel.say({ id: this.takeoffCleared ? 'g.airborne' : 'g.noclear.takeoff' });
        this.takeoffCleared = false;
      }
      if (this.flying) this.watchGear(s);
      return;
    }
    this.airTime = 0;
    if (this.flying && s.groundSpeed_mps < VACATE_SPEED_MPS) {
      this.flying = false;
      this.did.land = true;
      if (s.distanceToAirfield_m > FIELD_M) return; // down somewhere else: out of the tower's sight
      this.landedCall = true;
      this.channel.say({ id: this.landCleared ? 'g.landed' : 'g.noclear.land' });
      this.landCleared = false;
    }
    if (this.landedCall && !this.homeCall && s.onStand && s.enginesRunning === 0) {
      this.homeCall = true;
      this.channel.say({ id: 'g.home' });
    }
  }

  private watchGear(s: RadioState): void {
    if (s.gearDown || s.heightAboveGround_m > GEAR_WARN.height_m + 150 || s.distanceToAirfield_m > GEAR_WARN.distance_m + 2_000) {
      this.gearCalled = this.goAroundCalled = false;
      return;
    }
    if (!s.onFinal || s.verticalSpeed_mps > -1 || !s.radioPowered || s.distanceToAirfield_m > GEAR_WARN.distance_m) return;
    if (!this.gearCalled && s.heightAboveGround_m < GEAR_WARN.height_m) {
      this.gearCalled = true;
      this.channel.say({ id: 'g.gear' });
    } else if (this.gearCalled && !this.goAroundCalled && s.heightAboveGround_m < GO_AROUND_HEIGHT_M && !this.channel.has('g.gear')) {
      this.goAroundCalled = true;
      this.landCleared = false;
      if (this.talkDown.active) this.talkDown.again(s.radar, 'g.goaround');
      else this.channel.say({ id: 'g.goaround' }, { id: 'p.goaround.rb', pause: 0.3 });
    }
  }

  private watchBorder(dt: number, s: RadioState): void {
    if (s.zone !== this.zone) {
      if (s.zone) this.violation(s.zone);
      else {
        this.channel.drop((p) => p.id.startsWith('g.border.'));
        this.channel.say({ id: 'g.border.out' });
        this.zoneTime = 0;
      }
      this.zone = s.zone;
      if (s.zone) this.warnedAhead = s.zone;
      return;
    }
    if (s.zone) {
      this.zoneTime += dt;
      if (this.zoneTime > BORDER_REPEAT_S) this.violation(s.zone);
      return;
    }
    if (s.zoneAhead) {
      this.zoneTime = 0;
      if (s.zoneAhead !== this.warnedAhead && !s.onGround) {
        this.warnedAhead = s.zoneAhead;
        this.channel.say({ id: `g.border.near.${s.zoneAhead}` }, { id: 'p.border.rb', pause: 0.5 });
      }
      return;
    }
    // Forget the warning only after 20 s clear, so that a turn along the border does not repeat it.
    this.zoneTime += dt;
    if (this.zoneTime > 20) this.warnedAhead = null;
  }

  private violation(zone: ForeignZone): void {
    this.zoneTime = 0;
    this.channel.drop((p) => p.id.startsWith('g.border.near.') || p.id === 'p.border.rb');
    this.channel.say({ id: `g.border.in.${zone}` });
  }

  private watchCrash(dt: number): void {
    if (this.crashTime < 0) {
      this.channel.reset();
      this.crashTime = 0;
    }
    const before = this.crashTime;
    this.crashTime += dt;
    if (before < CRASH_CALL_S && this.crashTime >= CRASH_CALL_S) this.channel.say({ id: 'g.crash' });
  }
}
