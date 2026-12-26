/** One material for all land and sea. The land-cover grid decides what each spot is; the textures give it detail. */
import * as THREE from 'three';
import type { TerrainQuality } from '../Graphics';
import { GLOW, type Atmosphere } from './Atmosphere';
import { MAP_HALF, MAP_SIZE, WORLD_HALF, WORLD_SIZE } from './heightfield';

/** Land cover, 4 bytes per point: distance to the shore (128 = shore, more = land), forest, built-up area, grassland. */
export interface CoverGrid { data: Uint8Array<ArrayBuffer>; size: number }
/** Metres per step of the shore distance, detailed map and surround. */
export const SHORE_STEP = 2.5;
export const SHORE_STEP_OUTER = 20;
/** All tile sizes below divide this, so texture coordinates stay small and exact far from the map centre. */
export const TILE_PERIOD = 73_728;

export interface TerrainTextures { fields: THREE.Texture; forest: THREE.Texture; town: THREE.Texture; noise: THREE.Texture; grass: THREE.Texture }

export class TerrainMaterial extends THREE.MeshLambertMaterial {
  readonly own = { uTime: { value: 0 }, uOrigin: { value: new THREE.Vector2() }, uTileOrigin: { value: new THREE.Vector2() } };
  private readonly grids: THREE.DataTexture[];

  constructor(cover: CoverGrid, outer: CoverGrid, t: TerrainTextures, air: Atmosphere, q: TerrainQuality) {
    super();
    const grid = (g: CoverGrid): THREE.DataTexture => {
      const d = new THREE.DataTexture(g.data, g.size, g.size, THREE.RGBAFormat);
      d.minFilter = THREE.LinearMipmapLinearFilter; d.magFilter = THREE.LinearFilter; d.generateMipmaps = true; d.anisotropy = q.anisotropy; d.needsUpdate = true;
      return d;
    };
    this.grids = [grid(cover), grid(outer)];
    const u = { ...air.uniforms, ...this.own, tCover: { value: this.grids[0] }, tOuter: { value: this.grids[1] }, tFields: { value: t.fields }, tForest: { value: t.forest }, tTown: { value: t.town }, tNoise: { value: t.noise }, tGrass: { value: t.grass } };
    this.defines = { ...(this.defines ?? {}), ...(q.waves ? { WAVES: 1 } : {}), ...(q.glitter ? { GLITTER: 1 } : q.lowSunGlint ? { GLINT: 1 } : {}) };
    this.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uOrigin,uTileOrigin;varying vec3 vW;varying vec2 vT;varying vec3 vN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 wp=modelMatrix*vec4(position,1.);vW=vec3(wp.x+uOrigin.x,position.y,wp.z+uOrigin.y);vT=wp.xz+uTileOrigin;vN=normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD).replace('#include <map_fragment>', LAND).replace('#include <opaque_fragment>', SEA + '\n#include <opaque_fragment>');
    };
    this.customProgramCacheKey = () => `terrain${q.waves}${q.glitter}${q.lowSunGlint}`;
  }
  /** Once per frame: the floating origin and the time in seconds. */
  update(ox: number, oz: number, time: number): void {
    const m = (v: number): number => ((v % TILE_PERIOD) + TILE_PERIOD) % TILE_PERIOD;
    this.own.uOrigin.value.set(ox, oz); this.own.uTileOrigin.value.set(m(ox), m(oz)); this.own.uTime.value = time % 3600;
  }
  override dispose(): void { for (const g of this.grids) g.dispose(); super.dispose(); }
}

