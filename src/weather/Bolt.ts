/** The visible bolt: a few ready-made shapes of zigzag ribbons that turn to the camera; one is stretched from cloud to ground. */
import * as THREE from 'three';
import { Random } from '../core/random';

const SHAPES = 5;
export class Bolt {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly ranges: [number, number][] = [];

  constructor(branches: number) {
    const p: number[] = [], next: number[] = [], kind: number[] = [], ix: number[] = [], r = new Random(21);
    /** Points of a path: x, y (1 = cloud, 0 = ground), z, as parts of the height. */
    const path = (x: number, y: number, z: number, to: number, steps: number, lean: number, wild: number): [number, number, number][] => {
      const out: [number, number, number][] = [[x, y, z]], dy = (y - to) / steps, a = r.between(0, 6.28);
      for (let i = 0; i < steps; i++) { x += lean * Math.cos(a) * dy + wild * r.normal() * dy; z += lean * Math.sin(a) * dy + wild * r.normal() * dy; y -= dy * r.between(0.7, 1.3); out.push([x, i === steps - 1 ? to : Math.max(to, y), z]); y = out[out.length - 1]![1]; }
      return out;
    };
    const ribbon = (l: [number, number, number][], width: number, light: number): void => {
      l.forEach((q, i) => {
        const n = l[Math.min(l.length - 1, i + 1)]!, b = l[Math.max(0, i - 1)]!, d = [n[0] - b[0], n[1] - b[1], n[2] - b[2]], fade = 1 - 0.6 * (i / l.length) * (light < 1 ? 1 : 0), k = p.length / 3;
        for (const s of [-1, 1]) { p.push(...q); next.push(...(d as [number, number, number])); kind.push(s, width * fade, light * fade); }
        if (i) ix.push(k - 2, k - 1, k, k - 1, k + 1, k);
      });
    };
    for (let s = 0; s < SHAPES; s++) {
      const from = ix.length, main = path(0, 1.25, 0, 0, 26, r.between(0, 0.35), 0.42);
      ribbon(main, 1, 1);
      for (let b = 0; b < branches; b++) { const i = Math.floor(r.between(3, 20)), q = main[i]!; ribbon(path(...q, Math.max(0.03, q[1] - r.between(0.15, 0.45)), 7, r.between(0.5, 1.3), 0.5), 0.5, 0.4); }
      this.ranges.push([from, ix.length - from]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('along', new THREE.Float32BufferAttribute(next, 3)); g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 3)); g.setIndex(ix);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uSize: { value: 500 }, uLevel: { value: 0 }, uDensity: { value: 0 }, uPx: { value: 0.0015 } },
      // Lies on the far end of what the camera draws rather than being cut off there.
      vertexShader: `attribute vec3 along,kind;uniform float uSize,uLevel,uDensity,uPx;varying vec2 vL;
        void main(){vec3 c=(modelMatrix*vec4(position*uSize,1.)).xyz,to=c-cameraPosition;float d=length(to);
        vec3 s=normalize(cross(along,to)+vec3(1e-4));c+=s*kind.x*kind.y*max(3.2,d*uPx*3.);
        float h=d*uDensity*.55;vL=vec2(kind.x,uLevel*kind.z*exp(-h*h)*(1.-smoothstep(.95,1.2,position.y)));
        gl_Position=projectionMatrix*viewMatrix*vec4(c,1.);gl_Position.z=min(gl_Position.z,gl_Position.w*.99999);}`,
      fragmentShader: `varying vec2 vL;void main(){float x=abs(vL.x),k=(1.-smoothstep(.08,.35,x))*2.4+pow(1.-x,2.)*.5;gl_FragColor=vec4(vec3(.78,.84,1.)*k*vL.y,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    }));
    this.mesh.name = 'bolt'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5;
  }

  /** `at`: its foot in the scene; `height`: of the cloud base above it, m; `shape` 0 .. 1; `level`: brightness 0 .. 1. */
  update(at: THREE.Vector3, height: number, shape: number, level: number, density: number, px: number): void {
    this.mesh.visible = level > 0.02; if (!this.mesh.visible) return;
    const [a, n] = this.ranges[Math.min(SHAPES - 1, Math.floor(shape * SHAPES))]!, u = this.mesh.material.uniforms;
    this.mesh.geometry.setDrawRange(a, n); this.mesh.position.copy(at); this.mesh.rotation.y = shape * 97;
    u['uSize']!.value = height; u['uLevel']!.value = level ** 0.6; u['uDensity']!.value = density; u['uPx']!.value = px;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
