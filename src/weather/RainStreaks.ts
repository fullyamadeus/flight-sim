/** Falling rain: streaks in a box that goes with the camera, one draw call. Each lies along the way the drop takes past the camera. */
import * as THREE from 'three';
import { Random } from '../core/random';

/** Side of the box, m, and the time a streak stands for, s (about what the eye blurs). ESTIMATED. */
const BOX = 26, BLUR = 0.02;
const wrap = (v: number): number => ((v % BOX) + BOX) % BOX;

/** Light that reaches the drops besides the sky. */
export interface RainLight { beamAt: THREE.Vector3; beamDir: THREE.Vector3; beam: number; beamAngle: number; flood: number }

export class RainStreaks {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly off = new THREE.Vector3();

  constructor(count: number) {
    const g = new THREE.InstancedBufferGeometry(), r = new Random(3), seed = new Float32Array(count * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = r.next();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = count;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: {
        uOff: { value: this.off }, uVel: { value: new THREE.Vector3(0, -8, 0) }, uAmount: { value: 0 }, uPx: { value: 0.0015 }, uNear: { value: 1 }, uSky: { value: new THREE.Color() },
        uBeamAt: { value: new THREE.Vector3() }, uBeamDir: { value: new THREE.Vector3(0, 0, -1) }, uBeam: { value: new THREE.Vector3() }, uLamp: { value: new THREE.Color() },
      },
      vertexShader: `attribute vec4 seed;uniform vec3 uOff,uVel,uSky,uBeamAt,uBeamDir,uBeam,uLamp;uniform float uAmount,uPx,uNear;varying vec4 vC;varying vec2 vU;
        void main(){vec3 p=mod(seed.xyz*${BOX}.+uOff,${BOX}.)-${BOX / 2}.;float d=length(p),v=length(uVel);
        float a=step(seed.w,uAmount)*smoothstep(uNear,uNear*2.,d)*(1.-smoothstep(${BOX * 0.36},${BOX / 2}.,d));
        if(a<=0.){gl_Position=vec4(2.,2.,2.,1.);vC=vec4(0.);vU=vec2(0.);return;}
        vec3 dir=uVel/max(v,.01);float len=clamp(v*${BLUR},.12,1.7)*(.7+.6*fract(seed.w*7.3));
        vec3 side=normalize(cross(dir,p)+vec3(1e-5));float w=.0011+.0007*fract(seed.w*13.),least=d*uPx*.55,wide=max(w,least);
        vec3 q=p-dir*len*(position.y-.5)+side*wide*position.x;
        vec3 b=p+cameraPosition-uBeamAt;float bd=length(b),c=dot(b/max(bd,.01),uBeamDir);
        vec3 light=uSky+vec3(1.,.95,.85)*uBeam.x*smoothstep(uBeam.y,uBeam.z,c)/(4.+bd)+uLamp;
        vC=vec4(light,a*min(1.,1.6*w/wide+.18)*(1.-.5*smoothstep(30.,120.,v)));vU=vec2(position.x,position.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(q+cameraPosition,1.);}`,
      fragmentShader: `varying vec4 vC;varying vec2 vU;void main(){float e=vU.y*(1.-vU.y)*4.;gl_FragColor=vec4(vC.rgb,vC.a*(1.-vU.x*vU.x*.7)*e*.7);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    }));
    this.mesh.name = 'rain'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 6;
  }

  /** `amount` 0 .. 1; `past`: velocity of the drops relative to the camera, m/s; `near`: no drops closer than this, m. */
  update(dt: number, amount: number, past: THREE.Vector3, near: number, sky: THREE.Color, l: RainLight, camera: THREE.PerspectiveCamera, pictureHeight: number): void {
    this.mesh.visible = amount > 0.004; if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms, o = this.off;
    o.set(wrap(o.x + past.x * dt), wrap(o.y + past.y * dt), wrap(o.z + past.z * dt));
    u['uVel']!.value.copy(past); u['uAmount']!.value = amount; u['uNear']!.value = near;
    u['uPx']!.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / pictureHeight;
    u['uSky']!.value.copy(sky).multiplyScalar(1.45);
    u['uBeamAt']!.value.copy(l.beamAt); u['uBeamDir']!.value.copy(l.beamDir); u['uBeam']!.value.set(l.beam * 0.011, Math.cos(l.beamAngle * 1.1), Math.cos(l.beamAngle * 0.4));
    u['uLamp']!.value.setRGB(1, 0.84, 0.62).multiplyScalar(0.2 * l.flood);
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
