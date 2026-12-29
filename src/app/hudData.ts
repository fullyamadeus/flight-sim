import { Euler, Vector3 } from 'three';
import type { Simulation } from '../sim/Simulation';
import type { Cues } from '../intercept/Guidance';
import type { HudData } from '../render/Hud';

const e = new Euler();
const RAD = 180 / Math.PI;
/** How long the touchdown message stays, s of simulated time. */
const TOUCHDOWN_MESSAGE_TIME = 4;

/** Reads the simulation into HUD values (display units). */
export function hudFromSim(sim: Simulation, mouseStick: boolean, out?: HudData, cues: Cues | null = null): HudData {
  const a = sim.aircraft;
  e.setFromQuaternion(a.orientation, 'YXZ');
  const heading = (((-e.y * RAD) % 360) + 360) % 360;
  const field = sim.runwayFrame().elevation;
  const t = a.throttle;
  const h: HudData = out ?? ({ velocity: new Vector3(), nose: new Vector3(), target: new Vector3(), radar: null } as unknown as HudData);
  h.ias = a.ias;
  h.mach = a.mach;
  h.altitude = a.position.y - field + a.data.gear.left[1];
  h.radarAltitude = a.heightAboveGround < 1500 ? Math.max(0, a.heightAboveGround) : null;
  h.verticalSpeed = a.velocity.y;
  h.heading = heading;
  h.pitch = e.x * RAD;
  h.bank = -e.z * RAD;
  h.aoa = a.alpha * RAD;
  h.g = a.nz;
  h.rpm = [a.engines[0].rpm * 100, a.engines[1].rpm * 100];
  h.afterburner = [a.engines[0].state === 'afterburner', a.engines[1].state === 'afterburner'];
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
  h.cues = cues && { heading: cues.heading_deg, turn: cues.turn, altitude: Math.round((cues.altitude_m - field) / 10) * 10, ias: cues.ias_kmh, distance: cues.distance_m / 1000 };
  h.warnings = [];
  if (a.limiterActive) h.warnings.push('LIMIT');
  if (a.fuel < a.data.mass.lowFuelWarning) h.warnings.push('LOW FUEL');
  if (a.flaps.blownUp) h.warnings.push('FLAPS OVERSPEED');
  if (sim.ground.tailScrape) h.warnings.push('TAIL SCRAPE');
  if (!a.weightOnWheels && a.gear.state !== 'down' && a.heightAboveGround < 150 && a.velocity.y < -1 && a.ias < 400 / 3.6) h.warnings.push('GEAR');
  if (!a.crashed && sim.ground.sinceTouchdown < TOUCHDOWN_MESSAGE_TIME) {
    const g = sim.ground;
    h.warnings.push(`TOUCHDOWN ${Math.round(g.lastTouchdownIas * 3.6)} km/h · ${g.lastTouchdownSink.toFixed(1)} m/s · α ${(g.lastTouchdownAoa * RAD).toFixed(1)}°`);
  }
  if (h.afterburner[0] || h.afterburner[1]) h.throttle += ' — AB LIT';
  h.message = a.crashed ? `${a.crashed} — Backspace to reset` : null;
  h.velocity.copy(a.velocity);
  h.nose.set(0, 0, -1).applyQuaternion(a.orientation);
  return h;
}
