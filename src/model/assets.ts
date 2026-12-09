import type { Asset, Deck } from './types';

/** The deck's media that `used` (slides, objects, builds…) really refers to: pictures, fills,
 *  backgrounds, posters and sounds. A deck also keeps deleted media around, for Undo. */
export function usedAssets(deck: Deck, used: unknown = deck.slides): Record<string, Asset> {
  const out: Record<string, Asset> = {};
  const visit = (v: unknown) => {
    if (typeof v === 'string') { if (Object.hasOwn(deck.assets, v)) out[v] = deck.assets[v]; }
    else if (v && typeof v === 'object') Object.values(v).forEach(visit);
  };
  visit(used);
  return out;
}
