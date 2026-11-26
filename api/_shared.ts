import { head, put } from '@vercel/blob';

export const ID_RE = /^[A-Za-z0-9]{12,32}$/;

export async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Ensure the caller owns the published deck id (first publisher claims it). */
export async function checkOwner(id: string, editKey: string): Promise<void> {
  if (!editKey || editKey.length < 16) throw new Error('Missing edit key');
  const hash = await sha256(editKey);
  const path = `decks/${id}/owner.json`;
  let existing: string | null = null;
  try {
    const meta = await head(path);
    const res = await fetch(meta.url, { cache: 'no-store' });
    if (res.ok) existing = ((await res.json()) as { hash: string }).hash;
  } catch {
    existing = null;
  }
  if (existing && existing !== hash) throw new Error('This link belongs to another presentation.');
  if (!existing) {
    await put(path, JSON.stringify({ hash, created: Date.now() }), {
      access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: false, cacheControlMaxAge: 60,
    }).catch(() => { /* raced with ourselves */ });
  }
}

export function checkSecret(secret: string | undefined) {
  const need = process.env.PUBLISH_PASSWORD;
  if (need && secret !== need) throw new Error('Publishing password is incorrect.');
}
