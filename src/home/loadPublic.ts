import type { Deck } from '../model/types';
import { fetchPublished } from '../io/publish';
import { cacheRemoteAssets, registerRemoteAssets } from '../io/db';
import { sanitizeDeck } from '../render/sanitize';
import { migrateDeck } from '../model/migrate';

/** Link of the built-in screen & stress test: /p/screen-test */
export const SCREEN_TEST_ID = 'screen-test';

/** Presentations that ship with the site (public/decks/<id>/deck.json): /p/<id> on every site, view only. */
export const BUILT_IN: Record<string, { title: string; subtitle: string }> = {
  crispr: { title: 'CRISPR', subtitle: 'Present it, view only' },
};

async function loadBuiltIn(id: string): Promise<Deck> {
  const base = new URL(`${import.meta.env.BASE_URL}decks/${id}/`, location.href);
  const r = await fetch(new URL('deck.json', base), { cache: 'no-cache' });
  if (!r.ok) throw new Error('This presentation could not be loaded. Check the internet connection and try again.');
  const d = (await r.json()) as Deck;
  // its pictures sit next to it
  for (const a of Object.values(d.assets)) if (a.url) a.url = new URL(a.url, base).href;
  return d;
}

/** A published deck, with its pictures, sounds and videos already downloaded (see cacheRemoteAssets). */
export async function loadPublic(id: string, onProgress?: (done: number, total: number) => void): Promise<Deck> {
  // The test deck is part of the app: no storage, account or (once the app is loaded) network needed.
  const d = id === SCREEN_TEST_ID
    ? await (await import('../model/screenTest')).createScreenTest()
    : migrateDeck(sanitizeDeck(Object.hasOwn(BUILT_IN, id) ? await loadBuiltIn(id) : await fetchPublished(id)));
  registerRemoteAssets(d.assets);
  await cacheRemoteAssets(d, onProgress);
  return d;
}

