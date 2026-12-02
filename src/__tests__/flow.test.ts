import { describe, expect, it } from 'vitest';
import { EASINGS } from '../engine/easing';

// Transitions chained through in-between slides: the halves of "smooth" meet at full speed
// (slope 1 at the join) instead of stopping and starting again.
const slope = (f: (t: number) => number, t: number, h = 1e-4) => (f(Math.min(1, t + h)) - f(Math.max(0, t - h))) / (Math.min(1, t + h) - Math.max(0, t - h));

describe('flow easings', () => {
  it('smooth stops at both ends (the pause the chain avoids)', () => {
    expect(slope(EASINGS.smooth, 0)).toBeLessThan(0.05);
    expect(slope(EASINGS.smooth, 1)).toBeLessThan(0.05);
  });
  it('flowOut starts still and arrives moving; flowIn sets off moving and settles', () => {
    expect(slope(EASINGS.flowOut, 0)).toBeLessThan(0.05);
    expect(slope(EASINGS.flowOut, 1)).toBeCloseTo(1, 1);
    expect(slope(EASINGS.flowIn, 0)).toBeCloseTo(1, 1);
    expect(slope(EASINGS.flowIn, 1)).toBeLessThan(0.05);
  });
  it('they run from 0 to 1 without overshoot', () => {
    for (const f of [EASINGS.flowOut, EASINGS.flowIn]) {
      expect(f(0)).toBeCloseTo(0, 5); expect(f(1)).toBeCloseTo(1, 5);
      let last = -1;
      for (let t = 0; t <= 1.0001; t += 0.01) { const v = f(Math.min(1, t)); expect(v).toBeGreaterThanOrEqual(last - 1e-9); expect(v).toBeLessThanOrEqual(1 + 1e-9); last = v; }
    }
  });
});
