// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { stripInline, setListType, listTypeOf } from '../editor/textOps';
import { replaceInHtml } from '../editor/FindSheet';
import { mixColor, parseColor, resolveColor, hexToHsv, hsvToHex, aabb, unionBox, rotatePt } from '../model/util';
import { resizeBox } from '../editor/geometry';
import { THEMES } from '../model/themes';
import { useEditor, loadDeck, update, undo, redo, beginGesture, endGesture, updateElements, select } from '../store/editor';
import { makeDeck, makeShape, textBody, textStyle } from '../model/defaults';
import { bodyFormat, mapHtmlSizes, pointAt, posOf } from '../editor/textFormat';
import * as C from '../editor/commands';
import { usedAssets } from '../model/assets';
import { migrateDeck } from '../model/migrate';
import type { Deck } from '../model/types';

describe('text operations', () => {
  it('strips conflicting inline styles', () => {
    expect(stripInline('<p><span style="font-size: 20px; color: red">a</span></p>', ['fontSize'])).toBe('<p><span style="color: red;">a</span></p>');
    expect(stripInline('<p><b>a</b></p>', ['fontWeight'])).toBe('<p>a</p>');
  });
  it('converts list types both ways', () => {
    const ul = setListType('<p>a</p><p>b</p>', 'ul');
    expect(ul).toBe('<ul><li>a</li><li>b</li></ul>');
    expect(listTypeOf(ul)).toBe('ul');
    expect(setListType(ul, 'none')).toBe('<p>a</p><p>b</p>');
    expect(setListType(ul, 'ol')).toBe('<ol><li>a</li><li>b</li></ol>');
  });
  it('find/replace keeps formatting', () => {
    const r = replaceInHtml('<p>The <b>cat</b> and the cat</p>', /cat/g, 'dog');
    expect(r.n).toBe(2);
    expect(r.html).toBe('<p>The <b>dog</b> and the dog</p>');
  });
});

describe('colors & geometry', () => {
  it('parses and mixes colors', () => {
    expect(parseColor('#ff0000')).toEqual([255, 0, 0, 1]);
    expect(parseColor('rgba(0, 0, 0, 0.5)')[3]).toBe(0.5);
    expect(mixColor('#000', '#fff', 0)).toBe('#000');
    expect(mixColor('#000', '#fff', 1)).toBe('#fff');
    expect(mixColor('rgba(255,0,0,0)', '#ff0000', 0.5)).toBe('rgba(255,0,0,0.5)'); // no black fringe
    expect(resolveColor('@accent1', THEMES[0])).toBe(THEMES[0].colors.accent1);
    expect(resolveColor('@text/50', THEMES[0])).toMatch(/rgba\(.+0\.5\)/);
  });
  it('hsv round-trips', () => {
    for (const c of ['#ff3b30', '#34c759', '#007aff', '#808080']) expect(hsvToHex(...hexToHsv(c))).toBe(c);
  });
  it('resize keeps the opposite corner fixed even when rotated', () => {
    const b = { x: 100, y: 100, w: 200, h: 100, rot: 30 };
    const c = { x: 200, y: 150 };
    const nw = rotatePt({ x: 100, y: 100 }, c, 30);
    const seDrag = rotatePt({ x: 400, y: 260 }, c, 30);
    const r = resizeBox(b, 'se', seDrag);
    const nc = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    const nw2 = rotatePt({ x: r.x, y: r.y }, nc, 30);
    expect(nw2.x).toBeCloseTo(nw.x, 6);
    expect(nw2.y).toBeCloseTo(nw.y, 6);
    expect(r.w).toBeCloseTo(300, 6);
    expect(r.h).toBeCloseTo(160, 6);
  });
  it('rotated bounds', () => {
    const b = aabb({ x: 0, y: 0, w: 100, h: 100, rot: 45 });
    expect(b.w).toBeCloseTo(141.42, 1);
    expect(unionBox([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 5, w: 10, h: 10 }])).toEqual({ x: 0, y: 0, w: 30, h: 15 });
  });
});

