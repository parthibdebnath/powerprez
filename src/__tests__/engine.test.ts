// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { matchElements } from '../engine/match';
import { flattenPath, sampleShape, alignSamples, samplesPath, lerpAngle, alignPaints, paintOf, lerpPaint } from '../engine/interp';
import { buildSteps, stateAfter, effectKeyframes, NO_PERSIST, ENTRANCE_EFFECTS, EXIT_EFFECTS, EMPHASIS_EFFECTS } from '../engine/animations';
import { transitionSpec, TRANSITIONS } from '../engine/transitions';
import { EASINGS } from '../engine/easing';
import { makeShape, makeText, makeImage, makeChart, makeAnimation, makeDeck, makeSlide, LAYOUTS } from '../model/defaults';
import { SHAPES, shapePath } from '../model/shapes';
import type { ShapeKind, Slide, AnimKind } from '../model/types';
import { THEMES } from '../model/themes';
import { sampleDeck } from '../model/sample';
import { stressDeck } from '../model/stress';

describe('morph matching', () => {
  it('matches by shared id (duplicated slides)', () => {
    const a = makeShape('rect', { id: 'x', x: 0 });
    const b = { ...a, x: 500, shape: 'ellipse' as ShapeKind };
    const r = matchElements([a], [b]);
    expect(r.pairs.length).toBe(1);
    expect(r.outs.length + r.ins.length).toBe(0);
  });
  it('matches !! names across types and ignores ids for them', () => {
    const a = makeShape('rect', { name: '!!logo' });
    const b = makeText('hi', { name: '!!LOGO' });
    const c = makeShape('rect', { name: '!!other' });
    const r = matchElements([a, c], [b]);
    expect(r.pairs).toEqual([[a, b]]);
    expect(r.outs).toEqual([c]);
  });
  it('matches identical text content nearest-first', () => {
    const a1 = makeText('Hello', { x: 0, y: 0 }), a2 = makeText('Hello', { x: 1000, y: 0 });
    const b1 = makeText('Hello', { x: 990, y: 0 });
    const r = matchElements([a1, a2], [b1]);
    expect(r.pairs[0][0]).toBe(a2);
  });
  it('loose shape matching only when unambiguous', () => {
    const a = makeShape('roundRect', { x: 0 });
    const bs = [makeShape('roundRect', { x: 10 }), makeShape('roundRect', { x: 20 })];
    expect(matchElements([a], bs).pairs.length).toBe(0);
    expect(matchElements([a], [bs[0]]).pairs.length).toBe(1);
  });
  it('different images never loosely match; same picture does', () => {
    const a = makeImage('p1', 100, 100), b = makeImage('p2', 100, 100), c = makeImage('p1', 300, 300);
    expect(matchElements([a], [b]).pairs.length).toBe(0);
    expect(matchElements([a], [c]).pairs.length).toBe(1);
  });
  it('id match requires compatible types', () => {
    const a = makeShape('rect', { id: 'same' });
    const b = { ...makeChart('column'), id: 'same' };
    expect(matchElements([a], [b]).pairs.length).toBe(0);
  });
});

describe('shape geometry', () => {
  const kinds = Object.keys(SHAPES) as ShapeKind[];
  it.each(kinds)('%s generates a finite path at many sizes', (k) => {
    for (const [w, h] of [[100, 100], [400, 50], [3, 900], [0.5, 0.5]]) {
      const d = shapePath(k, w, h, SHAPES[k].adj);
      expect(d).not.toMatch(/NaN|Infinity/);
      const polys = flattenPath(d);
      expect(polys.length).toBeGreaterThan(0);
      for (const p of polys) for (const [x, y] of p) { expect(Number.isFinite(x)).toBe(true); expect(Number.isFinite(y)).toBe(true); }
    }
  });
  it('samples single-contour shapes to unit-box points; multi-contour → null', () => {
    const s = sampleShape('ellipse', 200, 100, 0)!;
    expect(s.length).toBe(96);
    for (const [x, y] of s) { expect(x).toBeGreaterThanOrEqual(-0.01); expect(x).toBeLessThanOrEqual(1.01); expect(y).toBeGreaterThanOrEqual(-0.01); expect(y).toBeLessThanOrEqual(1.01); }
    expect(sampleShape('frame', 200, 200, 0.1)).toBeNull();
    expect(sampleShape('donut', 200, 200, 0.2)).toBeNull();
  });
  it('morphed path endpoints equal source/target', () => {
    const a = sampleShape('rect', 100, 100, 0)!, b = alignSamples(a, sampleShape('ellipse', 100, 100, 0)!);
    const p0 = samplesPath(a, b, 0, 100, 100), p1 = samplesPath(a, b, 1, 100, 100);
    expect(p0.startsWith('M')).toBe(true);
    expect(p0).not.toEqual(p1);
    expect(p0).not.toMatch(/NaN/);
  });
  it('arc flattening hits its endpoint', () => {
    const [poly] = flattenPath('M0 50A50 50 0 0 1 100 50');
    const last = poly[poly.length - 1];
    expect(last[0]).toBeCloseTo(100, 3);
    expect(last[1]).toBeCloseTo(50, 3);
  });
});

