import type { Deck } from '../model/types';
import { fetchPublished } from '../io/publish';
import { cacheRemoteAssets, registerRemoteAssets } from '../io/db';
import { sanitizeDeck } from '../render/sanitize';
import { migrateDeck } from '../model/migrate';

/** Link of the built-in screen & stress test: /p/screen-test */
export const SCREEN_TEST_ID = 'screen-test';

/** A published deck, with its pictures, sounds and videos already downloaded (see cacheRemoteAssets). */
export async function loadPublic(id: string, onProgress?: (done: number, total: number) => void): Promise<Deck> {
  // The test deck is part of the app: no storage, account or (once the app is loaded) network needed.
  const d = id === SCREEN_TEST_ID
    ? await (await import('../model/screenTest')).createScreenTest()
    : migrateDeck(sanitizeDeck(await fetchPublished(id)));
  registerRemoteAssets(d.assets);
  await cacheRemoteAssets(d, onProgress);
  return d;
}

