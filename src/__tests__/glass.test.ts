// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { sanitizeDeck } from '../render/sanitize';
import { GLASS_PRESETS } from '../render/Glass';

describe('liquid glass in untrusted decks', () => {
  it('keeps numbers in range and drops unsafe values', () => {
    const deck = sanitizeDeck({ slides: [{ elements: [{ type: 'shape', glass: { magnify: 99, refraction: -3, frost: '1px) url(https://x.test/a', tint: 'red;background:url(x)', tintAmount: 0.5, rim: 2, depth: 'x' } }], animations: [{ gait: 'fly', gaitSize: 1e9, gaitCount: -4 }] }] });
    const g = deck.slides[0].elements[0].glass as Record<string, unknown>;
    expect(g).toEqual({ magnify: 4, refraction: 0, frost: 0, tint: '#ffffff', tintAmount: 0.5, rim: 1, depth: 0.3 });
    const a = deck.slides[0].animations[0] as Record<string, unknown>;
    expect(a.gait).toBeUndefined();
    expect(a.gaitSize).toBe(2000);
    expect(a.gaitCount).toBe(0);
  });
  it('presets are complete and in range', () => {
    for (const p of GLASS_PRESETS) {
      expect(p.glass.magnify).toBeGreaterThanOrEqual(1);
      for (const k of ['refraction', 'tintAmount', 'rim', 'depth'] as const) expect(p.glass[k]).toBeLessThanOrEqual(1);
    }
  });
});

import { syncPersist, mirrorsOf } from '../engine/glassSync';

describe('lens copies follow the slideshow', () => {
  it('mirrors persisted state onto copies and counter-moves a moved lens', () => {
    document.body.innerHTML = `
      <div class="slide">
        <div class="el" data-el="dot"></div>
        <div class="el" data-el="lens"><div class="glass-lens"><div data-glass-mirror="2"><div class="el" data-mirror="dot"></div></div></div></div>
      </div>`;
    const root = document.querySelector('.slide')!;
    const dot = root.querySelector<HTMLElement>('[data-el="dot"]')!, lens = root.querySelector<HTMLElement>('[data-el="lens"]')!;
    expect(mirrorsOf(root, 'dot')).toHaveLength(1);
    syncPersist(root, dot, 'dot', { tx: 10, ty: 0, scale: 1.5, rotate: 0, opacity: null });
    const copy = mirrorsOf(root, 'dot')[0].style as CSSStyleDeclaration & { translate: string; scale: string };
    expect(copy.translate).toBe('10px 0px');
    expect(copy.scale).toBe('1.5');
    syncPersist(root, lens, 'lens', { tx: 300, ty: -40, scale: 1, rotate: 0, opacity: null });
    const layer = root.querySelector<HTMLElement>('[data-glass-mirror]')!.style as CSSStyleDeclaration & { translate: string };
    expect(layer.translate).toBe('-600px 80px'); // opposite way, times the 2x magnification
    syncPersist(root, lens, 'lens', undefined);
    expect(layer.translate).toBe('');
  });
});
