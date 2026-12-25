import { BoxGeometry, BufferGeometry, CylinderGeometry, ConeGeometry, Mesh, MeshLambertMaterial, Shape, ExtrudeGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { srgb } from '../world/color';

/**
 * Low-poly stand-in for the MiG-29A, one draw call, used only to load the
 * scene with a representative object. Body frame: nose toward -z, y up, x right.
 *
 * Dimensions are ESTIMATED (approx. 17.3 m length, 11.4 m span, 4.7 m height,
 * from memory of commonly published figures; to be replaced by cited values
 * and a proper model in M2/M6).
 */
export function createPlaceholderAirframe(): Mesh {
  const parts: BufferGeometry[] = [];

  // Forward fuselage and nose cone.
  const fwd = new CylinderGeometry(0.75, 0.55, 6, 10);
  fwd.rotateX(Math.PI / 2);
  fwd.translate(0, 0.3, -4.5);
  parts.push(fwd);
  const nose = new ConeGeometry(0.55, 3, 10);
  nose.rotateX(-Math.PI / 2);
  nose.translate(0, 0.3, -9);
  parts.push(nose);
  // Canopy.
  const canopy = new CylinderGeometry(0.4, 0.4, 2.2, 8, 1, false, 0, Math.PI);
  canopy.rotateX(Math.PI / 2);
  canopy.rotateZ(Math.PI / 2);
  canopy.rotateY(Math.PI / 2);
  canopy.translate(0, 0.95, -5.6);
  parts.push(canopy);
  // Centre body (lifting fuselage) between the engines.
  const body = new BoxGeometry(3.2, 0.7, 9);
  body.translate(0, 0.1, 2.3);
  parts.push(body);
  // Engine nacelles.
  for (const x of [-1.05, 1.05]) {
    const nac = new CylinderGeometry(0.62, 0.55, 9.5, 10);
    nac.rotateX(Math.PI / 2);
    nac.translate(x, -0.35, 3.3);
    parts.push(nac);
  }
  // Wing: swept trapezoid planform, extruded thin.
  const wing = new Shape();
  wing.moveTo(1.5, -1.5);
  wing.lineTo(5.7, 3.4);
  wing.lineTo(5.7, 4.6);
  wing.lineTo(1.5, 5.5);
  wing.lineTo(1.5, -1.5);
  for (const side of [1, -1]) {
    const g = new ExtrudeGeometry(wing, { depth: 0.12, bevelEnabled: false });
    g.rotateX(Math.PI / 2); // shape x/y -> x/z
    g.scale(side, 1, 1);
    g.translate(0, 0.15, 0);
    parts.push(g.toNonIndexed());
  }
  // Twin canted fins.
  const fin = new Shape();
  fin.moveTo(0, 0);
  fin.lineTo(1.5, 3.0);
  fin.lineTo(2.6, 3.0);
  fin.lineTo(3.4, 0);
  fin.lineTo(0, 0);
  for (const side of [1, -1]) {
    const g = new ExtrudeGeometry(fin, { depth: 0.1, bevelEnabled: false });
    g.rotateY(-Math.PI / 2);
    g.rotateZ(side * 0.14);
    g.translate(side * 1.6, 0.4, 4.0);
    parts.push(g.toNonIndexed());
  }
  // Stabilators.
  const stab = new BoxGeometry(2.6, 0.08, 2.0);
  for (const side of [1, -1]) {
    const g = stab.clone();
    g.translate(side * 3.0, -0.1, 7.2);
    parts.push(g);
  }

  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  merged.computeVertexNormals();
  const mesh = new Mesh(merged, new MeshLambertMaterial({ color: srgb(0x8e9a9e) }));
  mesh.name = 'airframe';
  return mesh;
}