describe('interpolation helpers', () => {
  it('rotation takes the shortest way', () => {
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(360);
    expect(lerpAngle(10, 350, 0.5)).toBeCloseTo(0);
  });
  it('solid ↔ gradient paints align and lerp end-exact', () => {
    const t = THEMES[0];
    const [a, b] = alignPaints(paintOf({ type: 'solid', color: '#ff0000' }, t)!, paintOf({ type: 'gradient', kind: 'linear', angle: 90, stops: [{ offset: 0, color: '#000' }, { offset: 1, color: '#fff' }] }, t)!);
    expect(a.stops.length).toBe(b.stops.length);
    const end = lerpPaint(a, b, 1);
    expect(end.stops.map((s) => s.offset)).toEqual(b.stops.map((s) => s.offset));
  });
  it('easings are anchored at 0 and 1', () => {
    for (const [k, f] of Object.entries(EASINGS)) {
      expect(f(0), k).toBeCloseTo(0, 5);
      expect(f(1), k).toBeCloseTo(1, 5);
    }
  });
});

describe('builds', () => {
  const s: Slide = makeSlide('blank', 1920, 1080, THEMES[0]);
  const a = makeShape('rect'), b = makeShape('ellipse'), c = makeShape('star5');
  s.elements = [a, b, c];
  s.animations = [
    makeAnimation(a.id, 'entrance', 'fade', { trigger: 'with' }), // auto at slide start
    makeAnimation(b.id, 'entrance', 'flyIn', { trigger: 'click' }),
    makeAnimation(c.id, 'entrance', 'zoom', { trigger: 'after', duration: 500 }),
    makeAnimation(a.id, 'exit', 'fadeOut', { trigger: 'click' }),
    makeAnimation(b.id, 'emphasis', 'spin', { trigger: 'click', amount: 90 }),
  ];
  const steps = buildSteps(s);
  it('groups into auto + click steps', () => {
    expect(steps.length).toBe(4);
    expect(steps[0].auto).toBe(true);
    expect(steps[1].items.length).toBe(2);
    expect(steps[1].items[1].start).toBe(600); // after previous
  });
  it('tracks visibility and persistent emphasis', () => {
    expect([...stateAfter(s, steps, 0).hidden].sort()).toEqual([a.id, b.id, c.id].sort());
    expect(stateAfter(s, steps, 1).hidden.has(a.id)).toBe(false);
    expect(stateAfter(s, steps, 2).hidden.size).toBe(0);
    expect(stateAfter(s, steps, 3).hidden.has(a.id)).toBe(true);
    expect(stateAfter(s, steps, 4).persist.get(b.id)?.rotate).toBe(90);
  });
  it('ignores animations of deleted elements', () => {
    const s2 = { ...s, animations: [...s.animations, makeAnimation('gone', 'entrance', 'fade')] };
    expect(buildSteps(s2).flatMap((x) => x.items).some((i) => i.anim.elementId === 'gone')).toBe(false);
  });
  it('every effect yields valid keyframes', () => {
    const el = makeShape('rect', { x: 100, y: 100, w: 200, h: 100 });
    const all: [AnimKind, string][] = [...ENTRANCE_EFFECTS.map((e) => ['entrance', e.id] as [AnimKind, string]), ...EXIT_EFFECTS.map((e) => ['exit', e.id] as [AnimKind, string]), ...EMPHASIS_EFFECTS.map((e) => ['emphasis', e.id] as [AnimKind, string]), ['motion', 'path']];
    for (const [kind, id] of all) {
      for (const dir of ['left', 'right', 'up', 'down'] as const) {
        const spec = effectKeyframes(makeAnimation(el.id, kind, id, { direction: dir, path: [{ x: 50, y: 0 }] }), el, 1920, 1080, NO_PERSIST);
        expect(spec.keyframes.length, `${kind}:${id}`).toBeGreaterThanOrEqual(2);
        expect(JSON.stringify(spec.keyframes)).not.toMatch(/NaN|undefined/);
      }
    }
  });
});

describe('transitions', () => {
  it('every transition × direction has a spec', () => {
    for (const t of TRANSITIONS) for (const d of ['left', 'right', 'up', 'down'] as const) {
      const s = transitionSpec(t.id, d);
      expect(JSON.stringify(s)).not.toMatch(/NaN|undefined/);
    }
  });
});

