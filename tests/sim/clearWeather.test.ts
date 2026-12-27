import { describe, expect, it } from 'vitest';
import before from '../fixtures/clear-before-m4.5b.json';
import { circuitTrace, coldStartTrace } from './clearTrace';

describe('clear weather', () => {
  // The fixture was written by the code before M4.5b (commit c2cc592).
  it('flies the scripted circuit bit for bit as before M4.5b', () => expect(circuitTrace()).toEqual(before.circuit), 30_000);
  it('makes the scripted cold start bit for bit as before M4.5b', () => expect(coldStartTrace()).toEqual(before.coldStart), 30_000);
});
