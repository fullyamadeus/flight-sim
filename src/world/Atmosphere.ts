/**
 * Sky, sun or moon, stars and haze. One place decides their colours; terrain, sea and sky read
 * the same uniforms. `set` changes the time of day: uniforms only, so nothing is compiled or built.
 */
import * as THREE from 'three';
import type { TimeLook } from '../data/timeOfDay';

/** Haze thins out with height: the air at this height has 1/e of the haze at sea level. ESTIMATED. */
const HAZE_HEIGHT = 1500;

/** How much of the glow is seen in direction d: most just above the horizon under the sun. */
export const GLOW = `float glow(vec3 d,vec2 az){float y=max(d.y,0.);return exp(-9.*y)*pow(max(.5+.5*dot(normalize(d.xz+1e-5),az),0.),3.);}`;

/**
 * Under a closed layer the sky is its underside: the ray of each pixel meets a flat sheet at the height of the base,
 * and the picture there gives it depth. Torn clouds have a second, darker sheet of rags below. No extra geometry.
 */
const UNDERSIDE = `
vec3 underside(vec3 d,vec3 haze){
  if(d.y<=.004)return haze;
  float t=uBase.x/d.y;
  vec2 p=uCloudAt+d.xz*t;
  float a=texture2D(tCloud,p/9300.).r,b=texture2D(tCloud,p/2100.+.37).r,c=texture2D(tCloud,p/27000.+.71).a;
  float n=.42*a+.23*b+.35*c;
  vec3 col=uCloudCol*mix(uBase.z,1.16,smoothstep(.30,.68,n));
  if(uBase.y>0.){
    float t2=max(uBase.x-70.,8.)/d.y;vec2 q=uCloudAt*1.35+d.xz*t2;
    float r=texture2D(tCloud,q/3900.+.13).a*.62+texture2D(tCloud,q/900.).r*.38;
    float rag=smoothstep(.62-.16*uBase.y,.80-.10*uBase.y,r)*uBase.y;
    col=mix(col,uCloudCol*uBase.z*.80,rag*.75*exp(-t2*t2*uBase.w*uBase.w*(1.-.55*uBase.y)*(1.-.55*uBase.y)));
  }
  col+=uFlashCol*(.22+.75*pow(max(dot(d,uFlashDir),0.),7.))*(.35+1.3*n);
  // Torn, dark shreds show farther through the haze than the ground does; without that a storm has a plain grey sky from the cockpit.
  float f=t*uBase.w*(1.-.55*uBase.y);
  // Close under the clouds and inside them there is no horizon: the light fades towards it instead of ending at an edge.
  float soft=mix(1.,smoothstep(0.,.75,d.y),clamp(1.-uBase.x/220.,0.,1.));
  return mix(haze,col,exp(-f*f)*soft);
}`;

