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
    expect(await GET().json()).toEqual({ publishing: false, passwordRequired: true });
    env.PUBLISH_PASSWORD = 'secret-pass';
    expect(await GET().json()).toEqual({ publishing: true, passwordRequired: true });
  });

  it('status never includes the password', async () => {
    env.BLOB_READ_WRITE_TOKEN = 'tok';
    env.PUBLISH_PASSWORD = 'secret-pass';
    const { GET } = await import('../../api/status');
    expect(await GET().text()).not.toContain('secret-pass');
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
