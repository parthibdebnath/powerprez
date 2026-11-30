// @vitest-environment node
import { webcrypto } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

beforeAll(() => {
  if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
});

const env = process.env;
afterEach(() => { delete env.PUBLISH_PASSWORD; delete env.BLOB_READ_WRITE_TOKEN; });

const auth = async (password: unknown) => {
  const { POST } = await import('../../api/auth');
  return POST(new Request('http://x/api/auth', { method: 'POST', body: JSON.stringify({ password }) }));
};

describe('publishing password', () => {
  it('status reports publishing off when no password is configured (fails closed)', async () => {
    env.BLOB_READ_WRITE_TOKEN = 'tok';
    const { GET } = await import('../../api/status');
    expect(await GET(new Request('http://x/api/status')).json()).toEqual({ publishing: false, passwordRequired: true });
    env.PUBLISH_PASSWORD = 'secret-pass';
    expect(await GET(new Request('http://x/api/status')).json()).toEqual({ publishing: true, passwordRequired: true });
  });

  it('status never includes the password', async () => {
    env.BLOB_READ_WRITE_TOKEN = 'tok';
    env.PUBLISH_PASSWORD = 'secret-pass';
    const { GET } = await import('../../api/status');
    expect(await GET(new Request('http://x/api/status')).text()).not.toContain('secret-pass');
  });

  it('auth refuses when publishing is not configured', async () => {
    env.BLOB_READ_WRITE_TOKEN = 'tok';
    expect((await auth('anything')).status).toBe(503);
  });

  it('auth accepts the right password and rejects wrong or missing ones', async () => {
    env.BLOB_READ_WRITE_TOKEN = 'tok';
    env.PUBLISH_PASSWORD = 'secret-pass';
    expect((await auth('secret-pass')).status).toBe(204);
    const bad = await auth('secret-pas');
    expect(bad.status).toBe(401);
    expect((await bad.json()).error).toMatch(/incorrect/);
    expect((await auth(undefined)).status).toBe(401);
  });

  it('checkSecret throws without a configured password even if the caller sends none', async () => {
    const { checkSecret } = await import('../../api/_shared');
    await expect(checkSecret(undefined)).rejects.toThrow(/disabled/);
    await expect(checkSecret('')).rejects.toThrow(/disabled/);
  });
});

describe('cross-site publishing (CORS)', () => {
  const pages = 'https://parthibdebnath.github.io';
  it('preflight allows the GitHub Pages origin only', async () => {
    const { OPTIONS } = await import('../../api/auth');
    const ok = OPTIONS(new Request('http://x/api/auth', { method: 'OPTIONS', headers: { origin: pages } }));
    expect(ok.headers.get('access-control-allow-origin')).toBe(pages);
    expect(ok.headers.get('access-control-allow-headers')).toContain('content-type');
    const evil = OPTIONS(new Request('http://x/api/auth', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }));
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('auth responses carry CORS headers for the allowed origin', async () => {
    env.BLOB_READ_WRITE_TOKEN = 'tok';
    env.PUBLISH_PASSWORD = 'secret-pass';
    const { POST } = await import('../../api/auth');
    const r = await POST(new Request('http://x/api/auth', { method: 'POST', headers: { origin: pages }, body: JSON.stringify({ password: 'secret-pass' }) }));
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-origin')).toBe(pages);
  });
});

describe('published deck loading', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });
  const deck = { id: 'd', title: 'T' };

  it('falls back to storage when the API is unreachable', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (u: string) => {
      calls.push(String(u));
      if (String(u).includes('/api/deck')) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(deck), { status: 200 });
    }) as typeof fetch;
    const { fetchPublished } = await import('../io/publish');
    expect(await fetchPublished('AAAAAAAAAAAAAAAA')).toEqual(deck);
    expect(calls[1]).toMatch(/blob\.vercel-storage\.com\/decks\/AAAAAAAAAAAAAAAA\/deck\.json/);
  });

  it('does not hit storage when the API says the deck is gone', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (u: string) => { calls.push(String(u)); return new Response('{}', { status: 404 }); }) as typeof fetch;
    const { fetchPublished } = await import('../io/publish');
    await expect(fetchPublished('AAAAAAAAAAAAAAAA')).rejects.toThrow(/could not be found/);
    expect(calls).toHaveLength(1);
  });

  it('gives one link per site, primary first', async () => {
    const { shareUrls } = await import('../io/publish');
    expect(shareUrls('ABC')).toEqual(['https://powerprez.vercel.app/p/ABC', 'https://parthibdebnath.github.io/powerprez/p/ABC']);
  });
});
