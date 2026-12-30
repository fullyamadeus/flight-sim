import { INTERCEPT } from '../data/intercept';
import { atmosphere, casFromTas } from '../sim/atmosphere';
import { DEG, G0, KMH } from '../sim/units';
import { turnPaths, type Course, type TurnPath } from './dubins';

const { guidance: G } = INTERCEPT;
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const wrap180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;
/** Seconds that a path may arrive too early: before a turn, and while it is flown, so that the cue does not jump back in the middle of it. */
const EARLY_S = 5, EARLY_TURNING_S = 16;
/** How far ahead a meeting is looked for, and in which steps, s. A step must be shorter than EARLY_S even when both fly towards each other. */
const SEARCH_S = 3000, STEP_S = 2;
/** A plan that changes the heading by more than this must hold for so long before the pilot sees it: between two nearly equal ways round, the cue must not jump. */
const CHANGE_DEG = 25, CHANGE_S = 5;
/** Where the cues lead straight to the station: up to so far ahead of the target and beside its course, on a track at most so far off it. */
const NEAR = { ahead_m: 1500, aside_m: 4000, across_deg: 120 };
/** Without any plan the player is ahead of where he should be: he flies so far off the target's course, to lose way, until there is one. */
const LOSE_DEG = 110;
/** On a track at least so far off the target's course he loses way anyway, and only holds it. */
const HOLD_DEG = 60;
/** A long turn is shown bit by bit: the cue stands at most so far from the nose, and moves on as the aircraft turns. */
const AHEAD_DEG = 45;
/** A turn of more than this is a long one, degrees. */
const LONG_DEG = 60;
/** Early by up to this, s, he is still behind the target, and the cues for closing in take over. */
const AHEAD_S = 20;
/** Heading errors below this are no turn, degrees. */
const STEADY_DEG = 4;
const steps = (v: number, by: number): number => Math.round(v / by) * by;

/** An aircraft as the command post sees it. */
export interface Track {
  x: number; z: number;
  /** Above the sea, m. */
  altitude: number;
  vx: number; vz: number;
}
export interface OwnTrack extends Track {
  /** Through the air, m/s. */
  tas: number;
  /** Where the nose points, degrees. */
  heading_deg: number;
}

/** What the pilot is told to fly. */
export interface Cues {
  heading_deg: number;
  /** Which way round: 1 right, -1 left, 0 already there. */
  turn: -1 | 0 | 1;
  /** Above the sea, m. */
  altitude_m: number;
  ias_kmh: number;
  /** To the target, m. */
  distance_m: number;
}

/**
 * Leads the player behind the target, from the real positions of both. On the way it plans a turn, a line and a turn that
 * ends behind the target, where that will then be; once behind, it closes in along the target's own course to a station
 * from which the target can be identified. It assumes that the target goes on as it flies now.
 */
export class Guidance {
  phase: 'lead' | 'close' = 'lead';
  cues: Cues | null = null;
  /** The radar is on the air: hold the distance of the shot, not that of the identification. */
  firing = false;
  /** Hold a place out to the side, for a burst that passes the target. */
  aside = false;
  /** What is really left of the turn that is ordered, degrees, right positive. The cue shows only the next part of it. */
  left = 0;
  private drift: number | null = null;
  private wait = 0;
  /** The turn onto the target's course is being flown, and the side it goes to. */
  private turning = false;
  private side = 0;
  /** The way round of the long turn that is under way, 0: none. */
  private round = 0;
  /** Track shown on the way, degrees, its side, and how long the plan has been a very different one. */
  private shown: { track: number; side: number; other_s: number } | null = null;

  reset(): void {
    this.phase = 'lead';
    this.cues = this.drift = null;
    this.wait = this.side = this.left = this.round = 0;
    this.turning = this.firing = this.aside = false;
    this.shown = null;
  }

