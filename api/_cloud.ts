// Cloud library: end-to-end encrypted storage for a person's presentations so they can
// pick up their work on another device.
//
// The browser derives three values from the library name + password (PBKDF2):
//   lib  – the storage folder id (unguessable without the password)
//   auth – a write token; the server keeps only its SHA-256
//   key  – the AES-GCM key; it never leaves the browser, so stored files are unreadable here
//
// Layout under cloud/<lib>/:
//   owner.json            { hash: sha256(auth), created }
//   d/<docId>/deck        encrypted presentation
//   d/<docId>/meta        encrypted title + first slide (for the document browser)
//   d/<docId>/gone        marker left when a presentation is deleted, so other devices drop it too
//   a/<assetId>/<n>       encrypted media in chunks; chunk 0 is written last, so its presence means complete
//
// Everything goes through this one function in requests under Vercel's 4.5 MB body limit,
// and files are read back directly from the public store (they are ciphertext).

import { sha256 } from './_hash.js';

export interface StoredFile { path: string; url: string; uploadedAt: number; size: number; etag: string }

/** Thrown by a store when a conditional write finds a different version (or an existing file). */
export class StoreConflict extends Error { constructor() { super('conflict'); } }

/** The storage the handler runs against: Vercel Blob in production, a folder in development. */
export interface CloudStore {
  head(path: string): Promise<StoredFile | null>;
  readText(path: string): Promise<string | null>;
  /** `ifMatch`: only replace that version; `overwrite: false`: only create. Throws StoreConflict otherwise. */
  put(path: string, body: Uint8Array | string, opts: { immutable?: boolean; contentType?: string; overwrite?: boolean; ifMatch?: string }): Promise<StoredFile>;
  list(prefix: string): Promise<StoredFile[]>;
  del(urls: string[]): Promise<void>;
}

export interface CloudOptions {
  store: CloudStore;
  /** Creating a new library needs the site's publishing password, so strangers can't use the storage. */
  publishPassword: string | undefined;
  cors: Record<string, string>;
}

export const LIB_RE = /^[0-9a-f]{32}$/;
const AUTH_RE = /^[0-9a-f]{64}$/;
const DOC_RE = /^[A-Za-z0-9]{6,40}$/;
const PUT_RE = /^(d\/[A-Za-z0-9]{6,40}\/(deck|meta)|a\/[A-Za-z0-9]{6,40}\/\d{1,4})$/;
/** Largest request body accepted (Vercel rejects bodies over 4.5 MB). */
export const MAX_BODY = 4_400_000;

const ownerCache = new Map<string, string>();

class HttpError extends Error { constructor(public status: number, msg: string, public extra?: Record<string, unknown>) { super(msg); } }

