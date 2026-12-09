import { create } from 'zustand';
import type { Deck, Slide, Theme } from '../model/types';
import { api } from '../config';
import { deriveKeys, restoreKeys, seal, open as unseal, sealJson, openJson, normalizeName, type CloudKeys } from './cloudCrypto';
import { loadDoc, saveDoc, deleteDoc, getAssetBlob, putAsset, onDocSaved, onDocDeleted, listDocs } from './db';
import { uid } from '../model/util';

// Cloud library sync. Every local save (any path through db.saveDoc) marks the presentation
// dirty and schedules an encrypted upload; other devices signed in to the same library pick
// the change up when they open the presentation, return to the window, or every minute.
// Local IndexedDB stays the working copy, so editing never waits on the network and works offline.

export interface CloudFile { path: string; url: string; uploadedAt: number; size: number; etag: string }
export interface CloudInfo { id: string; title: string; createdAt: number; updatedAt: number; slideCount: number; width: number; height: number; theme: Theme; firstSlide: Slide | null }
export interface RemoteDoc { deck?: CloudFile; meta?: CloudFile; gone?: boolean; info?: CloudInfo }
interface Wrapper { v: 1; deck: Deck; assets: Record<string, { n: number; mime?: string }> }
/** Per presentation on this device: cloud version it matches, whether it has unsent changes, and
 * the local `updatedAt` at the last sync (catches edits made while signed out). */
interface SyncRec { etag?: string; dirty?: boolean; metaSig?: string; at?: number }
export interface Conflict { docId: string; title: string; theirs: Wrapper; theirsEtag: string; theirsAt: number }

export type CloudStatus = 'off' | 'connecting' | 'syncing' | 'synced' | 'offline' | 'error';
export type DocCloudState = 'synced' | 'pending' | 'cloud';

interface CloudState {
  status: CloudStatus;
  name: string | null;
  error: string | null;
  remote: Record<string, RemoteDoc>;
  /** Per local presentation: in the cloud and current, or waiting to upload. */
  docs: Record<string, DocCloudState>;
  conflict: Conflict | null;
  listedAt: number;
  savedAt: number;
  /** Shown while media uploads/downloads ("Uploading media 2 of 5…"). */
  activity: string | null;
  /** Bumped when a sync changes this device's local copies (downloads, deletions from elsewhere). */
  localRev: number;
}

export const useCloud = create<CloudState>(() => ({
  status: 'off', name: null, error: null, remote: {}, docs: {}, conflict: null, listedAt: 0, savedAt: 0, activity: null, localRev: 0,
}));
const set = useCloud.setState;
const get = useCloud.getState;

/** Media is uploaded in pieces that fit a single request. */
const CHUNK = 4_000_000;
const SESSION = 'pp.cloud.session';

class CloudError extends Error {
  constructor(public status: number, msg: string, public data: Record<string, unknown> = {}) { super(msg); }
}
const isNet = (e: unknown) => e instanceof TypeError || (e instanceof CloudError && e.status === 0);

// ------------------------------------------------------------------ session

let keys: CloudKeys | null = null;
let recs: Record<string, SyncRec> = {};
const assetsUp = new Map<string, number>(); // asset id → chunk count, fully uploaded
let metaCache: Record<string, { etag: string; info: CloudInfo }> = {};

const recKey = () => `pp.cloud.sync.${keys!.lib}`;
const metaKey = () => `pp.cloud.meta.${keys!.lib}`;
const delKey = () => `pp.cloud.del.${keys!.lib}`;
const readJson = <T,>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) || 'null') as T) ?? d; } catch { return d; } };
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota */ } };
const saveRecs = () => { if (keys) writeJson(recKey(), recs); };

function docStates(): Record<string, DocCloudState> {
  const out: Record<string, DocCloudState> = {};
  for (const [id, r] of Object.entries(recs)) out[id] = r.dirty || !r.etag ? 'pending' : 'synced';
  return out;
}

