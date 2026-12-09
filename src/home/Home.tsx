import { useEffect, useMemo, useState } from 'react';
import { Play, Plus, FolderOpen, Sparkles, MousePointerClick, Projector, Search, MoreHorizontal, Cloud, CloudUpload, CloudDownload } from 'lucide-react';
import { listDocs, deleteDoc, loadDoc, saveDoc, type DocMeta } from '../io/db';
import { navigate } from '../router';
import { SlideThumb } from '../render/SlideView';
import { THEMES } from '../model/themes';
import { makeDeck, makeSlide } from '../model/defaults';
import { createShowcase } from '../model/sample';
import { openFromComputer } from '../editor/actions';
import { openContextMenu, openMenu, type MenuItem } from '../ui/Menu';
import { confirmDialog, promptDialog } from '../ui/Dialog';
import { uid } from '../model/util';
import { Segmented } from '../ui/controls';
import { saveDeckToFile, openDeckFile } from '../io/file';
import { migrateDeck } from '../model/migrate';
import { setAppearance, useUI } from '../store/ui';
import { useCloud, pullDoc, type CloudInfo } from '../io/cloud';
import { SCREEN_TEST_ID, BUILT_IN } from './loadPublic';
import { CloudChip } from '../ui/Cloud';
import { alertDialog } from '../ui/Dialog';

