import { describe, expect, it } from 'vitest';
import blueprint from '../data/aircraft/mig29a-file/blueprint.svg?raw';
import raw from '../data/aircraft/mig29a-file.json';
import { MIG29A } from '../src/data/aircraft';
import { MIG29A_FILE, leafOf, printed, sourceOf } from '../src/data/aircraftFile';

const rows = MIG29A_FILE.sections.flatMap((s) => s.rows);
const text = (label: string) => printed(rows.find((r) => r.label === label)!);
const PHOTOS = Object.keys(import.meta.glob('../data/aircraft/mig29a-file/*.jpg', { query: '?url' })).map((p) => p.split('/').pop()!);

describe('technical file', () => {
  it('has a source for every figure', () => {
    expect(rows.length).toBeGreaterThan(20);
    for (const r of rows) {
      expect(leafOf(r).src, r.label).not.toBe('ESTIMATED');
      expect(sourceOf(r).length, r.label).toBeGreaterThan(15);
      expect(!!r.ref, r.label).not.toBe(!!r.value); // one or the other
      expect(r.remark ?? '', r.label).not.toMatch(/\d/); // no figure outside the sourced ones
    }
    expect(Object.keys(MIG29A_FILE.sources)).toContain(raw.blueprint.height.src);
  });

  it('shows the figures of the aircraft that is flown', () => {
    expect(text('Length')).toBe('17.32 m');
    expect(text('Wingspan')).toBe('11.36 m');
    expect(text('Height')).toBe('4.73 m');
    expect(text('Empty, equipped')).toBe(`${MIG29A.mass.operatingEmpty.toLocaleString('en-US')} kg`);
    expect(text('Thrust each, afterburner')).toBe('81.6 kN');
    expect(text('G limit')).toBe('+9');
    expect(text('Service ceiling')).toBe('18,000 m');
  });

  it('is marked as a game sheet, and the armament as not yet there', () => {
    expect(MIG29A_FILE.disclaimer).toBe('Game reference sheet, not an official document');
    // All but the R-27R, which has a document of its own since M6.3 (tests/weapons.test.ts).
    expect(MIG29A_FILE.sections.find((s) => s.title === 'Armament')!.rows.filter((r) => r.absent)).toHaveLength(2);
  });

  it('has its photographs', () => {
    expect(PHOTOS.sort()).toEqual(MIG29A_FILE.photos.map((p) => p.file).sort());
  });

  it('has a blueprint with exactly the agreed Russian text', () => {
    const labels = [...blueprint.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]).filter((t) => /[а-яё]{2}/i.test(t));
    expect(labels.sort()).toEqual(['МиГ-29 (изделие 9-12)', 'Общий вид', 'Вид сбоку', 'Вид сверху', 'Вид спереди', 'Длина 17,32 м', 'Размах крыла 11,36 м', 'Высота 4,73 м', 'Размеры в метрах', 'Лист 1', 'Листов 1'].sort());
    expect(blueprint.length).toBeLessThan(500 * 1024);
    expect(blueprint).not.toContain('<text');
  });
});