export class Atmosphere {
  readonly fog: THREE.FogExp2;
  readonly sky: THREE.Mesh;
  readonly stars: THREE.Points;
  private exposure = 1;
  /** Shared by the terrain material. */
  readonly uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() }, uSunColor: { value: new THREE.Color() },
    /** Light over the horizon on the side of the sun; its azimuth as a unit vector (x, z). */
    uGlow: { value: new THREE.Color() }, uGlowDir: { value: new THREE.Vector2(1, 0) },
    /** Light in the water, 1 = day; glitter outside the day. */
    uSeaBody: { value: 1 }, uGlint: { value: 0 },
  };
  /** Only for the dome. `uCover`: 1 = the sky is cloud; `uBase`: its height above the camera, how torn, how dark, density of the haze. */
  readonly cloud = {
    uCover: { value: 0 }, uBase: { value: new THREE.Vector4(500, 0, 1, 1e-4) }, uCloudCol: { value: new THREE.Color() }, uCloudAt: { value: new THREE.Vector2() },
    tCloud: { value: null as THREE.Texture | null }, uFlashCol: { value: new THREE.Color(0) }, uFlashDir: { value: new THREE.Vector3(0, 1, 0) },
  };

  /** `viewDistance`: terrain ends there, so the haze is never thinner than what hides that edge. */
  constructor(private state: TimeLook, private readonly viewDistance: number, starCount: number) {
    this.fog = new THREE.FogExp2(0, 1e-5);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, ...this.cloud }, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform vec3 uSunDir,uHorizon,uZenith,uSunColor,uGlow,uCloudCol,uFlashCol,uFlashDir;uniform vec2 uGlowDir,uCloudAt;uniform vec4 uBase;uniform float uCover;uniform sampler2D tCloud;varying vec3 vDir;
        ${GLOW}${UNDERSIDE}
        void main(){vec3 d=normalize(vDir);float y=max(d.y,0.);vec3 c=mix(uHorizon,uZenith,1.-exp(-3.2*y-1.5*y*y));
        float s=max(dot(d,uSunDir),0.),up=smoothstep(0.,.10,d.y);
        c+=uSunColor*up*(.10*pow(s,8.)+.22*pow(s,90.)+3.*smoothstep(.99994,.99998,s));
        c+=uGlow*glow(d,uGlowDir);
        if(uCover>0.)c=mix(c,underside(d,uHorizon+uFlashCol*.22*pow(max(dot(d,uFlashDir),0.),5.)),uCover);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(viewDistance, 24, 12), mat);
    this.sky.name = 'sky'; this.sky.renderOrder = -1; this.sky.frustumCulled = false;
    this.stars = makeStars(starCount, viewDistance * 0.97);
    this.set(state);
  }
  set(s: TimeLook): void {
    this.state = s;
    this.uniforms.uSunDir.value.copy(s.toSun);
    this.uniforms.uHorizon.value.copy(s.horizon); this.uniforms.uZenith.value.copy(s.zenith); this.uniforms.uSunColor.value.copy(s.disc);
    this.uniforms.uGlow.value.copy(s.glow); this.uniforms.uGlowDir.value.set(s.toSun.x, s.toSun.z).normalize();
    this.uniforms.uSeaBody.value = s.sea.body; this.uniforms.uGlint.value = s.sea.glint;
    this.stars.visible = s.stars > 0; (this.stars.material as THREE.ShaderMaterial).uniforms['uLevel']!.value = s.stars;
    this.fog.color.copy(s.horizon).multiplyScalar(this.exposure);
  }
  /** Brightness of the picture: three adds the haze after the exposure of the renderer, so its colour needs it too. */
  setExposure(k: number): void {
    this.exposure = k;
    this.fog.color.copy(this.state.horizon).multiplyScalar(k);
  }
  /** Call once per frame with the camera's height above sea level and its render-space position. `weather`: visibility here and the far plane, m. */
  update(height: number, camera: THREE.Vector3, pictureHeight: number, weather?: { visibility: number; far: number }): void {
    this.sky.position.copy(camera); this.stars.position.copy(camera);
    (this.stars.material as THREE.ShaderMaterial).uniforms['uSize']!.value = pictureHeight / 720;
    this.fog.density = weather ? Math.sqrt(3) / weather.visibility : hazeDensity(height, this.state.visibility_m, this.viewDistance);
    // The dome must stay inside what the camera draws.
    const k = weather ? Math.min(1, (weather.far * 0.97) / this.viewDistance) : 1;
    this.sky.scale.setScalar(k); this.stars.scale.setScalar(k);
  }
}

/** Density for exp² fog: mean haze between the camera and the ground, at least enough to hide the end of the terrain. */
export function hazeDensity(height: number, visibility: number, viewDistance: number): number {
  const h = Math.max(1, height) / HAZE_HEIGHT;
  const thin = (1 - Math.exp(-h)) / h;
  return Math.max((Math.sqrt(3) / visibility) * thin, 1.95 / viewDistance);
}

/** Stars at random places, not the real constellations: many faint ones, few bright. One draw call. */
function makeStars(n: number, radius: number): THREE.Points {
  let seed = 7;
  const rnd = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >>> 8) / 0x800000;
  const p = new Float32Array(n * 3), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const y = rnd(), a = rnd() * 2 * Math.PI, r = Math.sqrt(1 - y * y); // even over the upper half of the sky
    p.set([Math.cos(a) * r * radius, y * radius, Math.sin(a) * r * radius], i * 3);
    b[i] = 0.1 + 0.9 * rnd() ** 6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('bright', new THREE.BufferAttribute(b, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uLevel: { value: 0 }, uSize: { value: 1 } },
    vertexShader: `attribute float bright;uniform float uLevel,uSize;varying float vB;
      void main(){float y=normalize(position).y;vB=bright*uLevel*smoothstep(.02,.4,y);gl_PointSize=uSize*(1.2+1.4*bright);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying float vB;
      void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(vec3(.80,.88,1.)*vB*(1.-smoothstep(.3,.5,r)),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
  const o = new THREE.Points(g, m);
  o.name = 'stars'; o.renderOrder = -0.5; o.frustumCulled = false;
  return o;
}
