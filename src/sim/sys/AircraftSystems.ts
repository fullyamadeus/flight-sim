import type { AircraftData } from '../../data/aircraft';
import { COCKPIT, type CockpitData, type WarningDef, type LampColor } from '../../data/cockpit';
import type { Aircraft } from '../Aircraft';
import { Switches } from './Switches';
import { Electrical, Hydraulics, Pneumatics } from './power';
import { Starter } from './Starter';
import { Afcs, Canopy, Navigation } from './avionics';
import { Aekran, Annunciators, Phrase, VoiceWarning } from './warnings';
import { DEG, KGFCM2, KMH, C0 } from '../units';

/** Things outside the aircraft that the systems see: ground crew equipment. */
export interface External {
  groundPower: boolean;
  chocks: boolean;
}

/** Lamp drive for the cockpit: brightness 0..1 and which colour (gear lamps are green or red). */
export interface LampDrive {
  on: boolean;
  flash: boolean;
  /** For two-colour lamps: 'green' or 'red'. */
  color?: LampColor;
}

const STOPWATCH = ['reset', 'running', 'stopped'] as const;

/**
 * Every aircraft system, stepped once per fixed step after the controls and
 * before the flight model. Pure logic: no DOM, no rendering.
 *
 * Construction leaves everything running ("ready"), as the M2 starts and
 * tests expect; `setColdAndDark` puts the aircraft on the stand with all
 * switches off.
 */
export class AircraftSystems {
  readonly sw: Switches;
  readonly elec: Electrical;
  readonly hyd: Hydraulics;
  readonly pneu: Pneumatics;
  readonly starter: Starter;
  readonly nav: Navigation;
  readonly afcs: Afcs;
  readonly canopy: Canopy;
  readonly tlp: Annunciators;
  readonly aekran: Aekran;
  readonly voice = new VoiceWarning();
  readonly ext: External = { groundPower: false, chocks: false };
  /** Event name → simulation time it last happened (checklist, tests). */
  readonly events = new Map<string, number>();
  readonly warningDefs = new Map<string, WarningDef>();
  /** Conditions this step (TLP ids and other warnings). */
  readonly cond = new Map<string, boolean>();
  time = 0;

  /** Airfield elevation (QFE reference) and runway heading, set by the simulation. */
  fieldElevation = 0;
  runwayHeadingDeg = 0;
  /** Altimeter reading error before the pilot sets it, m. */
  altimeterError = 0;
  stopwatch: (typeof STOPWATCH)[number] = 'reset';
  stopwatchTime = 0;
  /** Seconds since midnight on the cockpit clock. */
  clock = 9 * 3600 + 40 * 60;
  pumpRunning = true;
  emergencyGearUsed = false;
  private wasDamaged = [false, false];
  private prevGearLever = 0;
  private wasAligned = true;
  private readonly red: Set<string>;

  constructor(
    readonly ac: Aircraft,
    readonly cockpit: CockpitData = COCKPIT,
  ) {
    const d = ac.data;
    this.sw = new Switches(cockpit.controls);
    this.elec = new Electrical(d.electrical);
    this.hyd = new Hydraulics(d.hydraulics);
    this.pneu = new Pneumatics(d.pneumatics);
    this.starter = new Starter(d.starter, d.electrical, ac.engines);
    this.nav = new Navigation(d.avionics);
    this.afcs = new Afcs(d.avionics);
    this.canopy = new Canopy(d.canopy);
    for (const w of cockpit.warnings) this.warningDefs.set(w.id, w);
    this.red = new Set(cockpit.tlp.filter((l) => l.color === 'red').map((l) => l.id));
    this.tlp = new Annunciators(this.red);
    this.aekran = new Aekran(this.warningDefs, d.avionics.aekranTestTime, cockpit.aekranText);
    this.sw.onEvent = (name) => this.events.set(name, this.time);
    this.sw.canSet = (id, v) => this.interlock(id, v);
    this.setReady();
  }

  private get d(): AircraftData {
    return this.ac.data;
  }

  /** Mechanical interlocks. */
  private interlock(id: string, v: number): boolean {
    const ac = this.ac;
    if (id === 'gearLever' && v === 1) return !ac.weightOnWheels && !this.emergencyGearUsed;
    if (id === 'throttleStop' && v === 0) return ac.throttle.state === 'dry' && ac.throttle.dry <= 0.001;
    if (id === 'emergGear' && v === 0) return false; // stays pulled until serviced
    return true;
  }

