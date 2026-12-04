import type { Deck } from '../model/types';
import { fetchPublished } from '../io/publish';
import { cacheRemoteAssets, registerRemoteAssets } from '../io/db';
import { sanitizeDeck } from '../render/sanitize';
import { migrateDeck } from '../model/migrate';

/** A published deck, with its pictures, sounds and videos already downloaded (see cacheRemoteAssets). */
export async function loadPublic(id: string, onProgress?: (done: number, total: number) => void): Promise<Deck> {
  const d = migrateDeck(sanitizeDeck(await fetchPublished(id)));
  registerRemoteAssets(d.assets);
  await cacheRemoteAssets(d, onProgress);
  return d;
}

