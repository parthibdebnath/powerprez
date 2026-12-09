import type { Deck } from '../model/types';
import { getAssetBlob } from './db';
import { uid } from '../model/util';
import { usedAssets } from '../model/assets';
import { BLOB_BASE, SITES, api } from '../config';

// Publishing: uploads media + deck JSON to Vercel Blob through /api/upload
// (client uploads, so large videos never pass through a function).

export interface PubRecord { id: string; editKey: string; assets: Record<string, string>; publishedAt?: number }

const KEY = (docId: string) => `pp.pub.${docId}`;

export function getPubRecord(docId: string): PubRecord | null {
  try { return JSON.parse(localStorage.getItem(KEY(docId)) || 'null'); } catch { return null; }
}
function savePubRecord(docId: string, r: PubRecord) { localStorage.setItem(KEY(docId), JSON.stringify(r)); }
export function forgetPubRecord(docId: string) { localStorage.removeItem(KEY(docId)); }

/** Watch links for a published deck, one per site (primary first). */
export function shareUrls(pubId: string): string[] { return SITES.map((s: string) => `${s}/p/${pubId}`); }
export function shareUrl(pubId: string) { return shareUrls(pubId)[0]; }

export async function publishingStatus(): Promise<{ publishing: boolean; passwordRequired: boolean } | null> {
  try {
    const r = await fetch(api('/api/status'), { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

/** Check the publishing password with the server before uploading anything. */
export async function verifyPublishPassword(password: string): Promise<void> {
  let r: Response;
  try {
    r = await fetch(api('/api/auth'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }), cache: 'no-store' });
  } catch { throw new Error('Could not reach the publishing server. Check your connection.'); }
  if (r.ok) return;
  let msg = 'Publishing password is incorrect.';
  try { msg = ((await r.json()) as { error?: string }).error || msg; } catch { /* keep default */ }
  throw new Error(msg);
}

export async function publishDeck(deck: Deck, opts: { password?: string; onProgress?: (p: number, label: string) => void } = {}): Promise<string> {
  await verifyPublishPassword(opts.password || '');
  deck = { ...deck, assets: usedAssets(deck) }; // pictures deleted from the slides must not end up online
  const { upload } = await import('@vercel/blob/client');
  const rec: PubRecord = getPubRecord(deck.id) || { id: uid(16), editKey: uid(32), assets: {} };
  const payload = JSON.stringify({ editKey: rec.editKey, password: opts.password || '' });
  const ids = Object.keys(deck.assets).filter((id) => !rec.assets[id]);
  let done = 0;
  const total = ids.length + 1;
  const prog = (label: string) => opts.onProgress?.(done / total, label);

  // Upload new media (3 at a time).
  const queue = [...ids];
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift()!;
      const blob = await getAssetBlob(id);
      if (!blob) { done++; continue; }
      prog(`Uploading media ${done + 1} of ${ids.length}…`);
      const r = await upload(`decks/${rec.id}/assets/${id}`, blob, {
        access: 'public', handleUploadUrl: api('/api/upload'), clientPayload: payload,
        contentType: deck.assets[id].mime || blob.type, multipart: blob.size > 20 * 1024 * 1024,
      });
      rec.assets[id] = r.url;
      savePubRecord(deck.id, rec); // resume-friendly
      done++;
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  // Deck JSON with remote asset URLs; only assets still referenced.
  const out: Deck = structuredClone(deck);
  for (const [id, a] of Object.entries(out.assets)) a.url = rec.assets[id];
  prog('Publishing…');
  await upload(`decks/${rec.id}/deck.json`, new Blob([JSON.stringify(out)], { type: 'application/json' }), {
    access: 'public', handleUploadUrl: api('/api/upload'), clientPayload: payload, contentType: 'application/json',
  });
  done++;
  rec.publishedAt = Date.now();
  savePubRecord(deck.id, rec);
  opts.onProgress?.(1, 'Published');
  return shareUrl(rec.id);
}

/** Load a published deck: through the API, or straight from storage if the API is unreachable. */
export async function fetchPublished(pubId: string): Promise<Deck> {
  let notFound = false;
  try {
    const r = await fetch(api(`/api/deck?id=${encodeURIComponent(pubId)}`));
    if (r.ok) return (await r.json()) as Deck;
    notFound = r.status === 404;
  } catch { /* API down or unreachable: try storage */ }
  if (!notFound && /^[A-Za-z0-9]{12,32}$/.test(pubId)) {
    try {
      const r = await fetch(`${BLOB_BASE}/decks/${pubId}/deck.json?t=${Date.now()}`, { cache: 'no-store' });
      if (r.ok) return (await r.json()) as Deck;
      notFound = r.status === 404;
    } catch { /* fall through */ }
  }
  throw new Error(notFound ? 'This presentation could not be found. It may have been unpublished.' : 'Could not load the presentation.');
}
