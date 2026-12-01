import { useSyncExternalStore } from 'react';
import type { Deck } from '../model/types';
import { resolveFont } from '../model/util';

// Fonts are bundled but load lazily (only the families and unicode subsets a page uses).
// Before presenting or printing we fetch exactly what the deck needs, so Morph measures
// real glyphs and nothing reflows mid-show. Once fetched, the service worker keeps them
// for offline use.

const firstFamily = (stack: string) => stack.split(',')[0].trim().replace(/^["']|["']$/g, '');

/** Families, characters and styles used anywhere in the deck. */
export function deckFontNeeds(deck: Deck) {
  const families = new Set<string>([firstFamily(resolveFont('@heading', deck.theme)), firstFamily(resolveFont('@body', deck.theme))]);
  const chars = new Set<string>();
  let italic = false;
  const weights = new Set<number>([400, 700]);
  const walk = (v: unknown, key?: string) => {
    if (typeof v === 'string') {
      if (key === 'fontFamily') families.add(firstFamily(resolveFont(v, deck.theme)));
      else if (key === 'html') {
        for (const m of v.matchAll(/font-family:\s*([^;"]+)/g)) families.add(firstFamily(m[1].replace(/&quot;/g, '"')));
        for (const m of v.matchAll(/font-weight:\s*(\d+)/g)) weights.add(+m[1]);
        if (/<(i|em)\b|font-style:\s*italic/.test(v)) italic = true;
        for (const ch of v.replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/gi, ' ')) chars.add(ch);
      } else if (key === 'text' || key === 'title' || key === 'label' || key === 'name') for (const ch of v) chars.add(ch);
    } else if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (k === 'assets' || k === 'notes') continue;
        if (k === 'italic' && x === true) italic = true;
        if (k === 'fontWeight' && typeof x === 'number') weights.add(x);
        walk(x, k);
      }
    }
  };
  walk(deck.slides);
  return { families, chars: [...chars].join(''), italic, weights };
}

const loaded = new Set<string>();

/** Fetch every font face the deck uses. Never rejects; gives up after `timeoutMs`. */
export async function loadDeckFonts(deck: Deck, timeoutMs = 8000): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const { families, chars, italic, weights } = deckFontNeeds(deck);
  const sample = 'AaBb0123 ' + chars; // always include basic Latin (numbers, slide counters)
  const jobs: Promise<unknown>[] = [];
  for (const fam of families) {
    for (const st of italic ? ['normal', 'italic'] : ['normal']) {
      for (const w of weights) {
        const font = `${st} ${w} 32px "${fam.replace(/"/g, '')}"`;
        const key = font + '|' + sample;
        if (loaded.has(key)) continue;
        jobs.push(document.fonts.load(font, sample).then(() => loaded.add(key), () => null));
      }
    }
  }
  await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, timeoutMs))]);
}

// Bumps whenever a font finishes loading, so text measured with a fallback (e.g. shrink-to-fit)
// re-measures once the real face arrives.
let epoch = 0;
const subs = new Set<() => void>();
if (typeof document !== 'undefined' && document.fonts) {
  document.fonts.addEventListener('loadingdone', () => { epoch++; subs.forEach((f) => f()); });
}
export function useFontEpoch(): number {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => epoch, () => 0);
}
