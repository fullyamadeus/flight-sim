/**
 * A scripted pilot that flies only by pressing keys, through the same
 * Keyboard → PilotInput → Simulation path as a player. It knows what a
 * pilot can see (instruments, position relative to the runway) and the
 * stick position it is holding; it never writes to the aircraft directly.
 */
import { Keyboard } from '../../src/input/Keyboard';
import { PilotInput, neutralFrame, ControlFrame } from '../../src/input/PilotInput';
import type { Simulation } from '../../src/sim/Simulation';
import { DEG } from '../../src/sim/units';

const DT = 1 / 120;
const RAD = 1 / DEG;

export type Phase =
  | 'talkdown'
  | 'lineup'
  | 'roll'
  | 'rotate'
  | 'climbout'
  | 'upwind'
  | 'crosswind'
  | 'downwind'
  | 'base'
  | 'final'
  | 'flare'
  | 'landing-roll'
  | 'stopped';

export interface FlightLog {
  phase: Phase;
  t: number;
  ias: number; // km/h
  h: number; // m above runway
  along: number;
  across: number;
  pitch: number; // deg
  bank: number; // deg
  aoa: number;
  vs: number;
  nz: number;
}

export interface CircuitResult {
  ok: boolean;
  crashed: string | null;
  rotateIas: number; // km/h
  liftoffIas: number;
  liftoffPitch: number;
  groundRoll: number; // m
  gearUpHeight: number;
  flapsUpHeight: number;
  maxBankInCircuit: number;
  touchdownIas: number;
  touchdownSink: number;
  touchdownAoa: number;
  touchdownAlong: number;
  touchdownAcross: number;
  stopAlong: number;
  stopAcross: number;
  rollout: number;
  maxTailScrape: boolean;
  phases: Phase[];
  log: FlightLog[];
  time: number;
}

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const wrap180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;

export class KeyboardPilot {
  readonly kb = new Keyboard();
  readonly input = new PilotInput(this.kb);
  readonly frame: ControlFrame = neutralFrame();
  phase: Phase = 'lineup';
  t = 0;
  private held = new Set<string>();
  private tapQueue: string[] = [];
  private tapRelease: string[] = [];
  private avgPitchStick = 0;
  private phaseT = 0;
  private lastIas = 0;

  /** Circuit parameters. */
  readonly circuitHeight = 600; // m above the runway
  readonly downwindOffset = -4000; // m, left of the runway (left-hand circuit)
  readonly glideSlope = 2.67 * DEG; // ESTIMATED: 2°40', common Soviet glide path
  readonly aimPoint = 400; // m past the threshold

  constructor(readonly sim: Simulation) {}

  // ---- key handling ------------------------------------------------------
  private hold(code: string, on: boolean): void {
    if (on && !this.held.has(code)) {
      this.kb.keyDown(code);
      this.held.add(code);
    } else if (!on && this.held.has(code)) {
      this.kb.keyUp(code);
      this.held.delete(code);
    }
  }

  private lastTap = new Map<string, number>();
  /** Press and release a key; ignored if the same key was tapped within the last second. */
  protected tap(code: string): void {
    if (this.t - (this.lastTap.get(code) ?? -10) < 1) return;
    this.lastTap.set(code, this.t);
    this.tapQueue.push(code);
  }

  /** Moves a keyboard-ramped axis toward `want` by holding/releasing its two keys. */
  private axis(current: number, want: number, neg: string, pos: string): void {
    const w = clamp(want, -1, 1);
    const band = 0.03;
    if (w > current + band || (w > band && current < w)) {
      this.hold(neg, false);
      this.hold(pos, true);
    } else if (w < current - band || (w < -band && current > w)) {
      this.hold(pos, false);
      this.hold(neg, true);
    } else {
      this.hold(pos, false);
      this.hold(neg, false);
    }
  }

  // ---- instruments -------------------------------------------------------
  protected get a() {
    return this.sim.aircraft;
  }