function bump(extra: Partial<CloudState> = {}) {
  if (!keys) { set({ status: 'off', ...extra }); return; }
  const busy = timers.size + inflight.size > 0;
  const s = get();
  let status: CloudStatus = s.status;
  if (status !== 'connecting') status = !navigator.onLine || offline ? 'offline' : lastError ? 'error' : busy ? 'syncing' : 'synced';
  set({ status, error: lastError, docs: docStates(), ...extra });
}

let offline = false;
let lastError: string | null = null;

// ------------------------------------------------------------------ http

async function call<T>(op: string, body: Record<string, unknown>): Promise<T> {
  let r: Response;
  try {
    r = await fetch(api(`/api/cloud?op=${op}`), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
  } catch { throw new CloudError(0, 'Can’t reach the cloud. Check your connection.'); }
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new CloudError(r.status, String(data.error || `Cloud error ${r.status}`), data);
  return data as T;
}

async function putFile(path: string, bytes: Uint8Array, base?: string): Promise<CloudFile> {
  const k = keys!;
  const q = new URLSearchParams({ op: 'put', lib: k.lib, path });
  if (base != null) q.set('base', base);
  let r: Response;
  try {
    r = await fetch(api(`/api/cloud?${q}`), { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'x-cloud-auth': k.auth }, body: bytes as BodyInit, cache: 'no-store' });
  } catch { throw new CloudError(0, 'Can’t reach the cloud. Check your connection.'); }
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new CloudError(r.status, String(data.error || `Cloud error ${r.status}`), data);
  return learn(data as unknown as CloudFile);
}

/** Public base URL of the store, learned from any file the server reports. */
let storeBase = '';
function learn<T extends { url: string }>(f: T): T {
  if (keys && !storeBase) { const i = f.url.indexOf(`cloud/${keys.lib}/`); if (i >= 0) storeBase = f.url.slice(0, i); }
  return f;
}
const assetUrl = (aid: string, c: number) => `${storeBase}cloud/${keys!.lib}/a/${aid}/${c}`;

/** Fetch and decrypt any media of `w` this device doesn't have yet. */
async function downloadAssets(k: CloudKeys, w: Wrapper, onProgress?: (label: string) => void) {
  const ids = Object.keys(w.assets);
  let i = 0;
  for (const aid of ids) {
    i++;
    if (await getAssetBlob(aid).catch(() => undefined)) continue;
    onProgress?.(`Downloading media ${i} of ${ids.length}…`);
    const a = w.assets[aid];
    const parts: Uint8Array[] = [];
    for (let c = 0; c < a.n; c++) parts.push(await unseal(k.key, `a/${aid}/${c}`, await getFile({ url: assetUrl(aid, c), etag: 'a' })));
    await putAsset(aid, new Blob(parts as BlobPart[], { type: a.mime || 'application/octet-stream' }));
  }
}

async function getFile(f: { url: string; etag: string }): Promise<Uint8Array> {
  let r: Response;
  try { r = await fetch(`${f.url}${f.url.includes('?') ? '&' : '?'}v=${encodeURIComponent(f.etag)}`, { cache: 'no-store' }); }
  catch { throw new CloudError(0, 'Can’t reach the cloud. Check your connection.'); }
  if (!r.ok) throw new CloudError(r.status, 'A cloud file is missing.');
  return new Uint8Array(await r.arrayBuffer());
}

// ------------------------------------------------------------------ sign in / out

export interface SignInOpts { create?: boolean; sitePassword?: string; remember?: boolean }

