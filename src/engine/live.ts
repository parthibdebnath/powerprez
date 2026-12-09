import type { Deck, SlideElement, Variable } from '../model/types';
import type { Scope, Val } from './formula';

// ============================================================================
// Answers entered during the show (keyed by variable id, so renaming a value keeps them).
//
// They're kept on this computer for 12 hours, so ending the show by accident, a crash or a
// reload doesn't lose them; starting the show from its first slide begins afresh. The
// presenter view sends them to the audience window as they're typed.
// ============================================================================

type Values = Record<string, string>;
const KEEP_MS = 12 * 3600 * 1000;
const MAX = 200;

let deckKey = '';
let values: Values = {};
let version = 0;
const subs = new Set<() => void>();

const storeKey = (k: string) => `pp-live:${k}`;
function save() {
  if (!deckKey) return;
  try {
    if (Object.keys(values).length) localStorage.setItem(storeKey(deckKey), JSON.stringify({ t: Date.now(), values }));
    else localStorage.removeItem(storeKey(deckKey));
  } catch { /* storage full or blocked: answers still work for this session */ }
}
function load(k: string): Values {
  try {
    const raw = localStorage.getItem(storeKey(k));
    if (!raw) return {};
    const o = JSON.parse(raw) as { t?: number; values?: unknown };
    if (!o || typeof o.t !== 'number' || Date.now() - o.t > KEEP_MS || !o.values || typeof o.values !== 'object') return {};
    return clean(o.values as Record<string, unknown>);
  } catch { return {}; }
}
function clean(v: Record<string, unknown>): Values {
  const out: Values = {};
  for (const [k, x] of Object.entries(v || {})) if (typeof k === 'string' && k.length < 80 && (typeof x === 'string' || typeof x === 'number')) out[k] = String(x).slice(0, MAX);
  return out;
}
function changed() {
  version++;
  subs.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
}

export const live = {
  /** Start using the answers of a deck. `fresh` forgets earlier ones (a show started from the top). */
  open(key: string, opts: { fresh?: boolean } = {}) {
    if (deckKey === key && !opts.fresh) return;
    deckKey = key;
    values = opts.fresh ? {} : load(key);
    if (opts.fresh) save();
    version++;
    queueMicrotask(changed); // a show opens its answers while it's being drawn, when nothing else may update
  },
  key: () => deckKey,
  get: (varId: string): string | undefined => values[varId],
  all: (): Values => ({ ...values }),
  has: () => Object.keys(values).length > 0,
  set(varId: string, raw: string | null) {
    const v = raw == null ? '' : String(raw).slice(0, MAX);
    if ((values[varId] ?? '') === v) return;
    values = { ...values };
    if (v === '') delete values[varId];
    else values[varId] = v;
    save();
    changed();
  },
  /** Take the presenter's answers (audience window). */
  replace(v: Record<string, unknown>) {
    const next = clean(v);
    if (JSON.stringify(next) === JSON.stringify(values)) return;
    values = next;
    save();
    changed();
  },
  clear() {
    if (!Object.keys(values).length) return;
    values = {};
    save();
    changed();
  },
  /** Forget the answers saved for a deck (from the editor). */
  forget(key: string) {
    try { localStorage.removeItem(storeKey(key)); } catch { /* ignore */ }
    if (key === deckKey) { values = {}; changed(); }
  },
  saved(key: string): Values { return key === deckKey ? { ...values } : load(key); },
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  version: () => version,
};

// ---------- Which values are entered during the show ----------

const inputCache = new WeakMap<Deck['slides'], Map<string, { slide: number; elId: string }[]>>();

/** Input fields of the deck, by the variable they fill (slide index + element id). */
export function inputFields(deck: Pick<Deck, 'slides'>): Map<string, { slide: number; elId: string }[]> {
  let m = inputCache.get(deck.slides);
  if (m) return m;
  m = new Map();
  const walk = (els: SlideElement[], si: number) => els.forEach((e) => {
    if (e.input?.varId && (e.type === 'text' || e.type === 'shape')) {
      const l = m!.get(e.input.varId) || [];
      l.push({ slide: si, elId: e.id });
      m!.set(e.input.varId, l);
    }
    if (e.type === 'group') walk(e.children, si);
  });
  deck.slides.forEach((s, i) => walk(s.elements, i));
  inputCache.set(deck.slides, m);
  return m;
}

/**
 * Names → values for formulas. Editing: every value shows its preview. Show: values with an input
 * field show what was entered (missing until then); fixed values show their value.
 */
export function makeScope(vars: Variable[], show: boolean, inputs: Map<string, unknown>): Scope {
  const byName = new Map<string, Variable>();
  for (const v of vars) if (!byName.has(v.name)) byName.set(v.name, v);
  const lower = new Map<string, Variable>();
  for (const v of vars) if (!lower.has(v.name.toLowerCase())) lower.set(v.name.toLowerCase(), v);
  return (name: string): Val | undefined => {
    const v = byName.get(name) ?? lower.get(name.toLowerCase());
    if (!v) return undefined;
    if (show && inputs.has(v.id)) { const x = live.get(v.id); return x == null || x === '' ? null : x; }
    return v.value === '' ? null : v.value;
  };
}

/** Does any text of the deck use a formula? */
const tokenCache = new WeakMap<Deck['slides'], boolean>();
export function deckHasFormulas(deck: Pick<Deck, 'slides'>): boolean {
  let r = tokenCache.get(deck.slides);
  if (r !== undefined) return r;
  r = false;
  const walk = (els: SlideElement[]): boolean => els.some((e) => {
    if ((e.type === 'text' || e.type === 'shape') && e.text?.html.includes('{{')) return true;
    if (e.type === 'table' && e.cells.some((row) => row.some((c) => c.html.includes('{{')))) return true;
    return e.type === 'group' && walk(e.children);
  });
  r = deck.slides.some((s) => walk(s.elements));
  tokenCache.set(deck.slides, r);
  return r;
}
