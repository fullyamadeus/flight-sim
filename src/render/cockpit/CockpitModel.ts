import {
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { scaleAngle, type ControlDef, type GaugeDef, type LampColor } from '../../data/cockpit';
import type { Simulation } from '../../sim/Simulation';
import { srgb } from '../../world/color';
import { ATLAS_SIZE, buildLayout, panelPoint, PX_PER_M, type Layout, type Panel } from './layout';
import { paintAtlas } from './atlas';
import { instrumentValues, type InstrumentValues } from './values';

const DEG = Math.PI / 180;
const LAMP_ON: Record<LampColor, Color> = {
  red: new Color(1.0, 0.22, 0.14),
  green: new Color(0.35, 1.0, 0.4),
  amber: new Color(1.0, 0.7, 0.2),
  white: new Color(1, 1, 0.95),
  gear: new Color(0.35, 1.0, 0.4),
  flag: new Color(1, 1, 1),
};
const LAMP_OFF = new Color(0.32, 0.32, 0.32);
const FLAG_HIDDEN = new Color(0.02, 0.02, 0.02);

interface NeedleInst {
  panel: Panel;
  gauge: GaugeDef | null;
  u: number;
  v: number;
  /** Returns the angle (deg clockwise from 12 o'clock), or null to hide. */
  angle: (vals: InstrumentValues) => number;
  start: number; // m along the needle
  len: number; // m
  width: number; // m
  lift: number;
}

interface LeverInst {
  def: ControlDef;
  panel: Panel;
  scale: Vector3;
  /** Tilt axis: 'v' tilts toward panel up (most switches), 'guard' flips a cover. */
  kind: 'toggle' | 'lever' | 'guard' | 'frame';
}

/**
 * The MiG-29A cockpit, built from data/aircraft/mig29a-cockpit.json.
 *
 * Drawn in its own pass in the cockpit frame (origin at the eye, x right,
 * y up, z aft). Draw calls: structure, panel faces, lamps, needles,
 * switches, knobs, HSI card, ADI and AEKRAN, stick, throttle, canopy, HUD
 * glass, highlight: about 14 in all, a few thousand triangles.
 */
export class CockpitModel {
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly layout: Layout;
  readonly sun = new DirectionalLight(0xfff4e6, 2.0);
  private readonly hemi = new HemisphereLight(0xbfd2e6, 0x3a3a34, 0.9);
  private readonly faceMat: MeshLambertMaterial;
  private readonly needles: NeedleInst[] = [];
  private readonly needleMesh: InstancedMesh;
  private readonly levers: LeverInst[] = [];
  private readonly leverMesh: InstancedMesh;
  private readonly knobs: { def: ControlDef; panel: Panel }[] = [];
  private readonly knobMesh: InstancedMesh;
  private lampColors!: BufferAttribute;
  private readonly lampIds: string[] = [];
  private readonly lampDefs: { color: LampColor }[] = [];
  private readonly hsiCard: Mesh;
  private readonly hsiPanel: Panel;
  private readonly hsiGauge: GaugeDef;
  private readonly dyn: HTMLCanvasElement;
  private readonly dynTex: CanvasTexture;
  private readonly stick: Group;
  private readonly throttle: Group;
  private readonly canopy: Group;
  readonly hudGlass: Mesh;
  /** HUD combiner corners in the cockpit frame (for clipping the HUD). */
  readonly hudCorners: Vector3[];
  private readonly highlight: LineSegments;
  private readonly m = new Matrix4();
  private readonly m2 = new Matrix4();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly s = new Vector3();
  private dynTime = -1;
  private lastHsi = 0;
  private lastAtt = { pitch: 0, bank: 0 };

  constructor(fov: number, aspect: number) {
    this.camera = new PerspectiveCamera(fov, aspect, 0.03, 10);
    this.scene.add(this.camera);
    const L = (this.layout = buildLayout());
    this.scene.add(this.sun, this.sun.target, this.hemi, new AmbientLight(0xffffff, 0.12));

    // Atlas texture shared by panel faces, lamps and the HSI card.
    const atlas = new CanvasTexture(paintAtlas(L));
    atlas.colorSpace = SRGBColorSpace;
    atlas.anisotropy = 4;
    this.faceMat = new MeshLambertMaterial({ map: atlas, emissiveMap: atlas, emissive: new Color(0, 0, 0) });

    this.scene.add(this.buildStructure());
    this.scene.add(this.buildFaces(L));
    this.scene.add(this.buildLamps(L, atlas));

    // Needles.
    for (const gd of L.gauges) this.addGaugeNeedles(L.panels.get(gd.panel)!, gd);
    for (const c of L.controls) if (c.kind === 'knob') this.knobs.push({ def: c, panel: L.panels.get(c.panel)! });
    for (const k of this.knobs) {
      const [lo, hi] = k.def.range!;
      this.needles.push({
        panel: k.panel, gauge: null, u: k.def.at[0], v: k.def.at[1], start: 0, len: 0.0068, width: 0.0012, lift: 0.0072,
        angle: (vals) => (k.def.wrap ? vals.sw(k.def.id) : -140 + ((vals.sw(k.def.id) - lo) / (hi - lo)) * 280),
      });
    }
    const ng = new BoxGeometry(1, 1, 0.0006);
    ng.translate(0, 0.5, 0);
    this.needleMesh = new InstancedMesh(ng, new MeshBasicMaterial({ color: 0xffffff }), this.needles.length);
    this.needleMesh.frustumCulled = false;
    this.needles.forEach((n, i) => this.needleMesh.setColorAt(i, new Color(n.gauge ? this.needleColor(n) : '#e8e8e0')));
    this.scene.add(this.needleMesh);

    // Switches, levers, guards and frames: one instanced lever shape.
    for (const c of L.controls) {
      const p = L.panels.get(c.panel)!;
      if (c.kind === 'toggle') this.levers.push({ def: c, panel: p, kind: 'toggle', scale: new Vector3(1, 1, 1) });
      else if (c.kind === 'lever') this.levers.push({ def: c, panel: p, kind: 'lever', scale: c.style === 'canopy' ? new Vector3(2.2, 3.2, 2.2) : c.style === 'gear' ? new Vector3(2.2, 3.4, 2.2) : new Vector3(1.8, 2.4, 1.8) });
      else if (c.kind === 'guard') this.levers.push({ def: c, panel: p, kind: 'guard', scale: new Vector3(5, 0.25, 1.6) });
    }
    const lg = new CylinderGeometry(0.0016, 0.0022, 0.016, 6);
    lg.translate(0, 0.008, 0);
    const tip = new CylinderGeometry(0.0026, 0.0026, 0.004, 6);
    tip.translate(0, 0.016, 0);
    this.leverMesh = new InstancedMesh(mergeGeometries([lg, tip]), new MeshLambertMaterial({ color: 0xffffff }), this.levers.length);
    this.leverMesh.frustumCulled = false;
    this.levers.forEach((l, i) => {
      const col = l.def.style === 'red' || l.kind === 'guard' ? '#a3271f' : l.def.style === 'gear' ? '#d8d4c8' : l.def.style === 'eject' ? '#d4a51c' : l.def.style === 'canopy' ? '#20262a' : l.kind === 'frame' ? '#9aa3a0' : '#c9cdc8';
      this.leverMesh.setColorAt(i, srgb(new Color(col).getHex()));
    });
    this.scene.add(this.leverMesh);

    const kg = new CylinderGeometry(0.0075, 0.008, 0.007, 12);
    kg.rotateX(Math.PI / 2);
    kg.translate(0, 0, 0.0035);
    this.knobMesh = new InstancedMesh(kg, new MeshLambertMaterial({ color: srgb(0x1b1d1e) }), Math.max(1, this.knobs.length));
    this.knobMesh.frustumCulled = false;
    this.knobs.forEach((k, i) => {
      this.m.copy(k.panel.matrix).multiply(this.m2.makeTranslation(k.def.at[0], k.def.at[1], 0));
      this.knobMesh.setMatrixAt(i, this.m);
    });
    this.scene.add(this.knobMesh);

    // HSI compass card (rotating, atlas).
    this.hsiGauge = L.gauges.find((g) => g.type === 'hsi')!;
    this.hsiPanel = L.panels.get(this.hsiGauge.panel)!;
    const card = new CircleGeometry(this.hsiGauge.r * 0.98, 40);
    remapUv(card, L.hsiCard.x, L.hsiCard.y, L.hsiCard.s, L.hsiCard.s);
    this.hsiCard = new Mesh(card, this.faceMat);
    this.hsiCard.matrixAutoUpdate = false;
    this.scene.add(this.hsiCard);

    // Dynamic canvas: ADI ball (left 256²) and the AEKRAN display (right, top 256×64).
    this.dyn = document.createElement('canvas');
    this.dyn.width = 512;
    this.dyn.height = 256;
    this.dynTex = new CanvasTexture(this.dyn);
    this.dynTex.colorSpace = SRGBColorSpace;
    const dynMat = new MeshBasicMaterial({ map: this.dynTex });
    const adi = L.gauges.find((g) => g.type === 'adi')!;
    const adiGeo = new CircleGeometry(adi.r * 0.98, 40);
    remapUvTex(adiGeo, 0, 0, 0.5, 1);
    adiGeo.applyMatrix4(new Matrix4().copy(L.panels.get(adi.panel)!.matrix).multiply(this.m2.makeTranslation(adi.at[0], adi.at[1], 0.002)));
    const disp = L.data.displays[0];
    const dp = L.panels.get(disp.panel)!;
    const dispGeo = new PlaneGeometry(disp.size[0], disp.size[1]);
    remapUvTex(dispGeo, 0.5, 0.75, 0.5, 0.25);
    dispGeo.applyMatrix4(new Matrix4().copy(dp.matrix).multiply(this.m2.makeTranslation(disp.at[0], disp.at[1], 0.0015)));
    const dynMesh = new Mesh(mergeGeometries([adiGeo, dispGeo]), dynMat);
    dynMesh.frustumCulled = false;
    this.scene.add(dynMesh);

    this.stick = this.buildStick();
    this.throttle = this.buildThrottle();
    this.canopy = this.buildCanopy();
    this.scene.add(this.stick, this.throttle, this.canopy);

    // HUD combiner glass.
    const hudW = 0.22;
    const hudH = 0.17;
    const hudC = new Vector3(0, -0.06, -0.735);
    const glass = new PlaneGeometry(hudW, hudH);
    glass.rotateX(-8 * DEG);
    glass.translate(hudC.x, hudC.y, hudC.z);
    this.hudGlass = new Mesh(glass, new MeshBasicMaterial({ color: 0x9fc7b8, transparent: true, opacity: 0.07, depthWrite: false, side: DoubleSide }));
    this.scene.add(this.hudGlass);
    const pos = glass.getAttribute('position');
    this.hudCorners = [0, 1, 3, 2].map((i) => new Vector3().fromBufferAttribute(pos, i));

    // Highlight box for the kneeboard's next control.
    this.highlight = new LineSegments(new EdgesGeometry(new BoxGeometry(1, 1, 1)), new LineBasicMaterial({ color: 0xffd23a, transparent: true, depthTest: false }));
    this.highlight.visible = false;
    this.highlight.renderOrder = 10;
    this.scene.add(this.highlight);

    for (const o of this.scene.children) o.frustumCulled = false;
  }

  private needleColor(n: NeedleInst): string {
    const nd = n.gauge?.needles.find((x) => (x as { _inst?: NeedleInst })._inst === n);
    return nd?.color ?? '#f0f0e8';
  }

  private addGaugeNeedles(p: Panel, gd: GaugeDef): void {
    const r = gd.r;
    gd.needles.forEach((nd, k) => {
      const sc = nd.scale >= 0 ? gd.scales[nd.scale] : null;
      const piv = nd.pivot ?? sc?.pivot ?? [0, 0];
      const lift = 0.003 + k * 0.0004;
      const angle = (vals: InstrumentValues): number => {
        let x = vals.get(gd, nd.value);
        if (nd.wrap) x = ((x % nd.wrap) + nd.wrap) % nd.wrap;
        return sc ? scaleAngle(sc.map, x) : x;
      };
      const bug = nd.style === 'bug';
      const inst: NeedleInst = {
        panel: p, gauge: gd, u: gd.at[0] + piv[0] * r, v: gd.at[1] + piv[1] * r, angle, lift,
        start: bug ? r * 0.82 : -r * nd.len * 0.18, len: bug ? r * 0.16 : r * nd.len * 1.18, width: (nd.width ?? 1.6) * 0.0011,
      };
      (nd as { _inst?: NeedleInst })._inst = inst;
      this.needles.push(inst);
    });
    if (gd.type === 'hsi') {
      // Fixed lubber line and aircraft symbol.
      const fixed = (a: number, start: number, len: number, w: number): void => {
        this.needles.push({ panel: p, gauge: null, u: gd.at[0], v: gd.at[1], angle: () => a, start, len, width: w, lift: 0.0045 });
      };
      fixed(0, r * 0.86, r * 0.16, 0.002);
      fixed(90, -r * 0.3, r * 0.6, 0.0018);
      fixed(0, -r * 0.05, r * 0.3, 0.0016);
    }
  }

  // ---------------------------------------------------------------------------
  // Geometry.

  private buildStructure(): Mesh {
    const parts: BufferGeometry[] = [];
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, col: number, rx = 0, ry = 0, rz = 0): void => {
      const g = new BoxGeometry(w, h, d).toNonIndexed();
      g.rotateX(rx);
      g.rotateY(ry);
      g.rotateZ(rz);
      g.translate(x, y, z);
      paint(g, col);
      parts.push(g);
    };
    const TUB = 0x2a4446;
    const DARK = 0x16191a;
    // Floor, side walls, rear bulkhead.
    box(0.95, 0.02, 1.4, 0, -0.95, -0.2, DARK);
    box(0.02, 0.55, 1.3, -0.47, -0.6, -0.2, TUB);
    box(0.02, 0.55, 1.3, 0.47, -0.6, -0.2, TUB);
    // Consoles (under the console panels).
    box(0.16, 0.36, 0.58, -0.37, -0.71, -0.22, TUB, 0, 0, -0.245);
    box(0.16, 0.36, 0.58, 0.37, -0.71, -0.22, TUB, 0, 0, 0.245);
    // Instrument panel housing and the glare shield (black on top).
    box(0.86, 0.36, 0.08, 0, -0.38, -0.9, TUB);
    box(0.8, 0.02, 0.12, 0, -0.15, -0.84, DARK);
    box(0.8, 0.02, 0.015, 0, -0.155, -0.78, DARK);
    // HUD body under the combiner, and the combiner frame.
    box(0.15, 0.04, 0.1, 0, -0.15, -0.79, DARK);
    box(0.01, 0.18, 0.01, -0.115, -0.06, -0.74, DARK, -0.14);
    box(0.01, 0.18, 0.01, 0.115, -0.06, -0.74, DARK, -0.14);
    // Seat.
    box(0.46, 0.08, 0.46, 0, -0.74, 0.12, 0x34362f);
    box(0.46, 0.85, 0.1, 0, -0.32, 0.34, 0x34362f, 0.12);
    box(0.3, 0.2, 0.12, 0, 0.16, 0.36, 0x2b2c27);
    // Windscreen bows and canopy sills.
    box(0.018, 0.62, 0.018, -0.4, 0.07, -0.78, DARK, 0.62, 0, -0.38);
    box(0.018, 0.62, 0.018, 0.4, 0.07, -0.78, DARK, 0.62, 0, 0.38);
    box(0.5, 0.025, 0.025, 0, 0.29, -0.62, DARK);
    box(0.06, 0.05, 1.5, -0.47, -0.31, -0.12, DARK);
    box(0.06, 0.05, 1.5, 0.47, -0.31, -0.12, DARK);
    // Buttons: caps sitting on the panels.
    for (const c of this.layout.controls) {
      if (c.kind !== 'button') continue;
      const p = this.layout.panels.get(c.panel)!;
      const g = new BoxGeometry(0.009, 0.009, 0.005).toNonIndexed();
      g.translate(0, 0, 0.0025);
      g.applyMatrix4(new Matrix4().copy(p.matrix).multiply(new Matrix4().makeTranslation(c.at[0], c.at[1], 0)));
      paint(g, c.style === 'red' ? 0x8a1e18 : 0x0d0f10);
      parts.push(g);
    }
    const geo = mergeGeometries(parts);
    const mesh = new Mesh(geo, new MeshLambertMaterial({ vertexColors: true }));
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildFaces(L: Layout): Mesh {
    const parts: BufferGeometry[] = [];
    for (const p of L.panels.values()) {
      const g = new PlaneGeometry(p.def.size[0], p.def.size[1]);
      remapUv(g, p.ax, p.ay, p.aw, p.ah);
      g.applyMatrix4(p.matrix);
      parts.push(g);
    }
    const mesh = new Mesh(mergeGeometries(parts), this.faceMat);
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildLamps(L: Layout, atlas: CanvasTexture): Mesh {
    const parts: BufferGeometry[] = [];
    for (const l of L.lamps) {
      const p = L.panels.get(l.panel)!;
      const g = new PlaneGeometry(l.size[0], l.size[1]);
      const pxs = [(l.at[0] + p.def.size[0] / 2 - l.size[0] / 2) * PX_PER_M + p.ax, (p.def.size[1] / 2 - l.at[1] - l.size[1] / 2) * PX_PER_M + p.ay];
      remapUv(g, pxs[0], pxs[1], l.size[0] * PX_PER_M, l.size[1] * PX_PER_M);
      g.applyMatrix4(new Matrix4().copy(p.matrix).multiply(new Matrix4().makeTranslation(l.at[0], l.at[1], l.button ? 0.0055 : 0.0008)));
      parts.push(g.toNonIndexed());
      this.lampIds.push(l.id);
      this.lampDefs.push({ color: l.color });
    }
    const geo = mergeGeometries(parts);
    const n = geo.getAttribute('position').count;
    const colors = new BufferAttribute(new Float32Array(n * 3).fill(0.3), 3);
    geo.setAttribute('color', colors);
    this.lampColors = colors;
    const mesh = new Mesh(geo, new MeshBasicMaterial({ map: atlas, vertexColors: true }));
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildStick(): Group {
    const g = new Group();
    const rod = new Mesh(new CylinderGeometry(0.012, 0.016, 0.42, 8), new MeshLambertMaterial({ color: srgb(0x1c1e1f) }));
    rod.position.y = 0.21;
    const grip = new Mesh(new BoxGeometry(0.04, 0.11, 0.045), new MeshLambertMaterial({ color: srgb(0x26282a) }));
    grip.position.set(0, 0.46, 0.005);
    grip.rotation.x = -0.2;
    const boot = new Mesh(new CylinderGeometry(0.05, 0.07, 0.06, 10), new MeshLambertMaterial({ color: srgb(0x23241f) }));
    boot.position.y = 0.03;
    g.add(rod, grip, boot);
    g.position.set(0, -0.93, -0.33);
    return g;
  }

  private buildThrottle(): Group {
    const g = new Group();
    const mat = new MeshLambertMaterial({ color: srgb(0x232527) });
    const rod = new Mesh(new BoxGeometry(0.012, 0.07, 0.012), mat);
    rod.position.y = 0.035;
    const grip = new Mesh(new BoxGeometry(0.026, 0.04, 0.06), mat);
    grip.position.set(0.006, 0.085, 0.01);
    g.add(rod, grip);
    return g;
  }

  private buildCanopy(): Group {
    const g = new Group();
    const parts: BufferGeometry[] = [];
    const bar = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0, rx = 0): void => {
      const b = new BoxGeometry(w, h, d);
      b.rotateX(rx);
      b.rotateZ(rz);
      b.translate(x, y, z);
      parts.push(b);
    };
    // Arch and rails, relative to the rear hinge.
    bar(0.9, 0.04, 0.04, 0, 0.32, -1.32);
    bar(0.04, 0.55, 0.04, -0.44, 0.06, -1.32, -0.35);
    bar(0.04, 0.55, 0.04, 0.44, 0.06, -1.32, 0.35);
    bar(0.04, 0.04, 1.3, -0.48, -0.2, -0.75);
    bar(0.04, 0.04, 1.3, 0.48, -0.2, -0.75);
    bar(0.03, 0.03, 1.2, 0, 0.42, -0.75, 0, 0.12);
    const m = new Mesh(mergeGeometries(parts), new MeshLambertMaterial({ color: srgb(0x1a1d1e) }));
    g.add(m);
    g.position.set(0, -0.12, 1.2); // hinge behind the seat
    return g;
  }

  // ---------------------------------------------------------------------------
  // Per frame.

  /** `sunBody`: direction to the sun in the cockpit (body) frame. */
  update(sim: Simulation, sunBody: Vector3, t: number, highlight: string | null): void {
    const sys = sim.aircraft.sys;
    const ac = sim.aircraft;
    const vals = instrumentValues(sim);
    this.sun.position.copy(sunBody).multiplyScalar(5);

    // Needles.
    this.needles.forEach((n, i) => {
      const a = n.angle(vals);
      this.m.copy(n.panel.matrix);
      this.m.multiply(this.m2.makeTranslation(n.u, n.v, n.lift));
      this.m.multiply(this.m2.makeRotationZ(-a * DEG));
      this.m.multiply(this.m2.makeTranslation(0, n.start, 0));
      this.m.multiply(this.m2.makeScale(n.width, n.len, 1));
      this.needleMesh.setMatrixAt(i, this.m);
    });
    this.needleMesh.instanceMatrix.needsUpdate = true;

    // Levers and switches.
    const sw = sys.sw;
    this.levers.forEach((l, i) => {
      const n = sw.count(l.def.id);
      const pos = sw.get(l.def.id);
      let tilt: number;
      if (l.kind === 'guard') tilt = pos ? 100 : 0;
      else if (l.kind === 'frame') tilt = 90;
      else if (l.def.id === 'emergGear' || l.def.id === 'ejectArm') tilt = pos ? 10 : 70;
      else tilt = n <= 1 ? 0 : -35 + (70 * pos) / (n - 1);
      this.m.copy(l.panel.matrix);
      this.m.multiply(this.m2.makeTranslation(l.def.at[0], l.def.at[1], l.kind === 'guard' ? 0.002 : 0));
      // Lever along the panel normal, tilted toward panel up by `tilt`.
      this.m.multiply(this.m2.makeRotationX((90 - tilt) * DEG));
      if (l.kind === 'frame') this.m.multiply(this.m2.makeRotationZ(90 * DEG));
      this.m.multiply(this.m2.makeScale(l.scale.x, l.scale.y, l.scale.z));
      this.leverMesh.setMatrixAt(i, this.m);
    });
    this.leverMesh.instanceMatrix.needsUpdate = true;

    // Lamps.
    const flashOn = Math.floor(t * 3) % 2 === 0;
    const col = this.lampColors;
    this.lampIds.forEach((id, i) => {
      const def = this.lampDefs[i];
      let c: Color;
      if (def.color === 'flag') c = sys.flag(id as 'adiFlag' | 'hsiFlag' | 'raltFlag') ? LAMP_ON.flag : FLAG_HIDDEN;
      else {
        const d = sys.lamp(id);
        const lit = d.on && (!d.flash || flashOn);
        c = lit ? (d.color ? LAMP_ON[d.color] : LAMP_ON[def.color]) : LAMP_OFF;
      }
      for (let k = 0; k < 6; k++) col.setXYZ(i * 6 + k, c.r, c.g, c.b);
    });
    col.needsUpdate = true;

    // Instrument lighting (night): the knob drives a little emission on the faces.
    const lights = sys.dc ? sw.get('instLights') : 0;
    this.faceMat.emissive.setRGB(0.55 * lights, 0.5 * lights, 0.45 * lights);

    // HSI card.
    const gd = this.hsiGauge;
    if (vals.hsiValid) this.lastHsi = vals.hsiHeading;
    this.hsiCard.matrix.copy(this.hsiPanel.matrix).multiply(this.m2.makeTranslation(gd.at[0], gd.at[1], 0.0022)).multiply(this.m2.makeRotationZ(this.lastHsi * DEG));
    this.hsiCard.matrixWorldNeedsUpdate = true;

    // ADI and AEKRAN at about 20 Hz.
    if (t - this.dynTime > 0.05) {
      this.dynTime = t;
      if (vals.adiValid) this.lastAtt = { pitch: vals.pitch, bank: vals.bank };
      this.paintDynamic(this.lastAtt.pitch, this.lastAtt.bank, sys.aekran.display()?.ru ?? '', sys.dc && sys.aekran.state !== 'off');
    }

    // Stick (pilot input, or the AFCS BIT moving it), throttle and canopy.
    const bit = sys.afcs.bitStick();
    const sp = ac.stick.pitch + bit.pitch;
    const sr = ac.stick.roll + bit.roll;
    this.stick.rotation.set(sp * 16 * DEG, 0, -sr * 16 * DEG);
    const lc = this.layout.panels.get('leftCon')!;
    const th = ac.throttle;
    const tv = !sys.throttleLatched ? -0.1 : th.state === 'afterburner' ? 0.06 + 0.03 * th.ab : -0.08 + 0.14 * th.dry;
    panelPoint(lc, 0.035, tv, 0, this.throttle.position);
    this.throttle.quaternion.setFromRotationMatrix(this.m.extractRotation(lc.matrix)).multiply(this.q.setFromAxisAngle(this.v.set(1, 0, 0), Math.PI / 2));
    // Panel up is forward on the console; the grip stands along the panel normal.
    this.throttle.quaternion.setFromRotationMatrix(this.m.makeBasis(lc.right, lc.n, this.s.copy(lc.up).negate()));
    this.canopy.rotation.x = (1 - sys.canopy.position) * 0.85 * (sys.canopy.lost ? 0 : 1);
    this.canopy.visible = !sys.canopy.lost;

    // Highlight.
    this.placeHighlight(highlight, t);
  }

  private placeHighlight(id: string | null, t: number): void {
    const h = this.highlight;
    if (!id) {
      h.visible = false;
      return;
    }
    const L = this.layout;
    const item = L.controls.find((c) => c.id === id) ?? L.gauges.find((g) => g.id === id) ?? L.lamps.find((l) => l.id === id);
    if (!item) {
      h.visible = false;
      return;
    }
    const p = L.panels.get(item.panel)!;
    let w = 0.022;
    let hh = 0.022;
    if ('r' in item) w = hh = item.r * 2.3;
    else if ('size' in item) {
      w = item.size[0] + 0.008;
      hh = item.size[1] + 0.008;
    } else if (item.kind === 'frame') {
      w = (item.span ?? 0.1) + 0.01;
      hh = 0.016;
    } else if (item.kind === 'lever' || item.kind === 'throttle') w = hh = 0.05;
    panelPoint(p, item.at[0], item.at[1], 0.006, h.position);
    h.quaternion.setFromRotationMatrix(this.m.makeBasis(p.right, p.up, p.n));
    h.scale.set(w, hh, 0.012);
    (h.material as LineBasicMaterial).opacity = 0.55 + 0.45 * Math.sin(t * 6);
    h.visible = true;
  }

  private paintDynamic(pitch: number, bank: number, aekran: string, aekranOn: boolean): void {
    const g = this.dyn.getContext('2d')!;
    // ADI: horizon moves (pitch), rotates (bank); fixed aircraft symbol.
    const S = 256;
    g.save();
    g.beginPath();
    g.rect(0, 0, S, S);
    g.clip();
    g.translate(S / 2, S / 2);
    g.rotate(-bank * DEG);
    const ppd = 2.6; // px per degree of pitch
    const off = pitch * ppd;
    g.fillStyle = '#5d7f9c';
    g.fillRect(-S, -S * 2 + off, S * 2, S * 2);
    g.fillStyle = '#4a3a2a';
    g.fillRect(-S, off, S * 2, S * 2);
    g.strokeStyle = '#f0f0e8';
    g.fillStyle = '#f0f0e8';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-S, off);
    g.lineTo(S, off);
    g.stroke();
    g.font = '600 15px "DejaVu Sans", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let p = -90; p <= 90; p += 10) {
      if (p === 0) continue;
      const y = off - p * ppd;
      if (Math.abs(y) > S) continue;
      const w = p % 20 === 0 ? 34 : 20;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-w, y);
      g.lineTo(w, y);
      g.stroke();
      if (p % 20 === 0) {
        g.fillText(String(Math.abs(p)), -w - 16, y);
        g.fillText(String(Math.abs(p)), w + 16, y);
      }
    }
    g.restore();
    // Fixed aircraft symbol.
    g.strokeStyle = '#ff9a2e';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(S / 2 - 70, S / 2);
    g.lineTo(S / 2 - 22, S / 2);
    g.lineTo(S / 2 - 10, S / 2 + 12);
    g.moveTo(S / 2 + 70, S / 2);
    g.lineTo(S / 2 + 22, S / 2);
    g.lineTo(S / 2 + 10, S / 2 + 12);
    g.stroke();
    g.fillStyle = '#ff9a2e';
    g.beginPath();
    g.arc(S / 2, S / 2, 4, 0, Math.PI * 2);
    g.fill();
    // AEKRAN.
    g.fillStyle = '#060606';
    g.fillRect(256, 0, 256, 64);
    if (aekranOn && aekran) {
      g.fillStyle = '#ffae38';
      g.font = '600 22px "DejaVu Sans Mono", monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(aekran, 384, 32, 246);
    }
    this.dynTex.needsUpdate = true;
  }
}

function paint(g: BufferGeometry, hex: number): void {
  const c = srgb(hex);
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = c.r;
    a[i * 3 + 1] = c.g;
    a[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new BufferAttribute(a, 3));
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
}

/** Maps a plane's or circle's UVs (0..1) to an atlas rectangle given in pixels from the top-left. */
function remapUv(g: BufferGeometry, x: number, y: number, w: number, h: number): void {
  remapUvTex(g, x / ATLAS_SIZE, 1 - (y + h) / ATLAS_SIZE, w / ATLAS_SIZE, h / ATLAS_SIZE);
}

/** Maps UVs (0..1) to the texture rectangle [u0, u0 + du] × [v0, v0 + dv] (texture coordinates, v up). */
function remapUvTex(g: BufferGeometry, u0: number, v0: number, du: number, dv: number): void {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * du, v0 + uv.getY(i) * dv);
  uv.needsUpdate = true;
}