  protected state() {
    const a = this.a;
    const g = this.sim.ground;
    const rc = g.runwayCoords(a.position.x, a.position.z);
    const rwHdg = this.sim.map.runway.heading_deg;
    return {
      ias: a.ias * 3.6,
      h: a.heightAboveGround,
      along: rc.along,
      across: rc.across,
      hdgErr: wrap180(a.heading() * RAD - rwHdg), // relative to runway heading
      track: wrap180((Math.atan2(a.velocity.x, -a.velocity.z) * RAD) - rwHdg),
      pitch: a.pitch() * RAD,
      bank: a.bank() * RAD,
      aoa: a.alpha * RAD,
      vs: a.velocity.y,
      q: a.rates.y * RAD,
      p: a.rates.x * RAD,
      gs: Math.hypot(a.velocity.x, a.velocity.z),
    };
  }

  // ---- control laws a human approximates ---------------------------------
  protected pitchTo(pitchCmd: number, s: ReturnType<KeyboardPilot['state']>, gain = 0.07): number {
    return gain * (pitchCmd - s.pitch) - 0.05 * s.q;
  }

  protected flightPathTo(gammaCmd: number, s: ReturnType<KeyboardPilot['state']>): number {
    // Pitch = flight path + AOA; outer loop corrects with measured flight path.
    const gamma = Math.asin(clamp(s.vs / Math.max(30, this.a.tas), -1, 1)) * RAD;
    return this.pitchTo(s.pitch + (gammaCmd - gamma) * 1.2, s, 0.09);
  }

  protected bankTo(bankCmd: number, s: ReturnType<KeyboardPilot['state']>): number {
    return 0.035 * (bankCmd - s.bank) - 0.012 * s.p;
  }

  /** Bank command to fly a track (relative to the runway heading) and hold a lateral offset. */
  protected trackOffset(trackRel: number, offset: number, s: ReturnType<KeyboardPilot['state']>, maxBank: number, gain = 0.03): number {
    // Offset is measured right of the runway centreline; sign flips when flying the reciprocal.
    const dir = Math.abs(trackRel) > 90 ? -1 : 1;
    const xErr = (offset - s.across) * dir;
    const want = trackRel + clamp(xErr * gain, -35, 35);
    const hdgErr = wrap180(want - s.track);
    return clamp(hdgErr * 2.0, -maxBank, maxBank);
  }

  protected speed(target: number, s: ReturnType<KeyboardPilot['state']>): void {
    // Lead the speed error with the speed trend, because the engines spool slowly.
    const now = (s.ias - this.lastIas) / DT;
    this.lastIas = s.ias;
    if (!this.a.weather.still) return this.speedInWind(target, s.ias, now);
    const e = target - s.ias - 3 * now;
    this.hold('KeyR', e > 6);
    this.hold('KeyF', e < -6);
  }

  private trend = 0;
  private meanIas = 0;
  /** Gusts move the needle all the time: go by its mean, add some speed in reserve, and never tap into afterburner. */
  private speedInWind(target: number, ias: number, now: number): void {
    if (!this.meanIas) this.meanIas = ias;
    this.meanIas += (ias - this.meanIas) * (DT / 0.8);
    this.trend += (now - this.trend) * (DT / 1.5);
    const e = target + 8 - this.meanIas - 3 * this.trend, t = this.a.throttle;
    this.hold('KeyR', t.dry < 1 && e > (this.held.has('KeyR') ? 2 : 8));
    this.hold('KeyF', e < (this.held.has('KeyF') ? -2 : -8) || t.state === 'afterburner');
  }

  // ---- the flight ----------------------------------------------------------
  /** Flying by the controller's voice alone; see TalkDownPilot. */
  protected flyByVoice(_s: ReturnType<KeyboardPilot['state']>): { pitch: number; roll: number } {
    throw new Error('this pilot does not listen');
  }

