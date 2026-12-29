import type { Keyboard } from './Keyboard';
import type { GamepadSnapshot } from './Gamepad';

/**
 * What the pilot does with the controls during one simulation step. The
 * aircraft reads only this; it never sees keys or devices.
 */
export interface ControlFrame {
  /** Stick: +1 = full back (nose up). */
  pitch: number;
  /** Stick: +1 = full right. */
  roll: number;
  /** Pedals: +1 = full right. */
  yaw: number;
  /** Wheel brakes 0..1. */
  brake: number;
  throttleUp: number; // 0..1 lever speed this step
  throttleDown: number;
  /** A fresh push on the throttle-up / down control this step (detent logic). */
  throttleUpFresh: boolean;
  throttleDownFresh: boolean;
  /** Absolute throttle axis, if a device provides one. */
  throttleAxis: number | null;
  /** Pitch trim: −1 nose down, +1 nose up, 0 none (rate command). */
  trim: number;
  gear: boolean;
  flaps: boolean;
  airbrake: boolean;
  chute: boolean;
  /** Idle latch: lift the throttle out of STOP, or put it to STOP from idle. */
  idleLatch: boolean;
  /** Canopy handle: closed ↔ open. */
  canopy: boolean;
  /** Landing lights: off → taxi → landing → off. */
  lights: boolean;
  /** Position lights: off → on → off. */
  navLights: boolean;
  /** Radar: on the air or not. Only a flight with weapons reads these four. */
  radar: boolean;
  /** Lock the target, or release it. */
  radarLock: boolean;
  /** Trigger, while it is held. */
  fire: boolean;
  /** Cannon, while its key is held; a short tap counts for one step. */
  cannon: boolean;
}

export function neutralFrame(): ControlFrame {
  return {
    pitch: 0,
    roll: 0,
    yaw: 0,
    brake: 0,
    throttleUp: 0,
    throttleDown: 0,
    throttleUpFresh: false,
    throttleDownFresh: false,
    throttleAxis: null,
    trim: 0,
    gear: false,
    flaps: false,
    airbrake: false,
    chute: false,
    idleLatch: false,
    canopy: false,
    lights: false,
    navLights: false,
    radar: false,
    radarLock: false,
    fire: false,
    cannon: false,
  };
}

/**
 * Keyboard stick shaping: a held key moves the virtual stick toward full
 * deflection at `rampRate`; released, it recentres at `centreRate`. Reversing
 * passes through centre at the faster rate. This shapes input only.
 */
export const RAMP = { pitch: 2.0, roll: 3.0, yaw: 2.5, centre: 4.0 } as const;

function ramp(x: number, target: number, rate: number, centre: number, dt: number): number {
  if (target === 0) {
    const s = centre * dt;
    return Math.abs(x) <= s ? 0 : x - Math.sign(x) * s;
  }
  const r = Math.sign(target) !== Math.sign(x) && x !== 0 ? centre : rate;
  const s = r * dt;
  return x < target ? Math.min(target, x + s) : Math.max(target, x - s);
}

/** The mouse as a stick: its movement shifts a virtual stick, which stays where it is left. */
export interface MouseStick {
  enabled: boolean;
  /** −1..1, +y = stick back. */
  x: number;
  y: number;
}

export class PilotInput {
  /** Keyboard-shaped stick and pedals. */
  readonly keyStick = { pitch: 0, roll: 0, yaw: 0 };
  readonly mouse: MouseStick = { enabled: false, x: 0, y: 0 };
  pad: GamepadSnapshot | null = null;
  private padPressed = new Set<string>();

  constructor(private readonly kb: Keyboard) {}

  /** Mouse movement flies: `dx`, `dy` as a fraction of the travel from centre to full deflection, +y = back. */
  moveMouse(dx: number, dy: number): void {
    const c = (v: number): number => Math.max(-1, Math.min(1, v));
    this.mouse.x = c(this.mouse.x + dx);
    this.mouse.y = c(this.mouse.y + dy);
  }

  centreMouse(): void {
    this.mouse.x = this.mouse.y = 0;
  }

  /** Called once per rendered frame after polling: edges are kept until the next step consumes them. */
  setGamepad(s: GamepadSnapshot): void {
    this.pad = s;
    for (const a of s.pressed) this.padPressed.add(a);
  }

  private takePad(a: string): boolean {
    const p = this.padPressed.has(a);
    this.padPressed.delete(a);
    return p;
  }