  /** Engines running, systems on, canopy locked: the M2 starts. */
  setReady(): void {
    this.sw.init('ready');
    this.elec.charge = 1;
    this.elec.step(0, this.elecInputs());
    this.hyd.setReady();
    this.pneu.reset();
    this.starter.reset();
    this.nav.setReady();
    this.afcs.setReady();
    this.canopy.setReady();
    this.tlp.reset();
    this.aekran.setReady();
    this.voice.reset();
    this.ext.groundPower = false;
    this.ext.chocks = false;
    this.altimeterError = 0;
    this.emergencyGearUsed = false;
    this.wasAligned = true;
    this.wasDamaged = [false, false];
    this.events.clear();
    this.stopwatch = 'reset';
    this.stopwatchTime = 0;
    this.refreshConditions();
    this.tlp.update(this.cond, true, true);
  }

  /** On the stand: everything off, canopy open, engines cold. Chocks in, no ground power. */
  setColdAndDark(): void {
    const ac = this.ac;
    this.sw.init('cold');
    for (const e of ac.engines) e.setCold(ac.air.temperature);
    ac.throttle.set(0);
    ac.trim = 0;
    this.elec.charge = 1;
    this.elec.step(0, this.elecInputs());
    this.hyd.setCold();
    this.pneu.reset();
    this.starter.reset();
    this.nav.setCold();
    this.afcs.setCold();
    this.canopy.setCold();
    this.tlp.reset();
    this.aekran.setCold();
    this.voice.reset();
    this.ext.groundPower = false;
    this.ext.chocks = true;
    this.altimeterError = this.d.avionics.altimeterInitialError_m;
    this.emergencyGearUsed = false;
    this.wasAligned = false;
    this.wasDamaged = [false, false];
    this.events.clear();
    this.stopwatch = 'reset';
    this.stopwatchTime = 0;
  }

  private elecInputs() {
    const sw = this.sw;
    return {
      bat: sw.on('bat'),
      converter: sw.on('converter'),
      genAC: sw.on('genAC'),
      genDC: sw.on('genDC'),
      groundPower: this.ext.groundPower,
      rpm: Math.max(...this.ac.engines.map((e) => e.rpm)),
      starterLoad: this.starter.load,
    };
  }

  event(name: string): void {
    this.events.set(name, this.time);
  }

  // ---------------------------------------------------------------------------

  get dc(): boolean {
    return this.elec.dc;
  }

  get acBus(): boolean {
    return this.elec.ac && this.elec.dc;
  }

  /** Avionics bus (HUD, radar altimeter, AOA / g meter). */
  get avionics(): boolean {
    return this.acBus && this.sw.on('acftSys');
  }

  get throttleLatched(): boolean {
    return this.sw.get('throttleStop') === 1;
  }

  get canopyLocked(): boolean {
    return this.canopy.locked(this.sw.get('canopy'));
  }

  get trimNeutral(): boolean {
    return Math.abs(this.ac.trim) <= this.d.avionics.trimNeutral_deg * DEG;
  }

  get useStbyGyro(): boolean {
    return this.sw.get('gyroSel') === 1;
  }

  /** Both engines lit at or above idle. */
  get enginesRunning(): boolean {
    return this.ac.engines.every((e) => e.lit && e.rpm >= e.idle - 0.02);
  }

  /** Heading on the HSI (with the gyro error), rad. */
  hsiHeading(trueHeading: number): number {
    return trueHeading + this.nav.headingError;
  }

  /** Altimeter reading now, m (zero on the ground once set). */
  get altimeterReading(): number {
    return this.altimeter(this.ac.position.y + this.d.gear.left[1] - this.fieldElevation);
  }

  /** HSI course selector minus the runway heading, deg, −180..180. */
  get courseError(): number {
    return ((((this.sw.get('hsiCourse') - this.runwayHeadingDeg) % 360) + 540) % 360) - 180;
  }

  /** Both engines below 10 % RPM. */
  get enginesStopped(): boolean {
    return this.ac.engines.every((e) => e.rpm < 0.1);
  }

  /** Barometric height above the airfield as the altimeter shows it, m. */
  altimeter(qfeHeight: number): number {
    return qfeHeight + this.altimeterError + this.sw.get('altSet');
  }

