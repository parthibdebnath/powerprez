// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { autoStep, defaultRange, fieldBody, fracOf, knobFrac, rangeProblem, sliderLayout, sliderOf, sliderText, snapRaw, snapTo, stepFrom, valueAt, type SliderSpec } from '../engine/slider';
import { parseNumber } from '../engine/formula';
import { shownAnswer, withAnswer } from '../render/live';
import { makeDeck, makeShape, makeText, textBody } from '../model/defaults';
import type { InputField, SliderRange, TextElement } from '../model/types';
import { loadDeck, undo, useEditor } from '../store/editor';
import { setAnswerField, setAnswerKind, setSliderRange } from '../editor/liveValues';

const S = (from: number, to: number, step?: number): SliderSpec => sliderOf(field({ from, to, step }))!;
const field = (slider: SliderRange | null, p: Partial<InputField> = {}): InputField => ({ varId: 'g', kind: 'number', slider, ...p });

describe('slider values', () => {
  it('stops at every step and always at both ends', () => {
    const s = S(0, 100, 30);
    expect([0, 14, 15, 44, 60, 94, 95, 96, 100, 500, -5].map((v) => snapTo(s, v))).toEqual([0, 0, 30, 30, 60, 90, 100, 100, 100, 100, 0]);
    expect(valueAt(s, 0)).toBe(0);
    expect(valueAt(s, 1)).toBe(100);
    expect(snapTo(S(0, 10, 50), 4)).toBe(0); // a step longer than the slider: just the ends
    expect(snapTo(S(0, 10, 50), 6)).toBe(10);
  });
  it('has no floating-point leftovers', () => {
    const s = S(0, 1, 0.1);
    for (let i = 0; i <= 10; i++) expect(String(valueAt(s, i / 10))).toBe(String(i / 10));
    expect(snapTo(s, 0.15)).toBe(0.2);
    expect(Object.is(snapTo(S(-1, 1, 0.5), -0.1), 0)).toBe(true);
    expect(snapTo(S(0.25, 2.25, 0.5), 1)).toBe(1.25);
  });
  it('can run downwards or below zero', () => {
    const s = S(100, 0, 30);
    expect([100, 71, 12, 4].map((v) => snapTo(s, v))).toEqual([100, 70, 10, 0]);
    expect(fracOf(s, 100)).toBe(0);
    expect(valueAt(s, 0.7)).toBe(40);
    expect(valueAt(S(-50, 50), 0.25)).toBe(-25);
  });
  it('picks a suitable step', () => {
    expect([[0, 100], [1, 10], [0, 500], [0, 1000], [0, 1e6], [1900, 2026], [0, 1], [0, 2.5], [10, 0]].map(([a, b]) => autoStep(a, b)))
      .toEqual([1, 1, 1, 10, 10000, 1, 0.01, 0.01, 1]);
  });
  it('every stop survives being written down and read back', () => {
    for (const s of [S(0, 100), S(0, 1e6, 2500), S(-20000, 20000, 0.5), S(0, 1, 0.001), S(1e14, 1e15), S(0.5, -0.5, 0.01), S(0, 1e-6)]) {
      for (let i = 0; i <= 50; i++) { const n = valueAt(s, i / 50); expect(parseNumber(sliderText(s, n))).toBe(n); }
    }
  });
  it('moves by whole stops from the keyboard, up meaning larger', () => {
    const s = S(0, 100, 30);
    expect(stepFrom(s, '', 1)).toBe('0');
    expect(stepFrom(s, '90', 1)).toBe('100');
    expect(stepFrom(s, '100', 1)).toBe('100');
    expect(stepFrom(s, '100', -1)).toBe('90');
    expect(stepFrom(s, '0', -1)).toBe('0');
    expect(stepFrom(s, '$60', 10)).toBe('100');
    expect(stepFrom(S(100, 0, 30), '70', 1)).toBe('100');
    expect(stepFrom(S(100, 0, 30), '10', -1)).toBe('0');
  });
  it('takes typed numbers to the nearest stop', () => {
    expect(snapRaw(S(0, 100), '42.4')).toBe('42');
    expect(snapRaw(S(0, 5e6), '2.21m')).toBe('2,210,000');
    expect(snapRaw(S(0, 100), '$900')).toBe('100');
    expect(snapRaw(S(0, 100), 'abc')).toBeNull();
    expect(knobFrac(S(0, 100), 'abc')).toBe(0);
    expect(knobFrac(S(50, 100), undefined)).toBe(0);
    expect(knobFrac(S(0, 100), '900')).toBe(1);
  });
  it('shows years plainly, big numbers grouped, and the chosen format', () => {
    expect(sliderText(S(1900, 2026), 1999)).toBe('1999');
    expect(sliderText(S(0, 1e6), 250000)).toBe('250,000');
    expect(sliderText(S(0, 1), 0.5)).toBe('0.5');
    expect(shownAnswer(field({ from: 0, to: 5000 }, { format: '$#,##0' }), '1200')).toBe('$1,200');
    expect(shownAnswer(field({ from: 0, to: 5000 }), 'oops')).toBe('oops');
  });
  it('refuses unusable ranges, also from damaged or hostile decks', () => {
    expect(rangeProblem({ from: 1, to: 1 })).toMatch(/different/);
    expect(rangeProblem({ from: 0, to: 1e16 })).toMatch(/too big/);
    expect(rangeProblem({ from: 0, to: 10, step: 0 })).toMatch(/step/i);
    expect(rangeProblem({ from: 10, to: 0 })).toBeNull();
    for (const bad of [{ from: 1, to: 1 }, { from: NaN, to: 1 }, { from: '0', to: 5 }, { from: 0 }, 'x', 7, { from: 0, to: Infinity }]) expect(sliderOf(field(bad as never))).toBeNull();
    expect(sliderOf(field({ from: 0, to: 10 }, { kind: 'text' }))).toBeNull();
    expect(S(0, 100, -5).step).toBe(1);
    expect(S(0, 100, 'x' as never).step).toBe(1);
  });
  it('offers a range that fits the preview', () => {
    expect(defaultRange('50')).toEqual({ from: 0, to: 100 });
    expect(defaultRange('')).toEqual({ from: 0, to: 100 });
    expect(defaultRange('249')).toEqual({ from: 0, to: 500 });
    expect(defaultRange('$2.2m')).toEqual({ from: 0, to: 5000000 });
    expect(defaultRange('-30')).toEqual({ from: -100, to: 100 });
    expect(rangeProblem(defaultRange('9e15'))).toBeNull();
  });
});

