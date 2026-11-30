import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';

// macOS-style sheet: slides down from the top of the window, dims behind.
export function Sheet({ open, onClose, children, width = 460, className }: { open: boolean; onClose: () => void; children: ReactNode; width?: number; className?: string }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="sheet-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'sheet ' + (className || '')} style={{ width }} role="dialog" aria-modal="true">{children}</div>
    </div>,
    document.body,
  );
}

// ---------------- Imperative alert / confirm / prompt ----------------

interface AlertSpec {
  title: string;
  message?: ReactNode;
  input?: { value: string; placeholder?: string };
  buttons: { label: string; value: string; primary?: boolean; danger?: boolean }[];
  resolve: (v: { button: string; input?: string }) => void;
}

const useAlerts = create<{ cur: AlertSpec | null }>(() => ({ cur: null }));

export function alertDialog(spec: Omit<AlertSpec, 'resolve'>): Promise<{ button: string; input?: string }> {
  return new Promise((resolve) => useAlerts.setState({ cur: { ...spec, resolve } }));
}

export async function confirmDialog(title: string, message?: ReactNode, ok = 'OK', danger = false): Promise<boolean> {
  const r = await alertDialog({ title, message, buttons: [{ label: 'Cancel', value: 'cancel' }, { label: ok, value: 'ok', primary: !danger, danger }] });
  return r.button === 'ok';
}

export async function promptDialog(title: string, value = '', placeholder?: string, message?: ReactNode): Promise<string | null> {
  const r = await alertDialog({ title, message, input: { value, placeholder }, buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'OK', value: 'ok', primary: true }] });
  return r.button === 'ok' ? r.input ?? '' : null;
}

export function AlertHost() {
  const cur = useAlerts((s) => s.cur);
  if (!cur) return null;
  const done = (button: string) => {
    const input = (document.getElementById('alert-input') as HTMLInputElement | null)?.value;
    useAlerts.setState({ cur: null });
    cur.resolve({ button, input });
  };
  const primary = cur.buttons.find((b) => b.primary || b.danger) || cur.buttons[cur.buttons.length - 1];
  return (
    <Sheet open onClose={() => done('cancel')} width={300} className="alert">
      <div className="alert-icon"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={52} height={52} /></div>
      <div className="alert-title">{cur.title}</div>
      {cur.message && <div className="alert-msg">{cur.message}</div>}
      {cur.input && (
        <input id="alert-input" className="field alert-input" autoFocus defaultValue={cur.input.value} placeholder={cur.input.placeholder}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') done(primary.value); if (e.key === 'Escape') done('cancel'); }}
          onFocus={(e) => e.target.select()} />
      )}
      <div className="alert-buttons">
        {cur.buttons.map((b) => (
          <button key={b.value} autoFocus={!cur.input && b === primary} className={'btn large' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '')} onClick={() => done(b.value)}>{b.label}</button>
        ))}
      </div>
    </Sheet>
  );
}
