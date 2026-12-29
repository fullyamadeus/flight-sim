import { BufferAttribute, BufferGeometry, CanvasTexture, Mesh, MeshBasicMaterial, SRGBColorSpace } from 'three';
import type { ScreenQuality } from '../../Graphics';
import type { RadarPicture } from '../../weapons/WeaponSystem';
import { SCREEN_BOX, drawRadarPicture } from '../radarPicture';

/** Corners of the glass of the repeater screen, just in front of the model's own dark face: top left, top right, bottom right, bottom left. */
export const SCREEN_QUAD = [[0.163, 0.8785, -3.9264], [0.273, 0.8785, -3.9264], [0.273, 0.7976, -3.9121], [0.163, 0.7976, -3.9121]] as const;

/** The repeater screen (ИПВ) at the right of the HUD: the radar picture of the HUD once more. One draw call, only while it shows something. */
export class RadarScreen {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly canvas = document.createElement('canvas');
  private readonly texture = new CanvasTexture(this.canvas);
  private next = 0;

  constructor(private readonly quality: ScreenQuality) {
    this.canvas.width = quality.width;
    this.canvas.height = Math.round(quality.width * 0.75);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = this.texture.magFilter;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(SCREEN_QUAD.flat()), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), 2));
    g.setIndex([0, 3, 2, 0, 2, 1]);
    this.mesh = new Mesh(g, new MeshBasicMaterial({ map: this.texture }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** `level`: strength of the picture, 1 by day. `now`: s; the picture is drawn anew only a few times a second. */
  update(p: RadarPicture | null, level: number, now: number): void {
    this.mesh.visible = p !== null;
    if (!p) { this.next = 0; return; }
    this.mesh.material.color.setScalar(level);
    if (now < this.next && this.next - now < 1) return;
    this.next = now + 1 / this.quality.rate_hz;
    const g = this.canvas.getContext('2d')!, { width, height } = this.canvas, k = (width * 0.86) / SCREEN_BOX.w;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#04100a';
    g.fillRect(0, 0, width, height);
    g.setTransform(k, 0, 0, k, width * 0.07, (height - SCREEN_BOX.h * k) / 2);
    drawRadarPicture(g, p, SCREEN_BOX, '#7dff9a', '#3a9a55');
    this.texture.needsUpdate = true;
  }
}
