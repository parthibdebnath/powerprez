// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { makeShape, makeText } from '../model/defaults';
import type { Animation, Slide, GroupElement } from '../model/types';
import { THEMES } from '../model/themes';
import { ENTRANCE_EFFECTS, EXIT_EFFECTS, EMPHASIS_EFFECTS, effectKeyframes, NO_PERSIST, LETTER_EFFECTS } from '../engine/animations';
import { STATE_EFFECTS, FOLLOW_EFFECTS, ONESHOT_EFFECTS, stateFrames, revealTargets, makeInteraction, isClickable } from '../engine/interactions';
import { transitionSpec, TRANSITIONS } from '../engine/transitions';

const theme = THEMES[0];
const bad = /NaN|undefined|Infinity/;

describe('build effect catalogue', () => {
  const el = makeShape('rect', { x: 100, y: 100, w: 300, h: 200, rot: 15 });
  const cases: [Animation['kind'], { id: string }[]][] = [['entrance', ENTRANCE_EFFECTS], ['exit', EXIT_EFFECTS], ['emphasis', EMPHASIS_EFFECTS]];
  for (const [kind, list] of cases) for (const e of list) {
    it(`${kind} ${e.id} has well-formed keyframes`, () => {
      for (const direction of ['left', 'right', 'up', 'down'] as const) {
        const a: Animation = { id: 'a', elementId: el.id, kind, effect: e.id, trigger: 'click', delay: 0, duration: 600, direction };
        const spec = effectKeyframes(a, el, 1920, 1080, NO_PERSIST, '#ff0000');
        expect(spec.keyframes.length).toBeGreaterThanOrEqual(2);
        expect(JSON.stringify(spec)).not.toMatch(bad);
        const offs = spec.keyframes.map((k) => k.offset).filter((o): o is number => typeof o === 'number');
        expect([...offs].sort((x, y) => x - y)).toEqual(offs); // WAAPI rejects unsorted offsets
      }
    });
  }
  it('3D effects keep the object’s own rotation', () => {
    const a: Animation = { id: 'a', elementId: el.id, kind: 'entrance', effect: 'flipIn', trigger: 'click', delay: 0, duration: 600, direction: 'left' };
    expect(String(effectKeyframes(a, el, 1920, 1080, NO_PERSIST).keyframes[0].transform)).toMatch(/rotate\(15deg\)$/);
  });
  it('letter effects are all listed as entrance or exit effects', () => {
    const ids = new Set([...ENTRANCE_EFFECTS, ...EXIT_EFFECTS].map((e) => e.id));
    for (const id of LETTER_EFFECTS) expect(ids.has(id)).toBe(true);
  });
});

describe('transitions', () => {
  for (const t of TRANSITIONS) it(`${t.id} spec is well-formed`, () => {
    const s = transitionSpec(t.id, 'left');
    expect(JSON.stringify(s)).not.toMatch(bad);
    for (const frames of [s.in, s.out]) {
      if (!frames) continue;
      const offs = frames.map((k) => k.offset).filter((o): o is number => typeof o === 'number');
      expect([...offs].sort((x, y) => x - y)).toEqual(offs);
    }
  });
});

describe('interactions', () => {
  const el = makeShape('ellipse', { w: 200, h: 200, flipH: true });
  it('every state effect has rest and active frames', () => {
    for (const e of STATE_EFFECTS) {
      const ix = makeInteraction('hover', e.id);
      const [a, b] = stateFrames(ix, el, theme);
      expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
      expect(Object.keys(a).length).toBeGreaterThan(0);
      expect(JSON.stringify([a, b])).not.toMatch(bad);
      if (a.transform) expect(String(a.transform)).toMatch(/scale\(-1,1\)$/);
    }
  });
  it('catalogues have unique ids and one-shots exclude persistent emphasis', () => {
    const ids = [...STATE_EFFECTS, ...FOLLOW_EFFECTS, ...ONESHOT_EFFECTS].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('growShrink');
  });
  it('move defaults to a visible offset', () => {
    expect(makeInteraction('click', 'move')).toMatchObject({ dx: 60, dy: 0 });
  });
  it('reveal targets start hidden, including objects inside groups', () => {
    const tip = makeText('Tip');
    const btn = makeShape('rect', { interactions: [makeInteraction('hover', 'reveal', { targetId: tip.id })] });
    const inner = makeShape('rect');
    inner.interactions = [makeInteraction('click', 'reveal')];
    const group = { ...makeShape('rect'), type: 'group', children: [inner], cw: 200, ch: 100 } as unknown as GroupElement;
    const ghost = makeShape('rect', { interactions: [makeInteraction('hover', 'reveal', { targetId: 'missing' })] });
    const slide = { elements: [btn, tip, group, ghost] } as unknown as Slide;
    expect([...revealTargets(slide)].sort()).toEqual([inner.id, tip.id].sort());
  });
  it('objects with links or click reactions are clickable', () => {
    expect(isClickable(makeShape('rect'))).toBe(false);
    expect(isClickable(makeShape('rect', { link: { kind: 'back' } }))).toBe(true);
    expect(isClickable(makeShape('rect', { interactions: [makeInteraction('hover', 'lift')] }))).toBe(false);
    expect(isClickable(makeShape('rect', { interactions: [makeInteraction('click', 'pulse')] }))).toBe(true);
  });
});
