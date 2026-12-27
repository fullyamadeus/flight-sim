/**
 * Lamps and lit windows mirrored in wet concrete: for each a strip on the ground, drawn out towards the camera as rough
 * water does. The strip lies where the ray from the camera to the mirrored lamp meets the ground. One draw call.
 */
import * as THREE from 'three';
import type { Lamp } from '../Lamps';
import { PIERCE } from '../Lamps';

export const wetUniform = { uWet: { value: 0 } };
/** Noise that makes the puddles; the weather brings it. */
export const wetPuddle = { value: null as THREE.Texture | null };

export class WetLamps {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

  /** `flood`: the picture of the field light, whose alpha says where the ground is paved, and its place. */
  constructor(lamps: readonly Lamp[], flood: THREE.Texture, box: THREE.Vector4) {
    const n = lamps.length, at = new Float32Array(n * 4), col = new Float32Array(n * 4), ax = new Float32Array(n * 3);
    lamps.forEach((l, i) => { at.set([...l.at, l.size], i * 4); col.set([l.color.r, l.color.g, l.color.b, l.strength], i * 4); ax.set(l.axis ? [l.axis[0], l.axis[1], 1] : [0, 0, 0], i * 3); });
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 0.33, 0, -1, 0.33, 0, 1, 0.66, 0, -1, 0.66, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5, 5, 4, 6, 5, 6, 7]);
    g.setAttribute('iAt', new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute('iCol', new THREE.InstancedBufferAttribute(col, 4)); g.setAttribute('iAxis', new THREE.InstancedBufferAttribute(ax, 3));
    g.instanceCount = n;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      uniforms: { ...wetUniform, uPierce: PIERCE, uLevel: { value: 0 }, uHaze: { value: 0 }, uCam: { value: new THREE.Vector3() }, tFlood: { value: flood }, tPuddle: wetPuddle, uBox: { value: box } },
      vertexShader: `attribute vec4 iAt,iCol;attribute vec3 iAxis;uniform vec3 uCam;uniform vec4 uBox;uniform float uHaze,uPierce;varying vec3 vC;varying vec2 vU,vF,vG;
        void main(){vec2 to=uCam.xz-iAt.xz;float d=length(to),H=max(uCam.y,.3),y=max(iAt.y,.35);vec2 dir=to/max(d,.1);
        // mirrored heights from a little of the lamp's own to well below it: the smear of a rough surface
        float m=y*mix(.45,1.9+min(1.6,3./y),position.y),s=d*m/(H+m);
        vec2 p=iAt.xz+dir*s+vec2(-dir.y,dir.x)*position.x*(min(.16*iAt.w,.45)+.0032*(d-s)+.05);
        float graze=pow(1.-(H+y)/length(vec2(d,H+y)),5.),h=d*uHaze*uPierce,ahead=iAxis.z>.5?smoothstep(-.05,.3,dot(iAxis.xy,dir)):1.;
        vC=iCol.rgb*iCol.a*(.004+.55*graze)*smoothstep(6.,55.,d-s)*exp(-h*h*.6)*ahead*pow(min(1.,420./max(d,1.)),1.2);vU=position.xy;vG=p;vF=(p-uBox.xy)*uBox.zw;
        gl_Position=d>2600.||H>400.?vec4(2.,2.,2.,1.):projectionMatrix*modelViewMatrix*vec4(p.x,.03,p.y,1.);}`,
      fragmentShader: `uniform sampler2D tFlood,tPuddle;uniform float uWet,uLevel;varying vec3 vC;varying vec2 vU,vF,vG;
        void main(){float k=(1.-vU.x*vU.x);k*=k;k*=smoothstep(0.,.25,vU.y)*(1.-vU.y)*(1.-vU.y)*2.2;k*=.25+1.1*smoothstep(.40,.66,texture2D(tPuddle,vG/83.).a*.6+texture2D(tPuddle,vG/19.).a*.4);gl_FragColor=vec4(vC*k*uWet*uLevel*texture2D(tFlood,vF).a,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    }));
    this.mesh.name = 'wetLamps'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 1;
  }
  update(camera: THREE.Vector3, haze: number, level: number): void {
    this.mesh.visible = wetUniform.uWet.value > 0 && level > 0; if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms; u['uCam']!.value.copy(camera); u['uHaze']!.value = haze; u['uLevel']!.value = level;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
