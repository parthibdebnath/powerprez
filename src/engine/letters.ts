import type { Animation as Build } from '../model/types';
import { LETTER_EFFECTS } from './animations';
import { CSS_EASINGS } from './easing';
import { ownTextBlocks } from '../render/ownText';

// Kinetic-typography builds: each letter (or word) of a text object animates on its own,
// staggered across the build's duration. Letters are wrapped in plain inline spans, so
// line breaks, kerning and wrapping are exactly those of the normal text; they move with
// `position: relative` offsets in em, which scale with the text. The original markup is
// put back when the build ends, like the Typing build.

export const isLetters = (a: Build) => (a.kind === 'entrance' || a.kind === 'exit') && LETTER_EFFECTS.has(a.effect);

const MAX_UNITS = 600; // longer texts fall back to a plain fade

function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
}

/** Wrap letters (or words) of every text block in `node` in spans. Returns the spans in reading order. */
function split(node: HTMLElement, words: boolean): { units: HTMLSpanElement[]; restore: () => void } | null {
  const blocks = ownTextBlocks(node);
  if (!blocks.length) return null;
  const originals = blocks.map((b) => b.innerHTML);
  const restore = () => blocks.forEach((b, i) => { b.innerHTML = originals[i]; });
  const units: HTMLSpanElement[] = [];
  for (const tb of blocks) {
    const walker = document.createTreeWalker(tb, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
    for (const tn of texts) {
      if (!tn.data.trim()) continue;
      const frag = document.createDocumentFragment();
      const parts = words ? tn.data.split(/(\s+)/) : [...tn.data];
      for (const p of parts) {
        if (!p) continue;
        if (/^\s+$/.test(p)) { frag.append(p); continue; }
        const s = document.createElement('span');
        s.className = 'lt';
        s.textContent = p;
        frag.append(s);
        units.push(s);
        if (units.length > MAX_UNITS) { restore(); return null; }
      }
      tn.replaceWith(frag);
    }
  }
  if (!units.length) { restore(); return null; }
  return { units, restore };
}

type Frames = (i: number, r: () => number) => { frames: Keyframe[]; easing: string };

function variant(effect: string): Frames {
  switch (effect) {
    case 'lettersDrop': return () => ({ frames: [{ top: '-1.4em', opacity: 0 }, { opacity: 1, offset: 0.25 }, { top: '0em', opacity: 1 }], easing: CSS_EASINGS.bounce });
    case 'lettersBlur': return () => ({ frames: [{ filter: 'blur(0.35em)', opacity: 0, top: '-0.08em' }, { filter: 'blur(0em)', opacity: 1, top: '0em' }], easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
    case 'lettersAssemble': return (_i, r) => {
      const a = r() * Math.PI * 2, d = 1.5 + r() * 3;
      return { frames: [{ left: `${Math.cos(a) * d}em`, top: `${Math.sin(a) * d}em`, opacity: 0 }, { opacity: 1, offset: 0.4 }, { left: '0em', top: '0em', opacity: 1 }], easing: 'cubic-bezier(0.16, 1, 0.3, 1)' };
    };
    case 'lettersOut': return (_i, r) => ({ frames: [{ top: '0em', opacity: 1 }, { top: `${1.2 + r() * 0.6}em`, opacity: 0 }], easing: 'cubic-bezier(0.55, 0, 0.9, 0.4)' });
    case 'wordsOut': return (_i, r) => {
      const a = r() * Math.PI * 2, d = 1.5 + r() * 2.5;
      return { frames: [{ left: '0em', top: '0em', opacity: 1, filter: 'blur(0em)' }, { left: `${Math.cos(a) * d}em`, top: `${Math.sin(a) * d}em`, opacity: 0, filter: 'blur(0.15em)' }], easing: 'cubic-bezier(0.6, 0, 0.8, 0.4)' };
    };
    case 'wordsRise':
    case 'lettersRise':
    default: return () => ({ frames: [{ top: '0.7em', opacity: 0 }, { opacity: 1, offset: 0.6 }, { top: '0em', opacity: 1 }], easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }
}

/**
 * Run a per-letter build on a rendered element. Returns the master animation that
 * spans the whole build (finish() reveals everything), or null when the object has
 * no suitable text, in which case the caller falls back to a plain fade.
 */
export function runLetters(node: HTMLElement, a: Build, opacity: number, delay: number, duration: number): Animation | null {
  const words = a.effect === 'wordsRise' || a.effect === 'wordsOut';
  const sp = split(node, words);
  if (!sp) return null;
  const { units, restore } = sp;
  const exit = a.kind === 'exit';
  const n = units.length;
  const D = Math.max(1, duration);
  const each = Math.min(D, Math.max(250, Math.min(900, D * 0.45)));
  const stagger = n > 1 ? (D - each) / (n - 1) : 0;
  const make = variant(a.effect);
  const r = rng(a.id);
  const custom = a.easing ? CSS_EASINGS[a.easing] : '';
  const kids: Animation[] = [];
  units.forEach((u, i) => {
    const { frames, easing } = make(i, r);
    kids.push(u.animate(frames, { duration: each, delay: delay + i * stagger, fill: 'both', easing: custom || easing }));
  });
  const master = node.animate([{ opacity }, { opacity }], { duration: D, delay, fill: 'both', easing: 'linear' });
  let done = false;
  const end = () => { if (done) return; done = true; kids.forEach((k) => k.cancel()); restore(); };
  // An entrance ends showing the normal text; an exit stays in its last frame until the
  // player hides the object (then cancels the master, which restores the markup).
  master.addEventListener('finish', () => { if (!exit) end(); else kids.forEach((k) => { try { k.finish(); } catch { /* ignore */ } }); });
  master.addEventListener('cancel', end);
  return master;
}