describe('editor store & commands', () => {
  let d: Deck;
  beforeEach(() => {
    d = makeDeck('white');
    loadDeck(d, d.id);
  });
  const slide = () => useEditor.getState().deck!.slides.find((s) => s.id === useEditor.getState().slideId)!;

  it('undo / redo restore exact states', () => {
    const before = useEditor.getState().deck;
    C.insertShape('star5');
    const after = useEditor.getState().deck;
    expect(slide().elements.length).toBe(3);
    undo();
    expect(useEditor.getState().deck).toBe(before);
    redo();
    expect(useEditor.getState().deck).toBe(after);
  });
  it('a gesture is a single undo step', () => {
    C.insertShape('rect');
    const id = useEditor.getState().selection[0];
    const n = useEditor.getState().past.length;
    beginGesture();
    for (let i = 0; i < 30; i++) updateElements([id], (e) => { e.x += 1; });
    endGesture();
    expect(useEditor.getState().past.length).toBe(n + 1);
    undo();
    expect(slide().elements.find((e) => e.id === id)!.x).toBe(slide().elements.find((e) => e.id === id)!.x);
  });
  it('coalesces keyed edits (slider drags, typing)', () => {
    C.insertShape('rect');
    const id = useEditor.getState().selection[0];
    const n = useEditor.getState().past.length;
    for (let i = 0; i < 10; i++) updateElements([id], (e) => { e.opacity = i / 10; }, { key: 'opacity' });
    expect(useEditor.getState().past.length).toBe(n + 1);
  });
  it('group → ungroup round-trips geometry', () => {
    const a = makeShape('rect', { x: 100, y: 100, w: 100, h: 100 }), b = makeShape('ellipse', { x: 400, y: 300, w: 50, h: 80, rot: 20 });
    C.insertElements([a, b]);
    C.group();
    expect(slide().elements.filter((e) => e.type === 'group').length).toBe(1);
    C.ungroup();
    const a2 = slide().elements.find((e) => e.id === a.id)!, b2 = slide().elements.find((e) => e.id === b.id)!;
    expect([a2.x, a2.y, a2.w, a2.h]).toEqual([100, 100, 100, 100]);
    expect(b2.x).toBeCloseTo(400); expect(b2.rot).toBeCloseTo(20);
  });
  it('z-order, align, distribute, duplicate, delete', () => {
    const els = [0, 1, 2].map((i) => makeShape('rect', { x: i * 300 + (i === 1 ? 50 : 0), y: i * 10, w: 100, h: 100 }));
    C.insertElements(els);
    C.distribute('h');
    const xs = els.map((e) => slide().elements.find((x) => x.id === e.id)!.x);
    expect(xs[1] - xs[0]).toBeCloseTo(xs[2] - xs[1]);
    C.align('top');
    expect(new Set(els.map((e) => slide().elements.find((x) => x.id === e.id)!.y)).size).toBe(1);
    select([els[0].id]);
    C.arrange('front');
    expect(slide().elements[slide().elements.length - 1].id).toBe(els[0].id);
    C.duplicateSelection();
    const dupId = useEditor.getState().selection[0];
    expect(dupId).not.toBe(els[0].id);
    C.deleteSelection();
    expect(slide().elements.some((e) => e.id === dupId)).toBe(false);
  });
  it('duplicateSlides keeps element ids (Morph relies on it)', () => {
    const ids = slide().elements.map((e) => e.id);
    C.duplicateSlides();
    expect(useEditor.getState().deck!.slides.length).toBe(2);
    expect(slide().elements.map((e) => e.id)).toEqual(ids);
  });
  it('cannot delete the last slide; deleting removes dangling animations', () => {
    C.deleteSlides();
    expect(useEditor.getState().deck!.slides.length).toBe(1);
    C.insertShape('rect');
    C.addAnimation('entrance', 'fade');
    expect(slide().animations.length).toBe(1);
    C.deleteSelection();
    expect(slide().animations.length).toBe(0);
  });
  it('locked elements survive delete', () => {
    C.insertShape('rect');
    const id = useEditor.getState().selection[0];
    C.setLocked(true);
    C.deleteSelection();
    expect(slide().elements.some((e) => e.id === id)).toBe(true);
  });
  it('setTextStyle strips overrides', () => {
    const t = slide().elements[0];
    select([t.id]);
    update((dd) => { const e = dd.slides[0].elements[0]; if (e.type === 'text') e.text.html = '<p><span style="font-size: 10px">x</span></p>'; });
    C.setTextStyle({ fontSize: 99 });
    const e = slide().elements[0];
    expect(e.type === 'text' && e.text.style.fontSize).toBe(99);
    expect(e.type === 'text' && e.text.html).not.toMatch(/font-size/);
  });
  it('migrate fills missing fields', () => {
    const m = migrateDeck({ slides: [{ id: 's', elements: [] }] } as unknown as Deck);
    expect(m.width).toBe(1920);
    expect(m.slides[0].transition.type).toBe('none');
    expect(m.settings.loop).toBe(false);
  });
});

