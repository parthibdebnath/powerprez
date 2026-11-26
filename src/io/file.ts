import { zip, unzip, strToU8, strFromU8 } from 'fflate';
import type { Deck } from '../model/types';
import { getAssetBlob, putAsset, saveDoc } from './db';
import { sanitizeDeck } from '../render/sanitize';
import { migrateDeck } from '../model/migrate';

// .pprez = zip { "powerprez.json": manifest, "deck.json", "assets/<id>" }
// Uncompressed for media (already compressed) and deflate for JSON.

const MAGIC = 'powerprez';

type Handle = { createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }>; name: string };
const handles = new Map<string, Handle>(); // docId -> file handle for "Save" after "Save As"

export async function deckToBlob(deck: Deck): Promise<Blob> {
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
  const blob = await deckToBlob(deck);
  const w = window as unknown as { showSaveFilePicker?: (o: object) => Promise<Handle> };
  if (w.showSaveFilePicker) {
    let h = handles.get(deck.id);
    if (!h || saveAs) {
      try {
        h = await w.showSaveFilePicker({
          suggestedName: safeName(deck.title) + '.pprez',
          types: [{ description: 'Powerprez Presentation', accept: { 'application/x-powerprez': ['.pprez'] } }],
        });
      } catch { return null; } // cancelled
      handles.set(deck.id, h);
    }
    const wr = await h.createWritable();
    await wr.write(blob);
    await wr.close();
    return h.name;
  }
  downloadBlob(blob, safeName(deck.title) + '.pprez');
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

export async function openDeckFile(file?: File): Promise<Deck | null> {
  let f = file;
  if (!f) {
    const w = window as unknown as { showOpenFilePicker?: (o: object) => Promise<{ getFile(): Promise<File> }[]> };
    if (w.showOpenFilePicker) {
      try {
        const [h] = await w.showOpenFilePicker({ types: [{ description: 'Powerprez Presentation', accept: { 'application/x-powerprez': ['.pprez'] } }] });
        f = await h.getFile();
        handles.set('__last', h as unknown as Handle);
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
  const last = handles.get('__last');
  if (last) { handles.set(deck.id, last); handles.delete('__last'); }
  deck.updatedAt = Date.now();
  await saveDoc(deck);
  return deck;
}