const f = (n: number): string => n.toFixed(1);
const HEAD = `
uniform sampler2D tCover,tOuter,tFields,tForest,tTown,tNoise,tGrass;
uniform vec3 uSunDir,uHorizon,uZenith,uSunColor,uGlow;uniform vec2 uGlowDir;uniform float uTime,uSeaBody,uGlint;
varying vec3 vW;varying vec2 vT;varying vec3 vN;
float gShore,gDist;
${GLOW}`;
const LAND = `
gDist=length(vViewPosition);
vec4 cv=texture2D(tCover,(vW.xz+${f(MAP_HALF)})/${f(MAP_SIZE)});
vec4 co=texture2D(tOuter,(vW.xz+${f(WORLD_HALF)})/${f(WORLD_SIZE)});
float inside=clamp((${f(MAP_HALF)}-max(abs(vW.x),abs(vW.z)))/3000.,0.,1.);
gShore=mix((co.r*255.-128.)*${f(SHORE_STEP_OUTER)},(cv.r*255.-128.)*${f(SHORE_STEP)},inside);
cv=mix(co,cv,inside);
float big=texture2D(tNoise,vT/36864.).b,mid=texture2D(tNoise,vT/1024.).b,fine=texture2D(tNoise,vT/128.).b;
gShore+=(mid-.5)*22.+(fine-.5)*8.;
// two copies of the field pattern, so that its repetition does not show from high up
vec3 fields=mix(texture2D(tFields,vT/8192.).rgb,texture2D(tFields,vT.yx/8192.+vec2(.37,.61)).rgb,smoothstep(.47,.53,big));
vec3 grass=texture2D(tGrass,vT/9.).rgb;
float gl=dot(grass,vec3(1.));
vec3 ground=mix(fields,grass,smoothstep(.25,.85,cv.a+(mid-.5)*.5));
ground*=mix(1.,gl/.25,.45*exp(-gDist/500.))*(.86+.28*mid)*(.88+.24*big);
float fo=smoothstep(.30,.56,cv.g+(mid-.5)*.42+(fine-.5)*.18);
vec3 tree=texture2D(tForest,vT/256.).rgb*(.80+.40*big);
ground=mix(ground,tree,fo);
float to=smoothstep(.10,.38,cv.b+(mid-.5)*.12);
ground=mix(ground,texture2D(tTown,vT/256.).rgb,to*.92);
float seaside=1.-smoothstep(2.,5.,vW.y),steep=smoothstep(.035,.09,1.-vN.y);
ground=mix(ground,vec3(.40,.36,.26)*(.8+.4*fine),seaside*(1.-steep)*(1.-smoothstep(10.,38.,gShore))*.9*(1.-to*.5));
// chalk cliffs on Rügen and Møn, granite on Bornholm
vec3 rock=vW.x>70000.?vec3(.27,.25,.23):vec3(.66,.65,.60);
ground=mix(ground,rock*(.75+.5*fine),steep*(1.-smoothstep(150.,330.,gShore)));
diffuseColor.rgb=ground;`;
const SEA = `
float edge=max(3.,fwidth(gShore)*.8),water=1.-smoothstep(-edge,edge,gShore);
if(water>0.){
vec3 toCam=normalize((vec4(vViewPosition,0.)*viewMatrix).xyz);
float calm=exp(-gDist/6000.),shelter=smoothstep(0.,250.,-gShore)*.7+.3;
vec2 s1=texture2D(tNoise,vT/64.+uTime*vec2(.012,.007)).rg-.5;
#ifdef WAVES
vec2 s2=texture2D(tNoise,vT/288.+uTime*vec2(-.004,.0055)).rg-.5;vec2 sl=(s1*.8+s2*.7)*shelter;
#else
vec2 sl=s1*.9*shelter;
#endif
vec3 n=normalize(vec3(sl.x*.35*calm,1.,sl.y*.35*calm));
float nv=max(dot(n,toCam),0.);
float fr=.02+.60*pow(1.-nv,4.);
vec3 r=reflect(-toCam,n);
vec3 sky=mix(uHorizon,uZenith,1.-exp(-3.2*max(r.y,.02)));
#if defined(GLITTER)||defined(GLINT)
sky+=uGlow*glow(r,uGlowDir);
#endif
// By day the far shore has white dashes, where the depth of water is asked for on land. Day may not change; at other times it is put right.
vec3 body=mix(vec3(.022,.045,.052),vec3(.075,.095,.070),exp((uGlint>.5?min(gShore,0.):gShore)/90.))*(.85+.30*big);
vec3 sea=mix(body*(.35+.9*max(uSunDir.y,0.))*uSeaBody,sky,fr);
sea*=1.+(s1.x+s1.y)*.10*calm;
vec3 hv=normalize(uSunDir+toCam);
#if defined(GLITTER)||defined(GLINT)
vec3 ng=normalize(vec3(sl.x*.5,1.,sl.y*.5));
vec3 glitter=uSunColor*(.9*pow(max(dot(ng,hv),0.),260.)*calm+.10*pow(max(hv.y,0.),45.));
#endif
#ifdef GLITTER
sea+=glitter;
#else
vec3 broad=uSunColor*.07*pow(max(hv.y,0.),45.);
#ifdef GLINT
if(uGlint>.5)sea+=glitter;else sea+=broad;
#else
sea+=broad*(1.-uGlint);
#endif
#endif
outgoingLight=mix(outgoingLight,sea,water);
}`;
