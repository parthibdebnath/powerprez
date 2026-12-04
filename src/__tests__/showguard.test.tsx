// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, createElement as h, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ShowGuard } from '../present/ShowGuard';
import { ownTextBlock, ownTextBlocks } from '../render/ownText';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, host: HTMLElement;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

/** A stand-in player: shows a slide; fails (`fails[i]` more times) while on slide i. */
function setup(fails: Record<number, number>, total = 6) {
  const starts: number[] = [];
  let go: (i: number) => void = () => {};
  function FakePlayer({ start, track }: { start: number; track: (i: number) => void }) {
    const [at, setAt] = useState(start);
    if (starts[starts.length - 1] !== start || !starts.length) starts.push(start);
    go = (i) => act(() => setAt(i));
    track(at);
    if ((fails[at] ?? 0) > 0) { fails[at]--; throw new Error('boom at ' + at); }
    return h('div', null, `slide ${at}`);
  }
  const render = (start: number) => act(() => root.render(h(ShowGuard, { start, total, safe: (st: number) => h('div', null, `safe ${st}`), children: (st: number, k: number, track: (i: number) => void) => h(FakePlayer, { key: k, start: st, track }) })));
  return { starts, go: (i: number) => go(i), render };
}
const ALWAYS = 1e9;

describe('the slideshow keeps going when something fails', () => {
  it('starts again on the slide it was showing', () => {
    const t = setup({ 3: 2 });
    t.render(0);
    t.go(3);
    expect(t.starts).toEqual([0, 3]);
    expect(host.textContent).toBe('slide 3');
  });
  it('skips a slide that keeps failing', () => {
    const t = setup({ 2: ALWAYS });
    t.render(2);
    expect(t.starts[t.starts.length - 1]).toBe(3);
    expect(host.textContent).toBe('slide 3');
  });
  it('falls back to safe mode when the last slide keeps failing', () => {
    const t = setup({ 5: ALWAYS });
    t.render(5);
    expect(Math.max(...t.starts)).toBe(5);
    expect(host.textContent).toBe('safe 5');
  });
  it('falls back to safe mode when every slide fails', () => {
    const t = setup({ 0: ALWAYS, 1: ALWAYS, 2: ALWAYS, 3: ALWAYS, 4: ALWAYS, 5: ALWAYS });
    t.render(0);
    expect(host.textContent).toMatch(/^safe \d$/);
  });
});

describe('own text of an object', () => {
  it('skips the copies a glass lens holds of the text beneath it', () => {
    document.body.innerHTML = `
      <div class="el" data-el="lens">
        <div class="glass-lens"><div data-glass-mirror="2"><div class="el" data-mirror="under"><div class="tb">under</div></div></div></div>
        <div class="tb">own</div>
      </div>`;
    const lens = document.querySelector('[data-el="lens"]')!;
    expect(ownTextBlock(lens)?.textContent).toBe('own');
    expect(ownTextBlocks(lens).map((n) => n.textContent)).toEqual(['own']);
    // a copy that is itself inside a lens still finds its own text
    const copy = document.querySelector('[data-mirror="under"]')!;
    expect(ownTextBlock(copy)?.textContent).toBe('under');
  });
});