/** Sign in to (or create) a cloud library. Throws with a readable message. */
export async function signIn(name: string, password: string, o: SignInOpts = {}): Promise<{ created: boolean }> {
  if (!normalizeName(name)) throw new Error('Enter a library name.');
  if (password.length < 8) throw new Error('Use a password of at least 8 characters.');
  set({ status: 'connecting', error: null });
  try {
    const k = await deriveKeys(name, password);
    const r = await call<{ created: boolean }>('open', { lib: k.lib, auth: k.auth, create: !!o.create, password: o.sitePassword || '' });
    const sess = JSON.stringify({ name: name.trim(), lib: k.lib, auth: k.auth, rawKey: k.rawKey });
    localStorage.removeItem(SESSION); sessionStorage.removeItem(SESSION);
    (o.remember ? localStorage : sessionStorage).setItem(SESSION, sess);
    await start(k, name.trim());
    return r;
  } catch (e) {
    set({ status: keys ? get().status : 'off' });
    if (e instanceof CloudError && e.status === 404) throw new Error(o.create ? (e.message || 'Not found') : 'No cloud library matches that name and password. Check both, or create a new library.');
    throw e;
  }
}

/** Upload anything waiting, then forget this device's sign-in (local copies stay). */
export async function signOut(): Promise<void> {
  await flushCloud(6000).catch(() => {});
  localStorage.removeItem(SESSION); sessionStorage.removeItem(SESSION);
  stop();
}

let unhook: (() => void) | null = null;
let poll: ReturnType<typeof setInterval> | null = null;

async function start(k: CloudKeys, name: string) {
  stop();
  keys = k;
  recs = readJson(recKey(), {});
  metaCache = readJson(metaKey(), {});
  const remote: Record<string, RemoteDoc> = {};
  for (const [id, m] of Object.entries(metaCache)) remote[id] = { info: m.info };
  offline = false; lastError = null;
  set({ name, remote, listedAt: 0, conflict: null, activity: null, status: 'synced' });
  const a = onDocSaved(changed), b = onDocDeleted(removed);
  const onFocus = () => { if (document.visibilityState === 'visible') refresh(10_000).catch(() => {}); else flushCloud(0).catch(() => {}); };
  const onOnline = () => { offline = false; bump(); refresh(0).catch(() => {}); retryDirty(); };
  const onOffline = () => bump();
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onFocus);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  poll = setInterval(() => { if (document.visibilityState === 'visible') refresh(50_000).catch(() => {}); }, 60_000);
  unhook = () => {
    a(); b();
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onFocus);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
  };
  bump();
  retryDirty();
  await refresh(0).catch(() => {});
}

function stop() {
  unhook?.(); unhook = null;
  if (poll) clearInterval(poll);
  poll = null;
  for (const t of timers.values()) clearTimeout(t.t);
  timers.clear(); latest.clear(); assetsUp.clear(); blocked.clear(); again.clear(); retries.clear();
  keys = null; recs = {}; metaCache = {}; storeBase = '';
  set({ status: 'off', name: null, error: null, remote: {}, docs: {}, conflict: null, listedAt: 0, activity: null });
}

let initP: Promise<void> | null = null;
/** Resume this device's sign-in, if any. Safe to call repeatedly. */
export function initCloud(): Promise<void> {
  if (!initP) initP = (async () => {
    const raw = localStorage.getItem(SESSION) ?? sessionStorage.getItem(SESSION);
    if (!raw) return;
    try {
      const s = JSON.parse(raw) as { name: string; lib: string; auth: string; rawKey: string };
      await start(await restoreKeys(s), s.name);
    } catch { /* corrupt session: stay signed out */ }
  })();
  return initP;
}

export const cloudSignedIn = () => !!keys;

// ------------------------------------------------------------------ upload queue

const timers = new Map<string, { t: ReturnType<typeof setTimeout>; first: number }>();
const inflight = new Map<string, Promise<void>>();
const again = new Set<string>();
const latest = new Map<string, Deck>();
const gen = new Map<string, number>();
const blocked = new Set<string>(); // waiting for a conflict decision
const retries = new Map<string, number>();

function changed(deck: Deck) {
  if (!keys) return;
  // A re-save of the version already in the cloud (e.g. leaving the editor) isn't a change.
  const cur = recs[deck.id];
  if (cur && !cur.dirty && cur.etag && cur.at === deck.updatedAt && !timers.has(deck.id) && !inflight.has(deck.id)) return;
  latest.set(deck.id, deck);
  gen.set(deck.id, (gen.get(deck.id) || 0) + 1);
  const r = (recs[deck.id] ||= {});
  if (!r.dirty) { r.dirty = true; saveRecs(); }
  schedule(deck.id);
}

