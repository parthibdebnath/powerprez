// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { bestDeck, chartElements, ratioName, verdict, CHART_KINDS, EDGE_MARKS } from '../engine/screenChart';
import { FrameMeter, testName } from '../present/frameMeter';
import { screenTestDeck } from '../model/screenTest';
import { ENTRANCE_EFFECTS, EXIT_EFFECTS, EMPHASIS_EFFECTS } from '../engine/animations';
import { sanitizeDeck } from '../render/sanitize';

const media = { photo: 'p', chime: 'c', whoosh: 'w', clip: 'v' };

describe('screen shape', () => {
  it('names common screens', () => {
    expect([[1920, 1080], [1366, 768], [1024, 768], [1280, 800], [1280, 1024], [1400, 1050]].map(([w, h]) => ratioName(w, h))).toEqual(['16:9', '16:9', '4:3', '16:10', '5:4', '4:3']);
    expect(ratioName(1850, 1000)).toBe('1.85:1');
  });
  it('recommends the deck that fills most of the screen', () => {
    expect(bestDeck(1920, 1080).name).toBe('Wide (16:9)');
    expect(bestDeck(1280, 800).name).toBe('Wide (16:9)');
    expect(bestDeck(1024, 768).name).toBe('Standard (4:3)');
    expect(bestDeck(1280, 1024).name).toBe('Standard (4:3)');
  });
});

describe('charts', () => {
  it('edge bars end exactly their percentage from each side, on any screen', () => {
    for (const W of [1920, 1440, 1728, 1350]) {
      const els = chartElements('edges', W);
      const at = (n: string) => els.find((e) => e.name === n)!;
      for (const p of EDGE_MARKS) {
        expect(at(`Left ${p}%`).x).toBeCloseTo((W * p) / 100);
        expect(W - at(`Right ${p}%`).x - at(`Right ${p}%`).w).toBeCloseTo((W * p) / 100);
        expect(at(`Top ${p}%`).y).toBeCloseTo(10.8 * p);
        expect(1080 - at(`Bottom ${p}%`).y - at(`Bottom ${p}%`).h).toBeCloseTo(10.8 * p);
      }
    }
  });
  it('nothing is drawn off the screen', () => {
    for (const W of [1920, 1440, 1728, 1350]) for (const k of CHART_KINDS) for (const e of chartElements(k, W, { px: W, py: 1080, full: true })) {
      expect(e.x, `${k} ${e.name}`).toBeGreaterThanOrEqual(-0.01);
      expect(e.x + e.w, `${k} ${e.name}`).toBeLessThanOrEqual(W + 0.01);
      expect(e.y + e.h, `${k} ${e.name}`).toBeLessThanOrEqual(1080.01);
    }
  });
  it('a shared deck keeps valid chart slides only', () => {
    expect(sanitizeDeck({ slides: [{ screenChart: 'edges' }, { screenChart: 'evil' }] }).slides.map((s) => s.screenChart)).toEqual(['edges', undefined]);
  });
});

describe('frame meter', () => {
  it('reports frame rate and longest pause per test, and the display rate from still charts', () => {
    const d = screenTestDeck(media), m = new FrameMeter();
    m.watch(null, true);
    for (let i = 0; i < 100; i++) m.add(1000 / 60);
    const name = testName(d.slides.find((s) => testName(s))!)!;
    m.watch(name, false);
    for (let i = 0; i < 60; i++) m.add(i === 30 ? 300 : 20);
    const r = m.report(d);
    expect(r.refresh).toBe(60);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].name).toBe(name);
    expect(r.rows[0].fps).toBeCloseTo(60000 / 1480);
    expect(r.rows[0].worst).toBe(300);
    expect(r.total).toBeGreaterThan(6);
    expect(verdict(r.rows[0])).toBe('Watchable');
    expect(verdict({ fps: 60, worst: 20 })).toBe('Smooth');
    expect(verdict({ fps: 15, worst: 90 })).toBe('Choppy');
  });
});

describe('the test deck', () => {
  it('is identical every time it is built (presenter and audience windows each build one)', () => {
    expect(screenTestDeck(media).slides).toEqual(screenTestDeck(media).slides);
  });
  it('has unique ids, real effects and builds that point at objects on their slide', () => {
    const known = new Set([...ENTRANCE_EFFECTS, ...EXIT_EFFECTS, ...EMPHASIS_EFFECTS].map((e) => e.id as string).concat('path'));
    const d = screenTestDeck(media);
    expect(new Set(d.slides.map((s) => s.id)).size).toBe(d.slides.length);
    for (const s of d.slides) {
      const ids = s.elements.map((e) => e.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const a of s.animations) { expect(ids).toContain(a.elementId); expect(known.has(a.effect), a.effect).toBe(true); }
    }
    expect(d.slides.at(-1)!.screenChart).toBe('report');
  });
});
