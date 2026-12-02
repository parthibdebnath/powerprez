import { gzipSync, gunzipSync, strToU8, strFromU8 } from 'fflate';

// End-to-end encryption for the cloud library. Everything is encrypted in the browser with a
// key derived from the library name + password; the server only ever stores ciphertext.

export interface CloudKeys {
  /** Storage folder id (hex, 128 bits). */
  lib: string;
  /** Write token (hex, 256 bits); the server keeps only its hash. */
  auth: string;
  /** AES-GCM key. */
  key: CryptoKey;
  /** Raw key bytes (base64), so a device can stay signed in without keeping the password. */
  rawKey: string;
}

export const KDF_ITERATIONS = 310_000;
const MAGIC = [0x50, 0x50, 0x43, 0x31]; // "PPC1"

export const normalizeName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function importKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Derive the library id, write token and encryption key from a name + password. */
export async function deriveKeys(name: string, password: string, iterations = KDF_ITERATIONS): Promise<CloudKeys> {
  const base = await crypto.subtle.importKey('raw', strToU8(password) as BufferSource, 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: strToU8('powerprez-cloud:v1:' + normalizeName(name)) as BufferSource, iterations },
    base, 640,
  ));
  const raw = bits.slice(48, 80);
  return { lib: hex(bits.slice(0, 16)), auth: hex(bits.slice(16, 48)), key: await importKey(raw), rawKey: b64(raw) };
}

/** Rebuild keys saved on this device. */
export async function restoreKeys(s: { lib: string; auth: string; rawKey: string }): Promise<CloudKeys> {
  return { lib: s.lib, auth: s.auth, rawKey: s.rawKey, key: await importKey(unb64(s.rawKey)) };
}

/** Encrypt bytes. `path` is bound in as associated data, so a file can't be swapped for another. */
export async function seal(key: CryptoKey, path: string, plain: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: strToU8(path) as BufferSource }, key, plain as BufferSource));
  const out = new Uint8Array(4 + 12 + ct.byteLength);
  out.set(MAGIC, 0); out.set(iv, 4); out.set(ct, 16);
  return out;
}

export async function open(key: CryptoKey, path: string, sealed: Uint8Array): Promise<Uint8Array> {
  if (sealed.byteLength < 16 + 16 || MAGIC.some((m, i) => sealed[i] !== m)) throw new Error('Not a cloud file');
  const iv = sealed.subarray(4, 16);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: strToU8(path) as BufferSource }, key, sealed.subarray(16) as BufferSource));
}

export const sealJson = (key: CryptoKey, path: string, v: unknown) => seal(key, path, gzipSync(strToU8(JSON.stringify(v)), { level: 6 }));
export async function openJson<T>(key: CryptoKey, path: string, sealed: Uint8Array): Promise<T> {
  return JSON.parse(strFromU8(gunzipSync(await open(key, path, sealed)))) as T;
}
