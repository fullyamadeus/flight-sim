import { describe, expect, it } from 'vitest';
import { AirfieldCollision, type Collider } from '../src/sim/AirfieldCollision';
import data from '../data/airfields/damgarten/airfield.json';

const field = new AirfieldCollision(data.colliders as Collider[]);
/** Nose, tail, wing tips and fins of a MiG-29 in the airfield frame. */
const outline = (x: number, z: number, heading: number, margin = 0) => {
  const a = (heading * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), w = 5.7 + margin, n = 8.6;
  return ([[0, -n], [0, n], [-w, 2], [w, 2], [-w / 2, -2], [w / 2, -2], [-2, 6], [2, 6], [0, 0]] as const).map(([r, b]) => ({ x: x + r * c - b * s, y: 1.7, z: z + r * s + b * c }));
};
const heading = (dx: number, dz: number) => (Math.atan2(dx, -dz) * 180) / Math.PI;

describe('airfield collision', () => {
  it('finds a shelter wall and not the open floor', () => {
    const o = data.shelters.find((s) => s.open)!, a = (o.heading * Math.PI) / 180;
    expect(field.hit([{ x: o.x, y: 1, z: o.z }])).toBeNull();
    expect(field.hit([{ x: o.x + 9.6 * Math.cos(a), y: 1, z: o.z + 9.6 * Math.sin(a) }])?.kind).toBe('shelter');
  });
  it('ignores an aircraft flying over', () => {
    for (const c of data.colliders) expect(field.hit([{ x: c.x, y: 40, z: c.z }])).toBeNull();
  });
  it('leaves the stand and the whole taxi route to runway 07 clear, with 2 m to spare', () => {
    const st = data.starts.stand;
    expect(field.hit(outline(st.x, st.z, st.heading, 2))).toBeNull();
    const r = data.taxiRoute07 as [number, number][];
    for (let i = 1; i < r.length; i++) {
      const [x0, z0] = r[i - 1]!, [x1, z1] = r[i]!, d = Math.hypot(x1 - x0, z1 - z0), h = heading(x1 - x0, z1 - z0);
      for (let t = 0; t <= d; t += 1) expect(field.hit(outline(x0 + ((x1 - x0) * t) / d, z0 + ((z1 - z0) * t) / d, h, 2)), `leg ${i} at ${t} m`).toBeNull();
      const p = r[i + 1]; // turn on the spot in both directions of travel: the widest sweep
      if (p) { const h2 = heading(p[0] - x1, p[1] - z1); let dh = ((h2 - h + 540) % 360) - 180; for (let k = 0; k <= 20; k++) expect(field.hit(outline(x1, z1, h + (dh * k) / 20)), `turn ${i}`).toBeNull(); }
    }
  });
  it('keeps the runway clear', () => {
    const a = data.runway.threshold07 as [number, number], b = data.runway.threshold25 as [number, number];
    for (let t = 0; t <= 1; t += 0.002) for (const o of [-24, 0, 24]) expect(field.hit([{ x: a[0] + (b[0] - a[0]) * t + o * 0.32, y: 1, z: a[1] + (b[1] - a[1]) * t + o * 0.95 }])).toBeNull();
  });
});
