import { zip, unzip, strToU8, strFromU8 } from 'fflate';
import type { Deck } from '../model/types';
import { getAssetBlob, loadDoc, putAsset, saveDoc } from './db';
import { sanitizeDeck } from '../render/sanitize';
import { migrateDeck } from '../model/migrate';
import { usedAssets } from '../model/assets';
import { uid } from '../model/util';

// .pprez = zip { "powerprez.json": manifest, "deck.json", "assets/<id>" }
// Uncompressed for media (already compressed) and deflate for JSON.

const MAGIC = 'powerprez';

type Handle = { createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }>; name: string };
const handles = new Map<string, Handle>(); // docId -> file handle for "Save" after "Save As"

export async function deckToBlob(full: Deck): Promise<Blob> {
  const deck: Deck = { ...full, assets: usedAssets(full) }; // leave out deleted media
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 | 6 }]> = {
    'powerprez.json': strToU8(JSON.stringify({ format: MAGIC, version: 1, app: 'Powerprez' })),
    'deck.json': [strToU8(JSON.stringify(deck)), { level: 6 }],
  };
  for (const id of Object.keys(deck.assets)) {
    const b = await getAssetBlob(id);
    if (b) files[`assets/${id}`] = [new Uint8Array(await b.arrayBuffer()), { level: 0 }];
  }
  const data = await new Promise<Uint8Array>((res, rej) => zip(files as never, (err, out) => (err ? rej(err) : res(out))));
  return new Blob([data as BlobPart], { type: 'application/x-powerprez' });
}

export async function blobToDeck(blob: Blob): Promise<Deck> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const files = await new Promise<Record<string, Uint8Array>>((res, rej) => unzip(buf, (err, out) => (err ? rej(err) : res(out))));
  if (!files['deck.json']) throw new Error('This file is not a Powerprez presentation.');
  const deck = migrateDeck(sanitizeDeck(JSON.parse(strFromU8(files['deck.json'])) as Deck));
  for (const [path, data] of Object.entries(files)) {
    if (!path.startsWith('assets/')) continue;
    const id = path.slice(7);
    const meta = deck.assets[id];
    await putAsset(id, new Blob([data as BlobPart], { type: meta?.mime || 'application/octet-stream' }));
  }
  return deck;
}

const safeName = (s: string) => (s || 'Presentation').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120);

export async function saveDeckToFile(deck: Deck, saveAs = false): Promise<string | null> {
  const w = window as unknown as { showSaveFilePicker?: (o: object) => Promise<Handle> };
  if (w.showSaveFilePicker) {
    let h = handles.get(deck.id);
    if (!h || saveAs) {
      try {
        h = await w.showSaveFilePicker({
          suggestedName: safeName(deck.title) + '.pprez',
          types: [{ description: 'Powerprez Presentation', accept: { 'application/x-powerprez': ['.pprez'] } }],
        });
      } catch (e) {
        if ((e as Error).name === 'AbortError') return null; // cancelled
        h = undefined; // the browser won't show the dialog: download it instead
      }
    }
    if (h) {
      // Pick and open the file first: browsers only allow that shortly after the click, and packing a deck with videos takes a while.
      let wr;
      try { wr = await h.createWritable(); } catch (e) { handles.delete(deck.id); throw e; }
      handles.set(deck.id, h);
      await wr.write(await deckToBlob(deck));
      await wr.close();
      return h.name;
    }
  }
  downloadBlob(await deckToBlob(deck), safeName(deck.title) + '.pprez');
  return safeName(deck.title) + '.pprez';
}

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

const sameContent = (a: Deck, b: Deck) => {
  const key = (d: Deck) => { const c = migrateDeck(sanitizeDeck(JSON.parse(JSON.stringify(d)) as Deck)); return JSON.stringify([c.title, c.width, c.height, c.theme, c.settings, c.variables, c.slides]); };
  return key(a) === key(b);
};

export async function openDeckFile(file?: File): Promise<Deck | null> {
  let f = file;
  let handle: Handle | null = null;
  if (!f) {
    const w = window as unknown as { showOpenFilePicker?: (o: object) => Promise<{ getFile(): Promise<File> }[]> };
    if (w.showOpenFilePicker) {
      try {
        const [h] = await w.showOpenFilePicker({ types: [{ description: 'Powerprez Presentation', accept: { 'application/x-powerprez': ['.pprez'] } }] });
        f = await h.getFile();
        handle = h as unknown as Handle;
      } catch { return null; }
    } else {
      f = await new Promise<File | undefined>((res) => {
        const i = document.createElement('input');
        i.type = 'file'; i.accept = '.pprez';
        i.onchange = () => res(i.files?.[0]);
        i.click();
      });
      if (!f) return null;
    }
  }
  const deck = await blobToDeck(f);
  // This browser may hold a newer version of the same presentation. Opening an older file must not
  // replace it, so the file opens as a presentation of its own.
  const local = await loadDoc(deck.id).catch(() => undefined);
  if (local && local.updatedAt > deck.updatedAt && !sameContent(local, deck)) {
    deck.id = uid(14);
    deck.title = `${deck.title} (from file)`;
  }
  if (handle) handles.set(deck.id, handle);
  deck.updatedAt = Date.now();
  await saveDoc(deck);
  return deck;
}
