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
