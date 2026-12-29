import type { World } from '../render/World';
import type { AircraftModel } from '../render/AircraftModel';
import { exteriorRest } from '../sim/Exterior';
import type { PoseSnapshot, Simulation } from '../sim/Simulation';
import { outsideLights } from '../sim/lights';

const state = exteriorRest();

/** Places and poses the exterior model with its shadow; `world.place` comes first. `rails`: missiles on the pylons, see `WeaponLoad.show`. */
export function drawAircraft(world: World, model: AircraftModel, sim: Simulation, pose: PoseSnapshot, alpha: number, rails: readonly [boolean, boolean] | null): void {
  world.origin.toLocal(pose.position, model.group.position);
  model.group.quaternion.copy(pose.orientation);
  model.show(true);
  model.weapons?.show(rails, model.group.position.distanceTo(world.camera.position));
  model.setFlood(world.floodAt(pose.position), world.camera.quaternion);
  const l = outsideLights(sim.aircraft, sim.time), { exterior } = world;
  exterior.setBeam(l, model.group.position, pose.orientation);
  exterior.setLamps(l, model.group.position, pose.orientation, world.camera, world.atmosphere.fog.density, world.height, world.look.lamps > 0 ? 1 : 0.5);
  model.update(sim.exterior.interpolate(alpha, state), sim.time);
  if (world.sunShadow) model.shadow.visible = false;
  else {
    const under = model.originWorld(pose);
    const ground = sim.ground.surface(under.x, under.z).height;
    model.updateShadow(pose, ground, pose.position.y + sim.data.gear.left[1] - ground, world.origin);
  }
  world.sunShadow?.update(model.group.position, world.look.toLight);
}
