import { BackSide, BufferAttribute, Color, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import { srgb } from './color';

/**
 * Vertex-coloured sky dome that follows the camera. One draw call, no texture.
 * Colours are a hazy mid-latitude day; the horizon matches the fog colour so
 * distant terrain dissolves into it.
 */
export const HORIZON = srgb(0xb9c4cc);
const ZENITH = srgb(0x5d7fa3);
const GROUND = srgb(0x8e958f);

export function createSky(radius: number): Mesh {
  const geo = new SphereGeometry(radius, 24, 12);
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / radius; // -1..1
    if (y >= 0) c.copy(HORIZON).lerp(ZENITH, Math.pow(y, 0.55));
    else c.copy(HORIZON).lerp(GROUND, Math.min(1, -y * 4));
    c.toArray(col, i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(col, 3));
  const mat = new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false });
  const sky = new Mesh(geo, mat);
  sky.name = 'sky';
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  return sky;
}
