// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { toParent, fromParent, worldBox, setWorldBox, fitGroup, pathTo, type RB } from '../model/groupGeom';
import type { GroupElement, SlideElement } from '../model/types';
import { makeShape, makeDeck } from '../model/defaults';
import { useEditor, loadDeck, select, enterGroup, exitGroup, updateElements, undo } from '../store/editor';
import * as C from '../editor/commands';

const close = (a: RB, b: RB, p = 5) => {
  expect(a.x).toBeCloseTo(b.x, p); expect(a.y).toBeCloseTo(b.y, p);
  expect(a.w).toBeCloseTo(b.w, p); expect(a.h).toBeCloseTo(b.h, p);
  expect(((a.rot - b.rot) % 360 + 540) % 360 - 180).toBeCloseTo(0, p);
};

function grp(p: Partial<GroupElement>, children: SlideElement[]): GroupElement {
  return { id: 'g', name: 'Group', type: 'group', x: 100, y: 100, w: 400, h: 200, rot: 0, opacity: 1, shadow: null, cw: 400, ch: 200, children, ...p };
}

describe('group coordinate maps', () => {
  const variants: Partial<GroupElement>[] = [
    {}, { rot: 30 }, { rot: -135 }, { flipH: true }, { flipV: true }, { flipH: true, flipV: true, rot: 45 },
    { w: 800, h: 100 }, // pending scale (w ≠ cw)
    { rot: 20, flipH: true, w: 600, h: 300 },
  ];
  it.each(variants.map((v, i) => [i, v]))('fromParent ∘ toParent = identity (%i)', (_i, v) => {
    const g = grp(v as Partial<GroupElement>, []);
    for (const b of [{ x: 10, y: 20, w: 50, h: 40, rot: 0 }, { x: 300, y: 150, w: 90, h: 10, rot: 77 }]) {
      close(fromParent(toParent(b, g), g), b);
      close(toParent(fromParent(b, g), g), b);
    }
  });
  it('unrotated group is a plain translation', () => {
    const b = toParent({ x: 10, y: 20, w: 30, h: 40, rot: 5 }, grp({}, []));
    close(b, { x: 110, y: 120, w: 30, h: 40, rot: 5 });
  });
  it('nested world boxes round-trip through setWorldBox', () => {
    const child = makeShape('rect', { id: 'c', x: 20, y: 30, w: 60, h: 40, rot: 10 });
    const inner = grp({ id: 'gi', x: 50, y: 20, w: 200, h: 100, cw: 200, ch: 100, rot: 25 }, [child]);
    const outer = grp({ id: 'go', rot: -40, flipH: true }, [inner]);
    const els: SlideElement[] = [outer];
    expect(pathTo(els, 'c')!.map((g) => g.id)).toEqual(['go', 'gi']);
    const wb = worldBox(els, 'c')!;
    setWorldBox(els, 'c', { ...wb, x: wb.x + 33, y: wb.y - 12 });
    const wb2 = worldBox(els, 'c')!;
    close(wb2, { ...wb, x: wb.x + 33, y: wb.y - 12 }, 4);
  });
  it('fitGroup tightens bounds without moving anything on the slide', () => {
    const a = makeShape('rect', { id: 'a', x: 50, y: 40, w: 100, h: 100 });
    const b = makeShape('ellipse', { id: 'b', x: 500, y: 300, w: 80, h: 60, rot: 30 });
    for (const v of [{}, { rot: 33 }, { flipH: true, rot: -70 }, { w: 500, h: 250 }]) {
      const g = grp(v as Partial<GroupElement>, [structuredClone(a), structuredClone(b)]);
      const els: SlideElement[] = [g];
      const before = ['a', 'b'].map((id) => worldBox(els, id)!);
      fitGroup(g);
      const after = ['a', 'b'].map((id) => worldBox(els, id)!);
      before.forEach((bb, i) => close(after[i], bb, 4));
      expect(Math.min(...g.children.map((c) => c.x))).toBeCloseTo(0, 6);
      expect(g.cw).toBeCloseTo(g.w, 6);
    }
  });
});

