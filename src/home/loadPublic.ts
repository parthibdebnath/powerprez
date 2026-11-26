import type { Deck } from '../model/types';
import { fetchPublished } from '../io/publish';
import { registerRemoteAssets } from '../io/db';
import { sanitizeDeck } from '../render/sanitize';
import { migrateDeck } from '../model/migrate';

export async function loadPublic(id: string): Promise<Deck> {
  const d = migrateDeck(sanitizeDeck(await fetchPublished(id)));
  registerRemoteAssets(d.assets);
  return d;
}

