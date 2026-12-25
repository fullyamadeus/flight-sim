import raw from '../../data/aircraft/mig29a.json';
import { unwrap } from './sourced';

type V3 = [number, number, number];

/** Plain-number view of data/aircraft/*.json (sources stripped). */
export interface AircraftData {
  geometry: { wingArea: number; span: number; length: number; meanChord: number; cockpitEye: V3 };
  mass: { operatingEmpty: number; internalFuel: number; startFuel: number; lowFuelWarning: number; inertia: V3 };
  engine: {
    count: number;
    thrustMil: number;
    thrustAb: number;
    rpmIdle_pct: number;
    rpmMil_pct: number;
    thrustAtIdle: number;
    rpmExponent: number;
    spoolUpRate: number;
    spoolDownRate: number;
    spoolTimeConstant: number;
    abLightDelay: number;
    abMinFraction: number;
    abRate: number;
    tsfcMil: number;
    tsfcAb: number;
    lapseAltitudes: number[];
    lapseMachs: number[];
    lapseMil: number[][];
    lapseAb: number[][];
  };
  aero: {
    alphaTable_deg: number[];
    clTable: number[];
    machTable: number[];
    clMachFactor: number[];
    cd0: number[];
    inducedK: number[];
    cdHighAlpha: number;
    alphaPolarLimit_deg: number;
    groundEffectSpan: number;
    cmAlpha: number[];
    cm0: number;
    cmDeltaE: number[];
    cmQ: number;
    cmAlphaDot: number;
    cmAlphaHigh: number;
    cmAlphaHighStart_deg: number;
    cyBeta: number;
    cyDeltaR: number;
    clBeta: number;
    clP: number;
    clR: number;
    clDeltaA: number;
    clDeltaAMach: number[];
    clDeltaR: number;
    cnBeta: number[];
    cnR: number;
    cnP: number;
    cnDeltaR: number;
    cnDeltaA: number;
    highAlphaRollFade_deg: [number, number];
    flaps: {
      takeoffDeltaCl: number;
      landingDeltaCl: number;
      takeoffDeltaCd: number;
      landingDeltaCd: number;
      deltaCm: number;
      maxSpeedIas_kt: number;
    };
    gearDeltaCd: number;
    airbrakeDeltaCd: number;
    airbrakeDeltaCm: number;
    chuteCdA: number;
  };
  controls: {
    stabilatorUp_deg: number;
    stabilatorDown_deg: number;
    aileronMax_deg: number;
    rudderMax_deg: number;
    pitchGearingQ: number;
    pitchGearingMin: number;
    rollGearingQ: number;
    rollGearingMin: number;
    yawGearingQ: number;
    pitchDamper: number;
    yawDamper: number;
    rollDamper: number;
    trimRange_deg: [number, number];
    trimRate_degps: number;
    aoaLimit_deg: number;
    gLimit: number;
    gLimitNeg: number;
    surfaceRate_degps: number;
  };
  systems: {
    gearTransitTime: number;
    flapsTransitTime: number;
    airbrakeTransitTime: number;
    airbrakeBlowbackIas_kt: number;
    chuteSeparationIas_kt: number;
    chuteDeployTime: number;
  };
  gear: {
    nose: V3;
    left: V3;
    right: V3;
    travel: number;
    noseStiffness: number;
    mainStiffness: number;
    noseDamping: number;
    mainDamping: number;
    rollingFriction: number;
    grassFriction: number;
    brakeFriction: number;
    lateralFriction: number;
    noseSteerLow_deg: number;
    noseSteerHigh_deg: number;
    noseSteerFadeSpeed: [number, number];
    maxSinkRate: number;
  };
  contacts: { points: V3[]; tailIndex: number; scrapeSinkRate: number };
  reference: Record<string, number | number[]>;
}

export const MIG29A: AircraftData = unwrap<AircraftData>(raw);
export const MIG29A_RAW = raw;
