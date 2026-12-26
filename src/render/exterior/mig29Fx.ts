// Afterburner flame, drag chute and ground shadow for the MiG-29A. Model frame: x right, y up, z aft.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Group, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, ShaderMaterial, type Texture,
} from 'three';

/** Nozzle exit centres and drag-chute attachment, model space, metres. */
export const NOZZLE_EXIT = { left: [-0.84, -0.4, 6.7], right: [0.84, -0.4, 6.7] } as const;
export const CHUTE_POINT = [0, -0.2, 6.45] as const;

/** One flame (one draw call): three nested cones, brighter core, faint shock pattern. */
export class Afterburner extends Mesh<BufferGeometry, ShaderMaterial> {
  constructor(side: 'left' | 'right') {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], layer: number[] = [];
    for (let l = 0; l < 3; l++) {
      const g = new CylinderGeometry(0.46 - l * 0.13, 0.16 - l * 0.045, 1, 20, 2, true).toNonIndexed();
      g.rotateX(-Math.PI / 2).translate(0, 0, 0.5);           // starts at the nozzle, runs aft
      const p = g.getAttribute('position'), n = g.getAttribute('normal');
      for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), 0); uv.push(0, p.getZ(i)); layer.push(l / 2); }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setAttribute('layer', new BufferAttribute(new Float32Array(layer), 1));
    super(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
      uniforms: { uPower: { value: 0 }, uTime: { value: 0 }, uGain: { value: 1 } },
      vertexShader: `attribute float layer; varying float vZ, vL, vF; uniform float uPower;
        void main(){ vZ = uv.y; vL = layer; vec3 p = position; p.z *= (3.9 - 1.4 * layer) * (0.45 + 0.55 * uPower);
          vec4 v = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v;
          vF = dot(normalize(normalMatrix * normalize(normal)), normalize(-v.xyz)); }`,
      fragmentShader: `varying float vZ, vL, vF; uniform float uPower, uTime, uGain;
        void main(){ float fade = pow(1.0 - vZ, 1.6) * smoothstep(0.0, 0.16, vZ) * pow(abs(vF), 1.6);   // soft edges and root
          float shock = 0.75 + 0.25 * cos(vZ * 34.0) * (1.0 - vZ);
          float flick = 0.92 + 0.08 * sin(uTime * 61.0 + vZ * 9.0);
          vec3 c = mix(vec3(0.75, 0.26, 0.09), vec3(1.0, 0.72, 0.48), vL);
          c = mix(c, vec3(0.35, 0.42, 0.85), 0.35 * (1.0 - vZ) * (1.0 - vL));
          gl_FragColor = vec4(c * fade * shock * flick * uPower * uGain * (0.5 + 0.6 * vL), 1.0); }`,
    }));
    this.position.fromArray(NOZZLE_EXIT[side] as unknown as number[]);
    this.visible = false; this.renderOrder = 5;
  }
  /** power 0..1 (0 = off), time in s, gain: 1 by day, up to 2 at night. */
  set(power: number, time: number, gain = 1): void {
    this.visible = power > 0.01;
    const u = this.material.uniforms; u.uPower.value = power; u.uTime.value = time; u.uGain.value = gain;
  }
}

/** Cross-shaped brake chute with lines (two draw calls). Shape and size ESTIMATED. */
export class DragChute extends Group {
  private readonly lines = new LineBasicMaterial({ color: 0x55534c });
  constructor() {
    super();
    const N = 6, W = 0.75, L = 2.35, R = 2.6, D = 7;            // arm half width, half length, dome radius, line length
    const pos: number[] = [], idx: number[] = [], lines: number[] = [];
    const dome = (x: number, y: number) => { const r = Math.hypot(x, y), a = r / R; const k = r > 1e-6 ? (Math.sin(a) * R) / r : 1; return [x * k, y * k, D + Math.cos(a) * R - R * 0.4]; };
    for (const swap of [false, true]) {
      const base = pos.length / 3;
      for (let i = 0; i <= N * 2; i++) for (let j = 0; j <= 2; j++) {
        const a = ((i - N) / N) * L, b = (j - 1) * W, p = swap ? dome(b, a) : dome(a, b); pos.push(...p);
        if (i < N * 2 && j < 2) { const q = base + i * 3 + j; idx.push(q, q + 1, q + 3, q + 1, q + 4, q + 3); }
        if ((i === 0 || i === N * 2)) lines.push(0, 0, 0, ...p);
      }
    }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals();
    this.add(new Mesh(g, new MeshLambertMaterial({ color: 0xc9c4b2, side: DoubleSide })));
    const lg = new BufferGeometry(); lg.setAttribute('position', new BufferAttribute(new Float32Array(lines), 3));
    this.add(new LineSegments(lg, this.lines));
    this.position.fromArray(CHUTE_POINT as unknown as number[]); this.visible = false;
  }
  /** The lines have no shading of their own: 1 = daylight. */
  setLight(k: number): void { this.lines.color.setHex(0x55534c).multiplyScalar(k); }
  /** open 0..1; time in s gives a slight sway. */
  set(open: number, time: number): void {
    this.visible = open > 0.01;
    const w = (0.15 + 0.85 * open) * 0.72; this.scale.set(w, w, 0.3 + 0.6 * open);
    this.rotation.set(-0.05 + 0.02 * Math.sin(time * 5.1), 0.04 * Math.sin(time * 3.7), 0);
  }
}

/** Soft shadow for Low, where shadow maps are off (one draw call). Put it in the world, not under the aircraft. */
export function makeGroundShadow(tex: Texture): Mesh<PlaneGeometry, MeshBasicMaterial> {
  const g = new PlaneGeometry(20, 20); g.rotateX(-Math.PI / 2); // texture covers x -10..10, z -10..10 of the model
  const m = new Mesh(g, new MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  m.renderOrder = 1;
  return m;
}