  // ---------------------------------------------------------------------------

  step(dt: number): void {
    const ac = this.ac;
    const sw = this.sw;
    const d = this.d;
    this.time += dt;
    this.clock += dt;

    // Controls with direct effects.
    if (sw.wasPressed('flapsUp')) ac.flaps.select('up');
    if (sw.wasPressed('flapsTo')) ac.flaps.select('takeoff');
    if (sw.wasPressed('flapsLdg')) ac.flaps.select('landing');
    if (sw.wasPressed('chute')) ac.chute.command();
    if (sw.wasPressed('clockButton')) {
      this.stopwatch = STOPWATCH[(STOPWATCH.indexOf(this.stopwatch) + 1) % 3];
      if (this.stopwatch === 'reset') this.stopwatchTime = 0;
      if (this.stopwatch === 'running') this.event('stopwatch');
    }
    if (this.stopwatch === 'running') this.stopwatchTime += dt;
    if (sw.get('emergGear') === 1 && !this.emergencyGearUsed) {
      if (this.pneu.useEmergencyGear()) {
        this.emergencyGearUsed = true;
        ac.gear.emergencyExtend(d.pneumatics.emergencyGearTime);
        sw.set('gearLever', 0, true);
      }
    }
    // The lever commands the gear when it moves; otherwise it mirrors the gear (starts that set the gear directly).
    const lever = sw.get('gearLever');
    if (lever !== this.prevGearLever && !this.emergencyGearUsed) ac.gear.command(lever === 1);
    else sw.pos.gearLever = ac.gear.state === 'up' || ac.gear.state === 'retracting' ? 1 : 0;
    this.prevGearLever = sw.pos.gearLever;

    // Electrical.
    this.elec.step(dt, this.elecInputs());
    const dc = this.elec.dc;
    const acBus = this.acBus;

    // Fuel and start.
    this.pumpRunning = sw.on('fuelPump') && dc;
    const engCtl = sw.on('engCtl') && dc;
    const antiSurge = sw.on('antiSurge') && dc;
    const gndStart = sw.wasPressed('gndStart') && engCtl;
    this.starter.step(dt, {
      gndStart,
      mode: sw.get('startMode'),
      select: sw.get('startSel'),
      powered: engCtl,
      volts: this.elec.starterVolts(),
      fuel: this.pumpRunning,
    });

    // Engines.
    const t = ac.throttle;
    let flow = 0;
    const tanks = ac.fuel > 0;
    ac.engines.forEach((e, i) => {
      const shut = sw.on(i === 0 ? 'fuelShutL' : 'fuelShutR');
      e.step(dt, {
        lever: t.dry,
        abSelected: t.state === 'afterburner' && this.pumpRunning,
        abLever: t.ab,
        mach: ac.mach,
        altitude: ac.position.y,
        fuel: tanks && !shut && this.throttleLatched,
        ignition: this.starter.ignition(i) && this.pumpRunning && engCtl,
        crank: this.starter.crank(i),
        antiSurge,
        oat: ac.air.temperature,
        ias: ac.ias,
      });
      flow += e.fuelFlow;
    });
    ac.fuel = Math.max(0, ac.fuel - flow * dt);

    // Hydraulics, air, and what they move.
    this.hyd.step(dt, ac.engines[0].rpm, ac.engines[1].rpm);
    this.pneu.step(dt, ac.brake);
    const util = this.hyd.utilityFactor;
    ac.gear.step(dt, util);
    ac.flaps.step(dt * util, ac.ias);
    ac.airbrake.commanded = sw.on('airbrake');
    // The airbrake retracts on an electrical failure (DCS).
    ac.airbrake.step(dt * util, ac.gear.state === 'up' && dc, ac.ias);
    ac.chute.step(dt, ac.ias);
    if (this.canopy.step(dt, sw.get('canopy'), dc, ac.ias)) this.event('canopyLost');

    // Navigation and flight control.
    this.nav.step(dt, acBus, {
      gyroMain: sw.on('gyroMain'),
      gyroStby: sw.on('gyroStby'),
      nav: sw.on('nav'),
      oper: sw.get('navOper') === 1,
      useStby: this.useStbyGyro,
      slave: sw.isHeld('magSlave'),
    });
    if (this.nav.aligned && !this.wasAligned) this.event('headingAligned');
    this.wasAligned = this.nav.aligned;
    const stick = Math.max(Math.abs(ac.stick.pitch), Math.abs(ac.stick.roll));
    this.afcs.step(dt, {
      powered: sw.on('afcs') && acBus,
      hydraulicsNormal: this.hyd.normal,
      stick,
      trimNeutral: this.trimNeutral,
      damperPressed: sw.wasPressed('afcsDamper'),
    });

    // Checks the checklist looks for.
    if (ac.weightOnWheels && this.pneu.brake[0] >= 7.5 * KGFCM2) this.event('brakeCheck');
    if (this.inletLamp(0) && this.inletLamp(1)) this.event('inletCheck');
    if (sw.wasPressed('lampTest') && dc) this.event('lampTested');
    if (sw.wasPressed('raltTest') && this.avionics) this.event('raltTested');
    if (this.useStbyGyro) this.event('gyroStbyChecked');
    if (this.aekran.state === 'ready') this.event('aekranReady');
    if (this.enginesRunning && !this.starter.running) this.event('enginesStarted');

    // Warnings.
    const failures = this.starter.failures.splice(0);
    ac.engines.forEach((e, i) => {
      if (e.damaged && !this.wasDamaged[i]) failures.push('engDamage');
      this.wasDamaged[i] = e.damaged;
    });
    if (this.events.get('canopyLost') === this.time) failures.push('canopyLost');
    for (const f of failures) this.event(f);
    this.refreshConditions();
    const risen = this.tlp.update(this.cond, dc, sw.wasPressed('masterCaution'));
    this.aekran.step(dt, {
      powered: dc,
      testAllowed: sw.on('bat') && sw.on('nav'),
      call: sw.wasPressed('aekranCall'),
      gndStart: sw.wasPressed('gndStart') && dc,
      active: this.tlp.active,
      events: failures,
    });
    this.voiceStep(dt, dc, risen);
    sw.endStep();
  }