describe('slider layout', () => {
  const box = (autofit: 'none' | 'resize', h: number) => makeText('Guess', { h, text: textBody('Guess', { fontSize: 60 }, { autofit }), input: field({ from: 0, to: 100 }) });
  it('makes room under the text, the same object each time', () => {
    const el = box('resize', 200);
    const b = fieldBody(el)!;
    expect(b.padding[2]).toBeGreaterThan(el.text.padding[2] + 60);
    expect(fieldBody(el)).toBe(b);
    expect(fieldBody({ ...el, input: null })).toBe(el.text);
  });
  it('stays inside the box, however small or oddly shaped', () => {
    for (const el of [box('none', 60), box('none', 10), box('none', 400), makeShape('ellipse', { w: 300, h: 200, input: field({ from: 0, to: 9 }) }), makeShape('triangle', { w: 30, h: 30, input: field({ from: 0, to: 9 }) })]) {
      const l = sliderLayout(el.text!, el.w, el.h, undefined);
      expect(l.x1).toBeGreaterThan(l.x0);
      expect(l.r).toBeGreaterThan(0);
      expect(l.y + l.r).toBeLessThanOrEqual(el.h + 0.01);
    }
  });
  it('keeps text that shows the answer itself', () => {
    const el = makeText('x', { input: field({ from: 0, to: 100 }) });
    const own = { ...el, text: { ...el.text, html: '<p>{{ guess }} people</p>' } } as TextElement;
    expect(withAnswer(own, own.input!, '7')).toBe(own);
    expect(withAnswer(el, el.input!, '7').text.html).toContain('7');
    const typed = { ...own.input!, slider: null };
    expect(withAnswer({ ...own, input: typed }, typed, '7').text.html).not.toContain('people');
  });
});

describe('sliders in the editor', () => {
  const el = () => useEditor.getState().deck!.slides[0].elements.find((e) => e.id === 'f')!;
  const preview = () => useEditor.getState().deck!.variables![0].value;
  beforeEach(() => {
    const d = makeDeck();
    d.slides[0].elements = [makeShape('rect', { id: 'f', h: 120 })];
    loadDeck(d, 'doc' + Math.random());
    useEditor.setState({ slideId: d.slides[0].id });
    setAnswerField(el(), true);
  });
  it('turns on and off, giving the box room and taking it back', () => {
    setAnswerKind(el(), 'slider');
    expect(el().input).toMatchObject({ kind: 'number', slider: { from: 0, to: 100 } });
    expect(el().h).toBeGreaterThan(160);
    setSliderRange(el(), { from: 10, to: 20 });
    setAnswerKind(el(), 'slider'); // already one: nothing changes
    expect(el().input!.slider).toEqual({ from: 10, to: 20 });
    setAnswerKind(el(), 'text');
    expect(el().h).toBeCloseTo(120);
    expect(sliderOf(el().input)).toBeNull();
    setAnswerKind(el(), 'slider');
    expect(el().input!.slider).toEqual({ from: 10, to: 20 }); // remembered
    setAnswerKind(el(), 'number');
    expect(el().input).toMatchObject({ kind: 'number', slider: null });
    undo();
    expect(sliderOf(el().input)).toMatchObject({ from: 10, to: 20 });
  });
  it('keeps the preview within the range, in one undo step', () => {
    setAnswerKind(el(), 'slider');
    expect(setSliderRange(el(), { to: 40 })).toBe(true);
    expect(preview()).toBe('40');
    undo();
    expect(preview()).toBe('50');
    expect(el().input!.slider).toEqual({ from: 0, to: 100 });
  });
  it('refuses a bad range and can go back to the automatic step', () => {
    setAnswerKind(el(), 'slider');
    expect(setSliderRange(el(), { to: 0 })).toBe(false);
    expect(setSliderRange(el(), { step: 0 })).toBe(false);
    expect(el().input!.slider).toEqual({ from: 0, to: 100 });
    expect(setSliderRange(el(), { step: 25 })).toBe(true);
    expect(sliderOf(el().input)!.step).toBe(25);
    expect(setSliderRange(el(), { step: null })).toBe(true);
    expect(el().input!.slider).toEqual({ from: 0, to: 100 });
  });
});
