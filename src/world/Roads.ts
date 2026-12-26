/** Main roads as ribbons just above the ground, drawn only near the camera. */
import * as THREE from 'three';
import { terrainHeight } from './heightfield';

type Line = [number, number][];
const HALF_WIDTH = 5;
const STEP = 60;

interface Piece { x: number; z: number; r: number; line: Line; mesh: THREE.Mesh | null }

export class Roads {
  readonly group = new THREE.Group();
  private readonly pieces: Piece[] = [];
  private readonly mat = new THREE.MeshLambertMaterial({ color: 0x77756e, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });

  /** `radius`: roads farther away than this are not drawn; 0 = no roads. */
  constructor(lines: readonly Line[], private readonly radius: number) {
    this.group.name = 'roads';
    if (radius <= 0) return;
    for (const l of lines) {
      const p = resample(l);
      for (let i = 0; i < p.length - 1; i += 50) {
        const q = p.slice(i, i + 51), a = q[0]!, b = q[q.length - 1]!, x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
        this.pieces.push({ x, z, r: Math.max(...q.map((t) => Math.hypot(t[0] - x, t[1] - z))), line: q, mesh: null });
      }
    }
  }
  update(camera: THREE.Vector3, origin: THREE.Vector3, all = false): void {
    let builds = all ? Infinity : 2;
    for (const p of this.pieces) {
      const near = Math.hypot(p.x - camera.x, p.z - camera.z, camera.y) - p.r < this.radius;
      if (near && !p.mesh && builds-- > 0) { p.mesh = new THREE.Mesh(ribbon(p), this.mat); this.group.add(p.mesh); }
      if (!p.mesh) continue;
      p.mesh.visible = near;
      if (near) p.mesh.position.set(p.x - origin.x, -origin.y, p.z - origin.z);
      else if (Math.hypot(p.x - camera.x, p.z - camera.z) > this.radius * 3) { this.group.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh = null; }
    }
  }
  dispose(): void { this.group.removeFromParent(); for (const p of this.pieces) p.mesh?.geometry.dispose(); this.mat.dispose(); }
}

function resample(l: Line): Line {
  const out: Line = [];
  for (let i = 0; i < l.length - 1; i++) {
    const [a, b] = [l[i]!, l[i + 1]!], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  out.push(l[l.length - 1]!);
  return out;
}
function ribbon(p: Piece): THREE.BufferGeometry {
  const v: number[] = [], n: number[] = [], ix: number[] = [], l = p.line;
  l.forEach(([x, z], i) => {
    const a = l[Math.max(0, i - 1)]!, b = l[Math.min(l.length - 1, i + 1)]!, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / d, nz = (b[0] - a[0]) / d;
    for (const s of [-HALF_WIDTH, HALF_WIDTH]) { const px = x + nx * s, pz = z + nz * s; v.push(px - p.x, terrainHeight(px, pz) + 0.7, pz - p.z); n.push(0, 1, 0); }
    if (i) { const k = i * 2; ix.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setIndex(ix);
  return g;
}
