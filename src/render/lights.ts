import type { AmbientLight, DirectionalLight, HemisphereLight } from 'three';
import type { TimeLook } from '../data/timeOfDay';

/** Colours and strengths of the three lights, for the world and the cockpit. Directions are set by each. */
export function applyLights(t: TimeLook, sun: DirectionalLight, fill: HemisphereLight, ambient: AmbientLight): void {
  sun.color.copy(t.light.color); sun.intensity = t.light.intensity;
  fill.color.copy(t.hemisphere.sky); fill.groundColor.copy(t.hemisphere.ground); fill.intensity = t.hemisphere.intensity;
  ambient.color.copy(t.ambient.color); ambient.intensity = t.ambient.intensity;
}
