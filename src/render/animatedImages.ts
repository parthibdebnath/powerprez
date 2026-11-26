import { assetBlob, assetMime } from '../io/db';

// Animated GIF handling:
//  - thumbnails show a still first frame (no animation cost in the navigator)
//  - the slideshow restarts a GIF when its slide appears: browsers keep one
//    animation clock per image URL, so each restart uses a fresh object URL.

export const isAnimated = (id: string | null | undefined) => assetMime(id) === 'image/gif';

const stills = new Map<string, Promise<string | null>>();

/** Object URL of the first frame as a PNG (cached per asset; never revoked). */
export function stillUrl(id: string): Promise<string | null> {
  let p = stills.get(id);
  if (!p) {
    p = assetBlob(id).then(async (b) => {
      if (!b) return null;
      const bmp = await createImageBitmap(b);
      const c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close();
      const png = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
      return png ? URL.createObjectURL(png) : null;
    }).catch(() => null);
    stills.set(id, p);
  }
  return p;
}

/** A new, unique object URL for the GIF → its animation starts at frame 0. Caller revokes it. */
export async function freshUrl(id: string): Promise<string | null> {
  const b = await assetBlob(id);
  return b ? URL.createObjectURL(b) : null;
}

// ---------------- Continuous playback across transitions ----------------
// Images that share one URL share one animation clock. The player gives each
// GIF on an appearing slide a URL at the moment the transition starts and hands
// the same URL to every image showing it (incoming layer, morph layers, settled
// slide), so playback starts with the transition and never restarts or pauses.

const ready = new Map<string, Blob>();

/** Load GIF bytes ahead of time so playback URLs can be created synchronously. */
export function preloadAnimated(ids: Iterable<string>): Promise<void> {
  return Promise.all([...ids].map((id) => assetBlob(id).then((b) => { if (b) ready.set(id, b); }))).then(() => undefined);
}

/** New playback URL right now (null if bytes aren't loaded yet). */
export function playbackUrlSync(id: string): string | null {
  const b = ready.get(id);
  return b ? URL.createObjectURL(b) : null;
}
