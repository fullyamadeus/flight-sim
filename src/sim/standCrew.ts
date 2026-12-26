import { DEG } from './units';
import type { Simulation } from './Simulation';

/** What the ground crew has done at the stand, for drawing. */
export interface CrewState {
  chocksIn: boolean;
  groundPower: boolean;
  ladder: boolean;
}

/** The chocks and the ladder have fixed places: they fit only an aircraft this close to the stand point (ESTIMATED). */
const FIT = { distance: 1, heading_deg: 5 };
/** An engine below this speed has stopped. */
const STOPPED_RPM = 0.02;

/**
 * Reads the crew state from the simulation. The crew and their truck are at the
 * stand; chocks or power asked for elsewhere work but are not shown.
 */
export function standCrew(sim: Simulation, out: CrewState): CrewState {
  const a = sim.aircraft;
  const { ext, canopy } = a.sys;
  const { position: p, heading_deg } = sim.map.starts.cold;
  const d = Math.hypot(a.position.x - p[0], a.position.z - p[1]);
  const turn = Math.abs(((((a.heading() / DEG - heading_deg) % 360) + 540) % 360) - 180);
  const fits = a.weightOnWheels && turn < FIT.heading_deg;
  out.chocksIn = fits && d < FIT.distance && ext.chocks;
  out.groundPower = fits && d < sim.map.groundCrew.cableSlack + FIT.distance && ext.groundPower;
  out.ladder = out.chocksIn && canopy.position <= 0.01 && !canopy.lost && a.engines.every((e) => !e.lit && e.rpm < STOPPED_RPM);
  return out;
}
