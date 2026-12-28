/** Position in the plane, m (x east, z south), and heading, rad, clockwise from north. */
export interface Course { x: number; z: number; heading: number }
export interface TurnPath {
  length: number;
  /** Heading of the straight part between the two turns, rad. */
  heading: number;
  straight: number;
  /** Side of the first turn: 1 right, -1 left. */
  side: number;
}

const TAU = Math.PI * 2;
const mod = (a: number): number => ((a % TAU) + TAU) % TAU;
/** Turns shorter than this are none; otherwise rounding makes a full circle of them. */
const NONE = 1e-6;
const arc = (a: number): number => { const m = mod(a); return m > TAU - NONE ? 0 : m; };

/**
 * The ways from one course to another that are a turn, a straight line and a turn, all turns with radius `r`: up to four,
 * by the sides of the two turns (L. E. Dubins, 1957; his paths of three turns are left out).
 */
export function turnPaths(from: Course, to: Course, r: number): TurnPath[] {
  const out: TurnPath[] = [];
  // s = +1 turns right, -1 left. The centre of a turn lies to that side.
  const c = (p: Course, s: number): [number, number] => [p.x + s * r * Math.cos(p.heading), p.z + s * r * Math.sin(p.heading)];
  for (const s0 of [1, -1]) for (const s1 of [1, -1]) {
    const [ax, az] = c(from, s0), [bx, bz] = c(to, s1);
    const d = Math.hypot(bx - ax, bz - az), line = Math.atan2(bx - ax, -(bz - az));
    let straight = d, h = line;
    if (s0 !== s1) {
      if (d < 2 * r) continue; // the circles overlap: no line crosses between them
      straight = Math.sqrt(d * d - 4 * r * r);
      h = line + s0 * Math.asin((2 * r) / d);
    } else if (d < 1e-6) h = to.heading;
    out.push({ length: r * (arc(s0 * (h - from.heading)) + arc(s1 * (to.heading - h))) + straight, heading: h, straight, side: s0 });
  }
  return out;
}

/** The shortest of them. */
export const turnPath = (from: Course, to: Course, r: number): TurnPath => turnPaths(from, to, r).reduce((a, b) => (b.length < a.length ? b : a));
