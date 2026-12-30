import { GSH301 } from '../data/cannon';
import type { MissionData } from '../data/mission';
import type { Simulation } from '../sim/Simulation';
import type { WeaponSystem } from '../weapons/WeaponSystem';
import type { Intercept } from './Intercept';
import type { Failure, Mission, Remark } from './Mission';

export type Row = readonly [label: string, value: string];
export interface Debrief {
  success: boolean;
  /** Soviet school marks: 5 excellent, 4 good, 3 satisfactory, 2 failed. */
  mark: 2 | 3 | 4 | 5;
  verdict: string;
  /** What decided the flight. */
  result: string;
  mission: Row[];
  course: Row[];
  discipline: Row[];
  figures: Row[];
  remarks: string[];
}

const NONE = '—';
const VERDICT = { 5: 'Excellent', 4: 'Good', 3: 'Satisfactory', 2: 'Failed' } as const;
const RESULT: Record<Failure, string> = {
  crash: 'Aircraft lost', tooLate: 'Take-off too late', gone: 'Target left our airspace', noOrder: 'Launch without order', hitTarget: 'Fired at the target', empty: 'Both missiles missed',
};
const REMARK: Record<Remark, string> = {
  radarEarly: 'Radar on before the order.', burstEarly: 'Burst fired before the order.', burstAtTarget: 'Target hit by the cannon without an order.', launchEarly: 'Missile launched without an order.',
};

/** 10:24 */
export function clock(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return NONE;
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** A failure is always a 2; otherwise every mistake that was noted costs one mark. */
export function markOf(m: Pick<Mission, 'failure' | 'remarks'>): Debrief['mark'] {
  return m.failure ? 2 : (Math.max(3, 5 - m.remarks.size) as 3 | 4 | 5);
}

/** What the paper after the flight says. Reads the flight and nothing else: a stage that was not reached has a dash. */
export function debriefOf(m: Mission, i: Intercept, w: WeaponSystem, sim: Simulation, d: MissionData['debrief']): Debrief {
  const { aircraft: a, ground } = sim, { began, times, remarks: r } = m, mark = markOf(m);
  const rounds = GSH301.rounds, missiles = w.rails.length;
  const { struck } = i.intruder;
  const burst = times.burst === undefined ? NONE : r.has('burstAtTarget') ? 'At the target' : r.has('burstEarly') ? 'Without an order' : 'On order, clear';
  const result = m.failure ? RESULT[m.failure] : 'Target destroyed';
  return {
    success: !m.failure, mark, verdict: VERDICT[mark], result,
    mission: [['Pilot', d.pilot], ['Aircraft', d.aircraft], ['Conditions', d.conditions], ['Target', d.target], ['Result', result]],
    course: [
      ['Take-off', clock(began.climb)], ['Contact', clock(began.identify)], ['Identified', clock(began.signal)], ['Warning burst', clock(times.burst)],
      ['Launch', clock(times.launch)], ['Target hit', clock(times.hit)], ['Touchdown', clock(times.touchdown)], ['Engines off', clock(began.done)],
    ],
    discipline: [
      ['Radar silence', began.climb === undefined ? NONE : r.has('radarEarly') ? 'Broken' : 'Kept'],
      ['Warning burst', burst],
      ['Launch', times.launch === undefined ? NONE : r.has('launchEarly') ? 'Without an order' : 'On order'],
      ['Time to border', struck === null ? NONE : clock(i.leavesAt() - struck)],
    ],
    figures: [
      ['Missiles used', `${missiles - w.missiles} of ${missiles}`],
      ['Rounds used', `${rounds - w.cannon.rounds} of ${rounds}`],
      ['Fuel left', `${(Math.round(a.fuel / 10) * 10).toLocaleString('en-US')} kg`],
      ['Touchdown', times.touchdown === undefined ? NONE : `${Math.round(ground.lastTouchdownIas * 3.6)} km/h, ${ground.lastTouchdownSink.toFixed(1)} m/s`],
    ],
    remarks: [...[...r].map((x) => REMARK[x]), ...(a.crashed ? [`${a.crashed}.`] : [])],
  };
}