/** Upload soon after the last change (1.5 s quiet), but never wait more than 6 s while editing continues. */
function schedule(id: string, delay = 1500) {
  if (!keys || blocked.has(id)) return;
  const cur = timers.get(id);
  const first = cur?.first ?? Date.now();
  if (cur) clearTimeout(cur.t);
  const wait = Math.max(0, Math.min(delay, first + 6000 - Date.now()));
  timers.set(id, { first, t: setTimeout(() => { timers.delete(id); run(id); }, wait) });
  bump();
}

function run(id: string) {
  if (inflight.has(id)) { again.add(id); return; }
  const p = upload(id).then(() => {
    retries.delete(id);
    lastError = null; offline = false;
  }, (e) => {
    if (isNet(e)) offline = true;
    else if (e instanceof CloudError && (e.status === 401 || e.status === 404)) lastError = 'This device is no longer signed in to the library. Sign in again.';
    else lastError = (e as Error).message || 'Couldn’t save to the cloud.';
    const n = (retries.get(id) || 0) + 1;
    retries.set(id, n);
    if (keys && !(e instanceof CloudError && (e.status === 401 || e.status === 404))) {
      setTimeout(() => { if (keys && recs[id]?.dirty) schedule(id, 0); }, Math.min(120_000, 4000 * 2 ** Math.min(n, 5)));
    }
  }).finally(() => {
    inflight.delete(id);
    if (again.delete(id)) schedule(id, 0);
    bump();
  });
  inflight.set(id, p);
  bump();
}

function retryDirty() {
  for (const [id, r] of Object.entries(recs)) if (r.dirty) schedule(id, 200);
}

/** Start every waiting upload now and wait for them (up to `timeout` ms). */
export async function flushCloud(timeout = 8000): Promise<void> {
  if (!keys) return;
  for (const [id, t] of [...timers]) { clearTimeout(t.t); timers.delete(id); run(id); }
  const all = Promise.allSettled([...inflight.values()]);
  await (timeout ? Promise.race([all, new Promise((r) => setTimeout(r, timeout))]) : all);
}

async function ensureAssets(deck: Deck) {
  const k = keys!;
  const todo: string[] = [];
  for (const id of Object.keys(deck.assets)) if (!assetsUp.has(id)) todo.push(id);
  let done = 0;
  const worker = async () => {
    while (todo.length) {
      const id = todo.shift()!;
      const blob = await getAssetBlob(id).catch(() => undefined);
      if (!blob) { done++; continue; }
      set({ activity: `Uploading media ${done + 1} of ${done + todo.length + 1}…` });
      const n = Math.max(1, Math.ceil(blob.size / CHUNK));
      // Highest chunk first: chunk 0 arriving last marks the media as complete.
      for (let i = n - 1; i >= 0; i--) {
        const bytes = new Uint8Array(await blob.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer());
        await putFile(`a/${id}/${i}`, await seal(k.key, `a/${id}/${i}`, bytes));
      }
      assetsUp.set(id, n);
      done++;
    }
  };
  try { await Promise.all([worker(), worker()]); } finally { set({ activity: null }); }
}

function infoOf(deck: Deck): CloudInfo {
  return { id: deck.id, title: deck.title, createdAt: deck.createdAt, updatedAt: deck.updatedAt, slideCount: deck.slides.length, width: deck.width, height: deck.height, theme: deck.theme, firstSlide: deck.slides[0] ?? null };
}
function hashStr(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + ':' + s.length;
}

function wrap(deck: Deck): Wrapper {
  const assets: Wrapper['assets'] = {};
  for (const [id, a] of Object.entries(deck.assets)) { const n = assetsUp.get(id); if (n) assets[id] = { n, mime: a.mime }; }
  return { v: 1, deck, assets };
}

