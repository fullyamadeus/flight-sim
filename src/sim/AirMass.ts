import { Vector3 } from 'three';
import { Random } from '../core/random';
import { AIR, WEATHERS, WET, type Weather, type WeatherSim } from '../data/weather';
import { clamp } from './table';
import { DEG } from './units';

/** Gusts stay within the table's figure most of the time: it is this many deviations above the mean. ESTIMATED. */
const GUST_DEVIATIONS = 2.2;

/**
 * Smooth noise with deviation 1: white noise through a damped oscillator, so that value and slope never jump.
 * `w`: how fast it changes, rad/s.
 */
class Wander {
  value = 0;
  private slope = 0;
  step(dt: number, w: number, random: Random): void {
    this.slope += (-1.6 * w * this.slope - w * w * this.value) * dt + Math.sqrt(3.2 * w ** 3 * dt) * random.normal();
    this.value += this.slope * dt;
  }
}

/** Mean wind against the table value, by height above the ground, m. */
export function windShare(height: number): number {
  const { reference_m, exponent, lowest_m, aloft } = AIR;
  if (height <= reference_m) return (Math.max(lowest_m, height) / reference_m) ** exponent;
  return 1 + aloft.gain * Math.min(1, (height - reference_m) / (aloft.at_m - reference_m));
}

/**
 * The air the aircraft moves in: its velocity over the ground, and how wet the ground is. Steady wind by height,
 * slow gusts along it, and quick turbulence in all directions, stepped with the simulation and repeatable from a
 * seed. In clear weather it is `still`: nobody asks it for anything, and the flight is what it was without it.
 */
export class AirMass {
  /** Velocity of the air at the aircraft, world frame, m/s. */
  readonly velocity = new Vector3();
  readonly still: boolean;
  /** Tyre grip against dry ground. */
  readonly grip = { brake: 1, side: 1 };
  /** Horizontal speed of the air now, and what it is on average in this height, m/s. */
  speed = 0;
  mean = 0;
  private readonly kind: WeatherSim;
  private readonly random: Random;
  private readonly along = new Vector3();
  private readonly across = new Vector3();
  private readonly gust = new Wander();
  private readonly bumps = [new Wander(), new Wander(), new Wander()] as const;
  private readonly top: number;

  /** `runwayHeading_deg`: the wind blows from the right of its far end. */
  constructor(readonly weather: Weather = 'clear', runwayHeading_deg = 0, seed = 1) {
    this.kind = WEATHERS[weather].sim;
    this.still = this.kind.wind_mps === 0;
    this.random = new Random(this.still ? 0 : seed);
    this.top = WEATHERS[weather].cloud?.top_m ?? Infinity;
    const from = (runwayHeading_deg + AIR.off_runway_deg) * DEG;
    if (!this.still) {
      this.along.set(-Math.sin(from), 0, Math.cos(from));
      this.across.set(-this.along.z, 0, this.along.x);
    }
    if (this.kind.wet) this.grip = { brake: WET.brake, side: WET.side };
  }

  /** Mean wind alone, without gusts: the start of a flight. `height`: above the ground, m. */
  settle(height: number): void {
    if (this.still) return;
    this.speed = this.mean = this.kind.wind_mps * windShare(height);
    this.velocity.copy(this.along).multiplyScalar(this.mean);
  }

  /** `altitude` above the sea and `height` above the ground, m; `airspeed` m/s: a fast aircraft meets the same bumps sooner. */
  step(dt: number, altitude: number, height: number, airspeed: number): void {
    if (this.still) return;
    const { gust, turbulence, aboveCloud } = AIR, { wind_mps, gust_mps, turbulence_mps } = this.kind, { random } = this;
    const mean = (this.mean = wind_mps * windShare(height));
    const pace = Math.max(airspeed, mean, 3);
    this.gust.step(dt, pace / gust.length_m, random);
    const w = Math.min(pace / turbulence.length_m, 2 * Math.PI * turbulence.fastest_hz);
    for (const b of this.bumps) b.step(dt, w, random);
    // Calm above the clouds.
    const rough = 1 - (1 - aboveCloud.share) * clamp((altitude - this.top) / aboveCloud.over_m, 0, 1);
    const near = windShare(Math.min(height, AIR.reference_m));
    const g = ((gust_mps - wind_mps) / GUST_DEVIATIONS) * near * rough * this.gust.value;
    const t = turbulence_mps * near * rough, [a, b, c] = this.bumps;
    this.velocity.copy(this.along).multiplyScalar(mean + g + t * a.value).addScaledVector(this.across, t * b.value);
    this.velocity.y = t * turbulence.vertical * clamp(height / turbulence.verticalFull_m, 0, 1) * c.value;
    this.speed = Math.hypot(this.velocity.x, this.velocity.z);
  }
}
