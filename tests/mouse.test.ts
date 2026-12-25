import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { COCKPIT } from '../src/data/cockpit';
import { Switches } from '../src/sim/sys/Switches';
import { ControlClicker } from '../src/input/ControlClicker';
import { Keyboard } from '../src/input/Keyboard';
import { PilotInput } from '../src/input/PilotInput';
import { CameraRig } from '../src/render/CameraRig';

const FRAME = 1 / 30;

function setup() {
  const sw = new Switches(COCKPIT.controls);
  const c = new ControlClicker(() => sw);
  const hold = (s: number) => {
    for (let t = 0; t < s; t += FRAME) c.update(FRAME);
  };
  return { sw, c, hold, def: (id: string) => sw.def(id) };
}

describe('clicks on cockpit controls', () => {
  it('left click moves a switch forward, right click back', () => {
    const { sw, c, def } = setup();
    c.press(def('canopy'), 1);
    c.press(def('canopy'), 1);
    expect(sw.get('canopy')).toBe(2);
    c.press(def('canopy'), -1);
    expect(sw.get('canopy')).toBe(1);
  });

  it('holds a button while the mouse button is down; right click does not press it', () => {
    const { sw, c, def } = setup();
    c.press(def('lampTest'), 1);
    expect(sw.isHeld('lampTest')).toBe(true);
    c.release();
    expect(sw.isHeld('lampTest')).toBe(false);
    c.press(def('lampTest'), -1);
    expect(sw.isHeld('lampTest')).toBe(false);
  });

  it('turns a knob one step per click, both ways', () => {
    const { sw, c, hold, def } = setup();
    c.press(def('raltBug'), 1);
    hold(0.2); // an ordinary click does not repeat
    c.release();
    expect(sw.get('raltBug')).toBe(5);
    c.press(def('raltBug'), -1);
    c.release();
    expect(sw.get('raltBug')).toBe(0);
  });

  it('repeats a held knob, slowly then faster, until released', () => {
    const { sw, c, hold, def } = setup();
    c.press(def('hsiCourse'), 1);
    hold(1);
    const first = sw.get('hsiCourse');
    expect(first).toBeGreaterThan(5);
    expect(first).toBeLessThan(25);
    hold(1);
    expect(sw.get('hsiCourse') - first).toBeGreaterThan(first);
    c.release();
    const end = sw.get('hsiCourse');
    hold(1);
    expect(sw.get('hsiCourse')).toBe(end);
  });

  it('does not repeat switches', () => {
    const { sw, c, hold, def } = setup();
    c.press(def('canopy'), 1);
    hold(3);
    expect(sw.get('canopy')).toBe(1);
  });
});

describe('mouse as stick', () => {
  it('accumulates movement, stops at full deflection and centres on demand', () => {
    const input = new PilotInput(new Keyboard());
    input.mouse.enabled = true;
    input.moveMouse(0.3, -0.2);
    input.moveMouse(0.3, 0);
    expect(input.sample(1 / 120).roll).toBeCloseTo(0.6);
    expect(input.sample(1 / 120).pitch).toBeCloseTo(-0.2);
    input.moveMouse(5, 0);
    input.moveMouse(-0.25, 0); // comes back at once from the stop
    expect(input.sample(1 / 120).roll).toBeCloseTo(0.75);
    input.centreMouse();
    expect(input.sample(1 / 120).roll).toBe(0);
  });
});

describe('zoom', () => {
  it('moves smoothly to the limits, and Z returns to the normal view', () => {
    const rig = new CameraRig([0, 0, 0]);
    const pose = { position: new Vector3(), orientation: new Quaternion() };
    const run = (s: number) => {
      for (let t = 0; t < s; t += FRAME) rig.update(pose, FRAME, () => 0);
    };
    rig.zoomBy(-1);
    expect(rig.fovCockpit).toBe(rig.fovNormal); // no jump
    run(FRAME);
    const early = rig.fovCockpit;
    run(1);
    expect(early).toBeLessThan(rig.fovNormal);
    expect(rig.fovCockpit).toBeLessThan(early);
    rig.zoomBy(-50);
    run(2);
    expect(rig.fovCockpit).toBeCloseTo(rig.fovZoom, 1);
    rig.toggleZoom();
    run(2);
    expect(rig.fovCockpit).toBeCloseTo(rig.fovNormal, 1);
    rig.zoomBy(50);
    run(2);
    expect(rig.fovCockpit).toBeCloseTo(rig.fovWide, 1);
  });
});
