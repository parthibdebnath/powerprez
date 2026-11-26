import type { Deck, Slide, Theme } from '../model/types';

// Tiny promise wrapper around IndexedDB.
// Stores:  docs   (id -> Deck JSON)
//          meta   (id -> DocMeta, small, for the document browser)
//          assets (assetId -> Blob)

export interface DocMeta {
  id: string;
  title: string;
  updatedAt: number;
  createdAt: number;
  slideCount: number;
  width: number;
  height: number;
  theme: Theme;
  firstSlide: Slide | null;
  /** Asset ids referenced by the preview slide (to resolve URLs). */
  publishedId?: string | null;
}

let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open('powerprez', 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs');
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
      if (!d.objectStoreNames.contains('assets')) d.createObjectStore('assets');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => resolve(r ? (r.result as T) : (undefined as T));
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const idb = {
  get: <T>(store: string, key: string) => tx<T>(store, 'readonly', (s) => s.get(key)),
  put: (store: string, key: string, val: unknown) => tx<IDBValidKey>(store, 'readwrite', (s) => s.put(val, key)),
  del: (store: string, key: string) => tx<undefined>(store, 'readwrite', (s) => s.delete(key)),
  all: <T>(store: string) => tx<T[]>(store, 'readonly', (s) => s.getAll()),
};

export function metaFor(deck: Deck, publishedId?: string | null): DocMeta {
  return {
    id: deck.id, title: deck.title, updatedAt: deck.updatedAt, createdAt: deck.createdAt,
    slideCount: deck.slides.length, width: deck.width, height: deck.height, theme: deck.theme,
    firstSlide: deck.slides[0] ?? null, publishedId: publishedId ?? null,
  };
}

export async function saveDoc(deck: Deck): Promise<void> {
  const prev = await idb.get<DocMeta>('meta', deck.id).catch(() => undefined);
  await idb.put('docs', deck.id, deck);
  await idb.put('meta', deck.id, metaFor(deck, prev?.publishedId));
}

export async function setPublishedId(docId: string, publishedId: string) {
  const m = await idb.get<DocMeta>('meta', docId);
  if (m) await idb.put('meta', docId, { ...m, publishedId });
}

export const loadDoc = (id: string) => idb.get<Deck>('docs', id);

export async function deleteDoc(id: string) {
  await idb.del('docs', id);
  await idb.del('meta', id);
}

export const listDocs = async () => (await idb.all<DocMeta>('meta')).sort((a, b) => b.updatedAt - a.updatedAt);

// ---------------- Assets ----------------

const urls = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();

export function onAssetsChanged(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Remote URLs from a published deck (no IDB). */
export function registerRemoteAssets(assets: Deck['assets']) {
  for (const a of Object.values(assets)) if (a.url && !urls.has(a.id)) urls.set(a.id, a.url);
  listeners.forEach((l) => l());
}

export async function putAsset(id: string, blob: Blob): Promise<string> {
  await idb.put('assets', id, blob);
  const url = URL.createObjectURL(blob);
  urls.set(id, url);
  listeners.forEach((l) => l());
  return url;
}

export const getAssetBlob = (id: string) => idb.get<Blob>('assets', id);

export function assetUrlSync(id: string | null | undefined): string | null {
  return id ? urls.get(id) ?? null : null;
}

export function loadAssetUrl(id: string): Promise<string | null> {
  const hit = urls.get(id);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(id);
  if (!p) {
    p = idb.get<Blob>('assets', id).then((b) => {
      pending.delete(id);
      if (!b) return null;
      const u = URL.createObjectURL(b);
      urls.set(id, u);
      listeners.forEach((l) => l());
      return u;
    }).catch(() => null);
    pending.set(id, p);
  }
  return p;
}

/** Make sure all assets of a deck are resolvable (and decoded, for images) before presenting. */
export async function preloadDeckAssets(deck: Deck): Promise<void> {
  await Promise.all(Object.keys(deck.assets).map((id) => deck.assets[id].url ? Promise.resolve() : loadAssetUrl(id)));
}