async function ownerHash(store: CloudStore, lib: string): Promise<string | null> {
  const hit = ownerCache.get(lib);
  if (hit) return hit;
  const txt = await store.readText(`cloud/${lib}/owner.json`);
  if (!txt) return null;
  try {
    const h = (JSON.parse(txt) as { hash?: string }).hash;
    if (typeof h === 'string') { ownerCache.set(lib, h); return h; }
  } catch { /* corrupt */ }
  return null;
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function authorize(store: CloudStore, lib: string, auth: string): Promise<void> {
  if (!LIB_RE.test(lib) || !AUTH_RE.test(auth)) throw new HttpError(400, 'Bad request');
  const want = await ownerHash(store, lib);
  if (!want) throw new HttpError(404, 'No cloud library with that name and password.');
  if (!same(await sha256(auth), want)) {
    await new Promise((r) => setTimeout(r, 800));
    throw new HttpError(401, 'Not signed in to this library.');
  }
}

async function checkPublishPassword(given: string, need: string | undefined): Promise<void> {
  if (!need) throw new HttpError(503, 'Cloud saving is not set up on this site (no publishing password is configured).');
  if (!same(await sha256(given || ''), await sha256(need))) {
    await new Promise((r) => setTimeout(r, 1000));
    throw new HttpError(401, 'The site password is incorrect.');
  }
}

async function json<T>(request: Request): Promise<T> {
  try { return (await request.json()) as T; } catch { throw new HttpError(400, 'Bad request'); }
}

const fileOut = (f: StoredFile) => ({ path: f.path, url: f.url, uploadedAt: f.uploadedAt, size: f.size, etag: f.etag });

/** Handle one /api/cloud request. */
export async function handleCloud(request: Request, o: CloudOptions): Promise<Response> {
  const headers = { 'cache-control': 'no-store', ...o.cors };
  const ok = (body: unknown, status = 200) => Response.json(body, { status, headers });
  const url = new URL(request.url);
  const op = url.searchParams.get('op') || '';
  try {
    if (request.method === 'GET' && op === 'status') {
      return ok({ cloud: !!o.publishPassword, maxBody: MAX_BODY });
    }

    if (request.method === 'POST' && op === 'open') {
      // Sign in, or create the library when `create` is set.
      const b = await json<{ lib?: string; auth?: string; create?: boolean; password?: string }>(request);
      const lib = String(b.lib || ''), auth = String(b.auth || '');
      if (!LIB_RE.test(lib) || !AUTH_RE.test(auth)) throw new HttpError(400, 'Bad request');
      const existing = await ownerHash(o.store, lib);
      if (existing) {
        await authorize(o.store, lib, auth);
        return ok({ created: false });
      }
      if (!b.create) throw new HttpError(404, 'No cloud library with that name and password.');
      await checkPublishPassword(String(b.password || ''), o.publishPassword);
      const hash = await sha256(auth);
      await o.store.put(`cloud/${lib}/owner.json`, JSON.stringify({ hash, created: Date.now() }), { contentType: 'application/json', overwrite: false }).catch((e) => {
        if (e instanceof StoreConflict) throw new HttpError(409, 'That library was just created. Try signing in.');
        throw e;
      });
      ownerCache.set(lib, hash);
      return ok({ created: true }, 201);
    }

    if (request.method === 'POST' && op === 'list') {
      const b = await json<{ lib?: string; auth?: string }>(request);
      const lib = String(b.lib || '');
      await authorize(o.store, lib, String(b.auth || ''));
      const [docs, assets] = await Promise.all([o.store.list(`cloud/${lib}/d/`), o.store.list(`cloud/${lib}/a/`)]);
      const cut = `cloud/${lib}/`.length;
      return ok({
        docs: docs.map((f) => ({ ...fileOut(f), path: f.path.slice(cut) })),
        assets: assets.map((f) => ({ ...fileOut(f), path: f.path.slice(cut) })),
      });
    }

    if (request.method === 'PUT' && op === 'put') {
      const lib = url.searchParams.get('lib') || '';
      const path = url.searchParams.get('path') || '';
      await authorize(o.store, lib, request.headers.get('x-cloud-auth') || '');
      if (!PUT_RE.test(path)) throw new HttpError(400, 'Invalid path');
      const len = Number(request.headers.get('content-length') || 0);
      if (len > MAX_BODY) throw new HttpError(413, 'Too large');
      const body = new Uint8Array(await request.arrayBuffer());
      if (body.byteLength > MAX_BODY) throw new HttpError(413, 'Too large');
      if (body.byteLength < 4 || body[0] !== 0x50 || body[1] !== 0x50 || body[2] !== 0x43) throw new HttpError(400, 'Not an encrypted file');
      const full = `cloud/${lib}/${path}`;
      // Optimistic concurrency for presentations: `base` is the version (ETag) this upload was made
      // from, '0' = must not exist yet. A mismatch means another device saved in between.
      const base = url.searchParams.get('base');
      const cas = base != null && path.endsWith('/deck');
      let f: StoredFile;
      try {
        f = await o.store.put(full, body, {
          immutable: path.startsWith('a/'), contentType: 'application/octet-stream',
          overwrite: !(cas && base === '0'), ifMatch: cas && base !== '0' ? base! : undefined,
        });
      } catch (e) {
        if (!(e instanceof StoreConflict)) throw e;
        const cur = await o.store.head(full);
        throw new HttpError(409, 'Changed on another device.', { current: cur ? fileOut(cur) : null });
      }
      return ok({ ...fileOut(f), path });
    }

    if (request.method === 'POST' && op === 'delete') {
      const b = await json<{ lib?: string; auth?: string; docId?: string }>(request);
      const lib = String(b.lib || '');
      await authorize(o.store, lib, String(b.auth || ''));
      const docId = String(b.docId || '');
      if (!DOC_RE.test(docId)) throw new HttpError(400, 'Bad request');
      const files = (await o.store.list(`cloud/${lib}/d/${docId}/`)).filter((f) => !f.path.endsWith('/gone'));
      if (files.length) await o.store.del(files.map((f) => f.url));
      // Leave a marker so other devices remove their copy too (instead of uploading it again).
      await o.store.put(`cloud/${lib}/d/${docId}/gone`, JSON.stringify({ at: Date.now() }), { contentType: 'application/json', overwrite: true });
      return ok({ deleted: files.length });
    }

    if (request.method === 'POST' && op === 'purge') {
      // Remove media that no remaining presentation uses (ids listed by the client, which can read the decks).
      const b = await json<{ lib?: string; auth?: string; assetIds?: unknown }>(request);
      const lib = String(b.lib || '');
      await authorize(o.store, lib, String(b.auth || ''));
      const ids = Array.isArray(b.assetIds) ? b.assetIds.map(String).filter((x) => DOC_RE.test(x)).slice(0, 500) : [];
      const urls: string[] = [];
      for (const id of ids) for (const f of await o.store.list(`cloud/${lib}/a/${id}/`)) urls.push(f.url);
      if (urls.length) await o.store.del(urls);
      return ok({ deleted: urls.length });
    }

    throw new HttpError(404, 'Unknown request');
  } catch (e) {
    if (e instanceof HttpError) return ok({ error: e.message, ...e.extra }, e.status);
    console.error(e);
    return ok({ error: 'The cloud server had a problem. Try again in a moment.' }, 500);
  }
}
