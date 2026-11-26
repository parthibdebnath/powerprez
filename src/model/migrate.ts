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
  for (const s of d.slides) {
    s.elements ||= [];
    s.animations ||= [];
    s.notes ??= '';
    s.background ??= null;
    s.transition = { ...DEFAULT_TRANSITION, ...(s.transition || {}) };
  }
  return d;
}
