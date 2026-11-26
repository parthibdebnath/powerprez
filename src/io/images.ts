import { uid } from '../model/util';
import type { Asset } from '../model/types';
import { putAsset } from './db';

// Max stored image edge. 2× the slide width keeps zoomed images crisp while
// keeping decode memory sane on low-end machines (a 24MP photo decodes to ~96MB).
const MAX_EDGE = 3200;

async function dims(blob: Blob): Promise<{ w: number; h: number }> {
  if (blob.type === 'image/svg+xml') {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { w: img.naturalWidth || 800, h: img.naturalHeight || 600 };
    } finally { URL.revokeObjectURL(url); }
  }
  const bmp = await createImageBitmap(blob);
  const r = { w: bmp.width, h: bmp.height };
  bmp.close();
  return r;
}

async function downscale(blob: Blob, w: number, h: number): Promise<{ blob: Blob; w: number; h: number }> {
  const s = MAX_EDGE / Math.max(w, h);
  if (s >= 1 || blob.type === 'image/gif' || blob.type === 'image/svg+xml') return { blob, w, h };
  const nw = Math.round(w * s), nh = Math.round(h * s);
  const bmp = await createImageBitmap(blob, { resizeWidth: nw, resizeHeight: nh, resizeQuality: 'high' });
  const canvas = document.createElement('canvas');
  canvas.width = nw; canvas.height = nh;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  const type = blob.type === 'image/png' || blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.9));
  return out ? { blob: out, w: nw, h: nh } : { blob, w, h };
}

export async function importImage(file: Blob, name = 'Image'): Promise<Asset> {
  const d = await dims(file);
  const { blob, w, h } = await downscale(file, d.w, d.h);
  const id = uid(16);
  await putAsset(id, blob);
  return { id, mime: blob.type || 'image/png', name, size: blob.size, width: w, height: h };
}

export async function importMedia(file: File): Promise<Asset> {
  const id = uid(16);
  await putAsset(id, file);
  let width: number | undefined, height: number | undefined;
  if (file.type.startsWith('video/')) {
    const url = URL.createObjectURL(file);
    try {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.src = url;
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; setTimeout(res, 4000); });
      width = v.videoWidth || undefined; height = v.videoHeight || undefined;
    } catch { /* ignore */ } finally { URL.revokeObjectURL(url); }
  }
  return { id, mime: file.type, name: file.name, size: file.size, width, height };
}

export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files || []));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}
