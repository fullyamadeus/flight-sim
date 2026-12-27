/**
 * Rain on the canopy, seen from inside: the glass of the cockpit drawn a second time with drops. Parked, drops land, grow
 * and run down; with airspeed they are blown into streaks towards the back, until fast flight leaves the glass nearly clear.
 * Own shader. Low has one size of drops with drawn shading, Medium two, High also bends the picture behind each drop.
 */
import * as THREE from 'three';

/** Middle of the arc the glass follows, and its radius, m (model frame): makes a flat map of it. */
const ARC = { y: 0.52, r: 0.62 };

export interface CanopyLight { sky: THREE.Color; ground: THREE.Color; lamp: number; flash: number }

export class CanopyRain {
  readonly mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly back: THREE.FramebufferTexture | null;
  private readonly size = new THREE.Vector2();
  private wet = 0;

  constructor(glass: THREE.SkinnedMesh, quality: 1 | 2 | 3) {
    this.back = quality === 3 ? new THREE.FramebufferTexture(4, 4) : null;
    if (this.back) this.back.minFilter = this.back.magFilter = THREE.LinearFilter;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, defines: { QUALITY: quality },
      uniforms: {
        uWet: { value: 0 }, uTime: { value: 0 }, uRun: { value: 0 }, uAir: { value: 0 }, uSpeed: { value: 0 }, uSky: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
        uLamp: { value: new THREE.Color() }, tBack: { value: this.back }, uPicture: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: `#include <common>
        #include <skinning_pars_vertex>
        varying vec3 vP,vN;
        void main(){vP=position;vN=normal;
        #include <skinbase_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        gl_Position=projectionMatrix*modelViewMatrix*vec4(transformed,1.);}`,
      fragmentShader: `uniform float uWet,uTime,uRun,uAir,uSpeed;uniform vec3 uSky,uGround,uLamp;uniform vec2 uPicture;
        #if QUALITY==3
        uniform sampler2D tBack;
        #endif
        varying vec3 vP,vN;
        vec4 h4(vec2 p){vec4 q=fract(vec4(p.xyxy)*vec4(.1031,.1030,.0973,.1099));q+=dot(q,q.wzxy+33.33);return fract((q.xxyz+q.yzzw)*q.zywx);}
        // Best drop so far: xy = place inside it (1 = rim), z = how much of it covers the pixel.
        void take(inout vec3 b,vec2 n,float c){if(c>b.z)b=vec3(n,c);}
        void sit(inout vec3 b,vec2 p,float cell,float many,float px){
          p/=cell;vec2 id=floor(p),f=p-id-.5;vec4 r=h4(id),z=h4(id+91.7);
          float t=uTime*(.05+.11*r.w)+r.z*9.,k=floor(t),l=fract(t);vec4 q=h4(id+k*7.13);
          if(q.w>many)return;
          vec2 at=(q.xy-.5)*.62;float R=(.10+.17*q.z*q.z+.05*z.x)*(smoothstep(0.,.02,l)*(.72+.42*smoothstep(0.,.75,l)))*(1.-smoothstep(.93,1.,l));
          vec2 d=(f-at)*vec2(1.,.88+.2*z.y);float e=length(d);
          take(b,d/max(R,1e-3),1.-smoothstep(R-px/cell,R+px/cell*.6,e));
        }
        // a across, l along the way it runs (positive = onwards).
        void run(inout vec3 b,vec2 p,float way,float w,float len,float many,float thin,float tall,float px){
          float c=floor(p.x/w);vec4 r=h4(vec2(c,3.7));float l=p.y-way*(.45+.75*r.x)+r.y*9.;
          float i=floor(l/len);vec4 q=h4(vec2(c+17.,i));if(q.x>many)return;
          float y=l-(i+.35+.3*q.y)*len,wig=(sin(p.y*41.+r.z*20.)+.6*sin(p.y*97.+q.z*20.))*w*.10,x=p.x-(c+.5+(q.w-.5)*.45)*w-wig;
          float R=thin*(.75+.5*q.z);
          vec2 d=vec2(x,y/tall);if(y<0.)d.y*=.55;
          take(b,d/R,1.-smoothstep(R-px,R+px*.6,length(d)));
          // the wet trail it leaves, breaking into beads
          float back=-y/(len*.62);if(back>0.&&back<1.){float tw=R*(.62-.45*back),bead=.45+.55*smoothstep(-.2,.7,sin(y*(330./tall)+q.w*20.));
            take(b,vec2(x/tw,.25),(1.-smoothstep(tw*bead-px,tw*bead+px,abs(x)))*(1.-back)*.72);}
        }
        void main(){
          if(uWet<=0.)discard;
          float s=atan(vP.x,vP.y-${ARC.y})*${ARC.r};vec2 g=vec2(s,vP.z);float px=max(length(fwidth(g))*.7,1e-5);
          vec3 n=normalize(vN);if(n.y<0.)n=-n;
          // down along the glass, as a direction on the map
          vec2 down=vec2(sign(s)*sqrt(max(0.,1.-n.y*n.y))*step(.0,abs(s)),0.);float front=smoothstep(.45,.75,abs(n.z));
          float still=1.-smoothstep(.10,.32,uSpeed),blown=smoothstep(.08,.28,uSpeed),clearing=1.-.86*smoothstep(.45,1.,uSpeed);
          vec3 b=vec3(0.);
          #if QUALITY==1
          sit(b,g,.0165,uWet*(.62*still+.10)*clearing,px);
          #else
          sit(b,g,.0085,uWet*(.55*still+.10)*clearing,px);
          sit(b,g+3.1,.021,uWet*(.50*still+.04)*clearing,px);
          #endif
          if(still>.01){
            float steep=smoothstep(.12,.5,length(n.xz));
            if(front<.5)run(b,vec2(vP.z,abs(s)),uRun*(.35+.65*steep),.031,.23,uWet*.72*still*steep,.0031,1.35,px);
            else run(b,vec2(s,-vP.z),uRun*(.35+.65*steep),.031,.23,uWet*.72*still,.0031,1.35,px);
          }
          if(blown>.01){
            float tall=1.6+7.*uSpeed;
            run(b,g,uAir,.0135,.17+.25*uSpeed,uWet*.75*blown*clearing,.0021-.0008*uSpeed,tall,px);
            #if QUALITY>1
            run(b,g+5.3,uAir*1.35,.0062,.12+.3*uSpeed,uWet*.55*blown*clearing,.0011-.0003*uSpeed,tall*1.2,px);
            #endif
          }
          if(b.z<.02)discard;
          vec2 v=b.xy;float r2=min(1.,dot(v,v));
          // where up is for the eye, whatever way the map lies here
          vec2 ds=vec2(dFdx(g.x),dFdy(g.x)),dz=vec2(dFdx(g.y),dFdy(g.y));
          vec2 e=v.x*normalize(ds+1e-9)+v.y*normalize(dz+1e-9);
          float up=clamp(e.y,-1.,1.),lens=1.-.45*r2*r2;
          // a drop shows the world upside down: sky in its lower half, ground above
          vec3 c=mix(uGround,uSky*1.12,smoothstep(.55,-.65,up))*lens;
          float glint=1.-smoothstep(.10,.34,length(e-vec2(-.32,.38)));
          #if QUALITY==3
          vec2 at=gl_FragCoord.xy/uPicture;
          vec3 behind=texture2D(tBack,clamp(at-e*vec2(.030,.075)*(.4+r2),vec2(.002),vec2(.998))).rgb;
          behind=pow(behind,vec3(2.2))/max(toneMappingExposure,1e-3);
          c=mix(behind*lens*1.04,c,.22);
          #endif
          c+=uSky*glint*.55+uLamp*(glint*1.5+.10*lens+.35*smoothstep(.55,.95,r2)*max(0.,-up));
          float a=b.z*(QUALITY==3?.94:.60+.25*r2);
          gl_FragColor=vec4(c,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.SkinnedMesh(glass.geometry, m);
    this.mesh.name = 'canopyRain'; this.mesh.frustumCulled = false; this.mesh.renderOrder = glass.renderOrder + 1; this.mesh.visible = false;
    this.mesh.bind(glass.skeleton, glass.bindMatrix); this.mesh.bindMode = glass.bindMode;
    this.mesh.position.copy(glass.position); this.mesh.quaternion.copy(glass.quaternion); this.mesh.scale.copy(glass.scale);
    glass.parent!.add(this.mesh);
  }

  /** How wet the glass is, 0 .. 1. */
  get wetness(): number { return this.wet; }
  /** A new flight: the glass is as wet as the rain there makes it. */
  settle(rain: number): void { this.wet = rain; }

  /** `rain` that falls on it, 0 .. 1; `airspeed` m/s. */
  update(dt: number, rain: number, airspeed: number, l: CanopyLight): void {
    const u = this.mesh.material.uniforms, dry = 9 / (1 + airspeed / 25);
    this.wet += (rain - this.wet) * (1 - Math.exp(-dt / (rain > this.wet ? 2.2 : dry)));
    if (this.wet < 0.003) this.wet = 0;
    this.mesh.visible = this.wet > 0; if (!this.mesh.visible) return;
    u['uWet']!.value = Math.min(1, this.wet * 1.1 + 0.12 * Math.min(1, this.wet * 5));
    u['uTime']!.value = (u['uTime']!.value + dt * (0.6 + 0.8 * rain)) % 4096;
    // The way they have run, not speed times time: a change of speed must not make them jump.
    u['uRun']!.value += dt * 0.035; u['uAir']!.value += dt * Math.min(1.5, 0.012 * airspeed);
    u['uSpeed']!.value = Math.min(1, airspeed / 110);
    u['uSky']!.value.copy(l.sky); u['uGround']!.value.copy(l.ground);
    u['uLamp']!.value.setRGB(1, 0.86, 0.66).multiplyScalar(l.lamp * 0.55); u['uLamp']!.value.r += l.flash * 0.35; u['uLamp']!.value.g += l.flash * 0.38; u['uLamp']!.value.b += l.flash * 0.45;
  }

  /** High: keeps the picture drawn so far, for the drops to bend. After the world, before the cockpit. */
  grab(renderer: THREE.WebGLRenderer): void {
    if (!this.back || !this.mesh.visible) return;
    renderer.getDrawingBufferSize(this.size);
    const { image } = this.back as unknown as { image: { width: number; height: number } };
    if (image.width !== this.size.x || image.height !== this.size.y) { this.back.dispose(); image.width = this.size.x; image.height = this.size.y; this.back.needsUpdate = true; }
    this.mesh.material.uniforms['uPicture']!.value.copy(this.size);
    renderer.copyFramebufferToTexture(this.back);
  }
}
