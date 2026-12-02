// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { deriveKeys, restoreKeys, seal, open, sealJson, openJson } from '../io/cloudCrypto';
import { handleCloud, StoreConflict, type CloudStore, type StoredFile } from '../../api/_cloud';

describe('cloud encryption', () => {
  it('derives stable, name-normalised keys that differ by password', async () => {
    const a = await deriveKeys('  My  Library ', 'correct horse', 1000);
    const b = await deriveKeys('my library', 'correct horse', 1000);
    const c = await deriveKeys('my library', 'correct horsf', 1000);
    expect(a.lib).toMatch(/^[0-9a-f]{32}$/);
    expect(a.auth).toMatch(/^[0-9a-f]{64}$/);
    expect(a.lib).toBe(b.lib);
    expect(a.auth).toBe(b.auth);
    expect(c.lib).not.toBe(a.lib);
    expect(c.auth).not.toBe(a.auth);
  });

  it('round-trips bytes and JSON, bound to the path', async () => {
    const k = await deriveKeys('x', 'password1', 1000);
    const data = crypto.getRandomValues(new Uint8Array(5000));
    const s = await seal(k.key, 'a/abc123/0', data);
    expect(Array.from(s.slice(0, 4))).toEqual([0x50, 0x50, 0x43, 0x31]);
    expect(await open(k.key, 'a/abc123/0', s)).toEqual(data);
    await expect(open(k.key, 'a/abc123/1', s)).rejects.toBeTruthy(); // swapped file
    const j = await sealJson(k.key, 'd/doc/deck', { hello: 'wörld', n: [1, 2, 3] });
    expect(await openJson(k.key, 'd/doc/deck', j)).toEqual({ hello: 'wörld', n: [1, 2, 3] });
    const r = await restoreKeys(k);
    expect(await openJson(r.key, 'd/doc/deck', j)).toEqual({ hello: 'wörld', n: [1, 2, 3] });
    const other = await deriveKeys('x', 'password2', 1000);
    await expect(openJson(other.key, 'd/doc/deck', j)).rejects.toBeTruthy(); // wrong password
  });
});

function memStore(): CloudStore & { files: Map<string, { body: Uint8Array | string; etag: string; at: number }> } {
  const files = new Map<string, { body: Uint8Array | string; etag: string; at: number }>();
  let n = 0;
  const f = (path: string): StoredFile | null => { const x = files.get(path); return x ? { path, url: 'mem://' + path, uploadedAt: x.at, size: 1, etag: x.etag } : null; };
  return {
    files,
    async head(p) { return f(p); },
    async readText(p) { const x = files.get(p); return x ? (typeof x.body === 'string' ? x.body : new TextDecoder().decode(x.body)) : null; },
    async put(p, body, o) {
      const cur = files.get(p);
      if (o.overwrite === false && cur) throw new StoreConflict();
      if (o.ifMatch && cur?.etag !== o.ifMatch) throw new StoreConflict();
      files.set(p, { body, etag: `"e${++n}"`, at: Date.now() });
      return f(p)!;
    },
    async list(prefix) { return [...files.keys()].filter((k) => k.startsWith(prefix)).map((k) => f(k)!); },
    async del(urls) { for (const u of urls) files.delete(u.replace('mem://', '')); },
  };
}

describe('cloud server', () => {
  const lib = 'a'.repeat(32), auth = 'b'.repeat(64);
  const mk = (store: CloudStore) => (method: string, q: string, body?: unknown, headers: Record<string, string> = {}) =>
    handleCloud(new Request(`http://x/api/cloud?${q}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: (body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined) as BodyInit | undefined }), { store, publishPassword: 'site-pass', cors: {} });
  const enc = (s: string) => new Uint8Array([0x50, 0x50, 0x43, 0x31, ...new TextEncoder().encode(s.padEnd(40, '.'))]);

  it('needs the site password to create, then signs in with the token only', async () => {
    const call = mk(memStore());
    expect((await call('POST', 'op=open', { lib, auth })).status).toBe(404);
    expect((await call('POST', 'op=open', { lib, auth, create: true, password: 'nope' })).status).toBe(401);
    expect((await call('POST', 'op=open', { lib, auth, create: true, password: 'site-pass' })).status).toBe(201);
    expect((await call('POST', 'op=open', { lib, auth })).status).toBe(200);
    expect((await call('POST', 'op=open', { lib, auth: 'c'.repeat(64) })).status).toBe(401);
    expect((await call('POST', 'op=list', { lib, auth: 'c'.repeat(64) })).status).toBe(401);
  }, 10000);

  it('saves with version checks, lists, and leaves a marker on delete', async () => {
    const store = memStore();
    const call = mk(store);
    await call('POST', 'op=open', { lib, auth, create: true, password: 'site-pass' });
    const put = (path: string, base?: string, body = enc(path)) => call('PUT', `op=put&lib=${lib}&path=${encodeURIComponent(path)}${base != null ? `&base=${encodeURIComponent(base)}` : ''}`, body, { 'x-cloud-auth': auth });
    const r1 = await put('d/doc123/deck', '0');
    expect(r1.status).toBe(200);
    const v1 = (await r1.json()).etag;
    expect((await put('d/doc123/deck', '0')).status).toBe(409); // already exists
    const r2 = await put('d/doc123/deck', v1);
    expect(r2.status).toBe(200);
    const stale = await put('d/doc123/deck', v1); // another device saved in between
    expect(stale.status).toBe(409);
    expect((await stale.json()).current.etag).toBe((await r2.json()).etag);
    expect((await put('d/doc123/meta')).status).toBe(200);
    expect((await put('a/asset99/0')).status).toBe(200);
    expect((await put('../escape')).status).toBe(400);
    expect((await put('d/doc123/deck', undefined, new TextEncoder().encode('plaintext not allowed here'))).status).toBe(400);
    expect((await call('PUT', `op=put&lib=${lib}&path=d/doc123/deck`, enc('x'), { 'x-cloud-auth': 'c'.repeat(64) })).status).toBe(401);
    const list = await (await call('POST', 'op=list', { lib, auth })).json();
    expect(list.docs.map((f: StoredFile) => f.path).sort()).toEqual(['d/doc123/deck', 'd/doc123/meta']);
    expect(list.assets.map((f: StoredFile) => f.path)).toEqual(['a/asset99/0']);
    expect((await call('POST', 'op=delete', { lib, auth, docId: 'doc123' })).status).toBe(200);
    const after = await (await call('POST', 'op=list', { lib, auth })).json();
    expect(after.docs.map((f: StoredFile) => f.path)).toEqual(['d/doc123/gone']);
  }, 10000);
});
