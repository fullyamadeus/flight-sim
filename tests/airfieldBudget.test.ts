/** What the airfield costs on each preset, counted from the model file. */
import { describe, expect, it } from 'vitest';
import { Box3, Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3 } from 'three';
import glb from '../data/airfields/damgarten/airfield.glb?inline';
import trees from '../data/airfields/damgarten/trees.json';
import { AIRFIELD } from '../src/data/airfield';
import { preset, PRESET_NAMES } from '../src/Graphics';

interface Part {
  tris: number;
  sphere: Sphere;
}

async function parts(): Promise<Map<string, Part>> {
  const file = await (await fetch(glb)).arrayBuffer();
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, new DataView(file).getUint32(12, true))));
  return new Map(
    json.meshes.map((m: { name: string; primitives: [{ indices: number; attributes: { POSITION: number } }] }) => {
      const p = m.primitives[0];
      const { min, max } = json.accessors[p.attributes.POSITION];
      const sphere = new Box3(new Vector3(...(min as [number, number, number])), new Vector3(...(max as [number, number, number]))).getBoundingSphere(new Sphere());
      return [m.name, { tris: json.accessors[p.indices].count / 3, sphere }];
    }),
  );
}

type Lod = keyof ReturnType<typeof preset>['airfield']['lod_m'];
const kind = (model: string): Lod => (model.startsWith('crew') ? 'crew' : model === 'mig' ? 'aircraft' : /^(ural|uaz)/.test(model) ? 'vehicle' : 'prop');

describe('airfield budget', () => {
  it('Low stays within its triangles and draw calls from the stand, the taxi route, the runway and low over the field', async () => {
    const mesh = await parts();
    const q = preset('low').airfield;
    const { budget } = preset('low');
    // Big parts are left out when they are outside the view, as three does it; the small ones never are.
    const big = [...mesh].filter(([n]) => n.startsWith('ground_') || n.startsWith('static_')).map(([, m]) => m);
    const cells = new Map<string, Box3>();
    const count = new Map<string, number>();
    for (const [x, z, s] of (trees as number[][]).slice(0, q.trees)) {
      const k = `${Math.floor((x + 2300) / 1250)} ${z > 0}`;
      if (!cells.has(k)) cells.set(k, new Box3());
      cells.get(k)!.expandByPoint(new Vector3(x - 7 * s, 0, z - 7 * s)).expandByPoint(new Vector3(x + 7 * s, 17 * s, z + 7 * s));
      count.set(k, (count.get(k) ?? 0) + 4); // two crossed cards
    }
    for (const [k, b] of cells) big.push({ tris: count.get(k)!, sphere: b.getBoundingSphere(new Sphere()) });
    const { stand, runway07 } = AIRFIELD.starts;
    const ground = [[stand.x, stand.z], [runway07.x, runway07.z], ...AIRFIELD.taxiRoute07].map(([x, z]) => [x, 3, z]);
    const low = [-1200, -800, -400, 0, 400, 800].flatMap((a) => [30, 100].map((h) => [a * 0.947, h, -a * 0.32]));
    let worst = [0, 0];
    for (const [x, y, z] of [...ground, ...low]) {
      let small = 28 * 5 * 2 + 2 * mesh.get('chock_l0')!.tris + mesh.get('ladder_l0')!.tris; // cable, chocks, ladder
      const names = new Set(['cable', 'chock', 'ladder']);
      for (const o of AIRFIELD.objects) {
        if (o.group === 'chocksOut') continue; // the same man as in chocksIn, standing clear
        const d = Math.hypot(o.x - x, y, o.z - z);
        const name = `${o.model}_l${q.lod_m[kind(o.model)].findIndex((v) => d < v)}`;
        if (!mesh.has(name)) continue;
        small += mesh.get(name)!.tris;
        names.add(name);
      }
      for (let heading = 0; heading < 360; heading += 10) {
        const cam = new PerspectiveCamera(58, 16 / 9, 1, 90_000);
        cam.position.set(x, y, z);
        cam.rotation.set(0, (-heading * Math.PI) / 180, 0);
        cam.updateMatrixWorld();
        const f = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
        const seen = big.filter((b) => f.intersectsSphere(b.sphere));
        worst = [Math.max(worst[0], small + seen.reduce((n, b) => n + b.tris, 0)), Math.max(worst[1], names.size + seen.length)];
      }
    }
    expect(worst[0]).toBeGreaterThan(20_000); // it does count something
    expect(worst[0]).toBeLessThan(budget.airfieldTriangles);
    expect(worst[1]).toBeLessThanOrEqual(budget.airfieldDrawCalls);
  });

  it('has a model for every level of detail that a preset asks for', async () => {
    const mesh = await parts();
    for (const n of PRESET_NAMES)
      for (const o of AIRFIELD.objects) preset(n).airfield.lod_m[kind(o.model)].forEach((d, l) => d > 0 && expect(mesh.has(`${o.model}_l${l}`), `${n}: ${o.model} ${l}`).toBe(true));
  });
});
