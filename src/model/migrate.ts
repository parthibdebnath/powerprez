import type { Deck } from './types';
import { DEFAULT_TRANSITION } from './defaults';
import { THEMES } from './themes';

/** Fill in defaults for decks saved by older versions / foreign sources. */
export function migrateDeck(d: Deck): Deck {
  d.version = 1;
  d.width ||= 1920;
  d.height ||= 1080;
  d.theme ||= structuredClone(THEMES[0]);
  d.assets ||= {};
  const defaults = { loop: false, autoPlay: false, showSlideNumbers: false, allowDownload: true };
  d.settings = Object.assign(defaults, d.settings || {});
  d.slides ||= [];
  // live values: keep only well-formed ones (shared decks are untrusted)
  d.variables = Array.isArray(d.variables)
    ? d.variables.filter((v) => v && typeof v.id === 'string' && typeof v.name === 'string' && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(v.name)).map((v) => ({ id: v.id, name: v.name.slice(0, 32), value: String(v.value ?? '').slice(0, 200) }))
    : [];
  for (const s of d.slides) {
    s.elements ||= [];
    s.animations ||= [];
    s.notes ??= '';
    s.background ??= null;
    s.transition = { ...DEFAULT_TRANSITION, ...(s.transition || {}) };
  }
  return d;
}