describe('editing inside groups (store + commands)', () => {
  const slide = () => useEditor.getState().deck!.slides.find((s) => s.id === useEditor.getState().slideId)!;
  beforeEach(() => {
    const d = makeDeck('white');
    d.slides[0].elements = [];
    loadDeck(d, d.id);
    C.insertElements([makeShape('rect', { id: 'a', x: 100, y: 100, w: 100, h: 100 }), makeShape('ellipse', { id: 'b', x: 400, y: 300, w: 100, h: 100 })]);
    select(['a', 'b']);
    C.group();
  });
  const g = () => slide().elements[0] as GroupElement;

  it('selecting a child enters its group; selecting top-level leaves it', () => {
    select(['a']);
    expect(useEditor.getState().groupPath).toEqual([g().id]);
    select([g().id]);
    expect(useEditor.getState().groupPath).toEqual([]);
  });
  it('moving a child refits the group and keeps its sibling still', () => {
    enterGroup(g().id);
    select(['a']);
    const bBefore = worldBox(slide().elements, 'b')!;
    C.nudge(-50, -40);
    const aW = worldBox(slide().elements, 'a')!;
    expect(aW.x).toBeCloseTo(50); expect(aW.y).toBeCloseTo(60);
    close(worldBox(slide().elements, 'b')!, bBefore, 4);
    expect(g().x).toBeCloseTo(50); expect(g().y).toBeCloseTo(60);
    expect(g().w).toBeCloseTo(450);
  });
  it('works the same inside a rotated group', () => {
    C.setWorldGeometry([g().id], (b) => ({ ...b, rot: 30 }));
    enterGroup(g().id);
    select(['a']);
    const a0 = worldBox(slide().elements, 'a')!, b0 = worldBox(slide().elements, 'b')!;
    C.nudge(25, 0);
    const a1 = worldBox(slide().elements, 'a')!;
    expect(a1.x - a0.x).toBeCloseTo(25, 4);
    expect(a1.y - a0.y).toBeCloseTo(0, 4);
    close(worldBox(slide().elements, 'b')!, b0, 4);
  });
  it('delete inside a group; deleting the last child removes the group', () => {
    enterGroup(g().id);
    select(['a']); C.deleteSelection();
    expect(g().children.map((c) => c.id)).toEqual(['b']);
    select(['b']); C.deleteSelection();
    expect(slide().elements.length).toBe(0);
    expect(useEditor.getState().groupPath).toEqual([]);
  });
  it('duplicate inside stays inside; z-order works within the group', () => {
    enterGroup(g().id);
    select(['a']);
    C.duplicateSelection();
    expect(g().children.length).toBe(3);
    const dup = useEditor.getState().selection[0];
    C.arrange('back');
    expect(g().children[0].id).toBe(dup);
  });
  it('ungroup of a rotated, flipped group keeps every object in place', () => {
    C.setWorldGeometry([g().id], (b) => ({ ...b, rot: 40 }));
    updateElements([g().id], (x) => { x.flipH = true; });
    const before = ['a', 'b'].map((id) => worldBox(slide().elements, id)!);
    select([g().id]);
    C.ungroup();
    const after = ['a', 'b'].map((id) => worldBox(slide().elements, id)!);
    before.forEach((b, i) => { expect(after[i].x + after[i].w / 2).toBeCloseTo(b.x + b.w / 2, 4); expect(after[i].y + after[i].h / 2).toBeCloseTo(b.y + b.h / 2, 4); });
  });
  it('undo restores the group and exitGroup selects it', () => {
    enterGroup(g().id);
    select(['a']);
    C.nudge(10, 10);
    undo();
    expect(worldBox(slide().elements, 'a')!.x).toBeCloseTo(100);
    exitGroup();
    expect(useEditor.getState().selection).toEqual([g().id]);
  });
  it('animations on objects inside groups survive grouping', () => {
    C.ungroup();
    select(['a']);
    C.addAnimation('entrance', 'fade');
    select(['a', 'b']);
    C.group();
    expect(slide().animations.length).toBe(1);
  });
});