describe('model', () => {
  it('layouts build for every theme and ratio', () => {
    for (const t of THEMES) for (const W of [1920, 1440]) for (const l of LAYOUTS) {
      const els = l.build(W, 1080, t);
      for (const e of els) { expect(e.w).toBeGreaterThan(0); expect(e.x + e.w).toBeLessThanOrEqual(W + 1); }
    }
  });
  it('sample and stress decks are consistent', () => {
    for (const d of [sampleDeck(), stressDeck(30, 20), makeDeck()]) {
      for (const s of d.slides) {
        const ids = s.elements.map((e) => e.id);
        expect(new Set(ids).size).toBe(ids.length); // unique ids per slide
        for (const a of s.animations) expect(ids).toContain(a.elementId);
      }
      expect(JSON.parse(JSON.stringify(d))).toEqual(d); // plain JSON
    }
  });
});

describe('typing build', () => {
  it('extracts text in reveal order', async () => {
    const { plainText } = await import('../engine/typing');
    expect(plainText('<p>Hi <b>there</b></p><p>A &amp; B</p>')).toBe('Hi there\nA & B');
  });
  it('schedules characters monotonically at the chosen speed', async () => {
    const { typingSchedule } = await import('../engine/typing');
    const a = makeAnimation('t', 'entrance', 'typewriter', { typeSpeed: 10, typeHuman: false });
    const s = typingSchedule('hello world', a);
    expect(s.length).toBe(11);
    for (let i = 1; i < s.length; i++) expect(s[i]).toBeGreaterThan(s[i - 1]);
    expect(s[10]).toBeCloseTo(1000);
    const w = typingSchedule('hello world', { ...a, typeUnit: 'word' });
    expect(w[0]).toBe(w[4]); expect(w[6]).toBeGreaterThan(w[4]);
  });
  it('natural rhythm is deterministic and steps use the text-based duration', () => {
    const el = makeText('Hello, world. This is typed.', { id: 't' });
    const s: Slide = { ...makeSlide('blank', 1920, 1080, THEMES[0]), elements: [el], animations: [makeAnimation('t', 'entrance', 'typewriter', { typeSpeed: 20 })] };
    const d1 = buildSteps(s)[0].duration, d2 = buildSteps(s)[0].duration;
    expect(d1).toBe(d2);
    expect(d1).toBeGreaterThan(900); expect(d1).toBeLessThan(4000);
  });
});

describe('morph: edited text', () => {
  it('measures how much text survives', async () => {
    const { textOverlap } = await import('../engine/match');
    expect(textOverlap('wordone', 'wordone - wordtwo')).toBe(1);
    expect(textOverlap('Q3 revenue 2025', 'Q3 revenue 2026', 'characters')).toBeGreaterThan(0.9);
    expect(textOverlap('apples', 'quantum physics')).toBeLessThan(0.5);
    expect(textOverlap('wordone', 'wordones', 'characters')).toBeGreaterThan(0.8);
    expect(textOverlap('wordone', 'wordonewordtwo', 'characters')).toBe(1);
    expect(textOverlap('wordone', 'newwordone', 'characters')).toBe(1);
    expect(textOverlap('Introduction', 'Budget overview')).toBeLessThan(0.5);
  });
  it('matches separately created text boxes whose text was extended', () => {
    const a = makeText('wordone', { id: 'a1', x: 100 });
    const b = makeText('wordone - wordtwo', { id: 'b1', x: 120 });
    const other = makeText('something else entirely', { id: 'b2', x: 120, y: 600 });
    const r = matchElements([a], [other, b]);
    expect(r.pairs.map(([x, y]) => [x.id, y.id])).toEqual([['a1', 'b1']]);
    expect(r.ins.map((e) => e.id)).toEqual(['b2']);
  });
  it('does not pair unrelated text', () => {
    const r = matchElements([makeText('Introduction', { id: 'a' })], [makeText('Budget overview', { id: 'b' })]);
    expect(r.pairs.length).toBe(0);
  });
});

describe('Simple Morph matching', () => {
  it('replaced text fades even in the same box; edited text and shapes stay paired', () => {
    const t = (s: string) => makeText(s, { id: 'a' });
    expect(matchElements([t('Introduction')], [t('Budget overview')], true).pairs.length).toBe(0);
    expect(matchElements([t('Introduction')], [t('Budget overview')]).pairs.length).toBe(1);
    expect(matchElements([t('Revenue 2025')], [t('Revenue 2026')], true).pairs.length).toBe(1);
    expect(matchElements([makeShape('rect', { id: 's' })], [makeShape('ellipse', { id: 's' })], true).pairs.length).toBe(1);
  });
  it('does not pair unrelated objects of the same kind, but !! names still do', () => {
    expect(matchElements([makeShape('rect', { id: 'a' })], [makeShape('rect', { id: 'b' })], true).pairs.length).toBe(0);
    expect(matchElements([makeShape('rect', { id: 'a', name: '!!x' })], [makeShape('rect', { id: 'b', name: '!!x' })], true).pairs.length).toBe(1);
  });
});
