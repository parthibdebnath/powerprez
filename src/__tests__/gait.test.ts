import { describe, it, expect } from 'vitest';
import { effectKeyframes, gaitFrames, NO_PERSIST, ENTRANCE_EFFECTS, EXIT_EFFECTS, EMPHASIS_EFFECTS, GAIT_EFFECTS } from '../engine/animations';
import type { Animation, SlideElement } from '../model/types';

const el = { id: 'e', type: 'shape', x: 600, y: 400, w: 300, h: 200, rot: 0, opacity: 1 } as unknown as SlideElement;
const anim = (kind: Animation['kind'], effect: string, p: Partial<Animation> = {}): Animation =>
  ({ id: 'a', elementId: 'e', kind, effect, trigger: 'click', delay: 0, duration: 2400, direction: 'left', ...p });
const num = (s: unknown) => String(s).split(/[\s,]+/).map(parseFloat);

describe('walk and swim', () => {
  it('are listed with directions', () => {
    for (const id of ['walkIn', 'swimIn']) expect(ENTRANCE_EFFECTS.find((e) => e.id === id)?.dir).toBe(true);
    for (const id of ['walkOut', 'swimOut']) expect(EXIT_EFFECTS.find((e) => e.id === id)?.dir).toBe(true);
    for (const id of ['waddle', 'swimInPlace']) expect(EMPHASIS_EFFECTS.some((e) => e.id === id)).toBe(true);
    expect(Object.keys(GAIT_EFFECTS)).toHaveLength(6);
  });

  for (const effect of ['walkIn', 'swimIn']) {
    it(`${effect} starts off the slide and lands exactly home, upright`, () => {
      for (const direction of ['left', 'right', 'up', 'down'] as const) {
        const f = effectKeyframes(anim('entrance', effect, { direction }), el, 1920, 1080, NO_PERSIST).keyframes;
        const [x0, y0] = num(f[0].translate), [x1, y1] = num(f[f.length - 1].translate);
        const off = direction === 'left' ? x0 + el.x + el.w < 0 : direction === 'right' ? x0 + el.x > 1920 : direction === 'up' ? y0 + el.y + el.h < 0 : y0 + el.y > 1080;
        expect(off).toBe(true);
        expect(Math.abs(x1) + Math.abs(y1)).toBeLessThan(0.01);
        expect(parseFloat(String(f[f.length - 1].rotate))).toBeCloseTo(0, 5);
        for (let i = 1; i < f.length; i++) expect(f[i].offset as number).toBeGreaterThan(f[i - 1].offset as number);
        expect(f.every((k) => k.opacity === 1)).toBe(true);
      }
    });
  }

  it('walk rocks and hops between footfalls, swim waves across the path', () => {
    const w = effectKeyframes(anim('entrance', 'walkIn'), el, 1920, 1080, NO_PERSIST).keyframes;
    expect(Math.max(...w.map((k) => Math.abs(parseFloat(String(k.rotate)))))).toBeGreaterThan(2);
    expect(Math.min(...w.map((k) => num(k.translate)[1]))).toBeLessThan(-5); // hops up
    const s = effectKeyframes(anim('entrance', 'swimIn', { gaitSize: 50 }), el, 1920, 1080, NO_PERSIST).keyframes;
    const ys = s.map((k) => num(k.translate)[1]);
    expect(Math.max(...ys)).toBeGreaterThan(30);
    expect(Math.min(...ys)).toBeLessThan(-30);
  });

  it('in-place versions start and end at rest, so they loop seamlessly', () => {
    for (const effect of ['waddle', 'swimInPlace']) {
      const f = effectKeyframes(anim('emphasis', effect), el, 1920, 1080, NO_PERSIST).keyframes;
      for (const k of [f[0], f[f.length - 1]]) {
        const [x, y] = num(k.translate);
        expect(Math.abs(x) + Math.abs(y)).toBeLessThan(0.01);
        expect(parseFloat(String(k.rotate))).toBeCloseTo(0, 5);
      }
    }
  });

  it('a motion path with a gait ends at the path end and persists there', () => {
    const spec = effectKeyframes(anim('motion', 'path', { path: [{ x: 500, y: -100 }], gait: 'swim' }), el, 1920, 1080, NO_PERSIST);
    const [x, y] = num(spec.keyframes[spec.keyframes.length - 1].translate);
    expect(x).toBeCloseTo(500, 3);
    expect(y).toBeCloseTo(-100, 3);
    expect(spec.persist).toEqual({ tx: 500, ty: -100 });
  });

  it('honours step / wave counts and stays bounded', () => {
    const f = gaitFrames('walk', [{ x: 0, y: 0 }, { x: 1000, y: 0 }], el, { count: 3 }, { T: (x, y) => `${x}px ${y}px`, R: (r) => `${r}deg`, SS: (a, b) => `${a} ${b}` }, 'both');
    // three steps: rotation sign alternates +, -, +
    const peaks = [1 / 6, 3 / 6, 5 / 6].map((u) => parseFloat(String(f.reduce((b, k) => (Math.abs((k.offset as number) - u) < Math.abs((b.offset as number) - u) ? k : b)).rotate)));
    expect(Math.sign(peaks[0])).toBe(1); expect(Math.sign(peaks[1])).toBe(-1); expect(Math.sign(peaks[2])).toBe(1);
    const long = gaitFrames('swim', [{ x: 0, y: 0 }, { x: 100000, y: 0 }], el, { count: 500 }, { T: (x, y) => `${x}px ${y}px`, R: (r) => `${r}deg`, SS: (a, b) => `${a} ${b}` }, 'both');
    expect(long.length).toBeLessThanOrEqual(401);
  });
});