  step(dt: number, own: OwnTrack, target: Track): Cues {
    const speed = Math.hypot(own.vx, own.vz), track = speed > 30 ? Math.atan2(own.vx, -own.vz) / DEG : own.heading_deg;
    // Nose against track is the wind (and the slip); the ordered heading allows for it.
    const off = wrap180(own.heading_deg - track);
    this.drift = this.drift === null ? off : this.drift + wrap180(off - this.drift) * Math.min(1, dt / G.drift_s);
    if (this.cues && (this.wait -= dt) > 0) return this.cues;
    this.wait = G.every_s;

    const vt = Math.hypot(target.vx, target.vz), course = Math.atan2(target.vx, -target.vz);
    const dx = own.x - target.x, dz = own.z - target.z, s = Math.sin(course), c = Math.cos(course);
    /** Behind the target, and to the right of its course, m. */
    const behind = -(dx * s - dz * c), right = dx * c + dz * s;
    const across = Math.abs(wrap180(track - course / DEG));
    // Near the target there is no room for a planned turn: there the cues lead straight to the station, also from beside it.
    const near = behind > -NEAR.ahead_m && behind < G.behind_m && Math.abs(right) < Math.max(NEAR.aside_m, behind * 0.6) && across < NEAR.across_deg;
    const astern = behind >= G.behind_m && behind < G.behind_m * 3 && Math.abs(right) < behind * 0.6 && across < 70;
    if (this.phase === 'lead' && (near || astern)) this.phase = 'close';
    else if (this.phase === 'close' && (behind < -3000 || Math.abs(right) > Math.max(6000, behind))) this.phase = 'lead';

    const air = atmosphere(own.altitude), ias = (tas: number): number => casFromTas(tas, air) / KMH;
    let want: number, tas: number;
    const { station: S, closing: C } = G;
    if (this.phase === 'close') {
      this.side = 0;
      this.turning = false;
      this.shown = null;
      want = course / DEG - clamp(Math.atan((right - (this.aside ? S.aside_m : S.right_m)) / C.lookAhead_m) / DEG, -C.maxAngle_deg, C.maxAngle_deg);
      const to = behind - (this.firing ? S.fire_m : S.behind_m);
      // The same speed over the ground as the target, and a little more; the wind is the difference between ground and air.
      tas = own.tas - speed + vt + Math.sign(to) * Math.min(to > 0 ? C.max_mps : this.firing ? C.back_mps : 12, Math.sqrt(2 * C.decel_mps2 * Math.abs(to)));
    } else {
      want = this.lead({ x: own.x, z: own.z, heading: track * DEG }, Math.max(speed, G.planSpeed_mps), target, vt, course) / DEG;
      const last = this.shown;
      if (last && Math.abs(wrap180(want - last.track)) > CHANGE_DEG && (last.other_s += G.every_s) < CHANGE_S) {
        want = last.track;
        this.side = last.side;
      } else this.shown = { track: want, side: this.side, other_s: 0 };
      tas = G.cruiseMach * air.speedOfSound;
    }
    const distance = Math.hypot(dx, dz, own.altitude - target.altitude);
    const below = this.phase === 'close' && distance < S.from_m && !this.firing ? S.below_m : G.below_m;
    const error = wrap180(want + clamp(this.drift, -15, 15) - own.heading_deg);
    if (Math.abs(error) > 90 && this.side) this.turning = true;
    else this.side = 0; // the shorter way is the right one
    // A long turn that has begun is flown on the same way round, whatever the next plan prefers.
    if (Math.abs(error) < LONG_DEG) this.round = 0;
    else if (!this.round) this.round = this.side || Math.sign(error);
    this.left = this.round && this.round !== Math.sign(error) ? error + this.round * 360 : error;
    const heading = ((Math.round(own.heading_deg + clamp(this.left, -AHEAD_DEG, AHEAD_DEG)) % 360) + 360) % 360;
    return (this.cues = {
      heading_deg: heading,
      turn: Math.abs(error) < STEADY_DEG ? 0 : (Math.sign(this.left) as -1 | 1),
      altitude_m: steps(target.altitude - below, 10),
      ias_kmh: steps(Math.min(ias(tas), this.phase === 'lead' ? G.cruiseIas_kmh : Infinity), 10),
      distance_m: distance,
    });
  }

  /**
   * Track to fly now, rad: towards the point behind the target, on a path that is as long as the target needs to bring that point there.
   * There is none for a player who flies ahead of that point on the target's course: he first has to lose way.
   */
  private lead(own: Course, speed: number, target: Track, vt: number, course: number): number {
    const radius = speed ** 2 / (G0 * Math.tan(G.turnBank_deg * DEG)), s = Math.sin(course), c = Math.cos(course);
    const goal: Course = { x: 0, z: 0, heading: course }, early = this.turning ? EARLY_TURNING_S : EARLY_S;
    for (let t = 0; t < SEARCH_S; t += STEP_S) {
      goal.x = target.x + s * (vt * t - G.behind_m); goal.z = target.z - c * (vt * t - G.behind_m);
      let best: TurnPath | null = null, spare = Infinity;
      for (const p of turnPaths(own, goal, radius)) {
        const left = t - p.length / speed;
        if (left < 0) continue;
        // The shortest of those in time; without one the least early.
        if (left < early ? spare >= early || p.length < best!.length : left < spare) { best = p; spare = left; }
      }
      if (!best) continue;
      // The place comes to him from behind: every way there would be flown far too early. A later one would only begin with minutes straight ahead.
      if (spare > Math.max(early, AHEAD_S)) break;
      this.side = best.side;
      // The straight part is flown: now the last turn, onto the target's course.
      return best.straight < speed * 3 ? course : best.heading;
    }
    // Already well off the target's course: he holds his track, and the place behind the target soon comes within reach.
    const across = wrap180((own.heading - course) / DEG);
    if (Math.abs(across) >= HOLD_DEG) { this.side = 0; return own.heading; }
    // Away from the target's course, to the side on which he is already; once begun, the same way round.
    const right = (own.x - target.x) * c + (own.z - target.z) * s;
    if (!this.side) this.side = right < 0 ? -1 : 1;
    return course + this.side * LOSE_DEG * DEG;
  }
}
