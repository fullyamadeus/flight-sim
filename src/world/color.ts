import { Color, SRGBColorSpace } from 'three';

/** sRGB hex (as picked by eye) to a linear-space Color for vertex colours. */
export function srgb(hex: number): Color {
  const c = new Color();
  c.setHex(hex, SRGBColorSpace);
  return c;
}
