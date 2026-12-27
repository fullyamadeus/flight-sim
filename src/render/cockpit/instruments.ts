import { Euler, Vector3 } from 'three';
import { COCKPIT, type LampDef } from '../../data/cockpit';
import { receiveBeacon } from '../../sim/Beacon';
import type { Simulation } from '../../sim/Simulation';
import { clamp } from '../../sim/table';
import { G0, KGFCM2 } from '../../sim/units';

const RAD = 180 / Math.PI;
/** Pressure on the altimeter drums with the setting knob untouched, mmHg, and metres per mmHg near the ground (ISA). */
const QNH0 = 760;
const M_PER_MMHG = 11.1;
/** The brake gauge turns 180° for this pressure (ESTIMATED from its printed scale: 16 kgf/cm² at about 145°). */
const BRAKE_FULL = 20;
/** Lever travel, 0..1: MIL, minimum afterburner, and STOP behind idle (ESTIMATED; the source has no figures). */
const LEVER_MIL = 0.8;
const LEVER_AB = 0.85;
const LEVER_STOP = -0.06;
/** Ball deflection in the model's units per g/g of side force (ESTIMATED: at the stop at about 0.25). */
const BALL_GAIN = 10;
const BALL_STOP = 2.5;
/** Rate-one turn, the model's unit for the turn needle, deg/s. */
const RATE_ONE = 3;

export type SetChannel = (channel: string, value: number) => void;

/**
 * Simulation → rig channels of the instruments, stick, pedals, throttles and
 * canopy. Mechanical, pitot-static and self-generating instruments work
 * without power; the others go to the stop. A gyro instrument without a valid
 * gyro stays where it was.
 */
export class Instruments {
  private readonly e = new Euler();
  private readonly v = new Vector3();
  private pitch = 0;
  private bank = 0;
  private heading = 0;
  /** Direction needle against the nose, deg, and distance, km, as last received. */
  private beacon = 0;
  distance = 0;
  private gMax = 1;
  private lastTime = 0;
  private lastSys: unknown = null;