  private voiceStep(dt: number, dc: boolean, risen: readonly string[]): void {
    const v = this.voice;
    const phrase = (id: string): Phrase | null => {
      const w = this.warningDefs.get(id);
      return w?.voice ? { id, text: w.voice, priority: w.priority ?? 1 } : null;
    };
    // ESTIMATED (no source): failure phrases are inhibited on the ground until an engine is lit,
    // so a cold cockpit does not call out the generators and hydraulics that are off by design.
    const quiet = this.ac.weightOnWheels && !this.ac.engines.some((e) => e.lit);
    if (dc) {
      if (!quiet) for (const id of risen) {
        const p = phrase(id);
        if (p && (p.priority < 9)) v.say(p);
      }
      if (this.aekran.added.length > 0) v.say({ id: 'seeAekran', text: this.cockpit.voice.seeAekran, priority: 4 });
      if (this.sw.wasPressed('voiceTest')) {
        v.say({ id: 'test', text: this.cockpit.voice.test, priority: 3 });
        this.event('voiceTested');
      }
      if (this.sw.wasPressed('voiceRepeat') && v.last) v.say({ ...v.last, id: `${v.last.id}-repeat` });
    }
    const urgent: Phrase[] = [];
    for (const id of this.tlp.active) {
      const p = phrase(id);
      if (p && p.priority >= 9 && !quiet) urgent.push(p);
    }
    v.step(dt, dc, urgent);
  }