function relTime(t: number) {
  const d = (Date.now() - t) / 1000;
  if (d < 60) return 'Just now';
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} hr ago`;
  if (d < 86400 * 7) return new Date(t).toLocaleDateString([], { weekday: 'long' });
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function ThemeChooser({ onCreate }: { onCreate: (themeId: string, ratio: '16:9' | '4:3') => void }) {
  const [ratio, setRatio] = useState<'16:9' | '4:3'>('16:9');
  const W = ratio === '16:9' ? 1920 : 1440, H = 1080;
  const previews = useMemo(() => THEMES.map((t) => ({ t, s: makeSlide('title', W, H, t) })), [W]);
  return (
    <section className="home-section">
      <div className="home-section-head">
        <h2>Choose a Theme</h2>
        <Segmented<string> value={ratio} options={[{ value: '16:9', label: 'Wide' }, { value: '4:3', label: 'Standard' }]} onChange={(v) => setRatio(v as '16:9')} />
      </div>
      <div className="theme-row">
        {previews.map(({ t, s }) => (
          <button key={t.id} className="theme-card" onClick={() => onCreate(t.id, ratio)}>
            <div className="tc-thumb"><SlideThumb slide={s} theme={t} width={W} height={H} boxWidth={ratio === '16:9' ? 208 : 156} /></div>
            <span>{t.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function Home() {
  const [docs, setDocs] = useState<DocMeta[] | null>(null);
  const [q, setQ] = useState('');
  const [drag, setDrag] = useState(false);
  const appearance = useUI((s) => s.appearance);
  const refresh = () => listDocs().then(setDocs).catch(() => setDocs([]));
  useEffect(() => { refresh(); document.title = 'Powerprez'; }, []);
  // Cloud library: re-read local docs after a sync (downloads / deletions from other devices),
  // and list presentations that are only in the cloud so far.
  const cloud = useCloud((s) => s.status);
  const remote = useCloud((s) => s.remote);
  const cloudDocs = useCloud((s) => s.docs);
  const listedAt = useCloud((s) => s.listedAt);
  const localRev = useCloud((s) => s.localRev);
  const [pulling, setPulling] = useState<string | null>(null);
  useEffect(() => { if (listedAt || localRev) refresh(); }, [listedAt, localRev]);
  const cloudOnly: CloudInfo[] = cloud === 'off' || !docs ? [] : Object.values(remote)
    .filter((r) => r.deck && !r.gone && r.info && !docs.some((d) => d.id === r.info!.id)).map((r) => r.info!);
  const openCloudDoc = async (info: CloudInfo) => {
    setPulling(`Downloading “${info.title}”…`);
    try {
      const d = await pullDoc(info.id, (l) => setPulling(l));
      if (d) navigate(`/edit/${d.id}`);
    } catch (e) {
      alertDialog({ title: 'Couldn’t download the presentation', message: (e as Error).message, buttons: [{ label: 'OK', value: 'ok', primary: true }] });
    } finally { setPulling(null); }
  };

  const create = async (themeId: string, ratio: '16:9' | '4:3') => {
    const d = makeDeck(themeId, 'Untitled Presentation', ratio);
    await saveDoc(d);
    navigate(`/edit/${d.id}`);
  };
  const tour = async () => {
    const d = await createShowcase();
    await saveDoc(d);
    navigate(`/edit/${d.id}`);
  };
  const interactiveTour = async () => {
    const { interactiveDeck } = await import('../model/interactiveSample');
    const d = interactiveDeck();
    await saveDoc(d);
    navigate(`/edit/${d.id}`);
  };

  const docMenu = (m: DocMeta): MenuItem[] => [
    { label: 'Open', action: () => navigate(`/edit/${m.id}`) },
    { label: 'Rename…', action: async () => { const n = await promptDialog('Rename Presentation', m.title); if (n?.trim()) { const d = await loadDoc(m.id); if (d) { d.title = n.trim(); d.updatedAt = Date.now(); await saveDoc(d); refresh(); } } } },
    { label: 'Duplicate', action: async () => { const d = await loadDoc(m.id); if (d) { const c = { ...structuredClone(d), id: uid(14), title: d.title + ' copy', createdAt: Date.now(), updatedAt: Date.now() }; await saveDoc(c); refresh(); } } },
    { label: 'Save to Computer…', action: async () => { const d = await loadDoc(m.id); if (d) await saveDeckToFile(migrateDeck(d), true); } },
    'sep',
    { label: 'Delete', danger: true, action: async () => { if (await confirmDialog(`Delete “${m.title}”?`, cloud !== 'off' ? 'This removes it from this browser and from your cloud library (on every device). Files you saved to your computer and published links are not affected.' : 'This removes it from this browser. Files you saved to your computer and published links are not affected.', 'Delete', true)) { await deleteDoc(m.id); refresh(); } } },
  ];

  // Nothing saved here yet (say, the computer in the room you'll present in): the examples come first.
  const examplesFirst = docs?.length === 0 && !cloudOnly.length;
  const match = (t: string) => !q || t.toLowerCase().includes(q.toLowerCase());
  const filtered = (docs || []).filter((d) => match(d.title));
  const cloudMenu = (c: CloudInfo): MenuItem[] => [
    { label: 'Download & Open', action: () => openCloudDoc(c) },
    'sep',
    { label: 'Delete from Cloud', danger: true, action: async () => { if (await confirmDialog(`Delete “${c.title}”?`, 'This removes it from your cloud library on every device.', 'Delete', true)) await deleteDoc(c.id); } },
  ];

  return (
    <div className={'home' + (drag ? ' drag' : '')}
      onDragOver={(e) => { if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={() => setDrag(false)}
      onDrop={async (e) => { e.preventDefault(); setDrag(false); const f = Array.from(e.dataTransfer.files).find((x) => x.name.endsWith('.pprez')); if (f) { try { const d = await openDeckFile(f); if (d) navigate(`/edit/${d.id}`); } catch (err) { alertDialog({ title: 'Couldn’t open the file', message: (err as Error).message, buttons: [{ label: 'OK', value: 'ok', primary: true }] }); } } }}>
      <header className="home-bar">
        <div className="home-brand"><img src={`${import.meta.env.BASE_URL}icon.svg`} width={26} height={26} alt="" /><span>Powerprez</span></div>
        <div className="home-search"><Search size={13} /><input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="home-actions">
          <CloudChip />
          <button className="btn" onClick={openFromComputer}><FolderOpen size={14} /> Open…</button>
          <button className="btn primary" onClick={() => create('white', '16:9')}><Plus size={14} /> New</button>
          <button className="btn icon plain" title="Appearance" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); openMenu([
            { label: 'System Appearance', checked: appearance === 'system', action: () => setAppearance('system') },
            { label: 'Light', checked: appearance === 'light', action: () => setAppearance('light') },
            { label: 'Dark', checked: appearance === 'dark', action: () => setAppearance('dark') },
          ], r.right - 200, r.bottom + 4); }}><MoreHorizontal size={16} /></button>
        </div>
      </header>
      <div className={'home-scroll' + (examplesFirst ? ' examples-first' : '')}>
        <ThemeChooser onCreate={create} />
        <section className="home-section home-docs">
          <div className="home-section-head"><h2>{examplesFirst ? 'Examples' : 'Recents'}</h2></div>
          {docs === null ? null : (
            <div className="doc-grid">
              {Object.entries(BUILT_IN).filter(([, b]) => match(b.title)).map(([id, b]) => (
                <button key={id} className="doc-card built-in" onClick={() => navigate(`/p/${id}`)}>
                  <div className="doc-thumb"><img src={`${import.meta.env.BASE_URL}decks/${id}/thumb.png`} alt="" loading="lazy" /><span className="doc-badge"><Play size={10} fill="currentColor" /> Present</span></div>
                  <div className="doc-name">{b.title}</div>
                  <div className="doc-date">{b.subtitle}</div>
                </button>
              ))}
              <button className="doc-card screen-test" onClick={() => navigate(`/p/${SCREEN_TEST_ID}`)}>
                <div className="doc-thumb tour-thumb screen-test"><Projector size={28} /><span>Screen & Stress Test</span></div>
                <div className="doc-name">Test a computer & projector</div>
                <div className="doc-date">Screen shape, safe edges, heavy animation</div>
              </button>
              <button className="doc-card tour" onClick={tour}>
                <div className="doc-thumb tour-thumb"><Sparkles size={28} /><span>Powerprez Showcase</span></div>
                <div className="doc-name">Showcase: Morph & more</div>
                <div className="doc-date">Play it, then see how it’s made</div>
              </button>
              <button className="doc-card tour interactive" onClick={interactiveTour}>
                <div className="doc-thumb tour-thumb interactive"><MousePointerClick size={28} /><span>Interactive Tour</span></div>
                <div className="doc-name">Interactive: hover, click & branch</div>
                <div className="doc-date">Effects, branching menus, zoom links</div>
              </button>
              {filtered.map((m) => (
                <div key={m.id} className="doc-card" onDoubleClick={() => navigate(`/edit/${m.id}`)} onClick={() => navigate(`/edit/${m.id}`)} onContextMenu={(e) => openContextMenu(e, docMenu(m))}>
                  <div className="doc-thumb">
                    {m.firstSlide ? <SlideThumb slide={m.firstSlide} theme={m.theme} width={m.width} height={m.height} boxWidth={220} /> : null}
                    <button className="doc-more" onClick={(e) => { e.stopPropagation(); openContextMenu(e, docMenu(m)); }}><MoreHorizontal size={14} /></button>
                  </div>
                  <div className="doc-name">{m.title}</div>
                  <div className="doc-date">
                    {cloud !== 'off' && cloudDocs[m.id] === 'synced' && <span className="doc-cloud" title="Saved in your cloud library"><Cloud size={11} /></span>}
                    {cloud !== 'off' && cloudDocs[m.id] === 'pending' && <span className="doc-cloud pending" title="Waiting to upload"><CloudUpload size={11} /></span>}
                    {relTime(m.updatedAt)} · {m.slideCount} slide{m.slideCount === 1 ? '' : 's'}
                  </div>
                </div>
              ))}
              {cloudOnly.filter((c) => match(c.title)).map((c) => (
                <div key={c.id} className="doc-card cloud-only" title="In your cloud library: click to download it to this computer" onClick={() => openCloudDoc(c)} onContextMenu={(e) => openContextMenu(e, cloudMenu(c))}>
                  <div className="doc-thumb">
                    {c.firstSlide ? <SlideThumb slide={c.firstSlide} theme={c.theme} width={c.width} height={c.height} boxWidth={220} /> : null}
                    <span className="doc-cloud-badge"><CloudDownload size={13} /></span>
                    <button className="doc-more" onClick={(e) => { e.stopPropagation(); openContextMenu(e, cloudMenu(c)); }}><MoreHorizontal size={14} /></button>
                  </div>
                  <div className="doc-name">{c.title}</div>
                  <div className="doc-date"><span className="doc-cloud"><Cloud size={11} /></span>{relTime(c.updatedAt)} · {c.slideCount} slide{c.slideCount === 1 ? '' : 's'}</div>
                </div>
              ))}
            </div>
          )}
          {docs && docs.length === 0 && cloudOnly.length === 0 && <div className="home-empty">Your presentations are saved in this browser automatically. Click <b>Save to Cloud</b> to also save them online and open them on any device, use <b>File → Save to Computer</b> to keep a copy as a file, or <b>Share</b> to publish a link.</div>}
        </section>
      </div>
      {drag && <div className="home-drop">Drop a .pprez file to open it</div>}
      {pulling && <div className="home-drop busy"><div className="spinner" /><span>{pulling}</span></div>}
    </div>
  );
}