async function upload(id: string): Promise<void> {
  const k = keys;
  if (!k || blocked.has(id)) return;
  const deck = latest.get(id) ?? await loadDoc(id);
  if (!deck) return;
  const g = gen.get(id) || 0;
  await ensureAssets(deck);
  if (keys !== k) return;
  const rec = (recs[id] ||= {});
  const path = `d/${id}/deck`;
  const body = await sealJson(k.key, path, wrap(deck));
  let f: CloudFile;
  try {
    f = await putFile(path, body, rec.etag || '0');
  } catch (e) {
    if (!(e instanceof CloudError) || e.status !== 409) throw e;
    const cur = e.data.current ? learn(e.data.current as CloudFile) : null;
    if (!cur) { rec.etag = undefined; rec.metaSig = undefined; saveRecs(); return upload(id); } // removed elsewhere: our edits bring it back
    const theirs = await openJson<Wrapper>(k.key, path, await getFile(cur));
    if (JSON.stringify(theirs.deck) === JSON.stringify(deck)) { rec.etag = cur.etag; saveRecs(); return upload(id); }
    blocked.add(id);
    set({ conflict: { docId: id, title: deck.title, theirs, theirsEtag: cur.etag, theirsAt: cur.uploadedAt } });
    return;
  }
  rec.etag = f.etag;
  rec.at = deck.updatedAt;
  if ((gen.get(id) || 0) === g) { rec.dirty = false; latest.delete(id); }
  const info = infoOf(deck);
  const sig = hashStr(JSON.stringify({ ...info, updatedAt: 0 }));
  const remote = { ...get().remote };
  remote[id] = { ...remote[id], deck: { ...f, path }, gone: false, info };
  if (rec.metaSig !== sig) {
    const mp = `d/${id}/meta`;
    const mf = await putFile(mp, await sealJson(k.key, mp, info));
    rec.metaSig = sig;
    remote[id].meta = { ...mf, path: mp };
    metaCache[id] = { etag: mf.etag, info };
    writeJson(metaKey(), metaCache);
  }
  saveRecs();
  set({ remote, savedAt: Date.now() });
}

function removed(id: string) {
  if (!keys) return;
  const t = timers.get(id);
  if (t) { clearTimeout(t.t); timers.delete(id); }
  latest.delete(id); blocked.delete(id);
  const had = !!recs[id] || !!get().remote[id]?.deck;
  delete recs[id]; saveRecs();
  delete metaCache[id]; writeJson(metaKey(), metaCache);
  const remote = { ...get().remote, [id]: { gone: true } };
  set({ remote });
  bump();
  // an upload already on its way would bring it back: delete once that has landed
  const up = inflight.get(id);
  again.delete(id);
  if (had || up) void (up ?? Promise.resolve()).then(() => {
    if (!keys) return;
    if (up) { delete recs[id]; saveRecs(); set({ remote: { ...get().remote, [id]: { gone: true } } }); bump(); }
    return removeRemote(id);
  });
}

async function removeRemote(id: string) {
  const k = keys!;
  try { await call('delete', { lib: k.lib, auth: k.auth, docId: id }); }
  catch (e) {
    if (isNet(e)) { const q = readJson<string[]>(delKey(), []); if (!q.includes(id)) writeJson(delKey(), [...q, id]); offline = true; bump(); }
  }
}

// ------------------------------------------------------------------ download / reconcile

let refreshing: Promise<void> | null = null;

/** Fetch the library listing (skipped if one is newer than `maxAge` ms) and reconcile with this device. */
export function refresh(maxAge = 0): Promise<void> {
  if (!keys) return Promise.resolve();
  if (Date.now() - get().listedAt < maxAge) return Promise.resolve();
  if (!refreshing) refreshing = doRefresh().finally(() => { refreshing = null; });
  return refreshing;
}

