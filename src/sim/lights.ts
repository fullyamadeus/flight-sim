import type { Aircraft } from './Aircraft';

/** Light of each kind of lamp outside, 0 .. 1 of full. */
export interface OutsideLights {
  /** Position lights at wing tips and tail. */
  position: number;
  taxi: number;
  landing: number;
}

/** Position lights by switch position: OFF, 100 %, 10 %, FLASH. */
const POSITION = [0, 1, 0.1, 1] as const;
const FLASH = 3;
/** Flashes per second (ESTIMATED). */
const FLASH_HZ = 1;

/**
 * What is lit outside: the switches, the supply, and the gear, on whose legs
 * the taxi and landing lamps sit. A function of the state, with none of its own.
 */
export function outsideLights(ac: Aircraft, time: number): OutsideLights {
  const { sys, gear } = ac;
  if (!sys.dc) return { position: 0, taxi: 0, landing: 0 };
  const nav = sys.sw.get('navLights'), land = gear.downLocked ? sys.sw.get('landLights') : 0;
  const dark = nav === FLASH && (time * FLASH_HZ) % 1 >= 0.5;
  return { position: dark ? 0 : (POSITION[nav] ?? 0), taxi: land === 1 ? 1 : 0, landing: land === 2 ? 1 : 0 };
}

/** Light in the cockpit, 0 .. 1 of full: labels and gauges, flood lamps, warning lamps. */
export function cockpitLights(ac: Aircraft): { panel: number; flood: number; lamps: number } {
  const { sys } = ac;
  return { panel: sys.dc ? sys.sw.get('instLights') : 0, flood: sys.avionics ? sys.sw.get('floodLights') : 0, lamps: sys.dc ? 0.2 + 0.8 * sys.sw.get('panelLights') : 0 };
}
