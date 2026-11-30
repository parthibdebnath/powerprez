import { useEffect, useState } from 'react';
import { Copy, Globe, Download, ExternalLink, FileDown, Lock } from 'lucide-react';
import { Sheet } from '../ui/Dialog';
import { useEditor, toast } from '../store/editor';
import { publishDeck, publishingStatus, getPubRecord, shareUrls } from '../io/publish';
import { saveToComputer, exportPdf, flushSave } from './actions';

export function ShareSheet({ onClose }: { onClose: () => void }) {
  const deck = useEditor((s) => s.deck)!;
  const [status, setStatus] = useState<{ publishing: boolean; passwordRequired: boolean } | null | 'loading'>('loading');
  const [busy, setBusy] = useState<{ p: number; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState(() => localStorage.getItem('pp.publishPassword') || '');
  // Only kept in this browser when asked (school PCs are shared).
  const [remember, setRemember] = useState(() => !!localStorage.getItem('pp.publishPassword'));
  const rec = getPubRecord(deck.id);
  const [urls, setUrls] = useState<string[] | null>(rec ? shareUrls(rec.id) : null);
  const url = urls?.[0] ?? null;

  useEffect(() => { publishingStatus().then(setStatus); }, []);

  const publish = async () => {
    setError(null);
    setBusy({ p: 0, label: 'Preparing…' });
    try {
      await flushSave();
      const u = await publishDeck(useEditor.getState().deck!, { password, onProgress: (p, label) => setBusy({ p, label }) });
      if (remember) localStorage.setItem('pp.publishPassword', password);
      else localStorage.removeItem('pp.publishPassword');
      setUrls(shareUrls(getPubRecord(deck.id)!.id));
      await navigator.clipboard?.writeText(u).catch(() => {});
      toast('Link copied to clipboard');
    } catch (e) {
      setError((e as Error).message || 'Publishing failed.');
    } finally {
      setBusy(null);
    }
  };

  const copy = async (u: string) => { await navigator.clipboard.writeText(u).catch(() => {}); toast('Link copied'); };
  const available = status !== 'loading' && status?.publishing;

  return (
    <Sheet open onClose={onClose} width={500}>
      <div className="sheet-head">Share “{deck.title}”</div>
      <div className="sheet-body share">
        <div className="share-card">
          <div className="share-icon"><Globe size={22} /></div>
          <div className="share-main">
            <div className="share-title">Publish to the web</div>
            <div className="share-sub">Anyone with the link can watch the presentation in their browser — no account, no install. Republish to update the same link.</div>
            {status === 'loading' && <div className="share-sub">Checking publishing…</div>}
            {status !== 'loading' && !available && (
              <div className="share-warn">
                {status === null
                  ? <>Can’t reach the publishing server right now. Try again in a moment, or use “Save to Computer” and share the .pprez file.</>
                  : <>Publishing isn’t set up on this deployment yet. Connect a <b>Vercel Blob</b> store to the project (Storage → Create → Blob) and redeploy. Until then, use “Save to Computer” and share the file.</>}
              </div>
            )}
            {available && (
              <>
                <div className="share-row"><Lock size={13} /><input className="field" type="password" autoComplete="current-password" placeholder="Publishing password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && password && !busy) publish(); }} /></div>
                <label className="share-remember"><input type="checkbox" checked={remember} onChange={(e) => { setRemember(e.target.checked); if (!e.target.checked) localStorage.removeItem('pp.publishPassword'); }} /> Remember on this browser</label>
              </>
            )}
            {urls && urls.map((u, i) => (
              <div key={u}>
                {urls.length > 1 && <div className="share-link-label">{i === 0 ? 'Link' : 'Backup link'}</div>}
                <div className="share-link">
                  <input className="field" readOnly value={u} onFocus={(e) => e.target.select()} />
                  <button className="btn" onClick={() => copy(u)}><Copy size={13} /> Copy</button>
                  <a className="btn" href={u} target="_blank" rel="noreferrer"><ExternalLink size={13} /></a>
                </div>
              </div>
            ))}
            {busy && (
              <div className="share-progress"><div className="bar"><div style={{ width: `${Math.round(busy.p * 100)}%` }} /></div><span>{busy.label}</span></div>
            )}
            {error && <div className="share-error">{error}</div>}
            <div className="share-actions">
              <button className="btn primary large" disabled={!available || !!busy || !password} onClick={publish}>{url ? 'Update Published Version' : 'Publish & Copy Link'}</button>
            </div>
          </div>
        </div>
        <div className="share-other">
          <button className="btn large" onClick={() => { onClose(); saveToComputer(); }}><Download size={14} /> Save to Computer (.pprez)</button>
          <button className="btn large" onClick={() => { onClose(); exportPdf(); }}><FileDown size={14} /> Export PDF</button>
        </div>
      </div>
      <div className="sheet-foot"><button className="btn large" onClick={onClose}>Done</button></div>
    </Sheet>
  );
}

