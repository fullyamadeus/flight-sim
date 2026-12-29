/** The warning burst as one sees it: flash at the left wing root and a stream of lights. One draw call, none without a burst. */
import { Group, Vector3, type PerspectiveCamera } from 'three';
import type { BurstQuality } from '../Graphics';
import { Random } from '../core/random';
import { GSH301 } from '../data/cannon';
import type { PoseSnapshot } from '../sim/Simulation';
import type { WeaponSystem } from '../weapons/WeaponSystem';
import { Smoke, type Puff } from './Smoke';
import type { World } from './World';

const SIM_DT = 1 / 120;
/** Looks, ESTIMATED: radius and half the length of a light, m, and how hot it looks (white 1, orange 0.65, red 0.4). The light, then the glow round it. */
const LIGHT = [{ size: 0.12, half: 6, opacity: 1, hot: 0.68 }, { size: 0.32, half: 7, opacity: 0.35, hot: 0.55 }];
/** Flash: a glow, a hot tongue ahead of the muzzle, and its white root; `reach`: middle of each, m ahead. */
const FLASH = [{ size: 0.42, reach: 0.55, opacity: 0.85 }, { size: 0.2, reach: 0.8, opacity: 1 }, { size: 0.75, reach: 0.4, opacity: 0.3 }];
/** A picture that is written anew in every frame has this age, s; its heat then sets how hot it looks. */
const AGE = 0.02;
const heat = (hot: number): number => AGE / Math.max(0.01, 1 - hot);

export class CannonBurst {
  readonly group = new Group();
  readonly smoke: Smoke;
  /** Pictures in use in the last frame. */
  used = 0;
  private readonly places: number;
  private readonly at = new Vector3();
  private readonly ahead = new Vector3();
  private readonly along = new Vector3();

  constructor(private readonly q: BurstQuality) {
    const { show, rate_rpm } = GSH301;
    this.places = q.flash + q.layers * (Math.ceil((show.burn_s * rate_rpm) / 60 / show.every / q.every) + 1);
    this.smoke = new Smoke({ puffs: 0, burst: 0, detail: 0 }, this.places);
    this.group.name = 'cannon';
    this.group.add(this.smoke.mesh);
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

  /** Everything for the drawn moment; returns whether there is anything to draw. `pose`: the aircraft as it is drawn. */
  lay(w: WeaponSystem, pose: PoseSnapshot, alpha: number): boolean {
    const { smoke, q, at, ahead, along } = this, { cannon: gun } = w, { show } = gun.d, time = w.time - (1 - alpha) * SIM_DT;
    this.used = 0;
    const since = time - gun.last, flash = since < show.flash_s;
    if (!flash && !gun.lights.length) return false;
    smoke.reset(pose.position);
    smoke.time = time;
    const put = (p: Puff): void => { if (this.used < this.places) smoke.put(this.used++, p, time - AGE, 0.5); };
    if (flash) {
      ahead.set(0, 0, -1).applyQuaternion(pose.orientation);
      const beat = new Random(Math.floor(time * 30) + 7);
      for (const f of FLASH.slice(0, q.flash)) {
        const reach = f.reach * beat.between(0.85, 1.15);
        gun.muzzle(pose, at).addScaledVector(ahead, reach);
        put({ at, along: along.copy(ahead).multiplyScalar(reach), size: f.size, growth: 0, life_s: 1, opacity: f.opacity * beat.between(0.85, 1), heat_s: heat(0.98) });
      }
    }
    for (const l of gun.lights) {
      const age = Math.max(0, time - l.born);
      if (l.n % q.every || age >= show.burn_s) continue;
      const left = Math.min(1, (show.burn_s - age) / show.fade_s);
      at.copy(l.from).addScaledVector(l.velocity, age);
      for (const k of LIGHT.slice(0, q.layers)) {
        // Fresh from the muzzle it is not longer than its way so far.
        const half = Math.min(k.half, l.velocity.length() * age * 0.5);
        put({ at, along: along.copy(l.velocity).setLength(Math.max(0.01, half)), size: k.size, growth: 0, life_s: 1, opacity: k.opacity * left, heat_s: heat(k.hot * (0.7 + 0.3 * left)) });
      }
    }
    return true;
  }

  /** Once per frame, after `world.place`. */
  update(world: World, w: WeaponSystem, pose: PoseSnapshot, alpha: number, camera: PerspectiveCamera): void {
    this.group.visible = this.lay(w, pose, alpha);
    if (this.group.visible) this.smoke.update((p, out) => world.origin.toLocal(p, out), world.look, world.atmosphere.fog.density, camera.fov, world.height, 0.65);
  }
}
