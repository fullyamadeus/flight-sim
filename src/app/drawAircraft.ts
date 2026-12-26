import type { World } from '../render/World';
import type { AircraftModel } from '../render/AircraftModel';
import { exteriorRest } from '../sim/Exterior';
import type { PoseSnapshot, Simulation } from '../sim/Simulation';

const state = exteriorRest();

/** Places and poses the exterior model with its shadow; `world.place` comes first. */
export function drawAircraft(world: World, model: AircraftModel, sim: Simulation, pose: PoseSnapshot, alpha: number): void {
  world.origin.toLocal(pose.position, model.group.position);
  model.group.quaternion.copy(pose.orientation);
  model.show(true);
  model.setFlood(world.floodAt(pose.position), world.camera.quaternion);
  model.update(sim.exterior.interpolate(alpha, state), sim.time);
  if (world.sunShadow) model.shadow.visible = false;
  else {
    const under = model.originWorld(pose);
    const ground = sim.ground.surface(under.x, under.z).height;
    model.updateShadow(pose, ground, pose.position.y + sim.data.gear.left[1] - ground, world.origin);
  }
  world.sunShadow?.update(model.group.position, world.look.toLight);
}
