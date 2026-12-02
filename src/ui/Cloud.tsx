import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { Cloud, CloudOff, CloudUpload, CloudCheck, CloudAlert, Lock, RefreshCw, LogOut, User } from 'lucide-react';
import { Sheet, confirmDialog } from './Dialog';
import { Segmented } from './controls';
import { useCloud, signIn, signOut, syncNow, resolveConflict, type CloudStatus } from '../io/cloud';

// Cloud library UI: the status button (home + editor title bar), the sign-in / account sheet,
// and the "changed on another device" sheet.

const useCloudUI = create<{ open: boolean }>(() => ({ open: false }));
export const openCloud = () => useCloudUI.setState({ open: true });

function ago(t: number) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

const LABEL: Record<CloudStatus, string> = {
  off: 'Save to Cloud', connecting: 'Connecting…', syncing: 'Saving…', synced: 'Saved', offline: 'Offline', error: 'Cloud Problem',
};

function StatusIcon({ status, size = 14 }: { status: CloudStatus; size?: number }) {
  if (status === 'syncing' || status === 'connecting') return <CloudUpload size={size} className="cloud-pulse" />;
  if (status === 'synced') return <CloudCheck size={size} />;
  if (status === 'offline') return <CloudOff size={size} />;
  if (status === 'error') return <CloudAlert size={size} />;
  return <Cloud size={size} />;
}

/** Status button: shows whether work is saved online; opens the cloud sheet. */
export function CloudChip({ className = '' }: { className?: string }) {
  const status = useCloud((s) => s.status);
  const name = useCloud((s) => s.name);
  const activity = useCloud((s) => s.activity);
  const title = status === 'off' ? 'Save your presentations online and open them on any device'
    : status === 'synced' ? `All changes saved to the cloud library “${name}”`
    : status === 'offline' ? 'Offline: changes are kept on this computer and upload when you reconnect'
    : status === 'error' ? 'Cloud saving has a problem; click for details'
    : activity || 'Saving to the cloud…';
  return (
    <button className={`btn cloud-chip ${status} ${className}`} title={title} onClick={openCloud}>
      <StatusIcon status={status} /> <span>{LABEL[status]}</span>
    </button>
  );
}