  sample(dt: number, out: ControlFrame = neutralFrame()): ControlFrame {
    const kb = this.kb;
    const axis = (neg: boolean, pos: boolean): number => (pos ? 1 : 0) - (neg ? 1 : 0);
    const k = this.keyStick;
    k.pitch = ramp(k.pitch, axis(kb.held('pitchDown'), kb.held('pitchUp')), RAMP.pitch, RAMP.centre, dt);
    k.roll = ramp(k.roll, axis(kb.held('rollLeft'), kb.held('rollRight')), RAMP.roll, RAMP.centre, dt);
    k.yaw = ramp(k.yaw, axis(kb.held('yawLeft'), kb.held('yawRight')), RAMP.yaw, RAMP.centre, dt);

    let pitch = k.pitch;
    let roll = k.roll;
    let yaw = k.yaw;
    const pad = this.pad;
    // A device axis outside its deadzone overrides the keyboard on that axis.
    if (pad?.connected) {
      if (pad.pitch !== null && pad.pitch !== 0 && k.pitch === 0) pitch = pad.pitch;
      if (pad.roll !== null && pad.roll !== 0 && k.roll === 0) roll = pad.roll;
      if (pad.yaw !== null && pad.yaw !== 0 && k.yaw === 0) yaw = pad.yaw;
    }
    if (this.mouse.enabled) {
      if (k.pitch === 0) pitch = this.mouse.y;
      if (k.roll === 0) roll = this.mouse.x;
    }

    out.pitch = pitch;
    out.roll = roll;
    out.yaw = yaw;
    out.brake = Math.max(kb.held('brakes') ? 1 : 0, pad?.brake ?? 0);

    const upKey = kb.held('throttleUp');
    const downKey = kb.held('throttleDown');
    out.throttleUpFresh = kb.takePressed('throttleUp');
    out.throttleDownFresh = kb.takePressed('throttleDown');
    out.throttleUp = Math.max(upKey ? 1 : 0, pad?.throttleUp ?? 0);
    out.throttleDown = Math.max(downKey ? 1 : 0, pad?.throttleDown ?? 0);
    // Triggers: a fresh squeeze counts as a fresh push for the detent.
    if (pad && pad.throttleUp > 0.5 && !this.padTrigUp) out.throttleUpFresh = true;
    if (pad && pad.throttleDown > 0.5 && !this.padTrigDown) out.throttleDownFresh = true;
    this.padTrigUp = (pad?.throttleUp ?? 0) > 0.5;
    this.padTrigDown = (pad?.throttleDown ?? 0) > 0.5;
    out.throttleAxis = pad?.throttleAxis ?? null;
    if (upKey || downKey) out.throttleAxis = null;

    const trimDown = kb.held('trimNoseDown') || !!pad?.held.has('trimNoseDown');
    const trimUp = kb.held('trimNoseUp') || !!pad?.held.has('trimNoseUp');
    out.trim = (trimUp ? 1 : 0) - (trimDown ? 1 : 0);

    out.gear = kb.takePressed('gear') || this.takePad('gear');
    out.flaps = kb.takePressed('flaps') || this.takePad('flaps');
    out.airbrake = kb.takePressed('airbrake') || this.takePad('airbrake');
    out.chute = kb.takePressed('chute') || this.takePad('chute');
    out.idleLatch = kb.takePressed('idleLatch');
    out.canopy = kb.takePressed('canopy');
    out.lights = kb.takePressed('lights');
    out.navLights = kb.takePressed('navLights');
    out.radar = kb.takePressed('radar');
    out.radarLock = kb.takePressed('radarLock');
    out.fire = kb.held('fire');
    out.cannon = kb.takePressed('cannon') || kb.held('cannon');
    // Edges for held-type controls are not needed.
    kb.takePressed('brakes');
    kb.takePressed('fire');
    kb.takePressed('trimNoseDown');
    kb.takePressed('trimNoseUp');
    for (const a of ['pitchDown', 'pitchUp', 'rollLeft', 'rollRight', 'yawLeft', 'yawRight'] as const) kb.takePressed(a);
    return out;
  }

  private padTrigUp = false;
  private padTrigDown = false;

  reset(): void {
    this.keyStick.pitch = this.keyStick.roll = this.keyStick.yaw = 0;
    this.centreMouse();
    this.padPressed.clear();
    this.pad = null; // read again before the next step
    this.padTrigUp = this.padTrigDown = false;
    this.kb.releaseAll();
  }
}
