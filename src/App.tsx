import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { Route } from './router';
import { navigate } from './router';
import type { Deck } from './model/types';
import { loadDoc } from './io/db';
import { loadDeck, closeDeck, useEditor, toast } from './store/editor';
import { MenuHost } from './ui/Menu';
import { AlertHost } from './ui/Dialog';
import { Player, type PlayerControl } from './present/Player';
import { channelName, warmUp, type ChannelMsg } from './present/Slideshow';
import { live } from './engine/live';
import { migrateDeck } from './model/migrate';
import { loadPublic } from './home/loadPublic';

// Split by route: a shared link only downloads the renderer + player, never the editor.
const Editor = lazy(() => import('./editor/Editor').then((m) => ({ default: m.Editor })));
const Home = lazy(() => import('./home/Home').then((m) => ({ default: m.Home })));
const PublicViewer = lazy(() => import('./home/PublicViewer').then((m) => ({ default: m.PublicViewer })));
// Cloud sync loads only for the home screen and editor, never for shared links.
const cloudMod = () => import('./io/cloud');
const CloudHost = lazy(() => import('./ui/Cloud').then((m) => ({ default: m.CloudHost })));
const Spin = () => <div className="center-fill"><div className="spinner" /></div>;
import './styles/ui.css';
import './styles/app.css';
import { ShowGuard } from './present/ShowGuard';
import { SafeShow } from './present/SafeShow';
import { useWakeLock } from './present/wakeLock';

function Toast() {
  const t = useEditor((s) => s.toast);
  return t ? <div className="toast" key={t.id}>{t.msg}</div> : null;
}

function EditorRoute({ id }: { id: string }) {
  const [state, setState] = useState<'loading' | 'ok' | 'missing'>('loading');
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    // Bring this device's copy up to date with the cloud library first (if signed in).
    cloudMod().then((m) => m.prepareOpen(id, (l) => alive && setLabel(l))).catch(() => {}).then(() => loadDoc(id)).then((d) => {
      if (!alive) return;
      if (!d) { setState('missing'); return; }
      loadDeck(migrateDeck(d), id);
      document.title = `${d.title} — Powerprez`;
      setState('ok');
    }).catch(() => setState('missing'));
    // A newer version saved on another device loads into the open window while it has no unsaved edits.
    let unreg = () => {};
    cloudMod().then((m) => { if (alive) unreg = m.registerEditor({
      docId: () => (useEditor.getState().docId === id ? id : null),
      clean: () => useEditor.getState().saveState === 'saved',
      load: (deck) => {
        const sid = useEditor.getState().slideId;
        loadDeck(migrateDeck(deck), id);
        if (deck.slides.some((x) => x.id === sid)) useEditor.setState({ slideId: sid });
        toast('Updated with changes from another device');
      },
    }); });
    return () => { alive = false; unreg(); closeDeck(); document.title = 'Powerprez'; };
  }, [id]);
  if (state === 'loading') return <div className="center-fill col"><div className="spinner" />{label && <div className="label-2 small">{label}</div>}</div>;
  if (state === 'missing') return (
    <div className="center-fill col">
      <div className="empty-title">This presentation isn’t on this computer.</div>
      <div className="label-2">If you saved it to a cloud library, sign in with <b>Save to Cloud</b> on the home screen.</div>
      <button className="btn large primary" onClick={() => navigate('/')}>Show All Presentations</button>
    </div>
  );
  return <Suspense fallback={<Spin />}><Editor /></Suspense>;
}

/** Audience window for presenter view (driven over BroadcastChannel). */
function AudienceRoute({ id, slide, publicId }: { id: string; slide: number; publicId?: boolean }) {
  useWakeLock();
  const [deck, setDeck] = useState<Deck | null>(null);
  const [ended, setEnded] = useState(false);
  const player = useRef<PlayerControl>(null);
  const [needsFs, setNeedsFs] = useState(true);
  useEffect(() => {
    (publicId ? loadPublic(id) : loadDoc(id).then((d) => (d ? migrateDeck(d) : null))).then(async (d) => {
      if (!d) return;
      live.open(d.id);
      await warmUp(d);
      setDeck(d);
      document.title = `${d.title} — Audience`;
    });
  }, [id, publicId]);
  useEffect(() => {
    if (!deck) return;
    const bc = new BroadcastChannel(channelName(id));
    bc.onmessage = (e: MessageEvent<ChannelMsg>) => {
      const m = e.data;
      if (m.type === 'cmd') (m.cmd === 'next' ? player.current?.next() : player.current?.prev());
      else if (m.type === 'goto') player.current?.goto(m.index, m.step);
      else if (m.type === 'screen') player.current?.setScreen(m.screen);
      else if (m.type === 'act') player.current?.act(m.action);
      else if (m.type === 'vars') live.replace(m.values);
      else if (m.type === 'end') { setEnded(true); setTimeout(() => window.close(), 200); }
    };
    bc.postMessage({ type: 'ready' } satisfies ChannelMsg);
    return () => bc.close();
  }, [deck, id]);
  if (ended) return <div className="center-fill dark">The slideshow has ended.</div>;
  if (!deck) return <div className="center-fill dark"><div className="spinner" /></div>;
  return (
    <div className="audience" onClick={() => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().then(() => setNeedsFs(false)).catch(() => {}); }}>
      <ShowGuard start={slide} total={deck.slides.length} safe={(st) => <SafeShow ref={player} deck={deck} startIndex={st} keys={false} answers={false} />}>{(st, k, track) => <Player key={k} ref={player} deck={deck} startIndex={st} interactive={false} onIndex={track} />}</ShowGuard>
      {needsFs && !document.fullscreenElement && <div className="aud-hint">Move this window to the projector, then click to go full screen</div>}
    </div>
  );
}

export default function App({ route }: { route: Route }) {
  const withCloud = route.name === 'home' || route.name === 'edit';
  useEffect(() => { if (withCloud) cloudMod().then((m) => m.initCloud()); }, [withCloud]);
  return (
    <>
      {route.name === 'home' && <Suspense fallback={<Spin />}><Home /></Suspense>}
      {route.name === 'edit' && <EditorRoute key={route.id} id={route.id} />}
      {route.name === 'play' && <AudienceRoute id={route.id} slide={route.slide} />}
      {route.name === 'public' && (new URLSearchParams(location.search).get('audience')
        ? <AudienceRoute id={route.id} slide={Number(new URLSearchParams(location.search).get('slide') || 0)} publicId />
        : <Suspense fallback={<Spin />}><PublicViewer id={route.id} /></Suspense>)}
      {withCloud && <Suspense fallback={null}><CloudHost /></Suspense>}
      <MenuHost />
      <AlertHost />
      <Toast />
    </>
  );
}

