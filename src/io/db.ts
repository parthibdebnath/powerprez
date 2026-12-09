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
    const req = indexedDB.open('powerprez', 2);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs');
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
      if (!d.objectStoreNames.contains('assets')) d.createObjectStore('assets');
      if (!d.objectStoreNames.contains('slides')) d.createObjectStore('slides');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbp.catch(() => { dbp = null; }); // try again next time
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

// Slides are stored individually ("docId/slideId") and only slides whose object
// identity changed since the last save are written — immer's structural sharing
// makes an autosave after a small edit O(edited slides), not O(deck).
/** Saves in progress, per presentation. */
const saving = new Map<string, Promise<void>>();
const savedSlides = new Map<string, Map<string, Slide>>();
const slideKey = (docId: string, slideId: string) => `${docId}/${slideId}`;
const docRange = (docId: string) => IDBKeyRange.bound(`${docId}/`, `${docId}/\uffff`);

interface DocHead extends Omit<Deck, 'slides'> { slideIds?: string[]; slides?: Slide[] }

// Listeners for every save and delete (cloud sync hooks in here, so all save paths are covered).
const savedHooks = new Set<(deck: Deck) => void>();
const deletedHooks = new Set<(id: string) => void>();
export function onDocSaved(fn: (deck: Deck) => void) { savedHooks.add(fn); return () => { savedHooks.delete(fn); }; }
export function onDocDeleted(fn: (id: string) => void) { deletedHooks.add(fn); return () => { deletedHooks.delete(fn); }; }

/** Save a presentation. `quiet` skips the change listeners (used when the change came from the cloud). */
export function saveDoc(deck: Deck, opts: { quiet?: boolean } = {}): Promise<void> {
  // One at a time per presentation: each save writes what changed since the one before it.
  const p = (saving.get(deck.id) ?? Promise.resolve()).catch(() => {}).then(() => writeDoc(deck, opts));
  saving.set(deck.id, p);
  p.catch(() => {}).finally(() => { if (saving.get(deck.id) === p) saving.delete(deck.id); });
  return p;
}

