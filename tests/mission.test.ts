import { describe, expect, it } from 'vitest';
import { MISSION, TRIALS, isAvailable, type OptionGroup } from '../src/app/sandbox';

describe('mission button', () => {
  it('always starts at night, in the storm, cold and dark, with two missiles and the target on its way', () => {
    expect(MISSION.options).toEqual({ start: 'cold', time: 'night', weather: 'storm', weapons: 'r27r', intercept: 'full' });
  });

  it('starts only what the game offers, and is not one of the trials', () => {
    for (const g of ['start', 'time', 'weather', 'weapons'] as OptionGroup[]) expect(isAvailable(g, MISSION.options[g]), g).toBe(true);
    expect(TRIALS.map((t) => t.label)).not.toContain(MISSION.label);
  });
});
