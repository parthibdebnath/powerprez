import { useEffect, useState } from 'react';
import { assetUrlSync, loadAssetUrl, onAssetsChanged } from '../io/db';

export function useAssetUrl(id: string | null | undefined): string | null {
  const [url, setUrl] = useState(() => assetUrlSync(id));
  useEffect(() => {
    if (!id) { setUrl(null); return; }
    const cur = assetUrlSync(id);
    if (cur) { setUrl(cur); }
    else loadAssetUrl(id).then((u) => setUrl(u));
    return onAssetsChanged(() => { const u = assetUrlSync(id); if (u) setUrl(u); }) as () => void;
  }, [id]);
  return url;
}

/** Re-render when any asset URL becomes available (for backgrounds via CSS). */
export function useAssetsVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => onAssetsChanged(() => setV((x) => x + 1)) as () => void, []);
  return v;
}
