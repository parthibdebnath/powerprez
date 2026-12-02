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

import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { SlideView } from '../render/SlideView';
import { THEMES } from '../model/themes';
import type { Slide, SlideElement } from '../model/types';

describe('a lens only copies what it can show', () => {
  it('keeps objects under its magnified view, drops the rest, keeps animated ones while presenting', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const box = (id: string, x: number, y: number): SlideElement => ({ id, type: 'shape', name: id, shape: 'rect', adj: 0, x, y, w: 100, h: 100, rot: 0, opacity: 1, fill: { type: 'solid', color: '#f00' }, stroke: null, text: null } as SlideElement);
    const lens = { ...box('lens', 400, 400), w: 400, h: 400, shape: 'ellipse', fill: { type: 'none' }, glass: { magnify: 2, refraction: 0, frost: 0, tint: '#fff', tintAmount: 0, rim: 0, depth: 0 } } as SlideElement;
    // lens centre (600,600); at 2x it shows 500..700 square
    const slide = { id: 's', elements: [box('near', 560, 560), box('far', 1500, 100), box('mover', 1500, 900), lens], animations: [{ id: 'a', elementId: 'mover', kind: 'entrance', effect: 'flyIn', trigger: 'click', delay: 0, duration: 500, direction: 'left' }], transition: { type: 'none', duration: 0, direction: 'left', morphMode: 'objects', easing: 'smooth' } } as unknown as Slide;
    const render = async (mode: 'edit' | 'present') => {
      const host = document.createElement('div'); document.body.appendChild(host);
      const root = createRoot(host);
      await act(async () => { root.render(createElement(SlideView, { slide, theme: THEMES[0], width: 1920, height: 1080, mode })); });
      const ids = [...host.querySelectorAll('[data-glass-mirror] [data-mirror]')].map((n) => (n as HTMLElement).dataset.mirror).sort();
      await act(async () => root.unmount()); host.remove();
      return ids;
    };
    expect(await render('edit')).toEqual(['near']);
    expect(await render('present')).toEqual(['mover', 'near']);
  });
});
