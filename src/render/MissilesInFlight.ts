/** The missiles in the air as one sees them: body, bright motor, smoke trail. At most three draw calls, none without a launch. */
import { Group, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import type { WeaponQuality } from '../Graphics';
import type { PoseSnapshot } from '../sim/Simulation';
import type { MissilePath } from '../weapons/MissilePath';
import type { Landing, WeaponSystem } from '../weapons/WeaponSystem';
import { Random } from '../core/random';
import { Smoke } from './Smoke';
import { MissileMesh } from './WeaponModel';
import type { World } from './World';

const SIM_DT = 1 / 120, SLOTS = 2;
/** Tail of the missile, m behind its origin. */
const TAIL = 2.05;
/** Looks, ESTIMATED. The trail of one motor uses at most this part of all puffs, so that there is room for the second. */
const TRAIL_SHARE = 0.42;
const TRAIL = { size: 0.45, growth: 1.5, life_s: 12, opacity: 0.6, heat_s: 0.1 };
const START = { size: 0.8, growth: 2.6, life_s: 5, opacity: 0.55, heat_s: 0.12 };
/** Where a freely fired missile comes down: a short flash and a cloud of dust or spray. */
const FLASH = { size: 14, growth: 0, life_s: 0.3, opacity: 1, heat_s: 0.4 };
const DUST = { size: 3, growth: 5, life_s: 9, opacity: 0.75, heat_s: 0.35 };
/** Motor: a wide orange glow, and white-hot parts within it. */
const FLAMES = [{ size: 1.3, reach: 2.6, opacity: 0.6 }, { size: 0.6, reach: 1.8, opacity: 1 }, { size: 0.35, reach: 1.1, opacity: 1 }];
const ALBEDO = 0.65;

interface Slot { path: MissilePath | null; mesh: MissileMesh; last: number; readonly end: Vector3; lit: boolean }

export class MissilesInFlight {
  readonly group = new Group();
  readonly smoke: Smoke;
  private readonly slots: Slot[];
  private of: WeaponSystem | null = null;
  /** Until when there is smoke to be seen, on the clock of the weapons. */
  private until = -1;
  /** How many of those that came down have been drawn. */
  private down = 0;
  private readonly pose: PoseSnapshot;
  private readonly at = new Vector3();
  private readonly back = new Vector3();
  private readonly along = new Vector3();
  private readonly mid = new Vector3();

  /** `source`: the loaded GLB of the weapon. */
  constructor(source: Object3D, private readonly q: WeaponQuality) {
    this.smoke = new Smoke(q.smoke, SLOTS * FLAMES.length);
    this.slots = Array.from({ length: SLOTS }, () => ({ path: null, mesh: new MissileMesh(source, q), last: 0, end: new Vector3(), lit: false }));
    this.pose = { position: new Vector3(), orientation: this.group.quaternion.clone() };
    this.group.name = 'missiles';
    this.group.add(...this.slots.map((s) => s.mesh), this.smoke.mesh);
    this.group.visible = false;
  }

  hide(): void { this.group.visible = false; }

  /** Makes everything visible once with `draw`, so that no shader is compiled in flight. */
  warmUp(draw: () => void): void {
    const seen = this.group.visible;
    this.group.visible = true;
    draw();
    this.group.visible = seen;
  }

  /** Smoke and motor for the drawn moment; returns whether there is anything to draw. */
  lay(w: WeaponSystem, alpha: number): boolean {
    const { smoke, slots } = this, time = w.time - (1 - alpha) * SIM_DT;
    if (w !== this.of || time < smoke.time - 0.05) {
      this.of = w; this.until = -1; this.down = w.landings.length;
      for (const s of slots) s.path = null;
      smoke.reset(w.paths[0]?.position ?? this.at);
    }
    smoke.time = time;
    for (const [i, s] of slots.entries()) if (s.path && !w.paths.includes(s.path)) { s.path = null; this.douse(i); }
    for (const p of w.paths) {
      if (slots.some((s) => s.path === p)) continue;
      const s = slots.find((x) => !x.path);
      if (!s) continue;
      // Nothing of an earlier one is left: exact near the new place.
      if (time > this.until) smoke.reset(p.position);
      s.path = p; s.lit = false;
    }
    slots.forEach((s, i) => { if (s.path) this.burn(s, i, s.path, alpha, time); });
    for (; this.down < w.landings.length; this.down++) this.splash(w.landings[this.down]!, time);
    return w.paths.length > 0 || time < this.until;
  }

  private splash(l: Landing, time: number): void {
    const { smoke, mid, q } = this, r = new Random(this.down + 9);
    if (time > this.until && this.slots.every((s) => !s.path)) smoke.reset(l.at);
    smoke.add({ at: l.at, ...FLASH });
    for (let n = 0; n < q.smoke.burst; n++) smoke.add({ at: l.at, velocity: mid.set(r.between(-9, 9), r.between(6, 26), r.between(-9, 9)), ...DUST, size: DUST.size * r.between(0.7, 1.3) });
    this.until = Math.max(this.until, time + DUST.life_s);
  }

  private burn(s: Slot, i: number, p: MissilePath, alpha: number, time: number): void {
    const { pose, smoke, at, back, along, mid, q } = this;
    p.interpolate(alpha, pose);
    back.set(0, 0, 1).applyQuaternion(pose.orientation);
    at.copy(pose.position).addScaledVector(back, TAIL);
    if (!p.burning) { if (s.lit) { s.lit = false; this.douse(i); } return; }
    const every = p.burn_s / (q.smoke.puffs * TRAIL_SHARE);
    if (!s.lit) {
      s.lit = true; s.last = time; s.end.copy(at);
      const r = new Random(i + 1);
      for (let n = 0; n < q.smoke.burst; n++) smoke.add({ at, velocity: mid.copy(p.velocity).multiplyScalar(0.8).add(along.set(r.between(-6, 6), r.between(-6, 6), r.between(-6, 6))), ...START });
    }
    while (time - s.last >= every) {
      along.copy(at).sub(s.end).multiplyScalar(every / (time - s.last));
      mid.copy(s.end).addScaledVector(along, 0.5);
      s.end.add(along); s.last += every;
      smoke.add({ at: mid, along: along.multiplyScalar(0.5), ...TRAIL }, s.last - every / 2);
      this.until = s.last + TRAIL.life_s;
    }
    const beat = new Random(Math.floor(time * 30) * 5 + i);
    FLAMES.forEach((f, k) => {
      const reach = f.reach * beat.between(0.85, 1.15);
      smoke.put(i * FLAMES.length + k, { at: mid.copy(at).addScaledVector(back, reach), along: along.copy(back).multiplyScalar(reach), size: f.size, growth: 0, life_s: 1, opacity: f.opacity, heat_s: 1 }, time - 0.02, beat.next());
    });
  }

  private douse(i: number): void {
    FLAMES.forEach((_, k) => this.smoke.put(i * FLAMES.length + k, { at: this.at, size: 1, growth: 0, life_s: 1, opacity: 0 }, -1e6, 0));
  }

  /** Once per frame, after `world.place`. */
  update(world: World, w: WeaponSystem, alpha: number, camera: PerspectiveCamera): void {
    this.group.visible = this.lay(w, alpha);
    if (!this.group.visible) return;
    for (const s of this.slots) {
      s.mesh.visible = !!s.path;
      if (!s.path) continue;
      s.path.interpolate(alpha, this.pose);
      world.origin.toLocal(this.pose.position, s.mesh.position);
      s.mesh.quaternion.copy(this.pose.orientation);
      s.mesh.setDistance(s.mesh.position.distanceTo(camera.position));
    }
    this.smoke.update((p, out) => world.origin.toLocal(p, out), world.look, world.atmosphere.fog.density, camera.fov, world.height, ALBEDO);
  }
}
