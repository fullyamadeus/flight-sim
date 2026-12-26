import { CatmullRomCurve3, Matrix4, Quaternion, Vector3 } from 'three';
import { fromRunway } from '../data/map';
import { AIRFIELD_ELEVATION } from '../world/heightfield';

/**
 * Kinematic scripted flight for the M1 performance test. Not a flight model:
 * the aircraft follows a spline at constant parametric pace so every run
 * renders the same views. Bank angle is the coordinated-turn bank
 * atan(V·ω/g) for the path's turn rate, so it looks plausible.
 *
 * The route lies in the runway's frame and moved with the runway in M4.3.
 * The sequence stresses the renderer: low pass over the airfield and tree
 * load, climbing turn, high-altitude horizon view, dive, low-level run.
 */
export const BENCH_DURATION = 240; // s — ~86 km path, ~360 m/s
const G = 9.80665; // m/s², standard gravity (ISO 80000-3)
const TURN_WINDOW = 2.5; // s
const MAX_BANK = 1.35; // rad, ~77° (≈4.5 g level turn); benchmark only

const E = AIRFIELD_ELEVATION;
/** To the right of the runway, height, and back along it, from the runway centre. */
const POINTS = [
  [0, E + 300, 7000], // final approach to runway 07
  [0, E + 140, 3500],
  [0, E + 60, 0], // low pass along the runway
  [0, E + 60, -2000],
  [0, E + 150, -3800],
  [700, E + 450, -5600],
  [3500, E + 1500, -6800], // climbing right turn
  [6500, E + 3000, -4500],
  [7500, E + 4500, 1500], // high altitude, horizon in view
  [4000, E + 5000, 5500],
  [-1500, E + 4000, 7000],
  [-5500, E + 2200, 4500], // descending turn
  [-6500, E + 600, -500],
  [-5500, E + 300, -4500], // low level over the trees
  [-3000, E + 250, -7500], // right turn north of the field
  [0, E + 250, -8800],
  [3000, E + 250, -7500],
  [5000, E + 250, -4000],
  [5000, E + 260, 2500],
  [5000, E + 260, 7000], // 2.5 km radius right turn onto final
  [4268, E + 280, 8768],
  [2500, E + 300, 9500],
  [732, E + 300, 8768],
].map(([right, y, back]) => {
  const [x, z] = fromRunway(-back, right);
  return new Vector3(x, y, z);
});

export interface FlightState {
  position: Vector3;
  orientation: Quaternion;
  speed: number;
}

export class BenchmarkFlight {
  private readonly curve = new CatmullRomCurve3(POINTS, true, 'centripetal');
  private readonly length = this.curve.getLength();
  readonly prev: FlightState = blank();
  readonly curr: FlightState = blank();
  private readonly m = new Matrix4();
  private readonly tmpA = new Vector3();
  private readonly tmpB = new Vector3();
  private readonly up = new Vector3(0, 1, 0);

  constructor() {
    this.evaluate(0, this.curr);
    copyState(this.curr, this.prev);
  }

  /** Path length in metres, for the record. */
  get pathLength(): number {
    return this.length;
  }

  /** Fixed-step update; t is simulation time in seconds. */
  step(t: number): void {
    copyState(this.curr, this.prev);
    this.evaluate(t, this.curr);
  }

  /** Interpolated render state. */
  interpolate(alpha: number, out: FlightState): FlightState {
    out.position.lerpVectors(this.prev.position, this.curr.position, alpha);
    out.orientation.slerpQuaternions(this.prev.orientation, this.curr.orientation, alpha);
    out.speed = this.prev.speed + (this.curr.speed - this.prev.speed) * alpha;
    return out;
  }

  private evaluate(t: number, out: FlightState): void {
    const u = wrap01(t / BENCH_DURATION);
    this.curve.getPointAt(u, out.position);
    const fwd = this.curve.getTangentAt(u, this.tmpA).normalize();
    const v = this.length / BENCH_DURATION;
    out.speed = v;

    // Turn rate as the heading change across ±TURN_WINDOW seconds: smooths
    // spline wiggles and stands in for a finite roll rate.
    const du = TURN_WINDOW / BENCH_DURATION;
    const a = this.curve.getTangentAt(wrap01(u - du), this.tmpB);
    const h1 = Math.atan2(a.x, -a.z);
    const b = this.curve.getTangentAt(wrap01(u + du), this.tmpB);
    const h2 = Math.atan2(b.x, -b.z);
    let dh = h2 - h1;
    if (dh > Math.PI) dh -= 2 * Math.PI;
    if (dh < -Math.PI) dh += 2 * Math.PI;
    const omega = dh / (2 * TURN_WINDOW);
    const bank = Math.max(-MAX_BANK, Math.min(MAX_BANK, Math.atan((v * omega) / G)));

    // Body frame: nose along -z. lookAt maps -z to (target - eye).
    this.m.lookAt(new Vector3(), fwd, this.up);
    out.orientation.setFromRotationMatrix(this.m);
    const roll = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -bank);
    out.orientation.multiply(roll);
  }
}

function wrap01(u: number): number {
  return ((u % 1) + 1) % 1;
}

function blank(): FlightState {
  return { position: new Vector3(), orientation: new Quaternion(), speed: 0 };
}

function copyState(a: FlightState, b: FlightState): void {
  b.position.copy(a.position);
  b.orientation.copy(a.orientation);
  b.speed = a.speed;
}