function SignInForm() {
  const [mode, setMode] = useState<'in' | 'new'>('in');
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [site, setSite] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = mode === 'new';
  const ready = name.trim() && pw.length >= 8 && (!create || (pw2 === pw && site));
  const go = async () => {
    if (!ready || busy) return;
    setError(null); setBusy(true);
    try {
      await signIn(name, pw, { create, sitePassword: site, remember });
    } catch (e) {
      setError((e as Error).message || 'Couldn’t sign in.');
    } finally { setBusy(false); }
  };
  const key = (e: React.KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Enter') go(); };
  return (
    <>
      <div className="cloud-mode"><Segmented<string> value={mode} options={[{ value: 'in', label: 'Sign In' }, { value: 'new', label: 'Create a Library' }]} onChange={(v) => { setMode(v as 'in'); setError(null); }} /></div>
      <div className="cloud-form">
        <label>Library name<input className="field" autoFocus autoComplete="username" placeholder="e.g. your name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={key} /></label>
        <label>Password<input className="field" type="password" autoComplete={create ? 'new-password' : 'current-password'} placeholder="At least 8 characters" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={key} /></label>
        {create && <label>Confirm password<input className="field" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={key} /></label>}
        {create && pw2 && pw2 !== pw && <div className="share-error">The passwords don’t match.</div>}
        {create && (
          <label>Site password<input className="field" type="password" autoComplete="off" placeholder="The site’s publishing password" value={site} onChange={(e) => setSite(e.target.value)} onKeyDown={key} />
            <span className="cloud-hint">Needed once, to create the library. It keeps strangers from using this site’s storage.</span></label>
        )}
        <label className="share-remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Stay signed in on this computer (turn off on shared computers)</label>
      </div>
      <div className="cloud-note"><Lock size={12} /> <span>Presentations are encrypted with this password <b>before</b> they leave your computer, so nobody else can read them. That also means a forgotten password can’t be reset. Keep it somewhere safe.</span></div>
      {error && <div className="share-error">{error}</div>}
      <div className="share-actions"><button className="btn primary large" disabled={!ready || busy} onClick={go}>{busy ? (create ? 'Creating…' : 'Signing In…') : create ? 'Create & Upload My Work' : 'Sign In'}</button></div>
    </>
  );
}

function Account() {
  const s = useCloud();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 5000); return () => clearInterval(t); }, []);
  const pending = Object.values(s.docs).filter((d) => d === 'pending').length;
  const line = s.status === 'synced' ? `All changes saved${s.savedAt ? ` · last upload ${ago(s.savedAt)}` : ''}.`
    : s.status === 'syncing' ? (s.activity || `Saving ${pending || ''} presentation${pending === 1 ? '' : 's'}…`.replace('  ', ' '))
    : s.status === 'offline' ? 'You’re offline. Your work is safe on this computer and uploads as soon as you reconnect.'
    : s.status === 'error' ? s.error || 'Cloud saving has a problem.'
    : 'Connecting…';
  return (
    <>
      <div className="cloud-account">
        <div className="share-icon"><User size={20} /></div>
        <div className="share-main">
          <div className="share-title">{s.name}</div>
          <div className={'share-sub cloud-line ' + s.status}><StatusIcon status={s.status} size={13} /> {line}</div>
        </div>
      </div>
      <div className="share-sub">
        Every change is saved online a moment after you make it. On another computer, open this site, click <b>Save to Cloud</b> and sign in with the same name and password to pick up where you left off.
      </div>
      <div className="share-other">
        <button className="btn large" onClick={() => syncNow().catch(() => {})}><RefreshCw size={13} /> Sync Now</button>
        <button className="btn large" onClick={async () => {
          if (await confirmDialog('Sign out of the cloud library?', 'Waiting changes upload first. Presentations stay on this computer, but stop syncing until you sign in again.', 'Sign Out')) await signOut();
        }}><LogOut size={13} /> Sign Out</button>
      </div>
    </>
  );
}

function CloudSheet() {
  const open = useCloudUI((s) => s.open);
  const status = useCloud((s) => s.status);
  const signedIn = status !== 'off' && status !== 'connecting';
  const close = () => useCloudUI.setState({ open: false });
  return (
    <Sheet open={open} onClose={close} width={460}>
      <div className="sheet-head">Cloud Library</div>
      <div className="sheet-body share cloud-sheet">
        {!signedIn && <div className="share-sub">Save your presentations online automatically and open them on any device. Media, builds and everything else come along.</div>}
        {signedIn ? <Account /> : <SignInForm />}
      </div>
      <div className="sheet-foot"><button className="btn large" onClick={close}>Done</button></div>
    </Sheet>
  );
}

function ConflictSheet() {
  const c = useCloud((s) => s.conflict);
  if (!c) return null;
  return (
    <Sheet open onClose={() => {}} width={480}>
      <div className="sheet-head">“{c.title}” was changed on another device</div>
      <div className="sheet-body">
        <div className="share-sub">Both this computer and another one changed it since they last synced. The other version was saved {ago(c.theirsAt)}. Which do you want to keep?</div>
      </div>
      <div className="sheet-foot">
        <button className="btn large" onClick={() => resolveConflict('both')} title="Keep this version, and save the other one as a separate presentation">Keep Both</button>
        <button className="btn large" onClick={() => resolveConflict('theirs')}>Use Other Version</button>
        <button className="btn large primary" onClick={() => resolveConflict('mine')}>Keep This Version</button>
      </div>
    </Sheet>
  );
}

export function CloudHost() {
  return <><CloudSheet /><ConflictSheet /></>;
}