describe('what text really looks like', () => {
  const body = (html: string, style = {}) => textBody(html, { fontSize: 80, ...style });
  it('uses the overrides in the text, not the base style', () => {
    const f = bodyFormat(body('<p><span style="font-size: 36px; color: rgb(1, 2, 3)"><b>Hi</b></span></p>'));
    expect([f.fontSize, f.color, f.fontWeight]).toEqual([36, 'rgb(1, 2, 3)', 700]);
    expect(bodyFormat(body('<p>Hi</p>')).fontSize).toBe(80);
  });
  it('null where it differs', () => {
    const f = bodyFormat(body('<p><span style="font-size: 36px">a</span>b</p>'));
    expect(f.fontSize).toBe(null);
    expect(f.fontWeight).toBe(400);
  });
  it('empty text keeps the format it would be typed with', () => {
    expect(bodyFormat(body('<p><span style="font-size: 36px"><br></span></p>')).fontSize).toBe(36);
  });
  it('steps each size from its own', () => {
    expect(mapHtmlSizes('<p><span style="font-size: 36px">a</span>b</p>', textStyle(), (n) => n + 1)).toContain('37px');
  });
  it('positions survive rewriting', () => {
    const a = document.createElement('div'), b = document.createElement('div');
    a.innerHTML = '<p>ab<span>cd</span></p><p><br></p><p>ef</p>';
    b.innerHTML = '<p>abcd</p><p><br></p><p>ef</p>';
    const p = posOf(a, a.querySelector('span')!.firstChild!, 1);
    expect(pointAt(b, p)).toEqual([b.firstChild!.firstChild, 3]);
    expect(pointAt(b, posOf(a, a.children[1], 0))).toEqual([b.children[1], 0]);
    expect(pointAt(b, posOf(a, a.children[2].firstChild!, 0))).toEqual([b.children[2].firstChild, 0]);
  });
  it('list changes keep the format of each line', () => {
    expect(setListType('<ul><li style="font-size: 30px">a</li></ul>', 'none')).toBe('<p style="font-size: 30px">a</p>');
  });
});

describe('copies and media', () => {
  it('only media in use leaves with a deck, sounds and backgrounds included', () => {
    const d = makeDeck();
    const a = (id: string) => ({ id, mime: 'image/png', name: id, size: 1 });
    d.assets = { used: a('used'), bg: a('bg'), snd: a('snd'), gone: a('gone') };
    d.slides[0].elements.push(makeShape('rect', { fill: { type: 'image', assetId: 'used' } as never }));
    d.slides[0].background = { type: 'image', assetId: 'bg' } as never;
    d.slides[0].transition.sound = { assetId: 'snd', volume: 1, when: 'with' };
    expect(Object.keys(usedAssets(d)).sort()).toEqual(['bg', 'snd', 'used']);
  });
  it('duplicating a button and its tooltip keeps them together', () => {
    const d = makeDeck();
    d.slides[0].elements = [makeShape('rect', { id: 'btn', interactions: [{ id: 'i', trigger: 'hover', effect: 'reveal', targetId: 'tip', duration: 200 }] }), makeShape('rect', { id: 'tip' })];
    loadDeck(d, 'x');
    select(['tip', 'btn']);
    C.duplicateSelection();
    const [, , b2, t2] = useEditor.getState().deck!.slides[0].elements;
    expect(b2.interactions![0].targetId).toBe(t2.id);
    expect(b2.interactions![0].id).not.toBe('i');
  });
});
