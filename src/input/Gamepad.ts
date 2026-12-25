/**
 * Gamepad API reader. Two layouts:
 * - "standard" mapping (game controllers): left stick pitch/roll, right
 *   stick X rudder, triggers throttle down/up, buttons for the toggles.
 * - anything else (joysticks): axis 0 roll, 1 pitch, 2 rudder (twist),
 *   3 throttle. An axis is only used once it has moved, so an absent rudder
 *   or throttle that reads a constant does not take over.
 */
export interface GamepadSnapshot {
  connected: boolean;
  id: string;
  pitch: number | null; // +1 = stick back (nose up)
  roll: number | null; // +1 = right
  yaw: number | null; // +1 = right pedal
  throttleAxis: number | null; // 0..1, absolute
  throttleUp: number; // 0..1 rate (triggers)
  throttleDown: number;
  brake: number;
  /** Buttons pressed this poll (edges). */
  pressed: Set<PadButtonAction>;
  /** Buttons held. */
  held: Set<PadButtonAction>;
}

export type PadButtonAction = 'gear' | 'flaps' | 'airbrake' | 'chute' | 'trimNoseUp' | 'trimNoseDown' | 'pause' | 'camera' | 'brakes';

const STANDARD_BUTTONS: Partial<Record<number, PadButtonAction>> = {
  0: 'brakes', // A / cross
  1: 'airbrake', // B / circle
  2: 'flaps', // X / square
  3: 'gear', // Y / triangle
  4: 'chute', // LB
  5: 'camera', // RB
  9: 'pause', // Start
  12: 'trimNoseDown', // d-pad up (stick-forward convention)
  13: 'trimNoseUp', // d-pad down
};

const JOYSTICK_BUTTONS: Partial<Record<number, PadButtonAction>> = {
  0: 'brakes', // trigger
  1: 'gear',
  2: 'flaps',
  3: 'airbrake',
  4: 'trimNoseDown',
  5: 'trimNoseUp',
  6: 'chute',
  7: 'camera',
};

export const DEADZONE = 0.08;

function dz(v: number): number {
  const a = Math.abs(v);
  if (a < DEADZONE) return 0;
  return (Math.sign(v) * (a - DEADZONE)) / (1 - DEADZONE);
}

export class GamepadReader {
  private prevButtons = new Map<string, boolean[]>();
  private axisMoved = new Map<string, boolean[]>();
  private axisInitial = new Map<string, number[]>();
  readonly snapshot: GamepadSnapshot = empty();

  poll(nav: Navigator = navigator): GamepadSnapshot {
    const s = this.snapshot;
    Object.assign(s, empty());
    const pads = nav.getGamepads ? nav.getGamepads() : [];
    const pad = Array.from(pads).find((p): p is Gamepad => !!p && p.connected);
    if (!pad) return s;
    s.connected = true;
    s.id = pad.id;

    const moved = this.axisMoved.get(pad.id) ?? pad.axes.map(() => false);
    const initial = this.axisInitial.get(pad.id) ?? [...pad.axes];
    pad.axes.forEach((v, i) => {
      if (Math.abs(v - initial[i]) > 0.15) moved[i] = true;
    });
    this.axisMoved.set(pad.id, moved);
    this.axisInitial.set(pad.id, initial);

    const prev = this.prevButtons.get(pad.id) ?? [];
    const now = pad.buttons.map((b) => b.pressed);
    this.prevButtons.set(pad.id, now);
    const map = pad.mapping === 'standard' ? STANDARD_BUTTONS : JOYSTICK_BUTTONS;
    now.forEach((p, i) => {
      const a = map[i];
      if (!a) return;
      if (p) s.held.add(a);
      if (p && !prev[i]) s.pressed.add(a);
    });

    if (pad.mapping === 'standard') {
      s.roll = dz(pad.axes[0] ?? 0);
      s.pitch = dz(pad.axes[1] ?? 0); // stick pulled toward you = +1 = nose up
      s.yaw = dz(pad.axes[2] ?? 0);
      s.throttleDown = pad.buttons[6]?.value ?? 0;
      s.throttleUp = pad.buttons[7]?.value ?? 0;
      s.brake = s.held.has('brakes') ? 1 : 0;
    } else {
      s.roll = dz(pad.axes[0] ?? 0);
      s.pitch = dz(pad.axes[1] ?? 0);
      s.yaw = moved[2] ? dz(pad.axes[2] ?? 0) : null;
      s.throttleAxis = moved[3] ? (1 - (pad.axes[3] ?? 0)) / 2 : null; // forward = more
      s.brake = s.held.has('brakes') ? 1 : 0;
    }
    return s;
  }
}

function empty(): GamepadSnapshot {
  return {
    connected: false,
    id: '',
    pitch: null,
    roll: null,
    yaw: null,
    throttleAxis: null,
    throttleUp: 0,
    throttleDown: 0,
    brake: 0,
    pressed: new Set(),
    held: new Set(),
  };
}