  /** Recomputes every warning condition into `cond`. */
  refreshConditions(): void {
    const ac = this.ac;
    const d = this.d;
    const c = this.cond;
    const sw = this.sw;
    const es = d.engineStart;
    const [L, R] = ac.engines;
    c.set('genDC', !this.elec.dcGenOnline);
    c.set('genAC', !this.elec.acGenOnline);
    c.set('hydMain', this.hyd.low(0));
    c.set('hydBoost', this.hyd.low(1));
    c.set('hydBoth', this.hyd.low(0) && this.hyd.low(1));
    c.set('fuelPump', !this.pumpRunning);
    c.set('fuelLow', ac.fuel < d.mass.lowFuelWarning);
    c.set('battery', this.elec.source === 'battery' && this.elec.dcVolts < 22.5);
    const over = (e: typeof L): boolean => e.egt > es.egtMaxLimit_degC + C0 || (e.state === 'starting' && e.egt > es.egtStartLimit_degC + C0);
    c.set('egtL', over(L));
    c.set('egtR', over(R));
    const fail = (e: typeof L, i: number): boolean => e.damaged || (!e.lit && this.throttleLatched && this.starter.current !== i);
    c.set('engFailL', fail(L, 0));
    c.set('engFailR', fail(R, 1));
    const cranking = (i: number): boolean => this.starter.current === i && (this.starter.state === 'crank' || this.starter.state === 'coldCrank');
    c.set('startL', cranking(0));
    c.set('startR', cranking(1));
    c.set('apu', this.starter.running);
    c.set('groundPower', this.ext.groundPower && sw.on('bat'));
    c.set('damperOff', !this.afcs.damperActive);
    c.set('afcsFail', this.afcs.state === 'failed');
    c.set('sosFail', !this.afcs.cocActive);
    c.set('oxygen', !sw.on('oxyValve') && ac.position.y > d.avionics.oxygenWarningAltitude);
    const bug = sw.get('raltBug');
    c.set('dangerAlt', this.avionics && !ac.weightOnWheels && bug > 0 && ac.heightAboveGround < bug && ac.velocity.y < -0.5 && !ac.gear.downLocked);
    c.set('aoa', this.afcs.cocActive && !ac.weightOnWheels && ac.alpha > (d.controls.aoaLimit_deg - 2) * DEG);
    c.set('airbrake', ac.airbrake.position > 0.05);
    c.set('trimNeutral', this.trimNeutral);
    // Warnings without a TLP lamp.
    c.set('canopy', !this.canopyLocked && (this.starter.running || !ac.weightOnWheels || ac.ias > 60 * KMH));
    c.set('gear', !ac.weightOnWheels && !ac.gear.downLocked && ac.heightAboveGround < 150 && ac.velocity.y < -1 && ac.ias < 400 * KMH);
  }

  // ---------------------------------------------------------------------------
  // Lamp drive for the cockpit.

  inletLamp(i: number): boolean {
    const [lo] = this.d.engineStart.inletCheckRpm_pct;
    return this.dc && this.ac.weightOnWheels && this.ac.engines[i].rpm * 100 >= lo;
  }

  lamp(id: string): LampDrive {
    const dc = this.dc;
    if (!dc) return { on: false, flash: false };
    if (this.sw.isHeld('lampTest')) return { on: true, flash: false, color: 'green' };
    const ac = this.ac;
    switch (id) {
      case 'masterCaution':
        return { on: this.tlp.masterCaution, flash: true };
      case 'gearNose':
      case 'gearLeft':
      case 'gearRight': {
        const g = ac.gear;
        if (g.state === 'up') return { on: false, flash: false };
        return { on: true, flash: false, color: g.downLocked ? 'green' : 'red' };
      }
      case 'flapsToLamp':
        return { on: ac.flaps.state === 'takeoff', flash: false };
      case 'flapsLdgLamp':
        return { on: ac.flaps.state === 'landing', flash: false };
      case 'canopyLamp':
        return { on: !this.canopyLocked, flash: true };
      case 'damperLamp':
        return { on: this.afcs.state !== 'off' && (this.afcs.state !== 'ready' || this.afcs.damperOn), flash: this.afcs.state === 'bit' || this.afcs.state === 'failed' };
      case 'inletL':
        return { on: this.inletLamp(0), flash: false };
      case 'inletR':
        return { on: this.inletLamp(1), flash: false };
      case 'navReady':
        return { on: this.nav.navReady, flash: false };
      case 'fastPrep':
        return { on: this.nav.fastPrep, flash: false };
      case 'aekranFail':
        return { on: this.aekran.failLamp, flash: false };
      case 'aekranQueue':
        return { on: this.aekran.queueLamp, flash: false };
      case 'aekranMemory':
        return { on: this.aekran.memoryLamp, flash: false };
      default:
        return this.tlp.lamp(id);
    }
  }

  /** Failure flags on instruments (visible when true), mechanical: shown without power too. */
  flag(id: 'adiFlag' | 'hsiFlag' | 'raltFlag'): boolean {
    if (id === 'adiFlag') return !this.nav.adiValid(this.useStbyGyro);
    if (id === 'hsiFlag') return !this.nav.hsiValid(this.useStbyGyro);
    return !this.avionics;
  }
}
