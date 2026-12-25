import { BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshLambertMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createPlaceholderAirframe } from '../aircraft/PlaceholderAirframe';
import type { AircraftData } from '../data/aircraft';
import { srgb } from '../world/color';

/**
 * Exterior model: placeholder airframe (1 draw call), landing gear (1) and
 * brake chute (1, hidden when stowed). Origin at the CG, nose toward −z.
 */
export class AircraftModel {
  readonly group = new Group();
  private readonly gear: Mesh;
  private readonly chute: Mesh;
  private readonly gearTop: number;

  constructor(data: AircraftData) {
    this.group.name = 'aircraft';
    this.group.add(createPlaceholderAirframe());

    // Gear legs and wheels from the data's contact points, at full extension.
    const parts: BufferGeometry[] = [];
    this.gearTop = -0.4; // underside of the placeholder fuselage
    for (const [p, wheelR, wheelW] of [
      [data.gear.nose, 0.30, 0.2],
      [data.gear.left, 0.40, 0.3],
      [data.gear.right, 0.40, 0.3],
    ] as const) {
      const legLen = this.gearTop - (p[1] + wheelR);
      const leg = new CylinderGeometry(0.07, 0.07, legLen, 6);
      leg.translate(p[0], p[1] + wheelR + legLen / 2, p[2]);
      const wheel = new CylinderGeometry(wheelR, wheelR, wheelW, 10);
      wheel.rotateZ(Math.PI / 2);
      wheel.translate(p[0], p[1] + wheelR, p[2]);
      parts.push(leg.toNonIndexed(), wheel.toNonIndexed());
    }
    const gearGeo = mergeGeometries(parts);
    gearGeo.computeVertexNormals();
    this.gear = new Mesh(gearGeo, new MeshLambertMaterial({ color: srgb(0x4b4f50) }));
    this.gear.name = 'gear';
    this.group.add(this.gear);

    // Chute: open cone behind the tail on a riser.
    const canopy = new ConeGeometry(2.6, 2.4, 12, 1, true);
    canopy.rotateX(-Math.PI / 2);
    canopy.translate(0, 0.4, 24);
    const riser = new BoxGeometry(0.04, 0.04, 14);
    riser.translate(0, 0.2, 15);
    const chuteGeo = mergeGeometries([canopy.toNonIndexed(), riser.toNonIndexed()]);
    chuteGeo.computeVertexNormals();
    this.chute = new Mesh(chuteGeo, new MeshLambertMaterial({ color: srgb(0x8a7f6a), side: 2 }));
    this.chute.name = 'chute';
    this.chute.visible = false;
    this.group.add(this.chute);
  }

  /** gear 0..1 extension, compression per strut ignored in M2; chute 0..1 inflation. */
  update(gear: number, chute: number): void {
    this.gear.visible = gear > 0.02;
    // Retraction shown as the legs folding up into the fuselage.
    this.gear.scale.y = 0.15 + 0.85 * gear;
    this.gear.position.y = this.gearTop * (1 - this.gear.scale.y);
    this.chute.visible = chute > 0.02;
    this.chute.scale.setScalar(Math.max(0.2, chute));
  }
}
