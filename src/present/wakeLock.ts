import { useEffect } from 'react';

// Keeps the screen on while presenting, so a school PC's power settings can't dim or lock the
// display while the speaker talks over one slide. The browser drops the lock whenever the tab is
// hidden; it's taken again on return. Silently does nothing where unsupported.

type Sentinel = { release(): Promise<void>; released?: boolean; addEventListener?: (t: string, f: () => void) => void };
type WakeNav = Navigator & { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } };

export function useWakeLock(active = true) {
  useEffect(() => {
    const nav = navigator as WakeNav;
    if (!active || !nav.wakeLock) return;
    let lock: Sentinel | null = null;
    let done = false;
    const take = async () => {
      if (done || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try { lock = await nav.wakeLock!.request('screen'); if (done) lock.release().catch(() => {}); } catch { /* not allowed right now */ }
    };
    take();
    const onVis = () => { if (document.visibilityState === 'visible') take(); };
    document.addEventListener('visibilitychange', onVis);
    // some browsers refuse before the first interaction: try again then
    window.addEventListener('pointerdown', take);
    window.addEventListener('keydown', take);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointerdown', take);
      window.removeEventListener('keydown', take);
      lock?.release().catch(() => {});
    };
  }, [active]);
}