async function doRefresh() {
  const k = keys!;
  // Deletions made while offline.
  for (const id of readJson<string[]>(delKey(), [])) {
    try { await call('delete', { lib: k.lib, auth: k.auth, docId: id }); writeJson(delKey(), readJson<string[]>(delKey(), []).filter((x) => x !== id)); } catch { break; }
  }
  let r: { docs: CloudFile[]; assets: CloudFile[] };
  try {
    r = await call('list', { lib: k.lib, auth: k.auth });
    offline = false;
    if (lastError?.startsWith('This device')) lastError = null;
  } catch (e) {
    if (isNet(e)) offline = true;
    else if (e instanceof CloudError && (e.status === 401 || e.status === 404)) lastError = 'This device is no longer signed in to the library. Sign in again.';
    bump();
    throw e;
  }
  if (keys !== k) return;
  const remote: Record<string, RemoteDoc> = {};
  for (const f of [...r.docs, ...r.assets]) learn(f);
  for (const f of r.docs) {
    const m = f.path.match(/^d\/([A-Za-z0-9]+)\/(deck|meta|gone)$/);
    if (!m) continue;
    const d = (remote[m[1]] ||= {});
    if (m[2] === 'gone') d.gone = true; else d[m[2] as 'deck' | 'meta'] = f;
  }
  const counts = new Map<string, { n: number; has0: boolean }>();
  for (const f of r.assets) {
    const m = f.path.match(/^a\/([A-Za-z0-9]+)\/(\d+)$/);
    if (!m) continue;
    const c = counts.get(m[1]) || { n: 0, has0: false };
    c.n++; if (m[2] === '0') c.has0 = true;
    counts.set(m[1], c);
  }
  for (const [id, c] of counts) if (c.has0) assetsUp.set(id, c.n);

  // Titles and thumbnails (small, cached by version).
  const need = Object.entries(remote).filter(([id, d]) => d.meta && metaCache[id]?.etag !== d.meta.etag);
  await Promise.all(need.map(async ([id, d]) => {
    try { metaCache[id] = { etag: d.meta!.etag, info: await openJson<CloudInfo>(k.key, `d/${id}/meta`, await getFile(d.meta!)) }; }
    catch { /* unreadable: skip */ }
  }));
  for (const id of Object.keys(metaCache)) if (!remote[id]?.meta) delete metaCache[id];
  writeJson(metaKey(), metaCache);
  for (const [id, d] of Object.entries(remote)) {
    if (d.deck && d.gone) d.gone = false; // brought back after a delete
    if (metaCache[id]) d.info = { ...metaCache[id].info, updatedAt: Math.max(metaCache[id].info.updatedAt, d.deck?.uploadedAt ?? 0) };
  }
  set({ remote, listedAt: Date.now() });
  await reconcile(remote);
  bump();
}

const localChanged = () => set((s) => ({ localRev: s.localRev + 1 }));

async function reconcile(remote: Record<string, RemoteDoc>) {
  const local = await listDocs().catch(() => []);
  const openId = await currentEditorDoc();
  for (const m of local) {
    const d = remote[m.id], rec = recs[m.id];
    if (rec && !rec.dirty && m.updatedAt > (rec.at ?? 0)) rec.dirty = true; // edited while signed out
    if (d?.deck) {
      if (!rec) { recs[m.id] = { dirty: true }; schedule(m.id); }
      else if (rec.dirty) schedule(m.id);
      else if (rec.etag !== d.deck.etag) {
        // Newer on another device.
        if (m.id === openId) await reloadOpen(m.id);
        else await pullDoc(m.id).catch(() => {});
      }
    } else if (d?.gone) {
      if (rec && !rec.dirty) await deleteDoc(m.id, { quiet: true }).then(() => { delete recs[m.id]; localChanged(); }).catch(() => {});
      else { recs[m.id] = { ...rec, etag: undefined, metaSig: undefined, dirty: true }; schedule(m.id); }
    } else {
      // Not in the cloud yet (or lost): upload.
      recs[m.id] = { ...rec, etag: undefined, metaSig: undefined, dirty: true };
      schedule(m.id);
    }
  }
  saveRecs();
}

