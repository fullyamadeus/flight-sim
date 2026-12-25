import { Euler, Vector3 } from 'three';
import type { Simulation } from '../sim/Simulation';
import type { HudData } from '../render/Hud';

const e = new Euler();
const RAD = 180 / Math.PI;

/** Reads the simulation into HUD values (display units). */
export function hudFromSim(sim: Simulation, mouseStick: boolean, out?: HudData): HudData {
  const a = sim.aircraft;
  e.setFromQuaternion(a.orientation, 'YXZ');
  const heading = (((-e.y * RAD) % 360) + 360) % 360;
  const field = sim.runwayFrame().elevation;
  const t = a.throttle;
  const h: HudData = out ?? ({ velocity: new Vector3() } as HudData);
  h.ias = a.ias;
  h.mach = 0;
  h.altitude = a.position.y - field + a.data.gear.left[1];
  h.radarAltitude = null;
  h.verticalSpeed = a.velocity.y;
  h.heading = heading;
  h.pitch = e.x * RAD;
  h.bank = -e.z * RAD;
  h.aoa = 0;
  h.g = 1;
  h.rpm = [0, 0];
  h.afterburner = [false, false];
  h.throttle = t.state === 'afterburner' ? `AB ${Math.round(t.ab * 100)} %` : t.dry >= 1 ? 'MIL' : t.dry <= 0 ? 'IDLE' : `${Math.round(t.dry * 100)} %`;
  h.gear = { down: 'DOWN', up: 'UP', retracting: 'MOVING', extending: 'MOVING' }[a.gear.state];
  h.flaps = { up: 'UP', takeoff: 'T/O', landing: 'LDG', moving: 'MOVING' }[a.flaps.state];
  h.airbrake = a.airbrake.position;
  h.chute = { stowed: '—', deploying: 'OPENING', deployed: 'OPEN', jettisoned: 'GONE', failed: 'TORN OFF' }[a.chute.state];
  h.brake = a.brake > 0.1;
  h.trim = -a.trim * RAD;
  h.fuel = a.fuel;
  h.stick = a.stick;
  h.mouseStick = mouseStick;
  h.warnings = [];
  h.message = null;
  h.velocity.copy(a.velocity);
  return h;
}