async function writeDoc(deck: Deck, opts: { quiet?: boolean }): Promise<void> {
  const d = await db();
  const prevMeta = await idb.get<DocMeta>('meta', deck.id).catch(() => undefined);
  const known = savedSlides.get(deck.id);
  const next = new Map<string, Slide>();
  await new Promise<void>((resolve, reject) => {
    const t = d.transaction(['docs', 'slides', 'meta'], 'readwrite');
    const ss = t.objectStore('slides');
    if (!known) ss.delete(docRange(deck.id)); // unknown history: start clean
    for (const sl of deck.slides) {
      if (!known || known.get(sl.id) !== sl) ss.put(sl, slideKey(deck.id, sl.id));
      next.set(sl.id, sl);
    }
    if (known) for (const id of known.keys()) if (!next.has(id)) ss.delete(slideKey(deck.id, id));
    const head: DocHead = { ...deck, slides: undefined, slideIds: deck.slides.map((x) => x.id) };
    delete head.slides;
    t.objectStore('docs').put(head, deck.id);
    t.objectStore('meta').put(metaFor(deck, prevMeta?.publishedId), deck.id);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
  savedSlides.set(deck.id, next);
  if (!opts.quiet) savedHooks.forEach((h) => h(deck));
}

export async function loadDoc(id: string): Promise<Deck | undefined> {
  await saving.get(id)?.catch(() => {}); // read what is being saved right now, not the version before
  const head = await idb.get<DocHead>('docs', id);
  if (!head) return undefined;
  if (head.slides) return head as Deck; // legacy single-record format
  const d = await db();
  const slides = await new Promise<(Slide | undefined)[]>((resolve, reject) => {
    const t = d.transaction('slides', 'readonly');
    const st = t.objectStore('slides');
    const out: (Slide | undefined)[] = [];
    (head.slideIds || []).forEach((sid, i) => { const r = st.get(slideKey(id, sid)); r.onsuccess = () => { out[i] = r.result; }; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
  });
  const deck = { ...head, slides: slides.filter(Boolean) as Slide[] } as Deck;
  delete (deck as DocHead).slideIds;
  savedSlides.set(id, new Map(deck.slides.map((x) => [x.id, x])));
  return deck;
}

export async function setPublishedId(docId: string, publishedId: string) {
  const m = await idb.get<DocMeta>('meta', docId);
  if (m) await idb.put('meta', docId, { ...m, publishedId });
}


export async function deleteDoc(id: string, opts: { quiet?: boolean } = {}) {
  await idb.del('docs', id);
  await idb.del('meta', id);
  const d = await db();
  await new Promise<void>((res) => { const t = d.transaction('slides', 'readwrite'); t.objectStore('slides').delete(docRange(id)); t.oncomplete = () => res(); t.onerror = () => res(); });
  savedSlides.delete(id);
  if (!opts.quiet) deletedHooks.forEach((h) => h(id));
}

export const listDocs = async () => (await Promise.allSettled([...saving.values()]), await idb.all<DocMeta>('meta')).sort((a, b) => b.updatedAt - a.updatedAt);

// ---------------- Assets ----------------

const urls = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();

export function onAssetsChanged(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Remote URLs from a published deck (no IDB). */
const mimes = new Map<string, string>();
/** MIME type of an asset, once known (from import, IndexedDB, or a published deck). */
export const assetMime = (id: string | null | undefined) => (id ? mimes.get(id) ?? null : null);

export function registerRemoteAssets(assets: Deck['assets']) {
  for (const a of Object.values(assets)) {
    if (a.mime) mimes.set(a.id, a.mime);
    if (a.url && !urls.has(a.id)) urls.set(a.id, a.url);
  }
  listeners.forEach((l) => l());
}

export async function putAsset(id: string, blob: Blob): Promise<string> {
  await idb.put('assets', id, blob);
  if (blob.type) mimes.set(id, blob.type);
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
      if (b.type) mimes.set(id, b.type);
      const u = URL.createObjectURL(b);
      urls.set(id, u);
      listeners.forEach((l) => l());
      return u;
    }).catch(() => { pending.delete(id); return null; });
    pending.set(id, p);
  }
  return p;
}

/** Make sure all assets of a deck are resolvable (and decoded, for images) before presenting. */
export async function preloadDeckAssets(deck: Deck): Promise<void> {
  await Promise.all(Object.keys(deck.assets).map((id) => deck.assets[id].url ? Promise.resolve() : loadAssetUrl(id)));
}

/**
 * Download a published deck's files into memory, retrying failures, so that once the show starts
 * it no longer depends on the network (a flaky school Wi-Fi can't leave a picture missing mid-talk).
 * Very large videos keep streaming from the web. Gives up waiting after `timeoutMs` (whatever hasn't
 * arrived keeps loading in the background) and never rejects.
 */
export async function cacheRemoteAssets(deck: Deck, onProgress?: (done: number, total: number) => void, timeoutMs = 45000): Promise<void> {
  const list = Object.values(deck.assets).filter((a) => a.url && !urls.get(a.id)?.startsWith('blob:') && !(a.mime?.startsWith('video/') && (a.size || 0) > 80 * 1024 * 1024));
  if (!list.length) return;
  let done = 0;
  const one = async (a: (typeof list)[number]) => {
    for (let k = 0; k < 4; k++) {
      try {
        const r = await fetch(a.url!);
        if (r.ok) {
          const b = await r.blob();
          if (a.mime) mimes.set(a.id, a.mime);
          urls.set(a.id, URL.createObjectURL(b));
          blobCache.set(a.id, Promise.resolve(b));
          break;
        }
        if (r.status === 404 || r.status === 403) break;
      } catch { /* retry */ }
      await new Promise((res) => setTimeout(res, 500 * 2 ** k));
    }
    onProgress?.(++done, list.length);
  };
  const queue = [...list];
  const worker = async () => { for (let a = queue.shift(); a; a = queue.shift()) await one(a); };
  const all = Promise.all(Array.from({ length: Math.min(4, list.length) }, worker)).then(() => listeners.forEach((l) => l()));
  await Promise.race([all, new Promise((res) => setTimeout(res, timeoutMs))]);
  listeners.forEach((l) => l());
}

// ---------------- Raw bytes (for GIF stills / restarts) ----------------

const blobCache = new Map<string, Promise<Blob | null>>();
/** The asset's bytes: from IndexedDB, or fetched once from its published URL and kept in memory. */
export function assetBlob(id: string): Promise<Blob | null> {
  let p = blobCache.get(id);
  if (!p) {
    p = getAssetBlob(id).catch(() => undefined).then(async (b) => {
      if (b) return b;
      const u = urls.get(id);
      if (!u || u.startsWith('blob:')) return null;
      const res = await fetch(u);
      return res.ok ? await res.blob() : null;
    }).catch(() => null);
    blobCache.set(id, p);
    void p.then((b) => { if (!b) blobCache.delete(id); }); // may arrive later
  }
  return p;
}
