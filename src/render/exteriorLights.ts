/** The lamps of the aircraft: sprites seen from outside, and the one real light source, the landing light. */
import { Color, Quaternion, SpotLight, Vector3, type PerspectiveCamera } from 'three';
import { EXTERIOR } from '../data/exterior';
import type { OutsideLights } from '../sim/lights';
import { Lamps, type Lamp } from './Lamps';

const WHITE = new Color(0xfff0d8);
const dim = (c: Color): Color => c.clone().multiplyScalar(0.3);
/** Position lamps shine over a sector; seen from elsewhere they are weaker, but not dark, so that they show in the chase view. */
const nav = (at: [number, number, number], hex: number, azimuth_deg: number, half_deg: number): Lamp => {
  const a = (azimuth_deg * Math.PI) / 180, color = new Color(hex);
  return { at, color, back: dim(color), strength: 1.1, size: 0.55, axis: [Math.sin(a), -Math.cos(a)], sector: Math.cos((half_deg * Math.PI) / 180) };
};
/** Model frame, gear down. Wing tips, right fin (ESTIMATED), nose leg lamp, main leg lamps. */
const POSITION: Lamp[] = [nav([-5.74, -0.26, 4.4], 0xff2418, -55, 55), nav([5.74, -0.26, 4.4], 0x18ff50, 55, 55), { ...nav([1.84, 2.62, 7.05], 0xfff2e0, 180, 70), strength: 0.8, size: 0.35 }];
const ahead = (at: [number, number, number], strength: number, size: number): Lamp => ({ at, color: WHITE, strength, size, axis: [0, -1], sector: 0.35 });
const TAXI = [ahead([0, -1.28, -1.93], 1.6, 1.1)];
const LANDING = [ahead([-1.38, -0.4, 0.3], 2.4, 1.7), ahead([1.38, -0.4, 0.3], 2.4, 1.7)];

/**
 * Beams (ESTIMATED). The source is set ahead of the nose and higher than the lamps: from their true height the light would only
 * graze the ground, which without the roughness of real ground stays dark, and it must not light the aircraft itself.
 */
const SOURCE = new Vector3(0, 2.2, -9.5);
const BEAM = {
  taxi: { intensity: 60, angle: 0.62, penumbra: 0.85, down_deg: 11, reach: 220 },
  landing: { intensity: 1000, angle: 0.3, penumbra: 0.9, down_deg: 8, reach: 1100 },
} as const;
const DECAY = 1.1;

export class ExteriorLights {
  readonly lamps = new Lamps('aircraftLamps', [...POSITION, ...TAXI, ...LANDING], { minPx: 2.2, maxPx: 90, fullTo_m: 1500 });
  readonly beam = new SpotLight(WHITE, 0, 1, 0.3, 0.8, DECAY);
  private readonly eye = new Vector3();
  private readonly inv = new Quaternion();

  constructor() {
    this.lamps.points.position.set(...EXTERIOR.offset);
    this.beam.name = 'landingLight';
  }

  /** The beam, wherever the camera is. `at`: position in the scene. Only values change; the light is always there. */
  setBeam(l: OutsideLights, at: Vector3, q: Quaternion): void {
    const b = l.landing > 0 ? BEAM.landing : BEAM.taxi;
    this.beam.intensity = b.intensity * Math.max(l.landing, l.taxi);
    this.beam.angle = b.angle; this.beam.penumbra = b.penumbra; this.beam.distance = b.reach;
    this.beam.position.copy(SOURCE).applyQuaternion(q).add(at);
    const d = (b.down_deg * Math.PI) / 180;
    this.beam.target.position.set(0, -Math.sin(d), -Math.cos(d)).applyQuaternion(q).multiplyScalar(50).add(this.beam.position);
    this.beam.target.updateMatrixWorld();
  }

  /** The lamps, for the views from outside. */
  setLamps(l: OutsideLights, at: Vector3, q: Quaternion, camera: PerspectiveCamera, haze: number, height: number, gain: number): void {
    const { lamps } = this;
    lamps.setLevel(l.position + l.taxi + l.landing > 0 ? gain : 0);
    if (!lamps.points.visible) return;
    POSITION.forEach((p, i) => lamps.setLamp(i, p.strength * l.position));
    TAXI.forEach((p, i) => lamps.setLamp(POSITION.length + i, p.strength * l.taxi));
    LANDING.forEach((p, i) => lamps.setLamp(POSITION.length + TAXI.length + i, p.strength * l.landing));
    this.eye.copy(camera.position).sub(at).applyQuaternion(this.inv.copy(q).invert()).sub(lamps.points.position);
    lamps.update(this.eye, haze, camera.fov, height);
  }
}
