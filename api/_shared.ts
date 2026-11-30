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

/** Publishing is only allowed when both storage and a publishing password are configured (fail closed). */
export function publishingConfigured(): boolean {
  return !!process.env.BLOB_READ_WRITE_TOKEN && !!process.env.PUBLISH_PASSWORD;
}

/** Constant-time password check. Throws on a missing config or a wrong password (after a short delay to slow guessing). */
export async function checkSecret(secret: string | undefined): Promise<void> {
  const need = process.env.PUBLISH_PASSWORD;
  if (!need) throw new Error('Publishing is disabled: no publishing password is configured on the server.');
  // Compare fixed-length digests so the comparison time does not leak the length or prefix.
  const [a, b] = await Promise.all([sha256(secret || ''), sha256(need)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  if (diff !== 0) {
    await new Promise((r) => setTimeout(r, 1000));
    throw new Error('Publishing password is incorrect.');
  }
}

// Cross-origin access: the GitHub Pages copy of the app publishes and plays through these functions.
// Only listed origins may call the write endpoints; the password is still required either way.
const ALLOWED_ORIGINS = (process.env.CORS_ORIGINS || 'https://parthibdebnath.github.io')
  .split(',').map((s) => s.trim()).filter(Boolean);

/** CORS headers for a request from an allowed origin (empty for same-origin or unknown origins). */
export function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin');
  if (!origin || !ALLOWED_ORIGINS.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

/** Answer a CORS preflight. */
export function preflight(request: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/** Copy CORS headers onto a response. */
export function withCors(request: Request, res: Response): Response {
  for (const [k, v] of Object.entries(corsHeaders(request))) res.headers.set(k, v);
  return res;
}
