import { head, put, list, del, BlobPreconditionFailedError, BlobNotFoundError } from '@vercel/blob';
import { handleCloud, StoreConflict, type CloudStore, type StoredFile } from './_cloud.js';
import { corsHeaders, preflight } from './_shared.js';

// /api/cloud: encrypted cloud library (sign in, list, save, delete). See _cloud.ts.

const blobStore: CloudStore = {
  async head(path) {
    try {
      const m = await head(path);
      return { path, url: m.url, uploadedAt: m.uploadedAt.getTime(), size: m.size, etag: m.etag };
    } catch (e) {
      if (e instanceof BlobNotFoundError) return null;
      throw e;
    }
  },
  async readText(path) {
    const m = await this.head(path);
    if (!m) return null;
    const r = await fetch(`${m.url}?v=${encodeURIComponent(m.etag)}`, { cache: 'no-store' });
    return r.ok ? await r.text() : null;
  },
  async put(path, body, opts) {
    try {
      const r = await put(path, typeof body === 'string' ? body : Buffer.from(body), {
        access: 'public', addRandomSuffix: false, allowOverwrite: opts.overwrite !== false,
        contentType: opts.contentType, cacheControlMaxAge: opts.immutable ? 60 * 60 * 24 * 365 : 60,
        ...(opts.ifMatch ? { ifMatch: opts.ifMatch } : {}),
      });
      return { path, url: r.url, uploadedAt: Date.now(), size: typeof body === 'string' ? body.length : body.byteLength, etag: r.etag };
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError) throw new StoreConflict();
      // Creating a file that already exists (allowOverwrite: false).
      if (opts.overwrite === false && (await this.head(path).catch(() => null))) throw new StoreConflict();
      throw e;
    }
  },
  async list(prefix) {
    const out: StoredFile[] = [];
    let cursor: string | undefined;
    do {
      const r = await list({ prefix, cursor, limit: 1000 });
      for (const b of r.blobs) out.push({ path: b.pathname, url: b.url, uploadedAt: b.uploadedAt.getTime(), size: b.size, etag: b.etag });
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
    return out;
  },
  async del(urls) {
    for (let i = 0; i < urls.length; i += 500) await del(urls.slice(i, i + 500));
  },
};

const run = (request: Request) => handleCloud(request, {
  store: blobStore,
  publishPassword: process.env.BLOB_READ_WRITE_TOKEN ? process.env.PUBLISH_PASSWORD : undefined,
  cors: corsHeaders(request),
});

export const GET = run;
export const POST = run;
export const PUT = run;
export const OPTIONS = preflight;
