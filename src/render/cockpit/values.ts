import { Euler } from 'three';
import type { GaugeDef } from '../../data/cockpit';
import type { Simulation } from '../../sim/Simulation';
import { KGFCM2 } from '../../sim/units';

const RAD = 180 / Math.PI;
const e = new Euler();

export interface InstrumentValues {
  /** Value of a gauge needle in display units, or its rest value without power. */
  get(g: GaugeDef, name: string): number;
  /** Position of a cockpit control. */
  sw(id: string): number;
  pitch: number;
  bank: number;
  adiValid: boolean;
  /** HSI heading (with the gyro error), deg. */
  hsiHeading: number;
  hsiValid: boolean;
}

/**
 * Reads the simulation into instrument values (display units: km/h, m,
 * m/s, °C, %, kg, kgf/cm², V). Mechanical, pitot-static and
 * self-generating instruments work without power; the others fall to the
 * stop of their first scale.
 */
export function instrumentValues(sim: Simulation): InstrumentValues {
  const ac = sim.aircraft;
  const sys = ac.sys;
  e.setFromQuaternion(ac.orientation, 'YXZ');
  const trueHdg = -e.y;
  const hsi = ((((sys.hsiHeading(trueHdg) * RAD) % 360) + 360) % 360);
  const powered = (g: GaugeDef): boolean => (g.power === 'ac' ? sys.acBus : g.power === 'dc' ? sys.dc : true);
  const raw = (name: string): number => {
    switch (name) {
      case 'ias': return ac.ias * 3.6;
      case 'alt': return sys.altimeterReading;
      case 'altKm': return sys.altimeterReading / 1000;
      case 'aoa': return ac.alpha * RAD;
      case 'g': return ac.nz;
      case 'hsiCourse': return sys.sw.get('hsiCourse') - hsi;
      case 'vvi': return ac.velocity.y;
      case 'turn': return Math.max(-1, Math.min(1, (ac.rates.y * RAD) / -6));
      case 'clockH': return ((sys.clock / 3600) % 12) * 5;
      case 'clockM': return (sys.clock / 60) % 60;
      case 'clockS': return sys.clock % 60;
      case 'stopwatch': return sys.stopwatchTime % 60;
      case 'tas': return ac.velocity.length() * 3.6;
      case 'mach': return ac.mach;
      case 'ralt': return sys.avionics && ac.heightAboveGround < 600 ? Math.max(0, ac.heightAboveGround) : -30;
      case 'raltBug': return sys.sw.get('raltBug');
      case 'rpmL': return ac.engines[0].rpm * 100;
      case 'rpmR': return ac.engines[1].rpm * 100;
      case 'egtL': return ac.engines[0].egtC;
      case 'egtR': return ac.engines[1].egtC;
      case 'fuel': return ac.fuel;
      case 'hydMain': return sys.hyd.mainKgf;
      case 'hydBoost': return sys.hyd.boostKgf;
      case 'volts': return sys.elec.dcVolts;
      case 'oxygen': return 92; // ESTIMATED: a full bottle; consumption is not modelled
      case 'brakeL': return sys.pneu.brake[0] / KGFCM2;
      case 'brakeR': return sys.pneu.brake[1] / KGFCM2;
      default: return 0;
    }
  };
  return {
    get: (g, name) => (powered(g) ? raw(name) : g.scales[0]?.map[0][0] ?? 0),
    sw: (id) => sys.sw.get(id),
    pitch: e.x * RAD,
    bank: -e.z * RAD,
    adiValid: sys.acBus && sys.nav.adiValid(sys.useStbyGyro),
    hsiHeading: hsi,
    hsiValid: sys.acBus && sys.nav.hsiValid(sys.useStbyGyro),
  };
}