  /** `canopyOpen`: 0 closed .. 1 open. */
  update(sim: Simulation, set: SetChannel): void {
    const ac = sim.aircraft;
    const sys = ac.sys;
    const sw = sys.sw;
    if (sim.time < this.lastTime || sys !== this.lastSys) {
      this.gMax = 1; // a new flight
      this.pitch = this.bank = this.heading = this.beacon = this.distance = 0;
    }
    this.lastTime = sim.time;
    this.lastSys = sys;
    const { acBus, dc } = sys;

    // Air data.
    set('US-1600/airspeed-kmh', ac.ias * 3.6);
    set('UV-30-3/indicated-altitude-m', sys.altimeterReading);
    const mmhg = clamp(QNH0 + sw.get('altSet') / M_PER_MMHG, 0, 999);
    const units = mmhg % 10;
    set('UV-30-3/setting-mmhg-1', Math.floor(mmhg / 100));
    set('UV-30-3/setting-mmhg-2', Math.floor(mmhg / 10) % 10);
    set('UV-30-3/setting-mmhg-3a', units);
    set('UMS/Mach', ac.mach);
    set('UMS/TAS-kmh', ac.airVelocity(this.v).length() * 3.6);
    set('SVS/vertical-speed-mps', ac.velocity.y);

    // Angle of attack and load.
    if (acBus) this.gMax = Math.max(this.gMax, ac.nz);
    set('orientation/alpha-deg', acBus ? ac.alpha * RAD : -5);
    set('accelerations/Nz', acBus ? ac.nz : 0);
    set('UAP/pilot-g-max', this.gMax);

    // Attitude and heading.
    this.e.setFromQuaternion(ac.orientation, 'YXZ');
    if (acBus && sys.nav.adiValid(sys.useStbyGyro)) {
      this.pitch = this.e.x * RAD;
      this.bank = -this.e.z * RAD;
    }
    set('KPP/pitch-indicated-deg', this.pitch);
    set('KPP/roll-indicated-deg', this.bank);
    const hsi = (((sys.hsiHeading(-this.e.y) * RAD) % 360) + 360) % 360;
    if (acBus && sys.nav.hsiValid(sys.useStbyGyro)) this.heading = hsi;
    set('PNP-72-12/heading-indicated-deg', this.heading);
    // The course arrow turns the other way from the source's sign: positive is to the left of the nose.
    set('PNP-72-12/course', this.heading - sw.get('hsiCourse'));
    const fix = receiveBeacon(ac, sim.map.beacon);
    if (fix) {
      this.beacon = (fix.bearing_deg + this.e.y * RAD + 720) % 360;
      this.distance = Math.min(999, Math.round(fix.distance / 1000));
    }
    set('PNP-72-12/bearing-indicated-deg', this.beacon);
    set('magnetic-compass/indicated-heading-deg', -this.e.y * RAD);

    // Turn needle (reversed against the source) and ball: side force to the right swings the ball left.
    const cp = Math.cos(this.e.x);
    const turn = Math.abs(cp) > 0.05 ? ((ac.rates.y * Math.sin(-this.e.z) + ac.rates.z * Math.cos(this.e.z)) / cp) * RAD : 0;
    set('turn-indicator/indicated-turn-rate', -clamp(turn / RATE_ONE, -2, 2));
    const side = ac.specificForce.dot(this.v.set(1, 0, 0).applyQuaternion(ac.orientation));
    set('slip-skid-ball/indicated-slip-skid', clamp((BALL_GAIN * side) / Math.max(0.2 * G0, Math.abs(ac.nz) * G0), -BALL_STOP, BALL_STOP));

    // Radio altimeter: the test button drives the needle to 14 m (DCS).
    set('RV-21/indicated-altitude-m', !sys.avionics ? -5 : sw.isHeld('raltTest') ? 14 : clamp(ac.heightAboveGround, 0, 1500));
    set('RV-21/DAMarker', sw.get('raltBug'));

    // Engines, fuel, hydraulics, air.
    ac.engines.forEach((en, i) => {
      set(`engines/engine[${i}]/n2`, en.rpm * 100);
      set(`engines/engine[${i}]/egt-degf`, en.egtC * 1.8 + 32);
    });
    set('fuel-kg', dc ? ac.fuel : 0);
    set('hs/hs1-pressure', dc ? sys.hyd.mainKgf : 0);
    set('hs/hs2-pressure', dc ? sys.hyd.boostKgf : 0);
    set('IKG/main', sys.pneu.main / KGFCM2);
    set('IKG/emergency', sys.pneu.emergency / KGFCM2);
    set('controls/gear/brake-left', sys.pneu.brake[0] / KGFCM2 / BRAKE_FULL);
    set('controls/gear/brake-right', sys.pneu.brake[1] / KGFCM2 / BRAKE_FULL);
    set('electrical/v27', sys.elec.dcVolts);
    set('IKZh/o2_reserve', 92); // ESTIMATED: a full bottle; consumption is not modelled
    set('clock/indicated-sec', sys.clock);
    set('clock/sec_show', sys.stopwatchTime);

    // Stick (the pilot's, or the AFCS self-test moving it), pedals, brake lever, throttles, canopy.
    const bit = sys.afcs.bitStick();
    set('controls/flight/elevator', -clamp(ac.stick.pitch + bit.pitch, -1, 1));
    set('controls/flight/aileron', clamp(ac.stick.roll + bit.roll, -1, 1));
    set('controls/flight/rudder', ac.stick.yaw);
    set('fcs/brake-cmd-norm', ac.brake);
    const th = ac.throttle;
    const lever = !sys.throttleLatched ? LEVER_STOP : th.state === 'afterburner' ? LEVER_AB + (1 - LEVER_AB) * th.ab : LEVER_MIL * th.dry;
    set('controls/engines/engine[0]/throttle', lever);
    set('controls/engines/engine[1]/throttle', lever);
    const open = 1 - sys.canopy.position; // the simulation has 0 = open
    set('canopy', open);
    set('fcs/canopy-pos-norm', open);
  }
}

const TLP_FLASH_HZ = 3;

/** Rig lamps, painted plate rows and failure flags that are on now. */
export function litLamps(sim: Simulation, t: number, rigLamps: readonly string[], lamps: readonly LampDef[] = [...COCKPIT.lamps, ...COCKPIT.tlp]): { rig: Set<string>; own: Set<string> } {
  const ac = sim.aircraft;
  const sys = ac.sys;
  const flash = Math.floor(t * TLP_FLASH_HZ) % 2 === 0;
  const rig = new Set<string>();
  const own = new Set<string>();
  for (const l of lamps) {
    if (l.color === 'flag') {
      if (l.id === 'distFlag' ? !receiveBeacon(ac, sim.map.beacon) : sys.flag(l.id as 'adiFlag' | 'hsiFlag' | 'raltFlag')) own.add(l.id);
      continue;
    }
    const d = sys.lamp(l.id);
    if (!d.on || (d.flash && !flash)) continue;
    if (!l.lamp) own.add(l.id);
    else if (l.color === 'gear' && d.color === 'red') rig.add('IP-52.cp'); // in transit: the red lamp in the middle, not the green leg
    else rig.add(l.lamp);
  }
  if (!sys.dc) return { rig, own };
  if (sys.sw.isHeld('lampTest')) for (const n of rigLamps) rig.add(n);
  // Lamps the old panel did not have, for states the simulation has.
  if (sim.exterior.curr.slat > 0.5) rig.add('IP-52.slats');
  ac.engines.forEach((e, i) => {
    if (e.state === 'afterburner') rig.add(i === 0 ? 'Tablo-1.AugLeft' : 'Tablo-1.AugRight');
  });
  return { rig, own };
}