  protected setPhase(p: Phase): void {
    if (p !== this.phase) {
      this.phase = p;
      this.phaseT = 0;
    }
  }

  fly(maxSeconds = 900, onStep?: (p: KeyboardPilot) => void): CircuitResult {
    const sim = this.sim;
    const g = sim.ground;
    const res: CircuitResult = {
      ok: false, crashed: null, rotateIas: 0, liftoffIas: 0, liftoffPitch: 0, groundRoll: 0, gearUpHeight: 0, flapsUpHeight: 0,
      maxBankInCircuit: 0, touchdownIas: 0, touchdownSink: 0, touchdownAoa: 0, touchdownAlong: 0, touchdownAcross: 0,
      stopAlong: 0, stopAcross: 0, rollout: 0, maxTailScrape: false, phases: ['lineup'], log: [], time: 0,
    };
    const start = sim.aircraft.position.clone();
    let tdAlong = 0;
    let flapsPresses = 0;
    let trimHold = 0;

    for (let i = 0; i < maxSeconds * 120; i++) {
      this.t = i * DT;
      this.phaseT += DT;
      const s = this.state();
      const a = this.a;
      // Release keys tapped on the previous step, press queued taps.
      for (const k of this.tapRelease) this.kb.keyUp(k);
      this.tapRelease = this.tapQueue;
      for (const k of this.tapQueue) this.kb.keyDown(k);
      this.tapQueue = [];

      let pitchStick = 0;
      let rollStick = 0;
      let yaw = 0;
      let useTrim = false;

      switch (this.phase) {
        case 'talkdown':
          ({ pitch: pitchStick, roll: rollStick } = this.flyByVoice(s));
          useTrim = true;
          break;
        case 'lineup':
          this.hold('Space', true);
          this.hold('KeyR', a.throttle.dry < 1);
          if (a.engines.every((e) => e.rpm > 0.99) && this.phaseT > 2) {
            this.hold('KeyR', false);
            this.hold('Space', false);
            this.setPhase('roll');
          }
          break;
        case 'roll': {
          // Rudder/nosewheel to stay on the centreline; stick neutral.
          const hdgCmd = clamp(-s.across * 1.5, -8, 8);
          yaw = clamp(0.15 * (hdgCmd - s.hdgErr), -1, 1);
          rollStick = this.bankTo(0, s);
          if (s.ias >= 232) { // DCS: rotate at 125-135 kt
            res.rotateIas = s.ias;
            this.setPhase('rotate');
          }
          break;
        }
        case 'rotate': {
          const hdgCmd = clamp(-s.across * 1.5, -8, 8);
          yaw = a.weightOnWheels ? clamp(0.15 * (hdgCmd - s.hdgErr), -1, 1) : 0;
          // Rotate at about 5°/s to 10° pitch (DCS: 8-10°); never yank, it strikes the nozzles.
          pitchStick = clamp(0.12 * (Math.min(10, 1 + 5 * this.phaseT) - s.pitch) - 0.08 * (s.q - 5) * (s.pitch < 9 ? 1 : 0), -0.4, 0.9);
          rollStick = this.bankTo(0, s);
          if (!a.weightOnWheels && this.phaseT > 0.5 && !res.liftoffIas) {
            res.liftoffIas = s.ias;
            res.liftoffPitch = s.pitch;
            res.groundRoll = Math.hypot(a.position.x - start.x, a.position.z - start.z);
          }
          if (res.liftoffIas && s.h > 11) {
            this.tap('KeyG');
            res.gearUpHeight = s.h;
            this.setPhase('climbout');
          }
          break;
        }
        case 'climbout':
          pitchStick = this.pitchTo(10, s, 0.09);
          rollStick = this.bankTo(this.trackOffset(0, 0, s, 15), s);
          if (s.h > 110 && flapsPresses === 0) {
            this.tap('KeyV'); // take-off → landing
            flapsPresses = 1;
          } else if (flapsPresses === 1 && s.h > 110 && this.t - (this.lastTap.get('KeyV') ?? 0) > 1.2) {
            this.tap('KeyV'); // landing → up
            flapsPresses = 2;
            res.flapsUpHeight = s.h;
            this.setPhase('upwind');
          }
          break;
        case 'upwind': {
          // Climb to circuit height at ~500 km/h (270 kt, DCS climb-out speed).
          const hErr = this.circuitHeight - s.h;
          const gammaCmd = clamp(hErr * 0.03, -3, 8);
          pitchStick = this.flightPathTo(gammaCmd, s);
          rollStick = this.bankTo(this.trackOffset(0, 0, s, 20), s);
          this.speed(500, s);
          useTrim = true;
          if (s.along > 3500 && Math.abs(hErr) < 60) this.setPhase('crosswind');
          break;
        }
        case 'crosswind': {
          // Level left turn onto the reciprocal (downwind).
          const hErr = this.circuitHeight - s.h;
          pitchStick = this.flightPathTo(clamp(hErr * 0.03, -3, 3), s);
          rollStick = this.bankTo(-45, s);
          this.speed(450, s);
          if (Math.abs(wrap180(s.track - 180)) < 25) this.setPhase('downwind');
          break;
        }
        case 'downwind': {
          const hErr = this.circuitHeight - s.h;
          pitchStick = this.flightPathTo(clamp(hErr * 0.03, -3, 3), s);
          rollStick = this.bankTo(this.trackOffset(180, this.downwindOffset, s, 30), s);
          this.speed(380, s); // ~205 kt, inside the DCS 200-220 kt downwind band
          useTrim = true;
          if (s.ias < 420 && a.gear.state === 'up' && s.along < 1000) this.tap('KeyG');
          if (a.gear.state !== 'up' && a.flaps.selected === 'up' && this.phaseT > 3) this.tap('KeyV');
          if (a.flaps.selected === 'takeoff' && this.phaseT > 4) this.tap('KeyV');
          if (s.along < -this.sim.map.runway.length / 2 - 5000) this.setPhase('base');
          break;
        }
        case 'base': {
          // Descending left turn toward the extended centreline.
          const dist = -(s.along - (-this.sim.map.runway.length / 2 + this.aimPoint));
          const hGs = dist * Math.tan(this.glideSlope);
          pitchStick = this.flightPathTo(clamp(-2.67 + (hGs - s.h) * 0.02, -5, 1), s);
          const bankCmd = this.trackOffset(0, 0, s, 30);
          rollStick = this.bankTo(Math.max(-30, Math.min(bankCmd, 5)), s);
          this.speed(340, s);
          useTrim = true;
          if (Math.abs(s.track) < 15 && Math.abs(s.across) < 400) this.setPhase('final');
          break;
        }
        case 'final': {
          const dist = -(s.along - (-this.sim.map.runway.length / 2 + this.aimPoint));
          const hGs = Math.max(0, dist * Math.tan(this.glideSlope));
          const gammaCmd = clamp(-2.67 + (hGs - s.h) * 0.06, -5, 0.5);
          pitchStick = this.flightPathTo(gammaCmd, s);
          rollStick = this.bankTo(this.trackOffset(0, 0, s, 15, 0.12), s);
          // Final at 330 km/h (DCS: 175 kt minimum); power comes off below 40 m to touch down near 140 kt.
          this.speed(s.h > 120 ? 330 : 280, s);
          useTrim = s.h > 60;
          // DCS: flare at 20-30 ft. In gusts earlier if the aircraft is sinking fast just then.
          if (s.h < 8 + (a.weather.still ? 0 : 3 * clamp(-s.vs - 3, 0, 3))) this.setPhase('flare');
          break;
        }
        case 'flare': {
          // Arrest the sink: target vertical speed proportional to height, power to idle.
          const vsCmd = -0.3 - 0.13 * s.h;
          const gammaCmd = Math.asin(clamp(vsCmd / Math.max(30, a.tas), -1, 1)) * RAD;
          pitchStick = this.flightPathTo(gammaCmd, s);
          if (s.aoa > 12) pitchStick = Math.min(pitchStick, 0); // never past 13° AOA (DCS)
          rollStick = this.bankTo(this.trackOffset(0, 0, s, 5, 0.12), s);
          yaw = clamp(-0.05 * s.hdgErr, -0.3, 0.3);
          this.hold('KeyR', false);
          this.hold('KeyF', a.throttle.dry > 0);
          if (a.weightOnWheels) {
            res.touchdownIas = g.lastTouchdownIas * 3.6;
            res.touchdownSink = g.lastTouchdownSink;
            res.touchdownAoa = g.lastTouchdownAoa * RAD;
            res.touchdownAlong = s.along;
            res.touchdownAcross = s.across;
            tdAlong = s.along;
            this.setPhase('landing-roll');
          }
          break;
        }
        case 'landing-roll': {
          this.hold('KeyF', a.throttle.dry > 0);
          // Hold the landing attitude briefly, then let the nose down gently; never push on the ground.
          pitchStick = g.load[0] > 0 ? 0 : clamp(this.pitchTo(Math.max(0, 9 - 2.5 * this.phaseT), s, 0.08), 0, 1);
          const hdgCmd = clamp(-s.across * 0.3, -3, 3);
          yaw = clamp(0.1 * (hdgCmd - s.hdgErr) - 0.3 * (this.a.rates.z / DEG) * 0.1, -1, 1);
          rollStick = this.bankTo(0, s);
          if (g.load[0] > 0 && a.chute.state === 'stowed') this.tap('KeyX');
          this.hold('Space', s.ias < 213); // brakes below 115 kt (DCS)
          if (s.gs < 0.5) {
            res.stopAlong = s.along;
            res.stopAcross = s.across;
            res.rollout = s.along - tdAlong;
            this.setPhase('stopped');
          }
          break;
        }
        case 'stopped':
          this.hold('Space', true);
          break;
      }

      // Trim off steady stick force, as a pilot does on long legs.
      this.avgPitchStick += (this.input.keyStick.pitch - this.avgPitchStick) * Math.min(1, DT / 1.5);
      if (useTrim && Math.abs(this.avgPitchStick) > 0.06) trimHold = Math.sign(this.avgPitchStick);
      else if (Math.abs(this.avgPitchStick) < 0.02 || !useTrim) trimHold = 0;
      this.hold('BracketRight', trimHold > 0);
      this.hold('BracketLeft', trimHold < 0);

      this.axis(this.input.keyStick.pitch, pitchStick, 'KeyW', 'KeyS');
      this.axis(this.input.keyStick.roll, rollStick, 'KeyA', 'KeyD');
      this.axis(this.input.keyStick.yaw, yaw, 'KeyQ', 'KeyE');

      this.input.sample(DT, this.frame);
      sim.step(DT, this.frame);
      onStep?.(this);

      if (res.phases[res.phases.length - 1] !== this.phase) res.phases.push(this.phase);
      if (['crosswind', 'downwind', 'base', 'final'].includes(this.phase)) res.maxBankInCircuit = Math.max(res.maxBankInCircuit, Math.abs(s.bank));
      if (g.tailScrape) res.maxTailScrape = true;
      if (i % 120 === 0) res.log.push({ phase: this.phase, t: this.t, ias: s.ias, h: s.h, along: s.along, across: s.across, pitch: s.pitch, bank: s.bank, aoa: s.aoa, vs: s.vs, nz: a.nz });
      if (a.crashed) {
        res.crashed = a.crashed;
        break;
      }
      if (this.phase === 'stopped' && this.phaseT > 1) {
        res.ok = true;
        break;
      }
    }
    res.time = this.t;
    return res;
  }
}