/** Download a presentation (and any media this device doesn't have) into local storage. */
export async function pullDoc(id: string, onProgress?: (label: string) => void): Promise<Deck | null> {
  const k = keys;
  const f = get().remote[id]?.deck;
  if (!k || !f) return null;
  const w = await openJson<Wrapper>(k.key, `d/${id}/deck`, await getFile(f));
  await downloadAssets(k, w, onProgress);
  if (keys !== k) return null;
  await saveDoc(w.deck, { quiet: true });
  recs[id] = { ...recs[id], etag: f.etag, dirty: false, at: w.deck.updatedAt };
  saveRecs();
  localChanged();
  bump();
  return w.deck;
}


/** Before opening a presentation: bring this device's copy up to date with the cloud. */
export async function prepareOpen(id: string, onProgress?: (label: string) => void): Promise<void> {
  await initCloud();
  if (!keys) return;
  await Promise.race([refresh(15_000), new Promise((r) => setTimeout(r, 5000))]).catch(() => {});
  const d = get().remote[id];
  const rec = recs[id];
  if (!d?.deck) return;
  const local = await loadDoc(id).catch(() => undefined);
  if (!local || (rec && !rec.dirty && rec.etag !== d.deck.etag)) await pullDoc(id, onProgress).catch(() => {});
}

// The editor registers itself so a change from another device can be loaded into the open window.
let editorHooks: { docId: () => string | null; clean: () => boolean; load: (deck: Deck) => void } | null = null;
export function registerEditor(h: typeof editorHooks) { editorHooks = h; return () => { if (editorHooks === h) editorHooks = null; }; }
async function currentEditorDoc() { return editorHooks?.docId() ?? null; }

async function reloadOpen(id: string) {
  if (!editorHooks || editorHooks.docId() !== id || !editorHooks.clean() || latest.has(id)) return;
  const deck = await pullDoc(id).catch(() => null);
  if (deck && editorHooks?.docId() === id) editorHooks.load(deck);
}

// ------------------------------------------------------------------ conflicts

/** Settle a conflict: keep this device's version, use the other one, or keep both (theirs as a copy). */
export async function resolveConflict(choice: 'mine' | 'theirs' | 'both'): Promise<void> {
  const c = get().conflict;
  if (!c || !keys) return;
  set({ conflict: null });
  blocked.delete(c.docId);
  // only one question is shown at a time: ask about any other presentation next
  for (const id of [...blocked]) { blocked.delete(id); schedule(id, 500); }
  const rec = (recs[c.docId] ||= {});
  if (choice === 'theirs') {
    // Write theirs locally (media first), then show it.
    await downloadAssets(keys, c.theirs);
    latest.delete(c.docId);
    gen.set(c.docId, (gen.get(c.docId) || 0) + 1);
    await saveDoc(c.theirs.deck, { quiet: true });
    recs[c.docId] = { etag: c.theirsEtag, dirty: false, at: c.theirs.deck.updatedAt };
    saveRecs();
    if (editorHooks?.docId() === c.docId) editorHooks.load(c.theirs.deck);
    bump();
    return;
  }
  if (choice === 'both') {
    const copy: Deck = { ...structuredClone(c.theirs.deck), id: uid(14), title: `${c.theirs.deck.title} (other device)` };
    for (const [aid, a] of Object.entries(c.theirs.assets)) assetsUp.set(aid, a.n);
    await downloadAssets(keys, c.theirs);
    await saveDoc(copy); // uploads as its own presentation
  }
  rec.etag = c.theirsEtag;
  rec.dirty = true;
  saveRecs();
  schedule(c.docId, 0);
}

export const syncNow = () => { retryDirty(); return refresh(0); };

/** Internal state, for tests. */
export const _debug = () => ({ recs: structuredClone(recs), listedAt: get().listedAt, latest: [...latest.keys()], blocked: [...blocked], timers: [...timers.keys()], inflight: [...inflight.keys()], open: editorHooks?.docId() ?? null, clean: editorHooks?.clean() ?? null, offline, lastError });
